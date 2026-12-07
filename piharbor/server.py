"""PiHarbor local web server: REST API + websockets for terminal, VNC, logs and events.

Binds to 127.0.0.1 only. Every /api and /ws call needs the per-install token cookie,
a localhost Host header and (if sent) a localhost Origin, so random web pages you
visit can't drive your Pi through it.
"""
from __future__ import annotations

import argparse
import asyncio
import json
import mimetypes
import os
import re
import secrets
import socket
import sys
import time
import urllib.request
from pathlib import Path

import asyncssh
from aiohttp import WSMsgType, web

from . import __version__, discovery, launchers, pi_ops
from .config import Config
from .pipelines import TEMPLATES, PipelineRunner, normalize_pipeline
from .sshpool import AuthRequired, HostKeyMismatch, Offline, PiError, SSHManager

STATIC = Path(__file__).parent / "static"
COOKIE = "piharbor"
ALIAS_RE = re.compile(r"^[A-Za-z0-9._-]{1,40}$")
USER_RE = re.compile(r"^[a-z_][a-z0-9_.-]{0,31}$", re.I)

# Windows sometimes maps .js to text/plain in the registry, which breaks ES modules.
mimetypes.add_type("application/javascript", ".js")
mimetypes.add_type("application/javascript", ".mjs")
mimetypes.add_type("text/css", ".css")


class NotFound(Exception):
    pass


def jerr(status: int, code: str, message: str) -> web.Response:
    return web.json_response({"error": message, "code": code}, status=status)


class PiHarbor:
    def __init__(self, port: int):
        self.port = port
        self.cfg = Config()
        self.ssh = SSHManager(self.cfg)
        self.ssh.on_change = lambda dev_id: dev_id in self.cfg.devices and self.push_device(self.cfg.devices[dev_id])
        self.hub: set[web.WebSocketResponse] = set()
        self.runner = PipelineRunner(self.cfg, self.ssh, self.emit)
        self.candidates: list[dict] = []
        self.scan_state = {"running": False, "phase": "", "done": 0, "total": 0, "last": None}
        self.status: dict[str, dict] = {}
        self.locks: dict[str, asyncio.Lock] = {}
        self.tasks: list[asyncio.Task] = []
        self.allowed_hosts = {f"127.0.0.1:{port}", f"localhost:{port}"}
        self.allowed_origins = {f"http://{h}" for h in self.allowed_hosts}

    # ------------------------------------------------------------------ events
    def emit(self, event: dict) -> None:
        data = json.dumps(event)
        for ws in list(self.hub):
            if ws.closed:
                self.hub.discard(ws)
                continue
            asyncio.ensure_future(self._send(ws, data))

    async def _send(self, ws, data):
        try:
            await ws.send_str(data)
        except Exception:
            self.hub.discard(ws)

    # ------------------------------------------------------------------ devices
    def dev(self, dev_id: str) -> dict:
        try:
            return self.cfg.device(dev_id)
        except KeyError:
            raise NotFound(dev_id)

    def public_device(self, dev: dict) -> dict:
        d = {k: v for k, v in dev.items() if k not in ("host_key", "pipelines")}
        d["host_key_type"] = dev["host_key"].split()[0] if dev.get("host_key") else ""
        st = self.status.get(dev["id"], {})
        d["online"] = st.get("online", False)
        d["locating"] = st.get("locating", False)
        d["status_note"] = st.get("note", "")
        d["seen_at"] = st.get("seen_at", 0)
        d["connected"] = self.ssh.is_connected(dev["id"])
        d["has_password"] = dev["id"] in self.ssh.passwords
        d["pipeline_count"] = len(dev.get("pipelines", []))
        d["ssh_command"] = launchers.ssh_command_string(
            dev, dev.get("last_ip") or "?", bool(self.cfg.settings.get("sync_ssh_config")))
        return d

    def push_device(self, dev: dict) -> None:
        self.emit({"type": "device", "device": self.public_device(dev)})

    def sync_ssh_config(self) -> None:
        if not self.cfg.settings.get("sync_ssh_config"):
            return
        try:
            launchers.sync_ssh_config(self.cfg.devices)
        except OSError as e:
            print(f"[piharbor] couldn't update ~/.ssh/config: {e}")

    def set_ip(self, dev: dict, ip: str) -> None:
        if ip and ip != dev.get("last_ip"):
            print(f"[piharbor] {dev['name']} is now at {ip} (was {dev.get('last_ip') or 'unknown'})")
            self.ssh.disconnect(dev["id"])
            self.cfg.update_device(dev["id"], {"last_ip": ip, "last_seen": time.time()})
            self.sync_ssh_config()

    async def check_device(self, dev: dict, force_locate: bool = False) -> bool:
        lock = self.locks.setdefault(dev["id"], asyncio.Lock())
        if force_locate and lock.locked():
            async with lock:
                return self.status.get(dev["id"], {}).get("online", False)
        async with lock:
            st = self.status.setdefault(dev["id"], {"online": False, "last_locate": 0})
            before = (st.get("online"), dev.get("last_ip"), st.get("locating"))
            online = False
            ip = dev.get("last_ip")
            if ip and not force_locate:
                if self.ssh.is_connected(dev["id"]):
                    online = True
                else:
                    state, _ = await discovery.probe_tcp(ip, int(dev.get("ssh_port") or 22), 1.2)
                    online = state == "open"
            # while it stays missing, back off: 2, 4, 8 then every 10 minutes
            backoff = min(120 * 2 ** st.get("misses", 0), 600)
            if not online and (force_locate or time.time() - st.get("last_locate", 0) > backoff):
                st["locating"] = True
                self.push_device(dev)
                try:
                    new_ip = await discovery.locate(dev, self.cfg.devices, self.cfg.settings.get("extra_networks"))
                finally:
                    st["locating"] = False
                    st["last_locate"] = time.time()
                if new_ip:
                    self.set_ip(dev, new_ip)
                    online = True
                    st["note"], st["misses"] = "", 0
                else:
                    st["note"] = "Not found on the network"
                    st["misses"] = st.get("misses", 0) + 1
            st["online"] = online
            if online:
                st["seen_at"] = time.time()
                st["note"], st["misses"] = "", 0
            if (st["online"], dev.get("last_ip"), st.get("locating")) != before:
                self.push_device(dev)
            return online

    async def call(self, dev: dict, fn):
        """Run fn(); if the Pi moved or vanished, find it again and retry once."""
        try:
            return await fn()
        except (Offline, HostKeyMismatch) as first:
            old_ip = dev.get("last_ip")
            await self.check_device(dev, force_locate=True)
            if dev.get("last_ip") and dev.get("last_ip") != old_ip:
                return await fn()
            raise first
        finally:
            st = self.status.setdefault(dev["id"], {"online": False, "last_locate": 0})
            if self.ssh.is_connected(dev["id"]) and not st.get("online"):
                st["online"], st["seen_at"] = True, time.time()
                self.push_device(dev)

    async def monitor(self) -> None:
        await asyncio.sleep(0.5)
        while True:
            for dev in list(self.cfg.devices.values()):
                try:
                    await self.check_device(dev)
                except Exception as e:  # never let the monitor die
                    print(f"[piharbor] monitor: {e!r}")
            await asyncio.sleep(20)

    async def run_scan(self) -> None:
        if self.scan_state["running"]:
            return
        self.scan_state.update(running=True, phase="start", done=0, total=0)
        self.emit({"type": "scan_progress", **self.scan_state})

        def progress(ev):
            self.scan_state.update({k: v for k, v in ev.items() if k in ("phase", "done", "total")})
            self.emit({"type": "scan_progress", **self.scan_state, **ev})
        try:
            self.candidates = await discovery.scan(self.cfg.devices, self.cfg.settings.get("scan_ports"), progress,
                                                  self.cfg.settings.get("extra_networks"))
            for cand in self.candidates:
                if cand["matched_device"] and cand["matched_device"] in self.cfg.devices:
                    dev = self.cfg.devices[cand["matched_device"]]
                    self.set_ip(dev, cand["ip"])
                    fill = {k: cand[k] for k in ("mac", "hostname") if cand.get(k) and not dev.get(k)}
                    if fill:
                        self.cfg.update_device(dev["id"], fill)
                    st = self.status.setdefault(dev["id"], {"online": False, "last_locate": 0})
                    st.update(online=True, seen_at=time.time(), note="")
                    self.push_device(dev)
        except Exception as e:
            self.emit({"type": "toast", "level": "error", "message": f"Scan failed: {e}"})
        finally:
            self.scan_state.update(running=False, phase="done", last=time.time())
            self.emit({"type": "scan_result", "candidates": self.candidates, "scan": self.scan_state})


# ====================================================================== web app
def build_app(port: int) -> web.Application:
    pd = PiHarbor(port)
    routes = web.RouteTableDef()

    @web.middleware
    async def guard(request: web.Request, handler):
        path = request.path
        if path.startswith(("/api/", "/ws/")):
            if request.headers.get("Host", "") not in pd.allowed_hosts:
                return jerr(403, "forbidden", "Bad Host header")
            origin = request.headers.get("Origin")
            if origin and origin not in pd.allowed_origins:
                return jerr(403, "forbidden", "Cross-origin request blocked")
            if not secrets.compare_digest(request.cookies.get(COOKIE, ""), pd.cfg.token):
                return jerr(401, "unauthorized", "Open PiHarbor from its launcher (or the link it printed)")
        try:
            resp = await handler(request)
        except NotFound:
            return jerr(404, "not_found", "No such device")
        except PiError as e:
            return jerr(e.status, e.code, str(e))
        except (ValueError, RuntimeError) as e:
            return jerr(400, "bad_request", str(e))
        except asyncssh.Error as e:
            return jerr(502, "ssh_error", str(e))
        if path.startswith("/static/") or path == "/":
            resp.headers["Cache-Control"] = "no-cache"
        return resp

    async def body(request) -> dict:
        try:
            data = await request.json()
        except Exception:
            return {}
        return data if isinstance(data, dict) else {}

    # ------------------------------------------------------------------ shell
    @routes.get("/")
    async def index(request):
        return web.FileResponse(STATIC / "index.html")

    @routes.get("/ping")
    async def ping(request):
        return web.json_response({"app": "piharbor", "version": __version__})

    @routes.get("/auth")
    async def auth(request):
        if not secrets.compare_digest(request.query.get("t", ""), pd.cfg.token):
            return web.Response(status=403, text="Bad token")
        resp = web.HTTPFound("/")
        resp.set_cookie(COOKIE, pd.cfg.token, httponly=True, samesite="Strict", max_age=60 * 60 * 24 * 365)
        raise resp

    # ------------------------------------------------------------------ state + discovery
    @routes.get("/api/state")
    async def state(request):
        return web.json_response({
            "version": __version__,
            "settings": pd.cfg.settings,
            "devices": [pd.public_device(d) for d in pd.cfg.devices.values()],
            "candidates": pd.candidates,
            "scan": pd.scan_state,
            "networks": [{"iface": n["iface"], "ip": n["ip"], "network": str(n["network"])}
                         for n in discovery.local_networks()
                         + discovery.parse_extra_networks(pd.cfg.settings.get("extra_networks"))],
            "vncviewer": launchers.find_vncviewer(pd.cfg.settings.get("vnc_viewer_path", "")),
            "platform": sys.platform,
        })

    @routes.post("/api/scan")
    async def scan(request):
        asyncio.ensure_future(pd.run_scan())
        return web.json_response({"ok": True})

    @routes.get("/api/hostkey")
    async def hostkey(request):
        ip, port = request.query.get("ip", ""), int(request.query.get("port", 22))
        try:
            key, fp = await discovery.fetch_host_key(ip, port)
        except Exception as e:
            raise Offline(f"No SSH server answered at {ip}:{port} ({e.__class__.__name__})")
        return web.json_response({"host_key": key, "fingerprint": fp, "type": key.split()[0]})

    # ------------------------------------------------------------------ devices
    def clean_fields(data: dict) -> dict:
        out = {}
        if "name" in data:
            out["name"] = str(data["name"]).strip()[:60] or "Raspberry Pi"
        if "user" in data:
            if not USER_RE.match(str(data["user"])):
                raise ValueError("That doesn't look like a Linux username")
            out["user"] = str(data["user"])
        for k in ("ssh_port", "vnc_port"):
            if k in data:
                v = int(data[k])
                if not 1 <= v <= 65535:
                    raise ValueError(f"{k} out of range")
                out[k] = v
        if "vnc_mode" in data:
            if data["vnc_mode"] not in ("ssh", "direct"):
                raise ValueError("vnc_mode must be ssh or direct")
            out["vnc_mode"] = data["vnc_mode"]
        if "ssh_alias" in data:
            alias = str(data["ssh_alias"]).strip()
            if alias and not ALIAS_RE.match(alias):
                raise ValueError("Alias can only use letters, digits, . _ -")
            out["ssh_alias"] = alias
        if "pinned_services" in data:
            out["pinned_services"] = [str(s) for s in data["pinned_services"] if pi_ops.UNIT_RE.match(str(s))][:50]
        if "hostname" in data:
            out["hostname"] = str(data["hostname"]).strip()[:120]
        return out

    @routes.post("/api/devices")
    async def add_device(request):
        data = await body(request)
        ip = str(data.get("ip", "")).strip()
        fields = clean_fields({"user": "pi", **data})
        port = fields.get("ssh_port", 22)
        key, fp = await discovery.fetch_host_key(ip, port)
        if data.get("fingerprint") and data["fingerprint"] != fp:
            raise HostKeyMismatch("The host key changed while you were confirming it - scan again.")
        for other in pd.cfg.devices.values():
            if other.get("fingerprint") == fp:
                raise ValueError(f"That's already saved as '{other['name']}'")
        fields.update(last_ip=ip, host_key=key, fingerprint=fp, last_seen=time.time(),
                      mac=str(data.get("mac", "")), hostname=str(data.get("hostname", "")).strip()[:120])
        dev = pd.cfg.add_device(fields)
        pd.status[dev["id"]] = {"online": True, "seen_at": time.time(), "last_locate": 0}
        pd.sync_ssh_config()
        for c in pd.candidates:
            if c["ip"] == ip or (c.get("fingerprint") and c["fingerprint"] == fp):
                c["matched_device"] = dev["id"]
        result = {"device": pd.public_device(dev), "auth": "ok", "message": ""}
        try:
            await pd.ssh.connect(dev)
        except AuthRequired as e:
            result.update(auth="auth_required", message=str(e))
        except PiError as e:
            result.update(auth="error", message=str(e))
        result["device"] = pd.public_device(dev)
        pd.emit({"type": "devices", "devices": [pd.public_device(d) for d in pd.cfg.devices.values()]})
        return web.json_response(result)

    @routes.patch("/api/devices/{id}")
    async def patch_device(request):
        dev = pd.dev(request.match_info["id"])
        fields = clean_fields(await body(request))
        reconnect = any(k in fields and fields[k] != dev.get(k) for k in ("user", "ssh_port"))
        pd.cfg.update_device(dev["id"], fields)
        if reconnect:
            pd.ssh.disconnect(dev["id"])
        if {"ssh_alias", "user", "ssh_port"} & fields.keys():
            pd.sync_ssh_config()
        pd.push_device(dev)
        return web.json_response(pd.public_device(dev))

    @routes.delete("/api/devices/{id}")
    async def delete_device(request):
        dev = pd.dev(request.match_info["id"])
        pd.ssh.disconnect(dev["id"])
        pd.cfg.remove_device(dev["id"])
        pd.status.pop(dev["id"], None)
        if pd.cfg.settings.get("sync_ssh_config"):
            launchers.sync_ssh_config(pd.cfg.devices)
        pd.emit({"type": "devices", "devices": [pd.public_device(d) for d in pd.cfg.devices.values()]})
        return web.json_response({"ok": True})

    @routes.post("/api/devices/{id}/locate")
    async def locate(request):
        dev = pd.dev(request.match_info["id"])
        online = await pd.check_device(dev, force_locate=True)
        return web.json_response({"online": online, "device": pd.public_device(dev)})

    @routes.post("/api/devices/{id}/connect")
    async def connect(request):
        dev = pd.dev(request.match_info["id"])
        data = await body(request)
        pw = data.get("password") or None
        if pw:
            pd.ssh.disconnect(dev["id"])
        await pd.call(dev, lambda: pd.ssh.connect(dev, pw))
        pd.push_device(dev)
        return web.json_response(pd.public_device(dev))

    @routes.post("/api/devices/{id}/disconnect")
    async def disconnect(request):
        dev = pd.dev(request.match_info["id"])
        pd.ssh.disconnect(dev["id"])
        pd.ssh.passwords.pop(dev["id"], None)
        pd.push_device(dev)
        return web.json_response(pd.public_device(dev))

    @routes.post("/api/devices/{id}/setup-key")
    async def setup_key(request):
        dev = pd.dev(request.match_info["id"])
        pw = (await body(request)).get("password") or pd.ssh.passwords.get(dev["id"])
        if not pw:
            raise AuthRequired("Enter the Pi password once to install your key")
        msg = await pd.ssh.install_key(dev, pw)
        pd.push_device(dev)
        return web.json_response({"message": msg, "device": pd.public_device(dev)})

    @routes.post("/api/devices/{id}/retrust")
    async def retrust(request):
        dev = pd.dev(request.match_info["id"])
        data = await body(request)
        ip = data.get("ip") or dev.get("last_ip")
        key, fp = await discovery.fetch_host_key(ip, int(dev.get("ssh_port") or 22))
        if not data.get("fingerprint"):
            return web.json_response({"fingerprint": fp, "type": key.split()[0], "ip": ip,
                                      "previous": dev.get("fingerprint", "")})
        if data["fingerprint"] != fp:
            raise HostKeyMismatch("Key changed again while confirming - try once more")
        pd.ssh.disconnect(dev["id"])
        pd.cfg.update_device(dev["id"], {"host_key": key, "fingerprint": fp, "last_ip": ip})
        pd.sync_ssh_config()
        pd.push_device(dev)
        return web.json_response(pd.public_device(dev))

    # ------------------------------------------------------------------ pi ops
    @routes.get("/api/devices/{id}/overview")
    async def overview(request):
        dev = pd.dev(request.match_info["id"])
        return web.json_response(await pd.call(dev, lambda: pi_ops.overview(pd.ssh, dev)))

    @routes.get("/api/devices/{id}/services")
    async def services(request):
        dev = pd.dev(request.match_info["id"])
        return web.json_response(await pd.call(dev, lambda: pi_ops.list_services(pd.ssh, dev)))

    @routes.post("/api/devices/{id}/services/{unit}/{action}")
    async def service_action(request):
        dev = pd.dev(request.match_info["id"])
        unit, action = request.match_info["unit"], request.match_info["action"]
        st = await pd.call(dev, lambda: pi_ops.service_action(pd.ssh, dev, unit, action))
        return web.json_response({"ok": True, "state": st})

    @routes.get("/api/devices/{id}/logs")
    async def logs(request):
        dev = pd.dev(request.match_info["id"])
        q = request.query
        text = await pd.call(dev, lambda: pi_ops.logs(pd.ssh, dev, q.get("unit"), q.get("container"),
                                                         int(q.get("lines", 200))))
        return web.json_response({"text": text})

    @routes.get("/api/devices/{id}/docker")
    async def docker(request):
        dev = pd.dev(request.match_info["id"])
        return web.json_response(await pd.call(dev, lambda: pi_ops.list_containers(pd.ssh, dev)))

    @routes.post("/api/devices/{id}/docker/{name}/{action}")
    async def docker_action(request):
        dev = pd.dev(request.match_info["id"])
        await pd.call(dev, lambda: pi_ops.container_action(pd.ssh, dev, request.match_info["name"],
                                                            request.match_info["action"]))
        return web.json_response({"ok": True})

    @routes.post("/api/devices/{id}/power/{what}")
    async def power(request):
        dev = pd.dev(request.match_info["id"])
        await pd.call(dev, lambda: pi_ops.power(pd.ssh, dev, request.match_info["what"]))
        st = pd.status.setdefault(dev["id"], {})
        st.update(online=False, note="Rebooting..." if request.match_info["what"] == "reboot" else "Powered off",
                  last_locate=time.time())
        pd.push_device(dev)
        return web.json_response({"ok": True})

    @routes.post("/api/devices/{id}/native-ssh")
    async def native_ssh(request):
        dev = pd.dev(request.match_info["id"])
        if not dev.get("last_ip"):
            await pd.check_device(dev, force_locate=True)
        if not dev.get("last_ip"):
            raise Offline("Pi not found on the network")
        pd.cfg.write_known_hosts()
        where = launchers.open_native_ssh(dev, dev["last_ip"])
        return web.json_response({"opened": where})

    @routes.post("/api/devices/{id}/native-vnc")
    async def native_vnc(request):
        dev = pd.dev(request.match_info["id"])
        viewer = launchers.find_vncviewer(pd.cfg.settings.get("vnc_viewer_path", ""))
        if not viewer:
            return jerr(404, "no_viewer", "TigerVNC viewer not found - set its path in Settings")
        if dev.get("vnc_mode", "ssh") == "ssh":
            port = await pd.call(dev, lambda: pd.ssh.vnc_forward(dev))
            launchers.open_vncviewer(viewer, "127.0.0.1", port)
            return web.json_response({"opened": viewer, "target": f"127.0.0.1::{port} (tunnelled over SSH)"})
        launchers.open_vncviewer(viewer, dev["last_ip"], int(dev.get("vnc_port") or 5900))
        return web.json_response({"opened": viewer, "target": f"{dev['last_ip']}::{dev.get('vnc_port')}"})

    @routes.post("/api/devices/{id}/vnc-check")
    async def vnc_check(request):
        dev = pd.dev(request.match_info["id"])
        reader, writer = await pd.call(dev, lambda: open_vnc_stream(dev))
        try:
            banner = await asyncio.wait_for(reader.read(12), 5)
        except asyncio.TimeoutError:
            banner = b""
        finally:
            writer.close()
        if not banner.startswith(b"RFB "):
            raise PiError(f"Something answered on port {dev.get('vnc_port')} but it isn't a VNC server")
        return web.json_response({"ok": True, "protocol": banner.decode(errors="ignore").strip()})

    async def open_vnc_stream(dev: dict):
        port = int(dev.get("vnc_port") or 5900)
        if dev.get("vnc_mode", "ssh") == "ssh":
            conn = await pd.ssh.connect(dev)
            try:
                return await conn.open_connection("127.0.0.1", port)
            except asyncssh.ChannelOpenError as e:
                raise PiError(f"No VNC server listening on the Pi's port {port} ({e.reason}). "
                              "Enable VNC in raspi-config or start your TigerVNC server.") from e
        try:
            return await asyncio.wait_for(asyncio.open_connection(dev["last_ip"], port), 5)
        except (OSError, asyncio.TimeoutError) as e:
            raise PiError(f"Can't reach VNC at {dev['last_ip']}:{port}") from e

    # ------------------------------------------------------------------ settings
    @routes.put("/api/settings")
    async def put_settings(request):
        data = await body(request)
        s = pd.cfg.settings
        if "vnc_viewer_path" in data:
            s["vnc_viewer_path"] = str(data["vnc_viewer_path"]).strip().strip('"')
        for k in ("sync_ssh_config", "open_app_window"):
            if k in data:
                s[k] = bool(data[k])
        if "extra_networks" in data:
            raw = data["extra_networks"]
            items = raw.replace(",", " ").split() if isinstance(raw, str) else [str(x) for x in raw]
            good, bad = [], []
            for item in items:
                parsed = discovery.parse_extra_networks([item])
                (good if parsed else bad).append(str(parsed[0]["network"]) if parsed else item)
            if bad:
                raise ValueError(f"Not a usable subnet (use CIDR like 192.168.29.0/24, /22 or smaller): {', '.join(bad)}")
            s["extra_networks"] = good
        pd.cfg.save()
        if "sync_ssh_config" in data:
            launchers.sync_ssh_config(pd.cfg.devices if s["sync_ssh_config"] else {})
        return web.json_response({"settings": s,
                                  "vncviewer": launchers.find_vncviewer(s.get("vnc_viewer_path", ""))})

    @routes.post("/api/quit")
    async def quit_app(request):
        async def _bye():
            await asyncio.sleep(0.3)
            await pd.ssh.close_all()
            os._exit(0)
        asyncio.ensure_future(_bye())
        return web.json_response({"ok": True})

    # ------------------------------------------------------------------ pipelines
    def find_pl(dev: dict, pid: str) -> dict:
        for pl in dev.get("pipelines", []):
            if pl["id"] == pid:
                return pl
        raise NotFound(pid)

    @routes.get("/api/devices/{id}/pipelines")
    async def get_pipelines(request):
        dev = pd.dev(request.match_info["id"])
        return web.json_response({
            "pipelines": dev.get("pipelines", []),
            "templates": {k: {"label": v["label"], **{x: y for x, y in v.items() if x != "label"}}
                          for k, v in TEMPLATES.items()},
            "active": {pid: rid for pid, rid in pd.runner.active.items()},
            "runs": pd.runner.history(dev["id"], limit=40),
        })

    @routes.post("/api/devices/{id}/pipelines")
    async def create_pipeline(request):
        dev = pd.dev(request.match_info["id"])
        pl = normalize_pipeline(await body(request))
        dev.setdefault("pipelines", []).append(pl)
        pd.cfg.save()
        return web.json_response(pl)

    @routes.put("/api/devices/{id}/pipelines/{pid}")
    async def update_pipeline(request):
        dev = pd.dev(request.match_info["id"])
        cur = find_pl(dev, request.match_info["pid"])
        new = normalize_pipeline(await body(request), cur)
        cur.clear()
        cur.update(new)
        pd.cfg.save()
        return web.json_response(cur)

    @routes.delete("/api/devices/{id}/pipelines/{pid}")
    async def delete_pipeline(request):
        dev = pd.dev(request.match_info["id"])
        pl = find_pl(dev, request.match_info["pid"])
        dev["pipelines"].remove(pl)
        pd.cfg.save()
        return web.json_response({"ok": True})

    @routes.post("/api/devices/{id}/pipelines/{pid}/run")
    async def run_pipeline(request):
        dev = pd.dev(request.match_info["id"])
        pl = find_pl(dev, request.match_info["pid"])
        await pd.call(dev, lambda: pd.ssh.connect(dev))
        run = pd.runner.start(dev, pl)
        return web.json_response(pd.runner.summary(run))

    @routes.get("/api/runs/{rid}")
    async def get_run(request):
        run = pd.runner.get(request.match_info["rid"])
        if not run:
            return jerr(404, "not_found", "No such run")
        return web.json_response(run)

    @routes.post("/api/runs/{rid}/cancel")
    async def cancel_run(request):
        await pd.runner.cancel(request.match_info["rid"])
        return web.json_response({"ok": True})

    # ------------------------------------------------------------------ websockets
    @routes.get("/ws/events")
    async def ws_events(request):
        ws = web.WebSocketResponse(heartbeat=25)
        await ws.prepare(request)
        pd.hub.add(ws)
        try:
            async for _ in ws:
                pass
        finally:
            pd.hub.discard(ws)
        return ws

    async def ws_fail(ws, e: Exception):
        code = getattr(e, "code", "error")
        try:
            await ws.send_str(json.dumps({"type": "error", "code": code, "message": str(e)}))
            await ws.close()
        except Exception:
            pass

    @routes.get("/ws/term/{id}")
    async def ws_term(request):
        dev = pd.dev(request.match_info["id"])
        ws = web.WebSocketResponse(heartbeat=30, max_msg_size=4 * 1024 * 1024)
        await ws.prepare(request)
        cols = max(20, min(int(request.query.get("cols", 100)), 500))
        rows = max(5, min(int(request.query.get("rows", 30)), 300))
        try:
            conn = await pd.call(dev, lambda: pd.ssh.connect(dev))
            proc = await conn.create_process(term_type="xterm-256color", term_size=(cols, rows), encoding=None)
        except Exception as e:
            await ws_fail(ws, e)
            return ws
        await ws.send_str(json.dumps({"type": "ready", "ip": dev.get("last_ip"), "user": dev.get("user")}))

        async def pump():
            try:
                while True:
                    data = await proc.stdout.read(65536)
                    if not data:
                        break
                    await ws.send_bytes(data)
            except Exception:
                pass
            finally:
                try:
                    await ws.send_str(json.dumps({"type": "exit"}))
                    await ws.close()
                except Exception:
                    pass
        task = asyncio.ensure_future(pump())
        try:
            async for msg in ws:
                if msg.type == WSMsgType.BINARY:
                    proc.stdin.write(msg.data)
                elif msg.type == WSMsgType.TEXT:
                    m = json.loads(msg.data)
                    if m.get("type") == "resize":
                        proc.change_terminal_size(max(20, int(m["cols"])), max(5, int(m["rows"])))
                    elif m.get("type") == "input":
                        proc.stdin.write(m["data"].encode())
        except Exception:
            pass
        finally:
            proc.close()
            task.cancel()
        return ws

    @routes.get("/ws/vnc/{id}")
    async def ws_vnc(request):
        dev = pd.dev(request.match_info["id"])
        ws = web.WebSocketResponse(protocols=("binary",), heartbeat=30, max_msg_size=0)
        await ws.prepare(request)
        try:
            reader, writer = await pd.call(dev, lambda: open_vnc_stream(dev))
        except Exception as e:
            await ws.close(code=1011, message=str(e)[:120].encode())
            return ws

        async def pump():
            try:
                while True:
                    data = await reader.read(65536)
                    if not data:
                        break
                    await ws.send_bytes(data)
            except Exception:
                pass
            finally:
                await ws.close()
        task = asyncio.ensure_future(pump())
        try:
            async for msg in ws:
                if msg.type == WSMsgType.BINARY:
                    writer.write(msg.data)
        finally:
            writer.close()
            task.cancel()
        return ws

    @routes.get("/ws/logs/{id}")
    async def ws_logs(request):
        dev = pd.dev(request.match_info["id"])
        ws = web.WebSocketResponse(heartbeat=30)
        await ws.prepare(request)
        q = request.query
        try:
            cmd = pi_ops.log_command(q.get("unit"), q.get("container"), int(q.get("lines", 200)), follow=True)
            conn = await pd.call(dev, lambda: pd.ssh.connect(dev))
            # a pty means closing the channel hangs up journalctl / docker logs on the Pi
            proc = await conn.create_process(cmd, term_type="dumb", term_size=(250, 50),
                                             encoding="utf-8", errors="replace")
        except Exception as e:
            await ws_fail(ws, e)
            return ws

        async def pump():
            buf, last = [], time.monotonic()
            try:
                while True:
                    try:
                        line = await asyncio.wait_for(proc.stdout.readline(), 0.25)
                    except asyncio.TimeoutError:
                        line = None
                    if line == "":
                        break
                    if line is not None:
                        buf.append(line.rstrip("\r\n"))
                    if buf and (line is None or len(buf) >= 200 or time.monotonic() - last > 0.2):
                        await ws.send_str(json.dumps({"type": "lines", "lines": buf}))
                        buf, last = [], time.monotonic()
            except Exception:
                pass
            finally:
                try:
                    if buf:
                        await ws.send_str(json.dumps({"type": "lines", "lines": buf}))
                    await ws.send_str(json.dumps({"type": "end"}))
                    await ws.close()
                except Exception:
                    pass
        task = asyncio.ensure_future(pump())
        try:
            async for _ in ws:
                pass
        finally:
            proc.close()
            task.cancel()
        return ws

    # ------------------------------------------------------------------ lifecycle
    async def on_startup(app):
        pd.cfg.write_known_hosts()
        pd.sync_ssh_config()
        pd.tasks.append(asyncio.ensure_future(pd.monitor()))
        pd.runner.start_polling(lambda dev_id: pd.status.get(dev_id, {}).get("online", False))
        if not pd.cfg.devices:
            pd.tasks.append(asyncio.ensure_future(pd.run_scan()))

    async def on_shutdown(app):
        for ws in list(pd.hub):
            await ws.close()
        for t in pd.tasks:
            t.cancel()
        await pd.ssh.close_all()

    app = web.Application(middlewares=[guard], client_max_size=4 * 1024 * 1024)
    app.add_routes(routes)
    app.router.add_static("/static/", STATIC, follow_symlinks=False)
    app.on_startup.append(on_startup)
    app.on_shutdown.append(on_shutdown)
    app["piharbor"] = pd
    return app


def _already_running(port: int) -> bool:
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/ping", timeout=1.5) as r:
            return json.loads(r.read()).get("app") == "piharbor"
    except Exception:
        return False


def _port_busy(port: int) -> bool:
    with socket.socket() as s:
        s.settimeout(0.5)
        return s.connect_ex(("127.0.0.1", port)) == 0


def main(argv=None) -> None:
    ap = argparse.ArgumentParser(prog="piharbor", description="Find, SSH, VNC and manage your Raspberry Pi")
    ap.add_argument("--port", type=int, default=int(os.environ.get("PIHARBOR_PORT", 8765)))
    ap.add_argument("--no-browser", action="store_true", help="don't open a window")
    ap.add_argument("--browser-tab", action="store_true", help="open a normal browser tab instead of an app window")
    args = ap.parse_args(argv)

    if sys.stdout is None or sys.stderr is None:   # started with pythonw: no console, so log to a file
        from .config import HOME
        HOME.mkdir(parents=True, exist_ok=True)
        log = open(HOME / "piharbor.log", "a", buffering=1, encoding="utf-8")
        sys.stdout = sys.stderr = log

    cfg = Config()
    url = f"http://127.0.0.1:{args.port}/auth?t={cfg.token}"
    app_mode = cfg.settings.get("open_app_window", True) and not args.browser_tab
    if _already_running(args.port):
        print("PiHarbor is already running - opening a window.")
        launchers.open_app_window(url, app_mode)
        return
    if _port_busy(args.port):
        sys.exit(f"Port {args.port} is taken by something else. Try: piharbor --port 8766")

    app = build_app(args.port)
    if not args.no_browser:
        async def _open(_app):
            asyncio.get_running_loop().call_later(0.6, launchers.open_app_window, url, app_mode)
        app.on_startup.append(_open)
    print(f"PiHarbor {__version__} on http://127.0.0.1:{args.port}")
    print(f"Open: {url}")
    print("Ctrl+C to quit.")
    web.run_app(app, host="127.0.0.1", port=args.port, print=None, access_log=None)
