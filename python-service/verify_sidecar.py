"""
verify_sidecar.py

Release gate for the frozen sidecar. Stops a build that would pair new Electron code with an old sidecar:
the session-bounded history check depends on the sidecar honouring `sinceMs`, and one that ignores it
reports the same visit forever, which closes the student's browser on every pass.

    python python-service/verify_sidecar.py python-service/service

Three kinds of proof, none of them a file date:
  identity   BUILD_INFO.json matches the current sources, models and the exe beside it
  behaviour  the exe, run against a throwaway browser profile, keeps to the session bound
  health     both threat models load

Standard library only, so it runs without the build environment.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import socket
import sqlite3
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BUILD_INFO = "BUILD_INFO.json"
CHROMIUM_EPOCH_OFFSET_MS = 11644473600000
TOKEN = "sidecar-gate-check"

TEXT_SOURCES = [
    "python-service/service.py",
    "python-service/enforcement/__init__.py",
    "python-service/enforcement/chrome_history.py",
    "python-service/enforcement/usb_mount_scan.py",
    "python-service/requirements-sidecar.txt",
    "ml/url/features.py",
    "ml/behavioral/features.py",
]
MODELS = [
    "ml/url/model/runa_url_rf_deploy.joblib",
    "ml/behavioral/model/runa_behavioral_rf.joblib",
]


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def source_fingerprint(root: Path = ROOT) -> str:
    """One hash of everything frozen into the sidecar. Line endings are normalised: git stores LF, a Windows checkout has CRLF."""
    h = hashlib.sha256()
    for rel in TEXT_SOURCES:
        h.update(rel.encode())
        h.update((root / rel).read_bytes().replace(b"\r\n", b"\n"))
    for rel in MODELS:
        h.update(rel.encode())
        h.update(sha256_file(root / rel).encode())
    return h.hexdigest()


def git_revision(root: Path = ROOT) -> dict:
    def git(*args: str) -> str:
        return subprocess.run(["git", *args], cwd=root, capture_output=True, text=True, check=True).stdout.strip()

    try:
        rel = TEXT_SOURCES + ["python-service/build_sidecar.py", "python-service/verify_sidecar.py"]
        return {"commit": git("rev-parse", "HEAD"), "sourceClean": git("status", "--porcelain", "--", *rel) == ""}
    except (OSError, subprocess.CalledProcessError):
        return {"commit": None, "sourceClean": False}


def write_build_info(service_dir: Path, root: Path = ROOT) -> dict:
    info = {
        "builtAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "git": git_revision(root),
        "sourceFingerprint": source_fingerprint(root),
        "exeSha256": sha256_file(service_dir / "service.exe"),
    }
    (service_dir / BUILD_INFO).write_text(json.dumps(info, indent=2) + "\n", encoding="utf-8")
    return info


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def probe(cmd: list[str], fingerprint: str | None = None) -> dict[str, bool]:
    """Runs the sidecar against a fake profile holding one visit before the bound and one after it."""
    now = int(time.time() * 1000)
    port = str(free_port())
    with tempfile.TemporaryDirectory() as tmp:
        profile = Path(tmp, "Google", "Chrome", "User Data", "Default")
        profile.mkdir(parents=True)
        db = sqlite3.connect(profile / "History")
        db.executescript(
            "CREATE TABLE urls (id INTEGER PRIMARY KEY, url TEXT);"
            "CREATE TABLE visits (id INTEGER PRIMARY KEY, url INTEGER, visit_time INTEGER);"
        )
        visits = [("https://gate.example/old", now - 3_600_000), ("https://gate.example/new", now + 5_000)]
        for i, (url, at) in enumerate(visits, start=1):
            db.execute("INSERT INTO urls VALUES (?, ?)", (i, url))
            db.execute("INSERT INTO visits VALUES (?, ?, ?)", (i, i, (at + CHROMIUM_EPOCH_OFFSET_MS) * 1000))
        db.commit()
        db.close()

        env = {**os.environ, "FLASK_PORT": port, "RUNA_LOCAL_TOKEN": TOKEN, "LOCALAPPDATA": tmp, "APPDATA": tmp}
        env.pop("AI_LAMBDA_URL", None)
        env.pop("RUNA_API_KEY", None)
        proc = subprocess.Popen(cmd, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

        def call(path: str, body: dict | None = None) -> dict:
            req = urllib.request.Request(
                f"http://127.0.0.1:{port}{path}",
                data=None if body is None else json.dumps(body).encode(),
                headers={"content-type": "application/json", "X-Runa-Local": TOKEN},
            )
            with urllib.request.urlopen(req, timeout=5) as res:
                return json.load(res)

        checks: dict[str, bool] = {}
        try:
            health = None
            deadline = time.time() + 120
            while time.time() < deadline and proc.poll() is None:
                try:
                    health = call("/health")
                    break
                except (OSError, urllib.error.URLError):
                    time.sleep(0.25)
            checks["answers /health"] = bool(health)
            if fingerprint is not None:
                checks["/health names the build it is"] = bool(health) and (health.get("build") or {}).get("sourceFingerprint") == fingerprint
            if not health:
                return checks
            models = health.get("models") or {}
            checks["URL model loaded"] = (models.get("url") or {}).get("loaded") is True
            checks["behavioural model loaded"] = (models.get("behavioral") or {}).get("loaded") is True
            found = call("/enforcement/chrome-policy-check", {"blockedDomains": ["gate.example"], "sinceMs": now}).get("violations", [])
            checks["reports only the visit after sinceMs"] = [v.get("url") for v in found] == ["https://gate.example/new"]
            checks["returns visitedAtMs"] = bool(found) and found[0].get("visitedAtMs") == now + 5_000
            later = call("/enforcement/chrome-policy-check", {"blockedDomains": ["gate.example"], "sinceMs": now + 5_001}).get("violations", [])
            checks["reports nothing past the last hit"] = later == []
        finally:
            if os.name == "nt":
                subprocess.run(["taskkill", "/PID", str(proc.pid), "/T", "/F"], capture_output=True)
            else:
                proc.kill()
            proc.wait(timeout=10)
    return checks


def verify(service_dir: Path, root: Path = ROOT, cmd: list[str] | None = None) -> dict[str, bool]:
    exe = service_dir / "service.exe"
    checks: dict[str, bool] = {"sidecar is present": exe.is_file() or cmd is not None}
    if not checks["sidecar is present"]:
        return checks
    info_file = service_dir / BUILD_INFO
    try:
        info = json.loads(info_file.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {**checks, f"{BUILD_INFO} is present and readable (a sidecar without it predates this gate)": False}
    checks["built from the current sources and models"] = info.get("sourceFingerprint") == source_fingerprint(root)
    if cmd is None:
        checks["exe matches its build record"] = info.get("exeSha256") == sha256_file(exe)
    return {**checks, **probe(cmd or [str(exe.resolve())], None if cmd else info.get("sourceFingerprint"))}


def main() -> int:
    parser = argparse.ArgumentParser(description="Refuse a sidecar that does not match this source tree.")
    parser.add_argument("service_dir", nargs="?", default=str(ROOT / "python-service" / "service"))
    args = parser.parse_args()
    checks = verify(Path(args.service_dir))
    for name, ok in checks.items():
        print(("PASS  " if ok else "FAIL  ") + name)
    if not all(checks.values()):
        print("\nThis sidecar must not be packaged. Run `npm run build:sidecar`, then check again.")
        return 1
    print("\nsidecar verified")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
