"""Things you do to a Pi over SSH: health, systemd services, docker, power."""
from __future__ import annotations

import json
import re
import shlex

from .sshpool import PiError, SSHManager

UNIT_RE = re.compile(r"^[A-Za-z0-9@._:\\-]+\.(service|socket|timer)$")
CONTAINER_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$")
SERVICE_ACTIONS = {"start", "stop", "restart", "reload", "enable", "disable"}
DOCKER_ACTIONS = {"start", "stop", "restart"}
SEP = "@@PIHARBOR@@"

SYSTEM_PREFIXES = ("systemd-", "dbus", "getty@", "serial-getty@", "user@", "user-runtime-dir@",
                   "modprobe@", "kmod-", "keyboard-setup", "console-setup", "e2scrub", "fake-hwclock",
                   "polkit", "rtkit", "udisks2", "plymouth", "alsa-", "apt-daily", "man-db", "dphys-swapfile",
                   "logrotate", "rc-local", "raspi-config", "rpi-", "sshswitch", "triggerhappy", "wpa_supplicant",
                   "networking", "ifupdown", "rng-tools", "hciuart", "bluetooth", "avahi-daemon", "cron",
                   "rsyslog", "ModemManager", "NetworkManager", "dhcpcd", "lightdm", "colord", "accounts-daemon",
                   "cups", "glamor-test", "rp1-test", "regenerate_ssh_host_keys", "nfs-", "rpc", "ssh.service",
                   "packagekit", "upower", "pipewire", "wireplumber", "emergency", "rescue", "initrd-",
                   "ldconfig", "sys-", "quotaon", "dpkg-db-backup", "procps", "apparmor", "auth-rpcgss")

OVERVIEW_SCRIPT = r"""
echo "hostname=$(hostname)"
echo "model=$(tr -d '\0' </proc/device-tree/model 2>/dev/null)"
. /etc/os-release 2>/dev/null; echo "os=$PRETTY_NAME"
echo "kernel=$(uname -r)"
echo "arch=$(uname -m)"
echo "uptime=$(cut -d' ' -f1 /proc/uptime)"
echo "load=$(cut -d' ' -f1-3 /proc/loadavg)"
echo "ncpu=$(nproc 2>/dev/null || echo 1)"
echo "cpu1=$(head -1 /proc/stat)"; sleep 0.4; echo "cpu2=$(head -1 /proc/stat)"
awk '/^MemTotal/{print "mem_total="$2*1024} /^MemAvailable/{print "mem_avail="$2*1024} /^SwapTotal/{print "swap_total="$2*1024} /^SwapFree/{print "swap_free="$2*1024}' /proc/meminfo
df -P -B1 / 2>/dev/null | awk 'NR==2{print "disk_total="$2; print "disk_avail="$4}'
t=$(cat /sys/class/thermal/thermal_zone0/temp 2>/dev/null); [ -n "$t" ] && echo "temp_milli=$t"
command -v vcgencmd >/dev/null 2>&1 && echo "throttled=$(vcgencmd get_throttled 2>/dev/null | cut -d= -f2)"
echo "ips=$(hostname -I 2>/dev/null)"
echo "failed=$(systemctl --failed --no-legend --plain 2>/dev/null | grep -c .)"
echo "docker=$(command -v docker >/dev/null 2>&1 && echo 1 || echo 0)"
echo "sudo=$(sudo -n systemctl --version >/dev/null 2>&1 && echo 1 || echo 0)"
"""

THROTTLE_BITS = {
    0: "Under-voltage now", 1: "CPU frequency capped now", 2: "Throttled now", 3: "Soft temp limit now",
    16: "Under-voltage has occurred", 17: "Frequency capping has occurred",
    18: "Throttling has occurred", 19: "Soft temp limit has occurred",
}


def _cpu_pct(a: str, b: str) -> float | None:
    try:
        x = [int(v) for v in a.split()[1:]]
        y = [int(v) for v in b.split()[1:]]
    except (ValueError, IndexError):
        return None
    idle = (y[3] + y[4]) - (x[3] + x[4])
    total = sum(y) - sum(x)
    return round(100.0 * (1 - idle / total), 1) if total > 0 else None


async def overview(ssh: SSHManager, dev: dict) -> dict:
    code, out, err = await ssh.run(dev, OVERVIEW_SCRIPT, timeout=20)
    kv = {}
    for line in out.splitlines():
        if "=" in line:
            k, v = line.split("=", 1)
            kv[k.strip()] = v.strip()

    def num(k, cast=float):
        try:
            return cast(kv[k])
        except (KeyError, ValueError):
            return None

    throttled_raw = kv.get("throttled", "")
    flags = []
    if throttled_raw:
        try:
            bits = int(throttled_raw, 16)
            flags = [msg for bit, msg in THROTTLE_BITS.items() if bits & (1 << bit)]
        except ValueError:
            pass
    temp = num("temp_milli", int)
    load = [float(x) for x in kv.get("load", "").split()] if kv.get("load") else []
    return {
        "hostname": kv.get("hostname", ""), "model": kv.get("model", ""), "os": kv.get("os", ""),
        "kernel": kv.get("kernel", ""), "arch": kv.get("arch", ""),
        "uptime_s": num("uptime"), "load": load, "ncpu": num("ncpu", int) or 1,
        "cpu_pct": _cpu_pct(kv.get("cpu1", ""), kv.get("cpu2", "")),
        "mem_total": num("mem_total", int), "mem_avail": num("mem_avail", int),
        "swap_total": num("swap_total", int), "swap_free": num("swap_free", int),
        "disk_total": num("disk_total", int), "disk_avail": num("disk_avail", int),
        "temp_c": round(temp / 1000, 1) if temp is not None else None,
        "throttled": throttled_raw, "throttle_flags": flags,
        "ips": kv.get("ips", "").split(), "failed_units": num("failed", int) or 0,
        "has_docker": kv.get("docker") == "1", "passwordless_sudo": kv.get("sudo") == "1",
    }


async def list_services(ssh: SSHManager, dev: dict) -> list[dict]:
    cmd = ("systemctl list-units --type=service --all --no-legend --no-pager --plain; "
           f"echo {SEP}; systemctl list-unit-files --type=service --no-legend --no-pager --plain")
    code, out, err = await ssh.run(dev, cmd, timeout=20)
    if SEP not in out:
        raise PiError(f"systemctl failed: {err.strip() or out.strip()}")
    units_txt, files_txt = out.split(SEP, 1)
    file_state = {}
    for line in files_txt.splitlines():
        parts = line.split()
        if len(parts) >= 2:
            file_state[parts[0]] = parts[1]
    pinned = set(dev.get("pinned_services") or [])
    seen, services = set(), []
    for line in units_txt.splitlines():
        parts = line.strip().lstrip("●* ").split(None, 4)
        if len(parts) < 4 or not parts[0].endswith(".service"):
            continue
        unit, load, active, sub = parts[:4]
        if load == "not-found":
            continue
        seen.add(unit)
        services.append({"unit": unit, "load": load, "active": active, "sub": sub,
                         "description": parts[4] if len(parts) > 4 else "",
                         "enabled": file_state.get(unit, "")})
    for unit, state in file_state.items():
        if unit in seen or "@." in unit or state not in ("enabled", "disabled"):
            continue
        services.append({"unit": unit, "load": "loaded", "active": "inactive", "sub": "dead",
                         "description": "", "enabled": state})
    for s in services:
        s["pinned"] = s["unit"] in pinned
        s["system"] = s["unit"].startswith(SYSTEM_PREFIXES)
    services.sort(key=lambda s: (not s["pinned"], s["active"] != "failed", s["system"], s["unit"]))
    return services


async def service_action(ssh: SSHManager, dev: dict, unit: str, action: str) -> dict:
    if action not in SERVICE_ACTIONS:
        raise PiError(f"Unknown action {action}")
    if not unit.endswith((".service", ".socket", ".timer")):
        unit += ".service"
    if not UNIT_RE.match(unit):
        raise PiError("Bad unit name")
    code, out, err = await ssh.run(dev, f"sudo -n systemctl {action} -- {shlex.quote(unit)}", timeout=60)
    if code != 0:
        msg = (err or out).strip()
        if "password is required" in msg or "a terminal is required" in msg:
            msg = "This needs sudo without a password for your Pi user (the default on Raspberry Pi OS)."
        raise PiError(msg or f"systemctl {action} failed ({code})")
    _, state, _ = await ssh.run(dev, f"systemctl is-active -- {shlex.quote(unit)}; "
                                     f"systemctl is-enabled -- {shlex.quote(unit)} 2>/dev/null", timeout=10)
    parts = state.split()
    return {"active": parts[0] if parts else "", "enabled": parts[1] if len(parts) > 1 else ""}


def log_command(unit: str | None = None, container: str | None = None, lines: int = 200,
                follow: bool = False) -> str:
    lines = max(10, min(int(lines), 5000))
    if unit:
        if not unit.endswith((".service", ".socket", ".timer")):
            unit += ".service"
        if not UNIT_RE.match(unit):
            raise PiError("Bad unit name")
        base = f"journalctl -u {shlex.quote(unit)} -n {lines} --no-pager -o short-iso" + (" -f" if follow else "")
        return f"sudo -n {base} 2>/dev/null || {base}"
    if container:
        if not CONTAINER_RE.match(container):
            raise PiError("Bad container name")
        base = f"logs --tail {lines} -t" + (" -f" if follow else "") + f" {shlex.quote(container)}"
        return f"(docker {base} || sudo -n docker {base}) 2>&1"
    raise PiError("unit or container required")


async def logs(ssh: SSHManager, dev: dict, unit=None, container=None, lines=200) -> str:
    _, out, err = await ssh.run(dev, log_command(unit, container, lines), timeout=30)
    return out or err


async def list_containers(ssh: SSHManager, dev: dict) -> dict:
    fmt = "'{{json .}}'"
    cmd = (f"command -v docker >/dev/null 2>&1 || {{ echo NODOCKER; exit 0; }}; "
           f"docker ps -a --format {fmt} 2>/dev/null || sudo -n docker ps -a --format {fmt}")
    code, out, err = await ssh.run(dev, cmd, timeout=20)
    if out.strip() == "NODOCKER":
        return {"available": False, "containers": []}
    containers = []
    for line in out.splitlines():
        line = line.strip()
        if not line.startswith("{"):
            continue
        try:
            c = json.loads(line)
        except ValueError:
            continue
        containers.append({"name": c.get("Names", ""), "image": c.get("Image", ""),
                           "state": c.get("State", ""), "status": c.get("Status", ""),
                           "ports": c.get("Ports", ""), "id": c.get("ID", "")})
    if code != 0 and not containers:
        return {"available": True, "containers": [], "error": (err or out).strip()}
    containers.sort(key=lambda c: (c["state"] != "running", c["name"]))
    return {"available": True, "containers": containers}


async def container_action(ssh: SSHManager, dev: dict, name: str, action: str) -> None:
    if action not in DOCKER_ACTIONS or not CONTAINER_RE.match(name):
        raise PiError("Bad container action")
    q = shlex.quote(name)
    code, out, err = await ssh.run(dev, f"docker {action} {q} 2>/dev/null || sudo -n docker {action} {q}", 90)
    if code != 0:
        raise PiError((err or out).strip() or f"docker {action} failed")


async def power(ssh: SSHManager, dev: dict, what: str) -> None:
    if what not in ("reboot", "poweroff"):
        raise PiError("Bad power action")
    try:
        code, out, err = await ssh.run(dev, f"sudo -n systemctl {what}", timeout=10)
    except Exception:
        code, err = 0, ""   # the connection usually drops mid-command; that's success
    ssh.disconnect(dev["id"])
    if code not in (0, -1):
        raise PiError(err.strip() or f"{what} failed")
