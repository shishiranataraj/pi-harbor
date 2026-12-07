"""Find Raspberry Pis on the local network.

Signals, strongest first:
  * SSH host key matches a saved device        -> it IS that Pi, whatever its IP
  * MAC address has a Raspberry Pi OUI          -> it's a Pi
  * mDNS / reverse-DNS name looks like a Pi     -> probably a Pi
  * SSH banner says Debian/Raspbian, VNC open   -> weak hints
"""
from __future__ import annotations

import asyncio
import ipaddress
import platform
import re
import socket
import subprocess
import time
from typing import Callable

import asyncssh
import psutil

# Raspberry Pi Foundation / Raspberry Pi Trading / Raspberry Pi Ltd OUIs
PI_OUIS = {"b8:27:eb", "dc:a6:32", "e4:5f:01", "28:cd:c1", "d8:3a:dd", "2c:cf:67", "88:a2:9e"}

VIRTUAL_IFACE_HINTS = ("vethernet", "virtualbox", "vmware", "vmnet", "docker", "wsl", "hyper-v",
                       "loopback", "tailscale", "zerotier", "utun", "br-", "veth", "vboxnet")

MDNS_TYPES = ["_ssh._tcp.local.", "_sftp-ssh._tcp.local.", "_workstation._tcp.local.",
              "_rfb._tcp.local.", "_device-info._tcp.local."]

HOSTKEY_ALGS = ["ssh-ed25519", "ecdsa-sha2-nistp256", "rsa-sha2-512", "rsa-sha2-256", "ssh-rsa"]

_NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)


def normalize_mac(mac: str) -> str:
    parts = re.split(r"[:-]", mac.strip().lower())
    return ":".join(p.zfill(2) for p in parts) if len(parts) == 6 else ""


def is_pi_mac(mac: str) -> bool:
    return bool(mac) and mac[:8] in PI_OUIS


# --------------------------------------------------------------------------- networks
def primary_ip() -> str | None:
    """The IP the OS would use to reach the internet (no packets are sent)."""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("10.255.255.255", 1))
        return s.getsockname()[0]
    except OSError:
        return None
    finally:
        s.close()


def local_networks() -> list[dict]:
    """IPv4 networks we're attached to, primary first, virtual adapters skipped."""
    prim = primary_ip()
    stats = psutil.net_if_stats()
    nets, seen = [], set()
    for ifname, addrs in psutil.net_if_addrs().items():
        st = stats.get(ifname)
        if st is not None and not st.isup:
            continue
        for a in addrs:
            if a.family != socket.AF_INET or not a.netmask:
                continue
            if a.address.startswith(("127.", "169.254.")):
                continue
            try:
                iface = ipaddress.IPv4Interface(f"{a.address}/{a.netmask}")
            except ValueError:
                continue
            is_primary = a.address == prim
            if not is_primary and any(h in ifname.lower() for h in VIRTUAL_IFACE_HINTS):
                continue
            net = iface.network
            if net.prefixlen >= 31:
                continue
            if net.prefixlen < 22:  # don't sweep huge networks; take the /24 around us
                net = ipaddress.IPv4Interface(f"{a.address}/24").network
            if net in seen:
                continue
            seen.add(net)
            nets.append({"iface": ifname, "ip": a.address, "network": net, "primary": is_primary})
    nets.sort(key=lambda n: not n["primary"])
    return nets


# --------------------------------------------------------------------------- ARP
def read_arp_table() -> dict[str, str]:
    """ip -> mac from the OS neighbour cache."""
    sysname = platform.system()
    out = ""
    try:
        if sysname == "Windows":
            out = subprocess.run(["arp", "-a"], capture_output=True, text=True, timeout=5,
                                 creationflags=_NO_WINDOW).stdout
        elif sysname == "Linux":
            try:
                out = subprocess.run(["ip", "neigh"], capture_output=True, text=True, timeout=5).stdout
            except FileNotFoundError:
                out = ""
            try:
                with open("/proc/net/arp") as f:
                    out += "\n" + f.read()
            except OSError:
                pass
        else:
            out = subprocess.run(["arp", "-an"], capture_output=True, text=True, timeout=5).stdout
    except (OSError, subprocess.SubprocessError):
        return {}
    table = {}
    for line in out.splitlines():
        ip_m = re.search(r"\b(\d{1,3}(?:\.\d{1,3}){3})\b", line)
        mac_m = re.search(r"\b([0-9a-fA-F]{1,2}(?:[:-][0-9a-fA-F]{1,2}){5})\b", line)
        if not (ip_m and mac_m):
            continue
        mac = normalize_mac(mac_m.group(1))
        if not mac or mac in ("ff:ff:ff:ff:ff:ff", "00:00:00:00:00:00") or mac.startswith("01:00:5e"):
            continue
        table[ip_m.group(1)] = mac
    return table


# --------------------------------------------------------------------------- probes
async def probe_tcp(ip: str, port: int, timeout: float = 0.6, read_banner: bool = False):
    """Returns (state, banner). state: 'open' | 'closed' (host alive, port shut) | None (no answer)."""
    try:
        reader, writer = await asyncio.wait_for(asyncio.open_connection(ip, port), timeout)
    except ConnectionRefusedError:
        return "closed", ""
    except (OSError, asyncio.TimeoutError):
        return None, ""
    banner = ""
    if read_banner:
        try:
            raw = await asyncio.wait_for(reader.readline(), 1.2)
            banner = raw.decode(errors="ignore").strip()
        except (OSError, asyncio.TimeoutError):
            pass
    writer.close()
    try:
        await asyncio.wait_for(writer.wait_closed(), 0.5)
    except Exception:
        pass
    return "open", banner


async def fetch_host_key(ip: str, port: int = 22, timeout: float = 5.0):
    """Grab the server's SSH host key without authenticating. Returns (openssh_line, fingerprint)."""
    key = await asyncio.wait_for(
        asyncssh.get_server_host_key(ip, port, server_host_key_algs=HOSTKEY_ALGS, config=None),
        timeout,
    )
    if key is None:
        raise ConnectionError("server did not present a host key")
    return key.export_public_key("openssh").decode().strip(), key.get_fingerprint("sha256")


async def reverse_name(ip: str, timeout: float = 1.5) -> str:
    loop = asyncio.get_running_loop()
    try:
        name = await asyncio.wait_for(loop.run_in_executor(None, socket.gethostbyaddr, ip), timeout)
        return name[0]
    except Exception:
        return ""


async def resolve_name(name: str, timeout: float = 2.0) -> list[str]:
    loop = asyncio.get_running_loop()
    try:
        infos = await asyncio.wait_for(
            loop.run_in_executor(None, lambda: socket.getaddrinfo(name, None, socket.AF_INET)), timeout)
        return sorted({i[4][0] for i in infos})
    except Exception:
        return []


async def mdns_browse(duration: float = 3.0) -> dict[str, dict]:
    """ip -> {hostname, services} from mDNS. Best effort: returns {} if multicast is unavailable."""
    try:
        from zeroconf import IPVersion, ServiceStateChange
        from zeroconf.asyncio import AsyncServiceBrowser, AsyncServiceInfo, AsyncZeroconf
    except ImportError:
        return {}
    found: dict[str, dict] = {}
    try:
        azc = AsyncZeroconf(ip_version=IPVersion.V4Only)
    except Exception:
        return {}
    pending: list[asyncio.Task] = []

    async def resolve(stype: str, name: str):
        info = AsyncServiceInfo(stype, name)
        if await info.async_request(azc.zeroconf, 1500):
            host = (info.server or "").rstrip(".")
            for addr in info.parsed_addresses(IPVersion.V4Only):
                entry = found.setdefault(addr, {"hostname": host, "services": set()})
                entry["services"].add(stype.split(".")[0].lstrip("_"))
                if host and not entry["hostname"]:
                    entry["hostname"] = host

    def on_change(zeroconf, service_type, name, state_change):
        if state_change is ServiceStateChange.Added:
            pending.append(asyncio.ensure_future(resolve(service_type, name)))

    browser = None
    try:
        browser = AsyncServiceBrowser(azc.zeroconf, MDNS_TYPES, handlers=[on_change])
        await asyncio.sleep(duration)
        if pending:
            await asyncio.wait(pending, timeout=2.0)
    except Exception:
        pass
    finally:
        try:
            if browser:
                await browser.async_cancel()
            await azc.async_close()
        except Exception:
            pass
    return found


# --------------------------------------------------------------------------- scan
def _looks_like_pi(name: str) -> bool:
    n = name.lower()
    return "raspberry" in n or n.startswith(("rpi", "pi-", "pi.", "pi4", "pi5")) or n in ("pi", "pi.local")


def parse_extra_networks(extra) -> list[dict]:
    """User-listed subnets to sweep too, e.g. the Jio router's LAN when the PC sits behind a Deco in router mode."""
    out = []
    for item in extra or []:
        try:
            net = ipaddress.IPv4Network(str(item).strip(), strict=False)
        except ValueError:
            continue
        if net.prefixlen < 22:
            continue
        out.append({"iface": "extra", "ip": "", "network": net, "primary": False})
    return out


async def scan(devices: dict, ports: list[int] | None = None,
               progress: Callable[[dict], None] | None = None, extra_networks=None) -> list[dict]:
    """Full LAN sweep. Returns candidates sorted by how Pi-like they are."""
    t0 = time.monotonic()
    ports = ports or [22, 5900, 5901]
    ssh_ports = sorted({int(d.get("ssh_port") or 22) for d in devices.values()} | {22})
    vnc_ports = [p for p in ports if p not in ssh_ports]
    nets = local_networks()
    known = {n["network"] for n in nets}
    nets += [n for n in parse_extra_networks(extra_networks) if n["network"] not in known]
    report = progress or (lambda _ev: None)

    hosts: list[str] = []
    for n in nets:
        hosts += [str(h) for h in n["network"].hosts() if str(h) != n["ip"]]
    hosts = list(dict.fromkeys(hosts))
    report({"phase": "sweep", "done": 0, "total": len(hosts),
            "networks": [str(n["network"]) for n in nets]})

    # mDNS runs alongside the sweep
    mdns_task = asyncio.ensure_future(mdns_browse(3.0))
    name_tasks = {h: asyncio.ensure_future(resolve_name(f"{h}.local"))
                  for h in {"raspberrypi"} | {d["hostname"] for d in devices.values() if d.get("hostname")}}

    sem = asyncio.Semaphore(256)
    alive: dict[str, dict] = {}
    done = 0

    async def sweep_one(ip: str):
        nonlocal done
        async with sem:
            for p in ssh_ports:
                state, banner = await probe_tcp(ip, p, 0.7, read_banner=True)
                if state:
                    entry = alive.setdefault(ip, {"ssh_port": None, "banner": ""})
                    if state == "open" and entry["ssh_port"] is None:
                        entry["ssh_port"], entry["banner"] = p, banner
        done += 1
        if done % 64 == 0:
            report({"phase": "sweep", "done": done, "total": len(hosts)})

    await asyncio.gather(*(sweep_one(h) for h in hosts))
    report({"phase": "identify", "done": len(hosts), "total": len(hosts)})

    arp = read_arp_table()
    mdns = await mdns_task
    for host, task in name_tasks.items():
        for ip in await task:
            mdns.setdefault(ip, {"hostname": f"{host}.local", "services": set()})

    candidate_ips = set(ip for ip, a in alive.items() if a["ssh_port"])
    candidate_ips |= {ip for ip, mac in arp.items() if is_pi_mac(mac)}
    candidate_ips |= set(mdns)
    candidate_ips |= {d["last_ip"] for d in devices.values() if d.get("last_ip") and d["last_ip"] in alive}
    known_macs = {d["mac"]: d["id"] for d in devices.values() if d.get("mac")}
    known_keys = {d["fingerprint"]: d["id"] for d in devices.values() if d.get("fingerprint")}

    async def identify(ip: str) -> dict:
        a = alive.get(ip, {})
        ssh_port = a.get("ssh_port")
        if ssh_port is None and ip not in alive:
            st, banner = await probe_tcp(ip, 22, 0.8, read_banner=True)
            if st == "open":
                ssh_port, a = 22, {"banner": banner}
        vnc_open = []
        for p in vnc_ports:
            st, _ = await probe_tcp(ip, p, 0.6)
            if st == "open":
                vnc_open.append(p)
        rname = await reverse_name(ip)
        host_key, fp = "", ""
        if ssh_port:
            try:
                host_key, fp = await fetch_host_key(ip, ssh_port, 4.0)
            except Exception:
                pass
        mac = arp.get(ip, "")
        m = mdns.get(ip, {})
        hostname = (m.get("hostname") or rname or "").rstrip(".")
        banner = a.get("banner", "")
        score, reasons = 0, []
        matched = known_keys.get(fp) if fp else None
        if matched:
            score += 100
            reasons.append("SSH host key matches a saved Pi")
        elif mac and mac in known_macs:
            matched = known_macs[mac]
            score += 80
            reasons.append("MAC matches a saved Pi")
        if is_pi_mac(mac):
            score += 60
            reasons.append("Raspberry Pi network chip")
        if hostname and _looks_like_pi(hostname):
            score += 30
            reasons.append(f"name '{hostname}'")
        if ssh_port:
            score += 15
            reasons.append(f"SSH on :{ssh_port}")
            if re.search(r"raspbian|debian", banner, re.I):
                score += 10
                reasons.append("Debian/Raspberry Pi OS")
        if vnc_open:
            score += 5
            reasons.append("VNC " + ", ".join(f":{p}" for p in vnc_open))
        return {
            "ip": ip, "mac": mac, "is_pi_mac": is_pi_mac(mac), "hostname": hostname,
            "ssh_port": ssh_port, "ssh_banner": banner, "vnc_ports": vnc_open,
            "mdns_services": sorted(m.get("services", [])),
            "host_key": host_key, "fingerprint": fp,
            "matched_device": matched, "score": score, "reasons": reasons,
        }

    results = await asyncio.gather(*(identify(ip) for ip in candidate_ips))
    results = [r for r in results if r["ssh_port"] or r["is_pi_mac"] or r["matched_device"]
               or _looks_like_pi(r["hostname"])]
    results.sort(key=lambda r: (-r["score"], tuple(int(x) for x in r["ip"].split("."))))
    report({"phase": "done", "seconds": round(time.monotonic() - t0, 1), "found": len(results)})
    return results


async def verify_identity(dev: dict, ip: str) -> bool:
    """Is the SSH server at `ip` really this device? (host-key match)"""
    if not dev.get("fingerprint"):
        return False
    try:
        _, fp = await fetch_host_key(ip, int(dev.get("ssh_port") or 22), 4.0)
    except Exception:
        return False
    return fp == dev["fingerprint"]


async def locate(dev: dict, devices: dict, extra_networks=None) -> str | None:
    """Find a saved device's current IP, cheapest method first."""
    port = int(dev.get("ssh_port") or 22)
    tried: set[str] = set()

    async def check(ip: str) -> bool:
        if not ip or ip in tried:
            return False
        tried.add(ip)
        if dev.get("fingerprint"):
            return await verify_identity(dev, ip)
        st, _ = await probe_tcp(ip, port, 1.0)
        return st == "open"

    # 1. where it was last time
    if await check(dev.get("last_ip", "")):
        return dev["last_ip"]
    # 2. its mDNS name
    if dev.get("hostname"):
        name = dev["hostname"] if dev["hostname"].endswith(".local") else dev["hostname"] + ".local"
        for ip in await resolve_name(name):
            if await check(ip):
                return ip
    # 3. its MAC in the ARP cache
    if dev.get("mac"):
        for ip, mac in read_arp_table().items():
            if mac == dev["mac"] and await check(ip):
                return ip
    # 4. full sweep
    for cand in await scan(devices, extra_networks=extra_networks):
        if cand["matched_device"] == dev["id"]:
            return cand["ip"]
    return None
