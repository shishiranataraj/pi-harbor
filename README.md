# PiHarbor

A small desktop app for a Raspberry Pi home server. It finds the Pi on your network, gives you SSH and VNC in one click, and lets you watch and maintain its services and deploys without a cable or a hunt for its IP address.

PiHarbor runs on **Windows, macOS and Linux**. All three need Python 3.10 or newer.

## Start it on Windows

1. Install Python from python.org. Tick **Add python.exe to PATH** when you install it.
2. Unzip or clone this folder somewhere, for example `E:\piharbor`, and double-click **`run.bat`**.
   The first run installs the dependencies into `.venv`, which takes about a minute. After that the PiHarbor window opens.
3. Windows Firewall may ask about *pythonw*. Allow it on **Private** networks so mDNS discovery works. The network sweep works either way.

After the first run, `run.bat` starts PiHarbor straight away. You can pin `run.bat` to Start or put a shortcut to it in `shell:startup`.

## Start it on macOS or Linux

```bash
git clone https://github.com/shishiranataraj/pi-harbor.git
cd pi-harbor
./run.sh
```

The first run creates `.venv` and installs the dependencies. After that, PiHarbor starts in the background and opens its window. Its log goes to `~/.piharbor/piharbor.log`.

- **macOS:** the `python3` that comes with Xcode may be too old. If `run.sh` says so, run `brew install python` or install Python from python.org. macOS may ask whether Python can find devices on your local network. Allow it, or the scan finds nothing.
- **Linux:** on Debian, Ubuntu or Raspberry Pi OS you may need `sudo apt install python3-venv`.

## Options

Use these with `run.bat` on Windows or `./run.sh` on macOS and Linux:

| Option | What it does |
|---|---|
| `--console` | Runs PiHarbor in the terminal window so you can see its log |
| `--port 8766` | Uses another port (the default is 8765) |
| `--browser-tab` | Opens PiHarbor in a normal browser tab instead of an app window |

The app window opens in Chrome, Edge, Brave, Chromium or Vivaldi if you have one of them. Otherwise PiHarbor opens in your default browser.

To stop PiHarbor, open the sliders icon (app settings) and choose **Quit PiHarbor**.

## What it does

**Discover.** PiHarbor sweeps your subnet for SSH servers. It reads the ARP table to pick out Raspberry Pi network chips by their MAC prefix, and it listens for mDNS names. When you add a Pi, PiHarbor pins its **SSH host key**. From then on it recognises the Pi by that key rather than by its IP address, so when the router hands the Pi a new address, PiHarbor follows it.
PiHarbor also keeps a `Host pi` block in `~/.ssh/config` pointed at the Pi's current IP. That way `ssh pi`, `scp file pi:` and VS Code Remote-SSH all work from anywhere.

**SSH.** The **Terminal** tab gives you a built-in terminal, or you can open the Pi in your own terminal app (Windows Terminal, macOS Terminal or iTerm, or your Linux terminal; set `$TERMINAL` to choose one), which opens with the right IP address and the right host key. On your first login, enter the Pi's password once and PiHarbor installs your SSH key on it. It works like `ssh-copy-id`, so you don't need that installed. After that you never type a password again, and PiHarbor never writes passwords to disk.

**Display.** You can open your **TigerVNC viewer** or use the **in-app viewer** (noVNC). By default, both connect through an SSH tunnel, so you don't need to open a VNC port on the Pi. To get the TigerVNC viewer: on Windows use the installer from tigervnc.org, on macOS run `brew install --cask tigervnc-viewer`, and on Linux run `sudo apt install tigervnc-viewer`.

**Services.** This tab shows the Pi's systemd services. You can start, stop and restart each one, and turn its start at boot on or off. You can also watch its live logs (`journalctl -f`). If Docker is installed, the tab lists your containers too. Star the services you care about and they appear on the **Overview** tab, alongside:

- CPU, temperature, memory and disk
- under-voltage and throttling flags
- reboot and shut-down buttons

**Pipelines (basic CI/CD).** A pipeline runs these steps in order:

1. `git pull` on the Pi
2. your build steps
3. restart services
4. a health check

PiHarbor streams the logs of each step and keeps a history of runs. You can cancel a run while it's going. A pipeline can also **deploy automatically** when new commits land on its branch. PiHarbor checks for them while it's open. There are templates for a git repo, a Docker Compose stack and an `apt` system update.

## What the Pi needs

- **SSH turned on.** In Raspberry Pi Imager, this is under OS customisation → Services. On a running Pi, use `sudo raspi-config` → Interface Options.
- **sudo without a password** for the service buttons and for reboot. This is the default for the first user on Raspberry Pi OS.
- **For auto-deploy,** the Pi must be able to run `git fetch` without anyone typing anything. Use a deploy key or a public repo.
- **For VNC,** a VNC server. Either:
  - `raspi-config` → Interface Options → VNC (this is wayvnc on Bookworm), or
  - `sudo apt install tigervnc-standalone-server` followed by `vncserver :1 -localhost yes`, then set the VNC port to 5901.

## Troubleshooting

- **The scan doesn't find the Pi.** Check that the Pi and the PC are on the same network. If the Pi is plugged into the Jio box while the PC is on the Deco's Wi-Fi, and the Deco is in router mode, they're on different subnets. Add the Jio subnet (usually `192.168.29.0/24`) under app settings → *Also scan these subnets*.
- **You want an IP address that never changes.** PiHarbor copes when the IP changes, but a DHCP reservation in the Deco app (Address Reservation) gives the Pi a fixed address.
- **"Host key doesn't match".** If you re-flashed the Pi, use Settings → Re-trust host key. Otherwise another device has taken the Pi's old IP, and you can click **Find** to locate the Pi again.
- **Something isn't working.** Run `run.bat --console` (or `./run.sh --console`) and read the log, or check `~/.piharbor/piharbor.log`.

## Where things live

| Location | What's there |
|---|---|
| `%USERPROFILE%\.piharbor\config.json` | Your saved Pis, pipelines and settings |
| `%USERPROFILE%\.piharbor\known_hosts` | Pinned host keys, which `ssh` also uses |
| `%USERPROFILE%\.piharbor\runs\` | Pipeline run history (the last 40 runs per Pi) |
| `%USERPROFILE%\.ssh\config` | One block managed by PiHarbor. PiHarbor backs the file up to `config.piharbor-backup` before its first edit, and you can turn syncing off in settings. |

## Security notes

PiHarbor runs a small local web server on `127.0.0.1` only. Every API call must carry a per-install token cookie, and PiHarbor checks the `Host` and `Origin` headers. As a result, other websites open in your browser can't drive your Pi through it. SSH is done with asyncssh, and PiHarbor refuses to connect if the Pi's host key changes. VNC traffic goes through the SSH tunnel unless you choose *Direct*.

## Layout

```
piharbor/
  server.py      aiohttp app: REST API and websockets (terminal, VNC, logs, events)
  discovery.py   network sweep, ARP, mDNS, host-key identity, locate()
  sshpool.py     one SSH connection per Pi, password→key setup, VNC port forwarding
  pi_ops.py      overview stats, systemd, journalctl, docker, power
  pipelines.py   the CI/CD runner and the poller for new commits
  launchers.py   native terminal, TigerVNC, the app window, ~/.ssh/config sync
  static/        the UI (vanilla JS), with xterm.js and noVNC bundled in vendor/
```
