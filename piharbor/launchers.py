"""Open things on the local machine: the app window, a native SSH terminal,
the TigerVNC viewer, and keep ~/.ssh/config pointing at the Pi's current IP."""
from __future__ import annotations

import glob
import os
import platform
import shlex
import shutil
import subprocess
import webbrowser
from pathlib import Path

from .config import KNOWN_HOSTS_PATH, _atomic_write, host_alias

SYSTEM = platform.system()
BEGIN = "# >>> PiHarbor managed block (edited automatically; changes inside are overwritten) >>>"
END = "# <<< PiHarbor managed block <<<"


def _popen(args: list[str], **kw) -> None:
    if SYSTEM == "Windows":
        kw.setdefault("creationflags", subprocess.CREATE_NEW_CONSOLE)
    else:
        kw.setdefault("start_new_session", True)
    subprocess.Popen(args, stdin=subprocess.DEVNULL, **kw)


# ----------------------------------------------------------------------------- app window
def _chromium_candidates() -> list[str]:
    if SYSTEM == "Windows":
        pf = [os.environ.get("PROGRAMFILES(X86)", r"C:\Program Files (x86)"),
              os.environ.get("PROGRAMFILES", r"C:\Program Files"),
              os.environ.get("LOCALAPPDATA", "")]
        rel = [r"Microsoft\Edge\Application\msedge.exe", r"Google\Chrome\Application\chrome.exe",
               r"BraveSoftware\Brave-Browser\Application\brave.exe"]
        return [str(Path(b) / r) for b in pf if b for r in rel]
    if SYSTEM == "Darwin":
        return ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
                "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
                "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser"]
    return [p for p in (shutil.which(n) for n in ("google-chrome", "chromium", "chromium-browser",
                                                    "microsoft-edge", "brave-browser")) if p]


def open_app_window(url: str, app_mode: bool = True) -> None:
    if app_mode:
        for exe in _chromium_candidates():
            if os.path.exists(exe):
                try:
                    subprocess.Popen([exe, f"--app={url}", "--window-size=1440,920"],
                                     stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                     stderr=subprocess.DEVNULL)
                    return
                except OSError:
                    continue
    webbrowser.open(url)


# ----------------------------------------------------------------------------- ssh
def _kh_path() -> str:
    p = KNOWN_HOSTS_PATH.as_posix()
    return f'"{p}"' if " " in p else p


def ssh_args(dev: dict, ip: str) -> list[str]:
    # single-token -oKey=value forms so Windows Terminal never mistakes them for its own flags
    return ["ssh", f"-oPort={dev.get('ssh_port') or 22}",
            f"-oHostKeyAlias={host_alias(dev)}",
            f"-oUserKnownHostsFile={_kh_path()}",
            "-oStrictHostKeyChecking=yes",
            f"{dev.get('user') or 'pi'}@{ip}"]


def ssh_command_string(dev: dict, ip: str, synced: bool = False) -> str:
    if dev.get("ssh_alias") and synced:
        return f"ssh {dev['ssh_alias']}"
    args = ssh_args(dev, ip)
    if SYSTEM == "Windows":
        return subprocess.list2cmdline(args)
    return shlex.join(args)


def open_native_ssh(dev: dict, ip: str) -> str:
    if not shutil.which("ssh"):
        raise RuntimeError("No `ssh` on PATH. On Windows: Settings > Apps > Optional features > OpenSSH Client.")
    args = ssh_args(dev, ip)
    title = dev.get("name") or "Pi"
    if SYSTEM == "Windows":
        wt = shutil.which("wt")
        if wt:
            subprocess.Popen([wt, "new-tab", "--title", title, *args], stdin=subprocess.DEVNULL)
            return "Windows Terminal"
        _popen(args)
        return "a console window"
    if SYSTEM == "Darwin":
        script = shlex.join(args).replace("\\", "\\\\").replace('"', '\\"')
        subprocess.Popen(["osascript", "-e", f'tell application "Terminal" to do script "{script}"',
                          "-e", 'tell application "Terminal" to activate'])
        return "Terminal"
    for term, pre in (("x-terminal-emulator", ["-e"]), ("gnome-terminal", ["--"]), ("konsole", ["-e"]),
                      ("kitty", []), ("alacritty", ["-e"]), ("xterm", ["-e"])):
        if shutil.which(term):
            _popen([term, *pre, *args])
            return term
    raise RuntimeError("Couldn't find a terminal emulator")


# ----------------------------------------------------------------------------- vnc
def find_vncviewer(configured: str = "") -> str | None:
    if configured and os.path.exists(configured):
        return configured
    for name in ("vncviewer", "vncviewer64", "xtigervncviewer", "tigervnc"):
        p = shutil.which(name)
        if p:
            return p
    pats = []
    if SYSTEM == "Windows":
        for base in (os.environ.get("PROGRAMFILES", r"C:\Program Files"),
                     os.environ.get("PROGRAMFILES(X86)", r"C:\Program Files (x86)")):
            pats.append(str(Path(base) / "TigerVNC" / "vncviewer.exe"))
        home = Path.home()
        for folder in ("Downloads", "Desktop", "Documents"):
            pats.append(str(home / folder / "vncviewer*.exe"))
    elif SYSTEM == "Darwin":
        pats.append("/Applications/TigerVNC Viewer*.app/Contents/MacOS/TigerVNC Viewer")
    for pat in pats:
        hits = sorted(glob.glob(pat), reverse=True)
        if hits:
            return hits[0]
    return None


def open_vncviewer(viewer: str, host: str, port: int) -> None:
    _popen([viewer, f"{host}::{port}"])


# ----------------------------------------------------------------------------- ~/.ssh/config
def sync_ssh_config(devices: dict) -> str | None:
    """Maintain `Host <alias>` entries so `ssh pi` (and VS Code Remote-SSH) always hit the right IP."""
    kh = "~/.piharbor/known_hosts" if KNOWN_HOSTS_PATH == Path.home() / ".piharbor" / "known_hosts" else _kh_path()
    blocks = []
    for dev in devices.values():
        if not (dev.get("ssh_alias") and dev.get("last_ip")):
            continue
        blocks.append("\n".join([
            f"Host {dev['ssh_alias']}",
            f"    HostName {dev['last_ip']}",
            f"    User {dev.get('user') or 'pi'}",
            f"    Port {dev.get('ssh_port') or 22}",
            f"    HostKeyAlias {host_alias(dev)}",
            f"    UserKnownHostsFile {kh} ~/.ssh/known_hosts",
        ]))
    path = Path.home() / ".ssh" / "config"
    old = path.read_text(encoding="utf-8") if path.exists() else ""
    if BEGIN in old and END in old:
        head, rest = old.split(BEGIN, 1)
        tail = rest.split(END, 1)[1]
        base = (head.rstrip("\n") + "\n" + tail.lstrip("\n")).strip("\n")
    else:
        base = old.rstrip("\n")
    if not blocks:
        new = base + ("\n" if base else "")
    else:
        managed = BEGIN + "\n" + "\n\n".join(blocks) + "\n" + END + "\n"
        # appended at the end so global options at the top of the file keep applying globally
        new = (base + "\n\n" if base else "") + managed
    if new != old:
        if old and not (path.parent / "config.piharbor-backup").exists():
            (path.parent / "config.piharbor-backup").write_text(old, encoding="utf-8")
        path.parent.mkdir(mode=0o700, exist_ok=True)
        _atomic_write(path, new)
        if os.name == "posix":
            os.chmod(path, 0o600)
    return str(path)
