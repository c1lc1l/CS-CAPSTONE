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

# Both return (url, visit time in Unix ms), newest first, for visits at or after a bound in the
# browser's own units (see _bound). Chromium counts microseconds since 1601-01-01; Firefox since 1970.
_CHROMIUM_EPOCH_OFFSET_MS = 11644473600000
_CHROMIUM_SQL = f"""
    SELECT u.url, v.visit_time / 1000 - {_CHROMIUM_EPOCH_OFFSET_MS}
    FROM urls u
    INNER JOIN visits v ON u.id = v.url
    WHERE v.visit_time >= ?
    ORDER BY v.visit_time DESC
    LIMIT ?
"""
_FIREFOX_SQL = """
    SELECT p.url, v.visit_date / 1000
    FROM moz_places p
    INNER JOIN moz_historyvisits v ON p.id = v.place_id
    WHERE v.visit_date >= ?
    ORDER BY v.visit_date DESC
    LIMIT ?
"""


def _bound(sql: str, since_ms: int) -> int:
    """`since_ms` (Unix ms) in the browser's own visit-time units; 0 stays 0, meaning no bound."""
    if since_ms <= 0:
        return 0
    return (since_ms + _CHROMIUM_EPOCH_OFFSET_MS) * 1000 if sql is _CHROMIUM_SQL else since_ms * 1000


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


def _scan_one(browser: str, hist: Path, sql: str, blocked_norm: list[str], max_visits: int, seen: set, since_ms: int = 0) -> tuple[list[dict], str | None]:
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
            for url_row, visited_ms in conn.execute(sql, (_bound(sql, since_ms), max_visits)).fetchall():
                url = str(url_row or "")
                host = _normalize_host(url)
                if not host:
                    continue
                matched = _host_matches_blocked(host, blocked_norm)
                if matched:
                    key = (host, matched)
                    if key not in seen:
                        seen.add(key)
                        violations.append({
                            "url": url[:2048],
                            "host": host,
                            "matchedBlocked": matched,
                            "browser": browser,
                            "visitedAtMs": int(visited_ms or 0),
                        })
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
    since_ms: int = 0,
) -> dict:
    """
    Recent visits to blocked domains across Chrome, Edge, Brave and Firefox, made at or after
    `since_ms` (Unix ms; 0 means any time). The caller passes the student's sign-in time, so a visit
    from before, possibly by someone else on the shared Windows profile, is never blamed on them.
    Returns { ok, violations: [{ url, host, matchedBlocked, browser, visitedAtMs }], browsers, error?, detail? }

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
        found, err = _scan_one(browser, hist, sql, blocked_norm, max_visits, seen, max(0, int(since_ms or 0)))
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
