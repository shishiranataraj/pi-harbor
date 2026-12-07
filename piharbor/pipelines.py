"""A tiny CI/CD runner: pull code on the Pi, run build steps, restart services,
health-check. Triggered by hand or by polling the git remote for new commits."""
from __future__ import annotations

import asyncio
import json
import secrets
import shlex
import time
import uuid
from typing import Callable

import asyncssh

from .config import RUNS_DIR
from .sshpool import SSHManager

MAX_LOG_LINES = 4000
KEEP_RUNS_PER_DEVICE = 40

TEMPLATES = {
    "git": {
        "label": "Deploy a git repo",
        "name": "Deploy site",
        "workdir": "~/Projects/turbobrain.me",
        "branch": "main",
        "steps": "# One command per line, run inside the working dir. Stops at the first failure.\n"
                 "# .venv/bin/pip install -q -r requirements.txt\n"
                 "# npm ci && npm run build\n",
        "restart": "",
        "health": {"type": "http", "target": "http://localhost", "retries": 5, "delay": 2},
        "trigger": {"mode": "manual", "interval_min": 5},
    },
    "compose": {
        "label": "Docker Compose stack",
        "name": "Update containers",
        "workdir": "~/Projects/stack",
        "branch": "",
        "steps": "docker compose pull\ndocker compose up -d --remove-orphans\ndocker image prune -f\n",
        "restart": "",
        "health": {"type": "", "target": "", "retries": 5, "delay": 3},
        "trigger": {"mode": "manual", "interval_min": 30},
    },
    "apt": {
        "label": "System update (apt)",
        "name": "System update",
        "workdir": "",
        "branch": "",
        "steps": "sudo -n apt-get update\n"
                 "sudo -n DEBIAN_FRONTEND=noninteractive apt-get -y -o Dpkg::Options::=--force-confold full-upgrade\n"
                 "sudo -n apt-get -y autoremove\n"
                 "[ -f /var/run/reboot-required ] && echo 'NOTE: reboot required' || echo 'No reboot needed'\n",
        "restart": "",
        "health": {"type": "", "target": "", "retries": 3, "delay": 2},
        "trigger": {"mode": "manual", "interval_min": 1440},
    },
}


def qpath(p: str) -> str:
    """Quote a path but keep a leading ~ expandable."""
    p = p.strip()
    if p == "~":
        return "~"
    if p.startswith("~/"):
        return "~/" + shlex.quote(p[2:])
    return shlex.quote(p)


def normalize_pipeline(data: dict, existing: dict | None = None) -> dict:
    pl = dict(existing or {})
    pl["id"] = pl.get("id") or uuid.uuid4().hex[:8]
    pl["name"] = (data.get("name") or pl.get("name") or "Pipeline").strip()[:80]
    pl["workdir"] = (data.get("workdir", pl.get("workdir", "")) or "").strip()
    pl["branch"] = (data.get("branch", pl.get("branch", "")) or "").strip()
    if pl["branch"] and not all(c.isalnum() or c in "._/-" for c in pl["branch"]):
        raise ValueError("Branch name has odd characters")
    pl["steps"] = data.get("steps", pl.get("steps", "")) or ""
    restart = data.get("restart", pl.get("restart", ""))
    if isinstance(restart, list):
        restart = " ".join(restart)
    pl["restart"] = " ".join(restart.replace(",", " ").split())
    h = {**{"type": "", "target": "", "retries": 5, "delay": 2}, **(data.get("health") or pl.get("health") or {})}
    h["retries"] = max(1, min(int(h.get("retries") or 5), 60))
    h["delay"] = max(0, min(float(h.get("delay") or 2), 60))
    pl["health"] = h
    t = {**{"mode": "manual", "interval_min": 5}, **(data.get("trigger") or pl.get("trigger") or {})}
    t["interval_min"] = max(1, min(int(t.get("interval_min") or 5), 1440))
    if t["mode"] not in ("manual", "poll"):
        t["mode"] = "manual"
    pl["trigger"] = t
    return pl


def build_steps(pl: dict) -> list[dict]:
    wd = pl.get("workdir", "").strip()
    cd = f"cd {qpath(wd)} && " if wd else ""
    steps = []
    if pl.get("branch") and wd:
        br = shlex.quote(pl["branch"])
        steps.append({"name": f"Pull {pl['branch']}", "kind": "source", "script": (
            f"{cd}export GIT_TERMINAL_PROMPT=0 && echo \"before: $(git log -1 --format='%h %s')\" && "
            f"git fetch --prune origin {br} && git checkout -q {br} && git merge --ff-only FETCH_HEAD && "
            f"echo \"now:    $(git log -1 --format='%h %s')\"")})
    for line in (pl.get("steps") or "").splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        steps.append({"name": line if len(line) <= 70 else line[:67] + "...", "kind": "step",
                      "script": f"set -o pipefail; {cd}{line}"})
    for svc in (pl.get("restart") or "").split():
        q = shlex.quote(svc if "." in svc else svc + ".service")
        steps.append({"name": f"Restart {svc}", "kind": "restart", "script": (
            f"sudo -n systemctl restart -- {q} && sleep 1 && echo \"{svc}: $(systemctl is-active -- {q})\" && "
            f"systemctl is-active --quiet -- {q}")})
    h = pl.get("health") or {}
    if h.get("type") in ("http", "cmd") and h.get("target"):
        n, d = int(h.get("retries", 5)), float(h.get("delay", 2))
        if h["type"] == "http":
            probe = (f"code=$(curl -s -o /dev/null -w '%{{http_code}}' --max-time 5 {shlex.quote(h['target'])}); "
                     f"echo \"attempt $i: HTTP $code\"; case $code in 2*|3*) exit 0;; esac")
            label = f"Health: {h['target']}"
        else:
            probe = f"if ( {cd}{h['target']} ); then echo \"attempt $i: ok\"; exit 0; else echo \"attempt $i: failed\"; fi"
            label = "Health check"
        steps.append({"name": label, "kind": "health",
                      "script": f"for i in $(seq 1 {n}); do {probe}; sleep {d}; done; exit 1"})
    return steps


class PipelineRunner:
    def __init__(self, cfg, ssh: SSHManager, emit: Callable[[dict], None]):
        self.cfg, self.ssh, self.emit = cfg, ssh, emit
        self.runs: dict[str, dict] = {}
        self.active: dict[str, str] = {}      # pipeline id -> run id
        self.pids: dict[str, int] = {}        # run id -> remote session id of the current step
        self.last_poll: dict[str, float] = {}
        self._poll_task: asyncio.Task | None = None

    # ------------------------------------------------------------------ storage
    def _path(self, dev_id: str, run_id: str):
        return RUNS_DIR / dev_id / f"{run_id}.json"

    def _save(self, run: dict) -> None:
        p = self._path(run["device_id"], run["id"])
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(json.dumps(run), encoding="utf-8")
        files = sorted(p.parent.glob("*.json"))
        for old in files[:-KEEP_RUNS_PER_DEVICE]:
            try:
                old.unlink()
            except OSError:
                pass

    @staticmethod
    def summary(run: dict) -> dict:
        return {**{k: v for k, v in run.items() if k != "steps"},
                "steps": [{k: v for k, v in s.items() if k not in ("log", "script")} for s in run["steps"]]}

    def get(self, run_id: str) -> dict | None:
        if run_id in self.runs:
            return self.runs[run_id]
        for p in RUNS_DIR.glob(f"*/{run_id}.json"):
            try:
                return json.loads(p.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                return None
        return None

    def history(self, dev_id: str, pipeline_id: str | None = None, limit: int = 30) -> list[dict]:
        out = {}
        d = RUNS_DIR / dev_id
        if d.exists():
            for p in sorted(d.glob("*.json"), reverse=True)[: limit * 3]:
                try:
                    run = json.loads(p.read_text(encoding="utf-8"))
                except (OSError, ValueError):
                    continue
                out[run["id"]] = run
        for run in self.runs.values():
            if run["device_id"] == dev_id:
                out[run["id"]] = run
        runs = [r for r in out.values() if not pipeline_id or r["pipeline_id"] == pipeline_id]
        runs.sort(key=lambda r: r["id"], reverse=True)
        return [self.summary(r) for r in runs[:limit]]

    # ------------------------------------------------------------------ running
    def start(self, dev: dict, pl: dict, trigger: str = "manual") -> dict:
        if pl["id"] in self.active:
            raise RuntimeError("This pipeline is already running")
        run_id = time.strftime("%Y%m%d-%H%M%S") + "-" + secrets.token_hex(2)
        run = {"id": run_id, "device_id": dev["id"], "pipeline_id": pl["id"], "pipeline_name": pl["name"],
               "trigger": trigger, "status": "running", "started": time.time(), "finished": None,
               "steps": [{**s, "status": "pending", "started": None, "finished": None, "exit": None, "n": 0, "log": []}
                         for s in build_steps(pl)]}
        if not run["steps"]:
            raise RuntimeError("Nothing to run - add steps, a service to restart or a health check")
        self.runs[run_id] = run
        self.active[pl["id"]] = run_id
        self.emit({"type": "run_update", "run": self.summary(run)})
        asyncio.ensure_future(self._execute(dev, pl, run))
        return run

    async def _execute(self, dev: dict, pl: dict, run: dict) -> None:
        try:
            for idx, step in enumerate(run["steps"]):
                if run["status"] == "cancelled":
                    step["status"] = "skipped"
                    continue
                step["status"], step["started"] = "running", time.time()
                self.emit({"type": "run_update", "run": self.summary(run)})
                try:
                    code = await self._run_step(dev, run, idx, step)
                except Exception as e:  # connection problems etc.
                    self._log(run, idx, [f"!! {e}"])
                    code = -1
                step["exit"], step["finished"] = code, time.time()
                if run["status"] == "cancelled":
                    step["status"] = "cancelled"
                elif code == 0:
                    step["status"] = "success"
                else:
                    step["status"] = "failed"
                    run["status"] = "failed"
                    for rest in run["steps"][idx + 1:]:
                        rest["status"] = "skipped"
                    break
                self.emit({"type": "run_update", "run": self.summary(run)})
            if run["status"] == "running":
                run["status"] = "success"
        finally:
            run["finished"] = time.time()
            self.active.pop(pl["id"], None)
            self.pids.pop(run["id"], None)
            self.emit({"type": "run_update", "run": self.summary(run)})
            self._save(run)
            # keep memory small: finished runs are on disk
            asyncio.get_running_loop().call_later(300, self.runs.pop, run["id"], None)

    def _log(self, run: dict, idx: int, lines: list[str]) -> None:
        step = run["steps"][idx]
        offset = step.get("n", 0)          # absolute line number, so clients can stitch snapshots + events
        step["n"] = offset + len(lines)
        log = step["log"]
        log.extend(lines)
        if len(log) > MAX_LOG_LINES:
            del log[: len(log) - MAX_LOG_LINES]
        self.emit({"type": "run_log", "run_id": run["id"], "step": idx, "offset": offset, "lines": lines})

    async def _run_step(self, dev: dict, run: dict, idx: int, step: dict) -> int:
        conn = await self.ssh.connect(dev)
        # $$ is the session leader sshd created; killing that session cancels the whole step
        cmd = f'echo "@@PIHARBOR_PID $$"; exec bash -lc {shlex.quote(step["script"])}'
        proc = await conn.create_process(cmd, stderr=asyncssh.STDOUT, encoding="utf-8", errors="replace")
        buf: list[str] = []
        last_flush = time.monotonic()
        async for line in proc.stdout:
            line = line.rstrip("\r\n")
            if line.startswith("@@PIHARBOR_PID "):
                try:
                    self.pids[run["id"]] = int(line.split()[1])
                except ValueError:
                    pass
                continue
            buf.append(line.split("\r")[-1])
            if time.monotonic() - last_flush > 0.15 or len(buf) > 200:
                self._log(run, idx, buf)
                buf, last_flush = [], time.monotonic()
        if buf:
            self._log(run, idx, buf)
        await proc.wait_closed()
        return proc.exit_status if proc.exit_status is not None else -1

    async def cancel(self, run_id: str) -> None:
        run = self.runs.get(run_id)
        if not run or run["status"] != "running":
            return
        run["status"] = "cancelled"
        pid = self.pids.get(run_id)
        if pid:
            dev = self.cfg.device(run["device_id"])
            try:
                await self.ssh.run(dev, f"pkill -TERM -s {pid}; sleep 1; pkill -KILL -s {pid}; true", timeout=10)
            except Exception:
                pass
        self.emit({"type": "run_update", "run": self.summary(run)})

    # ------------------------------------------------------------------ polling
    def start_polling(self, is_online: Callable[[str], bool]) -> None:
        async def loop():
            while True:
                await asyncio.sleep(30)
                for dev in list(self.cfg.devices.values()):
                    if not is_online(dev["id"]):
                        continue
                    for pl in dev.get("pipelines", []):
                        try:
                            await self._poll_one(dev, pl)
                        except Exception:
                            pass
        self._poll_task = asyncio.ensure_future(loop())

    async def _poll_one(self, dev: dict, pl: dict) -> None:
        t = pl.get("trigger") or {}
        if t.get("mode") != "poll" or not pl.get("branch") or not pl.get("workdir") or pl["id"] in self.active:
            return
        now = time.time()
        if now - self.last_poll.get(pl["id"], 0) < t.get("interval_min", 5) * 60:
            return
        self.last_poll[pl["id"]] = now
        br = shlex.quote(pl["branch"])
        script = (f"cd {qpath(pl['workdir'])} && GIT_TERMINAL_PROMPT=0 timeout 60 git fetch -q origin {br} && "
                  "if git merge-base --is-ancestor FETCH_HEAD HEAD; then echo UPTODATE; "
                  "else git log -1 --format='%h %s' FETCH_HEAD; fi")
        code, out, _ = await self.ssh.run(dev, script, timeout=90)
        out = out.strip()
        if code == 0 and out and out != "UPTODATE":
            self.start(dev, pl, trigger=f"new commit {out[:60]}")
