"""Persistent state for PiHarbor: devices, pipelines and app settings.

Everything lives in ~/.piharbor (override with PIHARBOR_HOME):
  config.json   devices, pipelines, settings
  known_hosts   trusted Pi host keys, keyed by alias (used by native ssh too)
  runs/         pipeline run history
"""
from __future__ import annotations

import json
import os
import secrets
import tempfile
import threading
import uuid
from pathlib import Path

HOME = Path(os.environ.get("PIHARBOR_HOME", Path.home() / ".piharbor"))
CONFIG_PATH = HOME / "config.json"
KNOWN_HOSTS_PATH = HOME / "known_hosts"
RUNS_DIR = HOME / "runs"

DEFAULT_SETTINGS = {
    "vnc_viewer_path": "",        # empty = auto-detect TigerVNC
    "sync_ssh_config": True,      # keep a `Host <alias>` block in ~/.ssh/config pointed at the current IP
    "open_app_window": True,      # open as a chromeless Edge/Chrome window
    "scan_ports": [22, 5900, 5901],
    "extra_networks": [],         # extra subnets to sweep, e.g. ["192.168.29.0/24"]
}

DEVICE_DEFAULTS = {
    "name": "Raspberry Pi",
    "user": "pi",
    "ssh_port": 22,
    "vnc_port": 5900,
    "vnc_mode": "ssh",            # "ssh" = tunnel VNC through SSH, "direct" = straight to the Pi
    "ssh_alias": "pi",
    "mac": "",
    "hostname": "",
    "last_ip": "",
    "last_seen": 0,
    "host_key": "",               # OpenSSH public key line, trusted on first use
    "fingerprint": "",
    "pinned_services": [],
    "pipelines": [],
}


def _atomic_write(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=str(path.parent), prefix=path.name, suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as f:
            f.write(text)
        os.replace(tmp, path)
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise


class Config:
    def __init__(self) -> None:
        self._lock = threading.RLock()
        self.data = {"token": "", "settings": dict(DEFAULT_SETTINGS), "devices": {}}
        self.load()

    # -- persistence -------------------------------------------------------
    def load(self) -> None:
        if CONFIG_PATH.exists():
            try:
                loaded = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
                self.data.update(loaded)
            except (OSError, ValueError):
                # keep a copy of the broken file rather than silently losing it
                CONFIG_PATH.rename(CONFIG_PATH.with_suffix(".broken.json"))
        self.data["settings"] = {**DEFAULT_SETTINGS, **self.data.get("settings", {})}
        for dev_id, dev in list(self.data["devices"].items()):
            self.data["devices"][dev_id] = {**DEVICE_DEFAULTS, **dev, "id": dev_id}
        if not self.data.get("token"):
            self.data["token"] = secrets.token_urlsafe(24)
            self.save()
        elif self.data["devices"]:
            self.write_known_hosts()

    def save(self) -> None:
        with self._lock:
            _atomic_write(CONFIG_PATH, json.dumps(self.data, indent=2))
            self.write_known_hosts()

    def write_known_hosts(self) -> None:
        lines = []
        for dev in self.data["devices"].values():
            if dev.get("host_key"):
                key = " ".join(dev["host_key"].split()[:2])
                lines.append(f"{host_alias(dev)} {key}")
        _atomic_write(KNOWN_HOSTS_PATH, "\n".join(lines) + ("\n" if lines else ""))

    # -- accessors ---------------------------------------------------------
    @property
    def token(self) -> str:
        return self.data["token"]

    @property
    def settings(self) -> dict:
        return self.data["settings"]

    @property
    def devices(self) -> dict:
        return self.data["devices"]

    def device(self, dev_id: str) -> dict:
        dev = self.devices.get(dev_id)
        if dev is None:
            raise KeyError(dev_id)
        return dev

    def add_device(self, fields: dict) -> dict:
        dev_id = uuid.uuid4().hex[:8]
        dev = {**DEVICE_DEFAULTS, **fields, "id": dev_id}
        # never collide on the ssh alias
        taken = {d.get("ssh_alias") for d in self.devices.values()}
        base, n = dev["ssh_alias"] or "pi", 2
        alias = base
        while alias in taken:
            alias, n = f"{base}{n}", n + 1
        dev["ssh_alias"] = alias
        self.devices[dev_id] = dev
        self.save()
        return dev

    def update_device(self, dev_id: str, fields: dict) -> dict:
        dev = self.device(dev_id)
        dev.update(fields)
        self.save()
        return dev

    def remove_device(self, dev_id: str) -> None:
        self.devices.pop(dev_id, None)
        self.save()


def host_alias(dev: dict) -> str:
    """Stable name used for host-key checks so a changing IP never trips known_hosts."""
    return f"piharbor-{dev['id']}"
