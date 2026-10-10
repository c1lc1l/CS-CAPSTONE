"""
Read recent browser history (Windows; Chrome, Edge, Brave, Firefox) and detect visits to blocked domains.

Browsers lock their history file while running, so each is copied to a temp path and read, best-effort.
"""

from __future__ import annotations

import logging
import os
import shutil
import sqlite3
import tempfile
from pathlib import Path
from urllib.parse import urlparse

log = logging.getLogger(__name__)


def _normalize_host(url: str) -> str:
    raw = (url or "").strip()
    if not raw:
        return ""
    if not raw.startswith(("http://", "https://")):
        raw = "https://" + raw
    try:
        host = (urlparse(raw).hostname or "").lower()
        if host.startswith("www."):
            host = host[4:]
        return host
    except Exception:
        return ""


def _host_matches_blocked(host: str, blocked_norm: list[str]) -> str | None:
    h = host.lower().replace("www.", "", 1) if host.startswith("www.") else host.lower()
    for b in blocked_norm:
        if h == b or h.endswith("." + b):
            return b
    return None


# Chromium browsers share one history schema (urls + visits); Firefox uses places.
_CHROMIUM = (
    ("chrome", ("Google", "Chrome", "User Data")),
    ("edge", ("Microsoft", "Edge", "User Data")),
    ("brave", ("BraveSoftware", "Brave-Browser", "User Data")),
)

_CHROMIUM_SQL = """
    SELECT u.url
    FROM urls u
    INNER JOIN visits v ON u.id = v.url
    ORDER BY v.visit_time DESC
    LIMIT ?
"""
_FIREFOX_SQL = """
    SELECT p.url
    FROM moz_places p
    INNER JOIN moz_historyvisits v ON p.id = v.place_id
    ORDER BY v.visit_date DESC
    LIMIT ?
"""


def _history_sources() -> list[tuple[str, Path, str]]:
    """Every browser history file on this PC: (browser, path, sql). Windows only."""
    if os.name != "nt":
        return []
    out: list[tuple[str, Path, str]] = []
    local = os.environ.get("LOCALAPPDATA", "").strip()
    if local:
        for name, parts in _CHROMIUM:
            root = Path(local).joinpath(*parts)
            if not root.is_dir():
                continue
            # "Default" plus any "Profile N" the person added.
            for prof in [root / "Default", *sorted(root.glob("Profile *"))]:
                hist = prof / "History"
                if hist.is_file():
                    out.append((name, hist, _CHROMIUM_SQL))
    roaming = os.environ.get("APPDATA", "").strip()
    if roaming:
        for places in sorted((Path(roaming) / "Mozilla" / "Firefox" / "Profiles").glob("*/places.sqlite")):
            out.append(("firefox", places, _FIREFOX_SQL))
    return out


def _chrome_history_path() -> Path | None:
    """Kept for callers that only care about Chrome."""
    for name, path, _sql in _history_sources():
        if name == "chrome":
            return path
    return None


def _scan_one(browser: str, hist: Path, sql: str, blocked_norm: list[str], max_visits: int, seen: set) -> tuple[list[dict], str | None]:
    """Violations in one history file. Returns (violations, error)."""
    tmp_path = None
    try:
        tmp = tempfile.NamedTemporaryFile(delete=False, suffix="_history")
        tmp_path = tmp.name
        tmp.close()
        # The browser locks its history while running, so read a copy.
        shutil.copyfile(hist, tmp_path)
    except OSError as e:
        log.warning("%s history copy failed (%s)", browser, e)
        return [], f"history_copy_failed: {e}"

    violations: list[dict] = []
    try:
        conn = sqlite3.connect(tmp_path)
        try:
            for (url_row,) in conn.execute(sql, (max_visits,)).fetchall():
                url = str(url_row or "")
                host = _normalize_host(url)
                if not host:
                    continue
                matched = _host_matches_blocked(host, blocked_norm)
                if matched:
                    key = (host, matched)
                    if key not in seen:
                        seen.add(key)
                        violations.append({"url": url[:2048], "host": host, "matchedBlocked": matched, "browser": browser})
        finally:
            conn.close()
    except sqlite3.Error as e:
        log.warning("%s history sqlite error (%s)", browser, e)
        return [], str(e)
    finally:
        if tmp_path:
            try:
                os.unlink(tmp_path)
            except OSError:
                pass
    return violations, None


def check_blocked_chrome_visits(
    blocked_domains: list[str],
    max_visits: int = 50,
) -> dict:
    """
    Recent visits to blocked domains across Chrome, Edge, Brave and Firefox.
    Returns { ok, violations: [{ url, host, matchedBlocked, browser }], browsers, error?, detail? }

    Private (incognito / InPrivate) windows keep no history, so they are not covered here; that
    needs the browser policy that disables them (see docs/DEPLOYMENT_CHECKLIST.md).
    """
    blocked_norm = [_normalize_host(d) or str(d).lower().strip() for d in blocked_domains if str(d).strip()]
    blocked_norm = [b for b in blocked_norm if b]

    if not blocked_norm:
        return {"ok": True, "violations": [], "detail": "no_blocked_domains"}

    sources = _history_sources()
    if not sources:
        return {"ok": True, "violations": [], "detail": "browser_history_unavailable", "browsers": []}

    violations: list[dict] = []
    seen: set[tuple[str, str]] = set()
    errors: list[str] = []
    scanned: list[str] = []
    for browser, hist, sql in sources:
        found, err = _scan_one(browser, hist, sql, blocked_norm, max_visits, seen)
        violations.extend(found)
        if err:
            errors.append(f"{browser}: {err}")
        elif browser not in scanned:
            scanned.append(browser)

    result: dict = {"ok": True, "violations": violations, "browsers": scanned}
    if errors and not scanned:
        # Nothing could be read at all; say so rather than reporting a clean result.
        result["ok"] = False
        result["error"] = "; ".join(errors)
    elif errors:
        result["detail"] = "; ".join(errors)
    return result
