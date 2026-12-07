"""One shared SSH connection per device; terminals, commands, log tails and
VNC tunnels all ride on it as separate channels."""
from __future__ import annotations

import asyncio
import os
import shlex
import socket
from collections import defaultdict
from pathlib import Path

import asyncssh



class PiError(Exception):
    code = "error"
    status = 400


class AuthRequired(PiError):
    code = "auth_required"
    status = 401


class HostKeyMismatch(PiError):
    code = "hostkey_mismatch"
    status = 409


class Offline(PiError):
    code = "offline"
    status = 503


class SSHManager:
    def __init__(self, cfg):
        self.cfg = cfg
        self.conns: dict[str, asyncssh.SSHClientConnection] = {}
        self.passwords: dict[str, str] = {}   # memory only, never written to disk
        self.locks: dict[str, asyncio.Lock] = defaultdict(asyncio.Lock)
        self.forwards: dict[str, tuple] = {}   # dev_id -> (listener, local_port, remote_port)
        self.on_change = lambda dev_id: None    # set by the server to push status to the UI

    def is_connected(self, dev_id: str) -> bool:
        c = self.conns.get(dev_id)
        return c is not None and not c.is_closed()

    async def _open(self, dev: dict, password: str | None = None) -> asyncssh.SSHClientConnection:
        ip = dev.get("last_ip")
        if not ip:
            raise Offline("Pi's address is unknown - run a scan")
        if not dev.get("host_key"):
            raise HostKeyMismatch("No trusted host key for this Pi yet - re-trust it from Settings")
        # trust exactly the key confirmed when the Pi was added, whatever IP it's on now
        trusted = ([asyncssh.import_public_key(dev["host_key"])], [], [])
        opts = dict(
            host=ip, port=int(dev.get("ssh_port") or 22), username=dev.get("user") or "pi",
            known_hosts=trusted, keepalive_interval=20, keepalive_count_max=3,
            connect_timeout=8, login_timeout=15,
        )
        if password:
            opts["password"] = password
        else:
            opts["password"] = None
            opts["kbdint_auth"] = False
        try:
            return await asyncssh.connect(**opts)
        except asyncssh.HostKeyNotVerifiable as e:
            raise HostKeyMismatch(
                f"The SSH host key at {ip} doesn't match the one you trusted. "
                "If you re-flashed the Pi, re-trust it in Settings; otherwise something else has this IP.") from e
        except asyncssh.PermissionDenied as e:
            raise AuthRequired("Key login failed - enter the Pi password (or set up key login)") from e
        except (OSError, asyncio.TimeoutError, asyncssh.ConnectionLost) as e:
            raise Offline(f"Can't reach {ip}:{opts['port']} ({e.__class__.__name__})") from e
        except asyncssh.Error as e:
            raise PiError(f"SSH error: {e.reason if hasattr(e, 'reason') else e}") from e

    async def connect(self, dev: dict, password: str | None = None) -> asyncssh.SSHClientConnection:
        dev_id = dev["id"]
        async with self.locks[dev_id]:
            c = self.conns.get(dev_id)
            if c is not None and not c.is_closed():
                if c.get_extra_info("peername", ("",))[0] == dev.get("last_ip"):
                    return c
                c.close()
            pw = password if password is not None else self.passwords.get(dev_id)
            conn = await self._open(dev, pw)
            if password:
                self.passwords[dev_id] = password
            self.conns[dev_id] = conn
            self.on_change(dev_id)

            async def _watch():
                try:
                    await conn.wait_closed()
                finally:
                    if self.conns.get(dev_id) is conn:
                        self.conns.pop(dev_id, None)
                        self.forwards.pop(dev_id, None)
                        self.on_change(dev_id)
            asyncio.ensure_future(_watch())
            return conn

    def disconnect(self, dev_id: str) -> None:
        c = self.conns.pop(dev_id, None)
        self.forwards.pop(dev_id, None)
        if c is not None:
            c.close()

    async def run(self, dev: dict, cmd: str, timeout: float = 30) -> tuple[int, str, str]:
        conn = await self.connect(dev)
        try:
            r = await asyncio.wait_for(conn.run(cmd, check=False), timeout)
        except asyncio.TimeoutError as e:
            raise PiError(f"Command timed out after {timeout}s") from e
        except (asyncssh.ChannelOpenError, asyncssh.ConnectionLost) as e:
            self.disconnect(dev["id"])
            raise Offline(f"Lost connection to the Pi ({e})") from e
        return (r.exit_status if r.exit_status is not None else -1), r.stdout or "", r.stderr or ""

    async def install_key(self, dev: dict, password: str) -> str:
        """ssh-copy-id, without needing ssh-copy-id (it doesn't exist on Windows)."""
        ssh_dir = Path.home() / ".ssh"
        key_path = ssh_dir / "id_ed25519"
        pub_path = ssh_dir / "id_ed25519.pub"
        created = False
        if not pub_path.exists():
            if key_path.exists():
                key = asyncssh.read_private_key(str(key_path))
            else:
                ssh_dir.mkdir(mode=0o700, exist_ok=True)
                key = asyncssh.generate_private_key("ssh-ed25519", comment=f"piharbor@{socket.gethostname()}")
                key.write_private_key(str(key_path))
                if os.name == "posix":
                    os.chmod(key_path, 0o600)
                created = True
            key.write_public_key(str(pub_path))
        pub = pub_path.read_text().strip()
        conn = await self._open(dev, password)
        try:
            q = shlex.quote(pub)
            script = ("umask 077; mkdir -p ~/.ssh && touch ~/.ssh/authorized_keys && "
                      f"(grep -qxF {q} ~/.ssh/authorized_keys || echo {q} >> ~/.ssh/authorized_keys)")
            r = await conn.run(script, check=False)
            if r.exit_status != 0:
                raise PiError(f"Couldn't write authorized_keys: {r.stderr}")
        finally:
            conn.close()
        # prove key login works now, then forget the password
        self.passwords.pop(dev["id"], None)
        self.disconnect(dev["id"])
        await self.connect(dev)
        return ("Created ~/.ssh/id_ed25519 and installed it" if created else "Installed your existing key") + \
            " - logins are now passwordless."

    async def vnc_forward(self, dev: dict) -> int:
        """Local port forwarded through SSH to the Pi's VNC server (for the native viewer)."""
        conn = await self.connect(dev)
        remote = int(dev.get("vnc_port") or 5900)
        cur = self.forwards.get(dev["id"])
        if cur and cur[2] == remote:
            return cur[1]
        listener = await conn.forward_local_port("127.0.0.1", 0, "127.0.0.1", remote)
        port = listener.get_port()
        self.forwards[dev["id"]] = (listener, port, remote)
        return port

    async def close_all(self) -> None:
        for dev_id in list(self.conns):
            self.disconnect(dev_id)
