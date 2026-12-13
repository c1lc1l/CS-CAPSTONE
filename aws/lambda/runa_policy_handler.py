import base64
import hashlib
import hmac
import http.client
import json
import os
import time
import re
import secrets
from datetime import datetime, timedelta, timezone
from urllib import error, parse, request

SUPABASE_URL = os.environ.get("SUPABASE_URL", "").strip().rstrip("/")
SUPABASE_SERVICE_ROLE_KEY = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "").strip()
TABLE = "blocked_domains"
EXAM_TABLE = "exam_mode"
STATION_TABLE = "stations"
STATION_COMLABS = ("08", "09", "10", "11", "12")
CLASS_TABLE = "classes"
ROSTER_TABLE = "class_roster"
FAILURE_TABLE = "auth_failures"
# 6 characters, no I, L, O, 0 or 1. Must match CLASS_CODE_RE in runa_audit_handler.py.
CLASS_CODE_RE = re.compile(r"^[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{6}$")
# Failed sign-ins allowed per window. All the labs share one public address, so the address alone is a
# poor key: a class's typing mistakes would lock out the other lab and the administrator. Code guesses
# are counted per lab with a higher ceiling for the whole address, a wrong name on a real code is counted
# against that code, and the administrator's attempts are counted apart from everyone else's.
FAIL_WINDOW_MIN = 10
FAIL_LIMIT_LAB = 40
FAIL_LIMIT_IP = 150
FAIL_LIMIT_ID = 8
FAIL_LIMIT_CODE = 60
FAIL_LIMIT_ADMIN = 5
FAIL_LIMIT_ADMIN_ALL = 30
ADOPTION_TABLE = "policy_adoption"
# Must match BehaviorId in src/app/constants/policyMapping.ts (checked by test_auth.py).
BEHAVIOR_IDS = (
    "usb_insertion",
    "unattended_session",
    "risky_url",
    "credential_sharing",
    "off_hours_access",
    "exam_clipboard",
)
# Google sign-in. Only accounts on this domain may sign in at all.
GOOGLE_CLIENT_ID = os.environ.get("GOOGLE_CLIENT_ID", "").strip()
GOOGLE_CLIENT_SECRET = os.environ.get("GOOGLE_CLIENT_SECRET", "").strip()
# Shared passphrase for administrator sign-in while Google sign-in is unavailable.
ADMIN_PASSPHRASE = os.environ.get("RUNA_ADMIN_PASSPHRASE", "").strip()
ALLOWED_DOMAIN = (os.environ.get("RUNA_ALLOWED_DOMAIN", "pcu.edu.ph") or "pcu.edu.ph").strip().lower()
BOOTSTRAP_ADMINS = {e.strip().lower() for e in os.environ.get("RUNA_BOOTSTRAP_ADMINS", "").split(",") if e.strip()}
GOOGLE_ISSUERS = ("accounts.google.com", "https://accounts.google.com")
TOKENINFO_URL = "https://oauth2.googleapis.com/tokeninfo"
STAFF_TOKEN_HOURS = 10
STUDENT_TOKEN_HOURS = 8
GUEST_TOKEN_HOURS = 4
# Test accounts for live testing: no session cap and no class-schedule gate. Clear the variable to end it.
UNLIMITED_EMAILS = {e.strip().lower() for e in os.environ.get("RUNA_UNLIMITED_EMAILS", "").split(",") if e.strip()}
UNLIMITED_TOKEN_HOURS = 30 * 24  # shortcut: 30 days stands in for "unlimited"; tokens have no revocation list
ACCOUNT_TABLE = "accounts"
CONSENT_TABLE = "consents"
CODE_TABLE = "access_codes"
EXCEPTION_TABLE = "class_exceptions"

# Class schedules are entered in local lab time; the Lambda runs in UTC.
TZ_OFFSET_MIN = int(os.environ.get("RUNA_TZ_OFFSET_MIN", "480") or "480")
EARLY_OPEN_MIN = 15

ALL = ("admin", "professor", "student", "system")
STAFF = ("admin", "professor")

OP_ROLES = {
    "list_blocked_domains": ALL,
    "upsert_blocked_domain": ("admin",),
    "delete_blocked_domain": ("admin",),
    "get_exam_mode": ALL,
    "set_exam_mode": STAFF,
    "station_register": ALL,
    "station_get": ALL,
    "station_list": ("admin",),
    "station_set": ("admin",),
    "station_clear": ("admin",),
    "station_delete": ("admin",),
    "policy_adoption_list": ALL,
    "policy_adoption_set": ("admin",),
    "schema_status": ("admin",),
    "station_settings_set": ("admin",),
    # Sign-in itself: the caller has no session yet, so only the machine role may call these.
    "auth_google": ("system",),
    "auth_code": ("system",),
    "auth_class_code": ("system",),
    "auth_admin": ("system",),
    "auth_config": ("system",),
    "account_list": ("admin",),
    "account_set": ("admin",),
    "access_code_issue": STAFF,
    "access_code_list": STAFF,
    "access_code_revoke": STAFF,
    "consent_get": ("admin", "professor", "student"),
    "consent_accept": ("admin", "professor", "student"),
}
MAX_EXAM_MINUTES = 8 * 60


# --- BEGIN RUNA AUTH (identical in every handler; verified by test_lambdas.py) ---
# One key, or several separated by commas so a new key can be rolled out before the old one is retired.
RUNA_API_KEY = os.environ.get("RUNA_API_KEY", "").strip()
RUNA_TOKEN_SECRET = os.environ.get("RUNA_TOKEN_SECRET", "").strip()
ALLOW_UNAUTHENTICATED = os.environ.get("RUNA_ALLOW_UNAUTHENTICATED", "").strip() == "1"
ROLES = ("admin", "professor", "student", "system")
TOKEN_VERSION = "v1"


def _b64u(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _b64u_decode(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def _sign_token(claims: dict, secret: str) -> str:
    """Session token: v1.<claims>.<HMAC-SHA256>. Issued by the policy Lambda after a sign-in."""
    body = _b64u(json.dumps(claims, separators=(",", ":"), sort_keys=True).encode("utf-8"))
    sig = hmac.new(secret.encode("utf-8"), f"{TOKEN_VERSION}.{body}".encode("ascii"), hashlib.sha256).digest()
    return f"{TOKEN_VERSION}.{body}.{_b64u(sig)}"


def _verify_token(token: str, secret: str, now: float):
    """Returns (claims, None) or (None, reason) with reason malformed | bad_signature | expired."""
    parts = token.split(".")
    if len(parts) != 3 or parts[0] != TOKEN_VERSION:
        return None, "malformed"
    expected = hmac.new(secret.encode("utf-8"), f"{parts[0]}.{parts[1]}".encode("ascii"), hashlib.sha256).digest()
    try:
        if not hmac.compare_digest(_b64u_decode(parts[2]), expected):
            return None, "bad_signature"
        claims = json.loads(_b64u_decode(parts[1]))
    except Exception:
        return None, "malformed"
    if not isinstance(claims, dict) or claims.get("role") not in ROLES or not isinstance(claims.get("sub"), str):
        return None, "malformed"
    try:
        if float(claims.get("exp", 0)) <= now:
            return None, "expired"
    except (TypeError, ValueError):
        return None, "malformed"
    return claims, None


def _auth_headers(event):
    return {str(k).lower(): str(v) for k, v in (event.get("headers") or {}).items()}


def _authorize(event, op, op_roles, now=None):
    """Returns (ctx, None) when allowed, or (None, (status, error_code)).

    Two credentials. The shared key (x-runa-key) proves the caller is the RUNA app and, alone,
    grants only the limited "system" role (boot-time station sync, pre-login audit rows, sign-in
    itself). Who a person is and what role they hold comes ONLY from the signed session token
    (x-runa-token), which the policy Lambda issues after verifying a sign-in. A role or
    user named in any other header is ignored, so extracting the key from a PC does not let anyone
    act as an admin.
    """
    h = _auth_headers(event)
    keys = [k.strip() for k in RUNA_API_KEY.split(",") if k.strip()]
    if not keys:
        if ALLOW_UNAUTHENTICATED:  # local experiments only
            return {"role": h.get("x-runa-role", "admin").strip().lower(), "user": h.get("x-runa-user", "").strip().lower(), "name": "", "claims": {}}, None
        return None, (500, "server_not_configured")
    supplied = h.get("x-runa-key", "").encode("utf-8")
    # Every key is compared, so the time taken does not reveal which one matched.
    if not any([hmac.compare_digest(supplied, k.encode("utf-8")) for k in keys]):
        return None, (401, "unauthorized")
    token = h.get("x-runa-token", "").strip()
    if token:
        if not RUNA_TOKEN_SECRET:
            return None, (500, "server_not_configured")
        claims, why = _verify_token(token, RUNA_TOKEN_SECRET, now if now is not None else time.time())
        if claims is None:
            return None, (401, "session_expired" if why == "expired" else "unauthorized")
        ctx = {"role": claims["role"], "user": claims["sub"].strip().lower(), "name": str(claims.get("name") or ""), "claims": claims}
    else:
        ctx = {"role": "system", "user": "", "name": "", "claims": {}}
    allowed = op_roles.get(op)
    if allowed is None:
        return None, (400, "unsupported_op")
    if ctx["role"] not in allowed:
        return None, (403, "forbidden")
    return ctx, None
# --- END RUNA AUTH ---


def _resp(status_code: int, body: dict):
    return {
        "statusCode": status_code,
        "headers": {
            "Content-Type": "application/json",
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Allow-Headers": "content-type,x-runa-key,x-runa-token",
            "Access-Control-Allow-Methods": "POST,OPTIONS",
        },
        "body": json.dumps(body),
    }


def _ensure_config():
    if not SUPABASE_URL or not SUPABASE_SERVICE_ROLE_KEY:
        raise RuntimeError("Missing SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY in Lambda env")


def _headers(prefer: str | None = None):
    h = {
        "apikey": SUPABASE_SERVICE_ROLE_KEY,
        "Authorization": f"Bearer {SUPABASE_SERVICE_ROLE_KEY}",
        "Content-Type": "application/json",
    }
    if prefer:
        h["Prefer"] = prefer
    return h


# --- BEGIN RUNA HTTP (identical in every data handler; verified by test_lambdas.py) ---
# One HTTPS connection per host is kept open across warm invocations, so each database call does not
# pay for a new TLS handshake. Shorter calls mean fewer Lambda executions running at once, which
# matters on an account limited to a few concurrent executions.
_CONNECTIONS = {}


def _http_json(method: str, url: str, payload=None, headers=None):
    parts = parse.urlsplit(url)
    path = parts.path + ("?" + parts.query if parts.query else "")
    data = None if payload is None else json.dumps(payload).encode("utf-8")
    hdrs = dict(headers or {})
    if data is not None:
        hdrs.setdefault("Content-Type", "application/json")
    for attempt in range(2):
        conn = _CONNECTIONS.get(parts.netloc)
        reused = conn is not None
        if conn is None:
            conn = http.client.HTTPSConnection(parts.netloc, timeout=20)
            _CONNECTIONS[parts.netloc] = conn
        try:
            conn.request(method.upper(), path, body=data, headers=hdrs)
            resp = conn.getresponse()
            raw = resp.read().decode("utf-8", errors="ignore")
        except (http.client.HTTPException, OSError):
            conn.close()
            _CONNECTIONS.pop(parts.netloc, None)
            # A kept-alive connection the server has since closed fails before the request is
            # processed, so one retry on a fresh connection is safe. A fresh connection failing is real.
            if reused and attempt == 0:
                continue
            raise
        if resp.status >= 400:
            raise RuntimeError(f"supabase_http_{resp.status}: {raw[:360]}")
        return json.loads(raw) if raw else None
    return None
# --- END RUNA HTTP ---


def _parse_event_body(event):
    raw = event.get("body") or "{}"
    if event.get("isBase64Encoded"):
        import base64

        raw = base64.b64decode(raw).decode("utf-8")
    return json.loads(raw)


def _normalize_domain(raw):
    value = str(raw or "").strip().lower()
    if value.startswith("http://") or value.startswith("https://"):
        try:
            from urllib.parse import urlparse

            host = urlparse(value).hostname or ""
            value = host.lower()
        except Exception:
            pass
    if value.startswith("www."):
        value = value[4:]
    return value.split("/")[0]


def _op_list_domains():
    q = parse.urlencode({"select": "domain", "order": "created_at.desc"})
    url = f"{SUPABASE_URL}/rest/v1/{TABLE}?{q}"
    rows = _http_json("GET", url, headers=_headers()) or []
    domains = []
    seen = set()
    for row in rows:
        d = _normalize_domain(row.get("domain"))
        if d and d not in seen:
            seen.add(d)
            domains.append(d)
    return {"ok": True, "domains": domains, "version": _policy_version(domains)}


def _policy_version(domains):
    """A short name for this exact blocklist, so a PC can report which one it holds."""
    return hashlib.sha256("\n".join(sorted(domains)).encode("utf-8")).hexdigest()[:12]


def _op_upsert_domain(domain):
    d = _normalize_domain(domain)
    if not d:
        return {"ok": False, "error": "invalid_domain"}
    payload = {"domain": d}
    url = f"{SUPABASE_URL}/rest/v1/{TABLE}"
    _http_json(
        "POST",
        url,
        payload=payload,
        headers=_headers("resolution=merge-duplicates,return=minimal"),
    )
    return {"ok": True, "domain": d}


def _iso_to_ms(v):
    if not v:
        return 0
    try:
        return int(datetime.fromisoformat(str(v).replace("Z", "+00:00")).timestamp() * 1000)
    except ValueError:
        return 0


def _normalize_exam_row(row):
    return {
        "comlabId": str(row.get("comlab_id") or ""),
        "enabled": bool(row.get("enabled")),
        "classId": row.get("class_id"),
        "startedBy": str(row.get("started_by") or ""),
        "startedAt": _iso_to_ms(row.get("started_at")),
        "endsAt": _iso_to_ms(row.get("ends_at")),
    }


def _op_get_exam_mode(comlab_id):
    cid = str(comlab_id or "").strip()
    if not cid:
        return {"ok": False, "error": "comlabId required"}
    q = parse.urlencode({"select": "*", "comlab_id": f"eq.{cid}", "limit": "1"})
    rows = _http_json("GET", f"{SUPABASE_URL}/rest/v1/{EXAM_TABLE}?{q}", headers=_headers()) or []
    return {"ok": True, "exam": _normalize_exam_row(rows[0]) if rows else None}


def _local_now():
    return datetime.now(timezone.utc) + timedelta(minutes=TZ_OFFSET_MIN)


def _hm_minutes(v):
    parts = str(v or "0:0").split(":")
    return int(parts[0]) * 60 + int(parts[1] if len(parts) > 1 else 0)


def _date_str(v):
    return str(v or "")[:10]


def _meeting_windows_on(cls, exceptions, local_date):
    """
    (start_min, end_min) of every meeting of this class on a lab-local calendar date.

    The regular weekly meeting happens if the weekday matches, the date is inside the term, and
    that date is not cancelled. Make-up ("extra") meetings are separate windows and ignore the
    weekday and term bounds. The same rules are implemented in
    src/app/attendance/attendanceStatus.ts; both are tested against schedule_cases.json.
    """
    iso = local_date.isoformat()
    dow = (local_date.weekday() + 1) % 7  # Python Monday=0 -> Sunday=0
    term_start = _date_str(cls.get("term_start"))
    term_end = _date_str(cls.get("term_end"))
    in_term = (not term_start or iso >= term_start) and (not term_end or iso <= term_end)
    cancelled = any(_date_str(e.get("exception_date")) == iso and e.get("kind") == "cancelled" for e in exceptions)
    windows = []
    if dow in [int(d) for d in (cls.get("days") or [])] and in_term and not cancelled:
        windows.append((_hm_minutes(cls.get("start_time")), _hm_minutes(cls.get("end_time"))))
    for e in exceptions:
        if _date_str(e.get("exception_date")) == iso and e.get("kind") == "extra":
            windows.append((_hm_minutes(e.get("start_time")), _hm_minutes(e.get("end_time"))))
    return windows


def _minutes_left(cls, exceptions, local_now):
    """Minutes until the class ends if a meeting is in session (including the early-open window), else None."""
    mins = local_now.hour * 60 + local_now.minute
    best = None
    for start, end in _meeting_windows_on(cls, exceptions, local_now.date()):
        if start - EARLY_OPEN_MIN <= mins <= end:
            left = end - mins
            if best is None or left > best:
                best = left
    return best


def _professor_session_minutes(professor_email, comlab_id):
    """Minutes left in a class this professor is teaching in this lab right now, or None."""
    q = parse.urlencode(
        {
            "select": "*",
            "professor_email": f"eq.{str(professor_email or '').strip().lower()}",
            "comlab_id": f"eq.{comlab_id}",
        }
    )
    classes = _http_json("GET", f"{SUPABASE_URL}/rest/v1/{CLASS_TABLE}?{q}", headers=_headers()) or []
    if not classes:
        return None
    ids = ",".join(str(c["id"]) for c in classes if c.get("id") is not None)
    exceptions = []
    if ids:
        eq = parse.urlencode({"select": "*", "class_id": f"in.({ids})"})
        exceptions = _http_json("GET", f"{SUPABASE_URL}/rest/v1/{EXCEPTION_TABLE}?{eq}", headers=_headers()) or []
    now = _local_now()
    best = None
    for cls in classes:
        mine = [e for e in exceptions if e.get("class_id") == cls.get("id")]
        left = _minutes_left(cls, mine, now)
        if left is not None and (best is None or left > best):
            best = left
    return best


def _op_delete_domain(domain):
    d = _normalize_domain(domain)
    if not d:
        return {"ok": False, "error": "invalid_domain"}
    url = f"{SUPABASE_URL}/rest/v1/{TABLE}?domain=eq.{parse.quote(d, safe='')}"
    gone = _http_json("DELETE", url, headers=_headers("return=representation")) or []
    # "Removed" must mean a row went away: a domain that was not listed is not a success to report.
    return {"ok": True, "domain": d, "removed": len(gone)} if gone else {"ok": False, "error": "domain_not_listed"}


def _normalize_adoption_row(row):
    return {
        "behaviorId": str(row.get("behavior_id") or ""),
        "status": str(row.get("status") or "proposed-baseline"),
        "documentRef": str(row.get("document_ref") or ""),
        "adoptedBy": str(row.get("adopted_by") or ""),
        "adoptedAt": _iso_to_ms(row.get("adopted_at")),
    }


# (migration, table, columns the code reads or writes). The admin SETUP tab runs these checks
# so a missing migration shows up as a named fix, not a mystery 500. test_lambdas.py verifies
# this list against the real schema produced by aws/supabase/migrations/*.sql.
SCHEMA_CHECKS = (
    (1, "audit_log", ("id", "created_at", "event_type", "actor_user_id", "actor_role", "detail", "approval_id", "approver_user_id", "risk_tier", "confidence_score")),
    (1, "approval_requests", ("id", "created_at", "requester_id", "requester_role", "action", "risk_tier", "evidence", "status", "decision", "comments")),
    (1, "blocked_domains", ("domain", "created_at", "updated_at")),
    (2, "audit_log", ("event_description", "threat_level")),
    (3, "runa_knowledge_chunks", ("source", "title", "content", "chunk_index", "visibility")),
    (4, "lab_attendance_sessions", ("student_email", "comlab_id", "comlab_label", "workstation_label", "professor_name", "time_in", "time_out", "last_seen_at")),
    (5, "classes", ("course_code", "section", "subject", "professor_email", "professor_name", "comlab_id", "days", "start_time", "end_time", "late_grace_min", "term")),
    (5, "class_roster", ("class_id", "student_email", "student_no", "full_name")),
    (5, "lab_attendance_sessions", ("class_id",)),
    (6, "exam_mode", ("comlab_id", "enabled", "class_id", "started_by", "started_at", "ends_at")),
    (6, "audit_log", ("workstation_id",)),
    (7, "stations", ("hostname", "comlab_id", "pc_label", "assigned_by", "assigned_at", "last_seen_at")),
    (8, "policy_adoption", ("behavior_id", "status", "document_ref", "adopted_by", "adopted_at")),
    (9, "accounts", ("email", "role", "display_name", "active", "created_by")),
    (9, "consents", ("user_email", "version", "accepted_at")),
    (9, "access_codes", ("code", "comlab_id", "issued_by", "issued_at", "expires_at", "max_uses", "used_count", "note")),
    (9, "attendance_overrides", ("class_id", "meeting_date", "student_email", "status", "reason", "set_by", "set_at")),
    (9, "class_exceptions", ("class_id", "exception_date", "kind", "start_time", "end_time", "note", "created_by")),
    (9, "classes", ("term_start", "term_end")),
    (9, "stations", ("auto_start", "kiosk", "lock_until_sign_in", "machine_guid", "guid_changed_at")),
    (11, "classes", ("join_code", "faculty_code")),
    (11, "auth_failures", ("id", "bucket", "at")),
    (12, "lab_attendance_sessions", ("client_op_id",)),
    (12, "audit_log", ("client_op_id",)),
    (12, "stations", ("policy_version", "policy_seen_at")),
)
LATEST_MIGRATION = 12


def _op_schema_status():
    """Probe each table/column the app needs. PostgREST answers 404 for a missing table and 400 for a missing column."""
    checks = []
    for migration, table, columns in SCHEMA_CHECKS:
        q = parse.urlencode({"select": ",".join(columns), "limit": "0"})
        try:
            _http_json("GET", f"{SUPABASE_URL}/rest/v1/{table}?{q}", headers=_headers())
            checks.append({"migration": migration, "table": table, "ok": True, "detail": ""})
        except RuntimeError as e:
            msg = str(e)
            if "_404" in msg or "PGRST205" in msg or "42P01" in msg:
                detail = "table is missing"
            elif "_400" in msg or "42703" in msg:
                detail = "a required column is missing"
            else:
                detail = msg[:160]
            checks.append({"migration": migration, "table": table, "ok": False, "detail": detail})
    # Row level security cannot be read through the REST API with the service key.
    checks.append(
        {
            "migration": LATEST_MIGRATION,
            "table": "(row level security)",
            "ok": None,
            "detail": "Cannot be checked remotely. Run: select tablename, rowsecurity from pg_tables where schemaname = 'public';",
        }
    )
    return {"ok": True, "checks": checks, "latestMigration": LATEST_MIGRATION}


def _fetch_json(url):
    """GET a public JSON endpoint (Google). Separate from _http_json so it never carries Supabase credentials."""
    req = request.Request(url, method="GET")
    try:
        with request.urlopen(req, timeout=10) as r:
            return json.loads(r.read().decode("utf-8"))
    except error.HTTPError as e:
        raise RuntimeError(f"google_http_{e.code}")


def _check_google_claims(info, nonce, now):
    """Returns an error code, or None when the Google ID-token claims are acceptable."""
    if not isinstance(info, dict):
        return "invalid_token"
    if info.get("aud") != GOOGLE_CLIENT_ID:
        return "wrong_audience"
    if info.get("iss") not in GOOGLE_ISSUERS:
        return "wrong_issuer"
    try:
        if float(info.get("exp", 0)) <= now:
            return "token_expired"
    except (TypeError, ValueError):
        return "invalid_token"
    if str(info.get("email_verified")).lower() != "true":
        return "email_not_verified"
    email = str(info.get("email") or "").strip().lower()
    if not email.endswith("@" + ALLOWED_DOMAIN) or str(info.get("hd") or "").lower() != ALLOWED_DOMAIN:
        return "wrong_domain"
    if not nonce:
        return "nonce_required"
    if info.get("nonce") != nonce:
        return "nonce_mismatch"
    return None


def _issue_session(email, role, name, hours, now=None, place=None):
    """`place` is what the session is bound to (lab, PC, class); the audit Lambda holds attendance to it."""
    now = int(now if now is not None else time.time())
    if email in UNLIMITED_EMAILS:
        hours = UNLIMITED_TOKEN_HOURS
    exp = now + int(hours * 3600)
    token = _sign_token({"sub": email, "role": role, "name": name, "iat": now, "exp": exp, **(place or {})}, RUNA_TOKEN_SECRET)
    return {
        "ok": True,
        "token": token,
        "user": {"email": email, "role": role, "displayName": name},
        "expiresAt": exp * 1000,
        # The desktop uses this, counted from when it receives the answer, so a PC whose clock is wrong
        # still ends the session on time.
        "expiresInMs": (exp - now) * 1000,
    }


def _account_row(email):
    q = parse.urlencode({"select": "*", "email": f"eq.{email}", "limit": "1"})
    rows = _http_json("GET", f"{SUPABASE_URL}/rest/v1/{ACCOUNT_TABLE}?{q}", headers=_headers()) or []
    return rows[0] if rows else None


def _op_auth_google(body):
    """Verifies a Google ID token and, if the person may sign in, returns a Runa session token."""
    if not GOOGLE_CLIENT_ID or not RUNA_TOKEN_SECRET:
        return {"ok": False, "error": "google_not_configured"}
    id_token = str(body.get("idToken") or "").strip()
    if not id_token or len(id_token) > 8192:
        return {"ok": False, "error": "invalid_token"}
    try:
        # Google verifies the signature and expiry on its side and returns the claims.
        info = _fetch_json(f"{TOKENINFO_URL}?{parse.urlencode({'id_token': id_token})}")
    except RuntimeError:
        return {"ok": False, "error": "invalid_token"}
    problem = _check_google_claims(info, str(body.get("nonce") or ""), time.time())
    if problem:
        return {"ok": False, "error": problem}

    email = str(info["email"]).strip().lower()
    google_name = str(info.get("name") or info.get("given_name") or email.split("@")[0]).strip()
    row = _account_row(email)

    if email in BOOTSTRAP_ADMINS:
        # Listed in the Lambda's environment, so an administrator can never be locked out by a table edit.
        role, name = "admin", (row or {}).get("display_name") or google_name
        if not row or row.get("role") != "admin" or not row.get("active", True):
            _http_json(
                "POST",
                f"{SUPABASE_URL}/rest/v1/{ACCOUNT_TABLE}",
                payload={"email": email, "role": "admin", "display_name": name, "active": True, "created_by": "bootstrap", "updated_at": datetime.now(timezone.utc).isoformat()},
                headers=_headers("resolution=merge-duplicates,return=minimal"),
            )
    elif row:
        if not row.get("active", True):
            return {"ok": False, "error": "account_disabled"}
        role, name = row["role"], row.get("display_name") or google_name
    else:
        role, name = "student", google_name

    if role != "student":
        return _issue_session(email, role, name, STAFF_TOKEN_HOURS)
    place, problem = _student_place(body, str(body.get("comlabId") or "").strip())
    if problem:
        return {"ok": False, "error": problem}
    return _issue_session(email, role, name, STUDENT_TOKEN_HOURS, place=place)


def _op_auth_code(body, ip=""):
    """
    Redeems a staff-issued lab code on a PC in the code's lab.

    Without an `identity` it is a visitor: a short guest session. With a @pcu.edu.ph `identity` it is
    open-lab use outside class hours: a student session under that address (self-asserted, like the
    class codes), recorded as a walk-in. Either way the code's lab, expiry and use limit apply.
    """
    if not RUNA_TOKEN_SECRET:
        return {"ok": False, "error": "server_not_configured"}
    code = str(body.get("code") or "").strip().upper()
    comlab = str(body.get("comlabId") or "").strip()
    identity = str(body.get("identity") or "").strip().lower()[:120]
    buckets = _code_buckets(ip, comlab, identity)
    if _throttled(buckets):
        return {"ok": False, "error": "too_many_attempts"}
    if not re.fullmatch(r"[0-9A-F]{6}", code):
        _record_failure(buckets)
        return {"ok": False, "error": "invalid_code"}
    # Checked before a use is spent, so a typo does not burn one of the code's uses.
    if identity:
        if not re.fullmatch(r"[a-z0-9._%+\-]+@" + re.escape(ALLOWED_DOMAIN), identity):
            return {"ok": False, "error": "wrong_domain"}
        account = _account_row(identity)
        if account and not account.get("active", True):
            return {"ok": False, "error": "account_disabled"}
    for _attempt in range(2):
        q = parse.urlencode({"select": "*", "code": f"eq.{code}", "limit": "1"})
        rows = _http_json("GET", f"{SUPABASE_URL}/rest/v1/{CODE_TABLE}?{q}", headers=_headers()) or []
        if not rows:
            _record_failure(buckets)
            return {"ok": False, "error": "invalid_code"}
        row = rows[0]
        expires = _iso_to_ms(row.get("expires_at")) / 1000.0
        if expires <= time.time():
            return {"ok": False, "error": "code_expired"}
        if str(row.get("comlab_id")) != comlab:
            return {"ok": False, "error": "wrong_lab"}
        used = int(row.get("used_count") or 0)
        if used >= int(row.get("max_uses") or 1):
            return {"ok": False, "error": "code_used_up"}
        place, problem = _student_place(body, comlab)
        if problem:
            return {"ok": False, "error": problem}
        # Compare-and-set so two PCs redeeming the last use at once cannot both succeed.
        claimed = _http_json(
            "PATCH",
            f"{SUPABASE_URL}/rest/v1/{CODE_TABLE}?code=eq.{code}&used_count=eq.{used}",
            payload={"used_count": used + 1},
            headers=_headers("return=representation"),
        ) or []
        if claimed:
            now = time.time()
            hours = min(GUEST_TOKEN_HOURS, max(0.0, (expires - now) / 3600.0))
            if identity:
                name = str(body.get("name") or "").strip()[:80] or identity.split("@")[0]
                resp = _issue_session(identity, "student", name, hours, now, place)
                resp["openLab"] = True
                return resp
            return _issue_session(f"guest-{code}-{used + 1}@runa.access", "student", "Visitor", hours, now, place)
    return {"ok": False, "error": "code_busy"}


# --- Class codes, administrator passphrase and sign-in throttling -------------------------------
#
# Prototype sign-in for when Google sign-in is not available. The codes only prove "this person
# was told the code for this class"; the identity a student types is NOT verified. The limits that
# make that acceptable for a prototype: a student code works only on a PC in the class's lab, only
# while the class is in session, and the session ends when the class does.


def _failure_counts(names):
    """Recent failures per bucket, in one read: this runs on every sign-in."""
    since = (datetime.now(timezone.utc) - timedelta(minutes=FAIL_WINDOW_MIN)).isoformat()
    quoted = ",".join(f'"{n}"' for n in names)
    q = parse.urlencode({"select": "bucket", "bucket": f"in.({quoted})", "at": f"gte.{since}", "limit": "1000"})
    counts = {}
    for row in _http_json("GET", f"{SUPABASE_URL}/rest/v1/{FAILURE_TABLE}?{q}", headers=_headers()) or []:
        counts[row.get("bucket")] = counts.get(row.get("bucket"), 0) + 1
    return counts


def _throttled(buckets):
    """True if any (bucket, limit) has had that many failures recently."""
    if not buckets:
        return False
    counts = _failure_counts([b for b, _limit in buckets])
    return any(counts.get(b, 0) >= limit for b, limit in buckets)


def _record_failure(buckets):
    if not buckets:
        return
    try:
        _http_json("POST", f"{SUPABASE_URL}/rest/v1/{FAILURE_TABLE}", payload=[{"bucket": b} for b, _limit in buckets], headers=_headers("return=minimal"))
    except RuntimeError:
        pass  # failing to record must not turn a refusal into a crash


def _bucket_part(text):
    """Bucket names go inside a quoted filter, so they keep only what an address or code contains."""
    return re.sub(r"[^a-z0-9@._%+\-]", "", str(text or "").lower())[:120]


def _code_buckets(ip, comlab, identity=""):
    """Where a wrong code counts: this lab behind this address, the whole address, and the identity typed."""
    lab = comlab if comlab in STATION_COMLABS else "none"
    out = [(f"ip:{ip}", FAIL_LIMIT_IP), (f"ip:{ip}:lab:{lab}", FAIL_LIMIT_LAB)] if ip else []
    if identity:
        out.append((f"id:{_bucket_part(identity)}", FAIL_LIMIT_ID))
    return out


def _student_place(body, comlab):
    """
    What a student session is bound to, from the station table rather than the request: (place, None), or
    (None, reason) if this PC is not assigned to this lab. The hostname and hardware id are still reported
    by the PC, so this keeps honest PCs consistent; it does not prove which machine is really calling.
    """
    host = _clean_hostname(body.get("hostname"))
    station = _station_by_host(host) if host else None
    if not station or not station.get("assigned_at"):
        return None, "unassigned_pc"
    if str(station.get("comlab_id")) != comlab:
        return None, "wrong_lab"
    guid = str(body.get("machineGuid") or "").strip()[:64]
    known = str(station.get("machine_guid") or "")
    if guid and known and guid != known:
        return None, "station_conflict"
    return {"lab": comlab, "ws": str(station.get("pc_label") or "")}, None


def _class_exceptions(class_id):
    q = parse.urlencode({"select": "*", "class_id": f"eq.{class_id}"})
    return _http_json("GET", f"{SUPABASE_URL}/rest/v1/{EXCEPTION_TABLE}?{q}", headers=_headers()) or []


def _roster_entry(class_id, identity):
    """The roster row whose email or student number is `identity`, or None."""
    q = parse.urlencode({"select": "*", "class_id": f"eq.{class_id}", "limit": "1000"})
    for r in _http_json("GET", f"{SUPABASE_URL}/rest/v1/{ROSTER_TABLE}?{q}", headers=_headers()) or []:
        if identity == str(r.get("student_email") or "").strip().lower():
            return r
        if str(r.get("student_no") or "").strip().lower() == identity:
            return r
    return None


def _unlimited_identity(class_id, identity):
    """An email or student number belonging to a RUNA_UNLIMITED_EMAILS test account."""
    if not UNLIMITED_EMAILS or not identity:
        return False
    if identity in UNLIMITED_EMAILS:
        return True
    entry = _roster_entry(class_id, identity)
    return bool(entry) and str(entry.get("student_email") or "").strip().lower() in UNLIMITED_EMAILS


def _op_auth_class_code(body, ip=""):
    """
    Signs in with a class's code. The student code (join_code) signs a student in to that class; the
    faculty code signs in the class's professor. Both are checked against the class's lab, and the
    student code against the class's schedule.
    """
    if not RUNA_TOKEN_SECRET:
        return {"ok": False, "error": "server_not_configured"}
    code = str(body.get("code") or "").strip().upper()
    identity = str(body.get("identity") or "").strip().lower()[:120]
    comlab = str(body.get("comlabId") or "").strip()
    buckets = _code_buckets(ip, comlab, identity)
    # A wrong name on a real code is one student's typing mistake, not a code guess: it counts against
    # that code and that identity, so it never adds to what the whole lab shares.
    per_code = [(f"code:{_bucket_part(code)}", FAIL_LIMIT_CODE)]
    if _throttled(buckets + per_code):
        return {"ok": False, "error": "too_many_attempts"}
    if not CLASS_CODE_RE.match(code):
        _record_failure(buckets)
        return {"ok": False, "error": "invalid_code"}

    q = parse.urlencode({"select": "*", "or": f"(join_code.eq.{code},faculty_code.eq.{code})", "limit": "2"})
    rows = _http_json("GET", f"{SUPABASE_URL}/rest/v1/{CLASS_TABLE}?{q}", headers=_headers()) or []
    if len(rows) != 1:  # unknown, or (never expected) ambiguous between a student and a faculty code
        _record_failure(buckets)
        return {"ok": False, "error": "invalid_code"}
    cls = rows[0]
    label = f"{cls.get('course_code') or ''} {cls.get('section') or ''}".strip()

    if str(cls.get("faculty_code") or "") == code:
        email = str(cls.get("professor_email") or "").strip().lower()
        account = _account_row(email)
        if account and not account.get("active", True):
            return {"ok": False, "error": "account_disabled"}
        name = str(cls.get("professor_name") or (account or {}).get("display_name") or email.split("@")[0])
        resp = _issue_session(email, "professor", name, STAFF_TOKEN_HOURS)
        resp.update({"classId": cls["id"], "className": label})
        return resp

    if str(cls.get("comlab_id")) != comlab:
        return {"ok": False, "error": "wrong_lab"}
    place, problem = _student_place(body, comlab)
    if problem:
        return {"ok": False, "error": problem}
    left = _minutes_left(cls, _class_exceptions(cls["id"]), _local_now())
    if left is None and not _unlimited_identity(cls["id"], identity):
        return {"ok": False, "error": "class_not_in_session"}
    if not identity:
        return {"ok": False, "error": "identity_required"}

    entry = _roster_entry(cls["id"], identity)
    if entry:
        email = str(entry.get("student_email") or "").strip().lower()
        name = str(entry.get("full_name") or "").strip() or email.split("@")[0]
    elif "@" in identity:
        if not re.fullmatch(r"[a-z0-9._%+\-]+@" + re.escape(ALLOWED_DOMAIN), identity):
            return {"ok": False, "error": "wrong_domain"}
        # Not on the roster: recorded as a walk-in, with the name they typed.
        email = identity
        name = str(body.get("name") or "").strip()[:80] or email.split("@")[0]
    else:
        _record_failure([b for b in buckets if b[0].startswith("id:")] + per_code)
        return {"ok": False, "error": "not_on_roster"}

    account = _account_row(email)
    if account and not account.get("active", True):
        return {"ok": False, "error": "account_disabled"}
    # The session ends shortly after the class does.
    hours = min(STUDENT_TOKEN_HOURS, ((left or 0) + 30) / 60.0)
    place.update({"cid": cls["id"], "prof": str(cls.get("professor_name") or "")})
    resp = _issue_session(email, "student", name, hours, place=place)
    resp.update({"classId": cls["id"], "className": label, "onRoster": bool(entry)})
    return resp


def _op_auth_admin(body, ip=""):
    """Administrator sign-in: an address from RUNA_BOOTSTRAP_ADMINS (or an active admin account) plus the shared passphrase."""
    if not RUNA_TOKEN_SECRET:
        return {"ok": False, "error": "server_not_configured"}
    if not ADMIN_PASSPHRASE:
        return {"ok": False, "error": "admin_not_configured"}
    email = str(body.get("email") or "").strip().lower()[:120]
    # Counted per PC, then per address across all PCs: a student guessing at their own PC does not lock
    # the administrator out at theirs, and nobody gets more than the overall limit by changing PCs.
    machine = _bucket_part(body.get("hostname")) or ip
    who = _bucket_part(email)
    buckets = [(f"admin:{who}:{machine}", FAIL_LIMIT_ADMIN), (f"admin:{who}", FAIL_LIMIT_ADMIN_ALL)]
    if _throttled(buckets):
        return {"ok": False, "error": "too_many_attempts"}
    supplied = hashlib.sha256(str(body.get("passphrase") or "").encode("utf-8")).digest()
    pass_ok = hmac.compare_digest(supplied, hashlib.sha256(ADMIN_PASSPHRASE.encode("utf-8")).digest())
    row = _account_row(email) if "@" in email else None
    is_admin = email in BOOTSTRAP_ADMINS or bool(row and row.get("role") == "admin" and row.get("active", True))
    # One answer for "wrong passphrase" and "not an administrator", so the screen does not reveal which.
    if not (pass_ok and is_admin):
        _record_failure(buckets)
        return {"ok": False, "error": "invalid_credentials"}
    name = str((row or {}).get("display_name") or email.split("@")[0])
    return _issue_session(email, "admin", name, STAFF_TOKEN_HOURS)


def _op_auth_config():
    """What sign-in methods this server offers, so the PC needs no configuration of its own."""
    google = bool(GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET and RUNA_TOKEN_SECRET)
    return {
        "ok": True,
        "classCode": bool(RUNA_TOKEN_SECRET),
        "adminSignIn": bool(RUNA_TOKEN_SECRET and ADMIN_PASSPHRASE),
        "google": google,
        # A desktop OAuth client's "secret" is not confidential (Google documents this), and the
        # PC needs it to finish a Google sign-in.
        "googleClientId": GOOGLE_CLIENT_ID if google else "",
        "googleClientSecret": GOOGLE_CLIENT_SECRET if google else "",
        "domain": ALLOWED_DOMAIN,
    }


def _op_access_code_issue(body, ctx):
    comlab = str(body.get("comlabId") or "").strip()
    if comlab not in STATION_COMLABS:
        return {"ok": False, "error": "invalid_comlab"}
    try:
        minutes = int(body.get("minutes") or 120)
        max_uses = int(body.get("maxUses") or 5)
    except (TypeError, ValueError):
        return {"ok": False, "error": "invalid_limits"}
    minutes = max(5, min(minutes, 480))
    max_uses = max(1, min(max_uses, 200))
    if ctx["role"] == "professor":
        left = _professor_session_minutes(ctx["user"], comlab)
        if left is None:
            return {"ok": False, "error": "forbidden"}
        minutes = min(minutes, left + EARLY_OPEN_MIN)
    expires = datetime.now(timezone.utc) + timedelta(minutes=minutes)
    for _attempt in range(5):
        code = secrets.token_hex(3).upper()
        try:
            _http_json(
                "POST",
                f"{SUPABASE_URL}/rest/v1/{CODE_TABLE}",
                payload={
                    "code": code,
                    "comlab_id": comlab,
                    "issued_by": ctx["user"],
                    "expires_at": expires.isoformat(),
                    "max_uses": max_uses,
                    "note": str(body.get("note") or "")[:200],
                },
                headers=_headers("return=minimal"),
            )
            return {"ok": True, "code": code, "comlabId": comlab, "expiresAt": int(expires.timestamp() * 1000), "maxUses": max_uses}
        except RuntimeError as e:
            if "_409" not in str(e) and "duplicate" not in str(e).lower():
                raise
    return {"ok": False, "error": "code_collision"}


def _normalize_code_row(row):
    return {
        "code": str(row.get("code") or ""),
        "comlabId": str(row.get("comlab_id") or ""),
        "issuedBy": str(row.get("issued_by") or ""),
        "expiresAt": _iso_to_ms(row.get("expires_at")),
        "maxUses": int(row.get("max_uses") or 1),
        "usedCount": int(row.get("used_count") or 0),
        "note": str(row.get("note") or ""),
    }


def _op_access_code_list(ctx):
    now_iso = datetime.now(timezone.utc).isoformat()
    params = {"select": "*", "expires_at": f"gt.{now_iso}", "order": "issued_at.desc", "limit": "100"}
    if ctx["role"] == "professor":
        params["issued_by"] = f"eq.{ctx['user']}"
    rows = _http_json("GET", f"{SUPABASE_URL}/rest/v1/{CODE_TABLE}?{parse.urlencode(params)}", headers=_headers()) or []
    return {"ok": True, "rows": [_normalize_code_row(r) for r in rows]}


def _op_access_code_revoke(body, ctx):
    code = str(body.get("code") or "").strip().upper()
    if not re.fullmatch(r"[0-9A-F]{6}", code):
        return {"ok": False, "error": "invalid_code"}
    url = f"{SUPABASE_URL}/rest/v1/{CODE_TABLE}?code=eq.{code}"
    if ctx["role"] == "professor":
        url += f"&issued_by=eq.{parse.quote(ctx['user'], safe='')}"
    revoked = _http_json(
        "PATCH", url, payload={"expires_at": datetime.now(timezone.utc).isoformat()}, headers=_headers("return=representation")
    ) or []
    return {"ok": True, "revoked": len(revoked)} if revoked else {"ok": False, "error": "forbidden"}


def _normalize_account_row(row):
    return {
        "email": str(row.get("email") or ""),
        "role": str(row.get("role") or "student"),
        "displayName": str(row.get("display_name") or ""),
        "active": bool(row.get("active", True)),
        "bootstrap": str(row.get("email") or "").lower() in BOOTSTRAP_ADMINS,
    }


def _op_account_list():
    rows = _http_json("GET", f"{SUPABASE_URL}/rest/v1/{ACCOUNT_TABLE}?{parse.urlencode({'select': '*', 'order': 'email.asc'})}", headers=_headers()) or []
    listed = [_normalize_account_row(r) for r in rows]
    seen = {a["email"] for a in listed}
    for email in sorted(BOOTSTRAP_ADMINS - seen):
        listed.append({"email": email, "role": "admin", "displayName": "", "active": True, "bootstrap": True})
    return {"ok": True, "rows": listed}


def _op_account_set(body, ctx):
    email = str(body.get("email") or "").strip().lower()
    role = str(body.get("role") or "").strip()
    if not re.fullmatch(r"[a-z0-9._%+\-]+@" + re.escape(ALLOWED_DOMAIN), email):
        return {"ok": False, "error": "invalid_email"}
    if role not in ("admin", "professor", "student"):
        return {"ok": False, "error": "invalid_role"}
    if email in BOOTSTRAP_ADMINS:
        return {"ok": False, "error": "bootstrap_admin_locked"}
    payload = {
        "email": email,
        "role": role,
        "active": bool(body.get("active", True)),
        "created_by": ctx["user"],
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }
    # Only overwrite the name when one is given, so changing a role or the on/off switch keeps it.
    if body.get("displayName") is not None:
        payload["display_name"] = str(body.get("displayName") or "").strip()[:120]
    _http_json(
        "POST", f"{SUPABASE_URL}/rest/v1/{ACCOUNT_TABLE}", payload=payload, headers=_headers("resolution=merge-duplicates,return=minimal")
    )
    return {"ok": True, "row": _normalize_account_row(payload)}


def _op_consent_get(body, ctx):
    version = str(body.get("version") or "").strip()[:40]
    if not version or not ctx["user"]:
        return {"ok": False, "error": "invalid_request"}
    q = parse.urlencode({"select": "accepted_at", "user_email": f"eq.{ctx['user']}", "version": f"eq.{version}", "limit": "1"})
    rows = _http_json("GET", f"{SUPABASE_URL}/rest/v1/{CONSENT_TABLE}?{q}", headers=_headers()) or []
    return {"ok": True, "accepted": bool(rows), "acceptedAt": _iso_to_ms(rows[0].get("accepted_at")) if rows else 0}


def _op_consent_accept(body, ctx):
    version = str(body.get("version") or "").strip()[:40]
    if not version or not ctx["user"]:
        return {"ok": False, "error": "invalid_request"}
    _http_json(
        "POST",
        f"{SUPABASE_URL}/rest/v1/{CONSENT_TABLE}",
        payload={"user_email": ctx["user"], "version": version},
        headers=_headers("resolution=ignore-duplicates,return=minimal"),
    )
    return {"ok": True}


def _op_adoption_list():
    q = parse.urlencode({"select": "*"})
    rows = _http_json("GET", f"{SUPABASE_URL}/rest/v1/{ADOPTION_TABLE}?{q}", headers=_headers()) or []
    return {"ok": True, "rows": [_normalize_adoption_row(r) for r in rows]}


def _op_adoption_set(body, ctx):
    behavior = str(body.get("behaviorId") or "").strip()
    status = str(body.get("status") or "").strip()
    doc = str(body.get("documentRef") or "").strip()[:500]
    if behavior not in BEHAVIOR_IDS:
        return {"ok": False, "error": "invalid_behavior"}
    if status not in ("proposed-baseline", "confirmed"):
        return {"ok": False, "error": "invalid_status"}
    if status == "confirmed" and not doc:
        return {"ok": False, "error": "document_required"}
    now = datetime.now(timezone.utc).isoformat()
    payload = {
        "behavior_id": behavior,
        "status": status,
        "document_ref": doc,
        "adopted_by": ctx["user"][:200] if status == "confirmed" else "",
        "adopted_at": now if status == "confirmed" else None,
        "updated_at": now,
    }
    _http_json(
        "POST",
        f"{SUPABASE_URL}/rest/v1/{ADOPTION_TABLE}",
        payload=payload,
        headers=_headers("resolution=merge-duplicates,return=minimal"),
    )
    return {"ok": True, "row": _normalize_adoption_row(payload)}


def _op_set_exam_mode(body, ctx=None):
    cid = str(body.get("comlabId") or "").strip()
    if not cid:
        return {"ok": False, "error": "comlabId required"}
    enabled = bool(body.get("enabled"))
    now = datetime.now(timezone.utc)
    try:
        minutes = int(body.get("durationMin") or 120)
    except (TypeError, ValueError):
        return {"ok": False, "error": "invalid_duration"}
    minutes = max(1, min(minutes, MAX_EXAM_MINUTES))
    if ctx and ctx.get("role") == "professor":
        left = _professor_session_minutes(ctx.get("user"), cid)
        current = _http_json(
            "GET",
            f"{SUPABASE_URL}/rest/v1/{EXAM_TABLE}?"
            + parse.urlencode({"select": "started_by", "comlab_id": f"eq.{cid}", "limit": "1"}),
            headers=_headers(),
        ) or []
        started_by_me = bool(current) and str(current[0].get("started_by") or "").lower() == ctx.get("user", "").lower()
        if enabled:
            # A professor can only run an exam in a lab where they are teaching right now,
            # and it cannot outlast their class by more than the early-open window.
            if left is None:
                return {"ok": False, "error": "forbidden"}
            minutes = max(1, min(minutes, left + EARLY_OPEN_MIN))
        elif left is None and not started_by_me:
            return {"ok": False, "error": "forbidden"}
    class_id = body.get("classId")
    try:
        class_id = int(class_id) if class_id not in (None, "") else None
    except (TypeError, ValueError):
        class_id = None
    # Turning exam mode off keeps the row but moves the end into the past.
    ends_at = now + timedelta(minutes=minutes) if enabled else now
    payload = {
        "comlab_id": cid,
        "enabled": enabled,
        "class_id": class_id,
        "started_by": str((ctx or {}).get("user") or body.get("startedBy") or ""),
        "started_at": now.isoformat(),
        "ends_at": ends_at.isoformat(),
        "updated_at": now.isoformat(),
    }
    _http_json(
        "POST",
        f"{SUPABASE_URL}/rest/v1/{EXAM_TABLE}",
        payload=payload,
        headers=_headers("resolution=merge-duplicates,return=minimal"),
    )
    return {"ok": True, "exam": _normalize_exam_row(payload)}


PC_LABEL_RE = re.compile(r"^PC-(0[1-9]|[1-9][0-9])$")


def _normalize_station_row(row):
    return {
        "hostname": str(row.get("hostname") or ""),
        "comlabId": str(row.get("comlab_id") or ""),
        "workstationLabel": str(row.get("pc_label") or ""),
        "assignedBy": str(row.get("assigned_by") or ""),
        "assignedAt": _iso_to_ms(row.get("assigned_at")),
        "lastSeenAt": _iso_to_ms(row.get("last_seen_at")),
        "autoStart": bool(row.get("auto_start")),
        "kiosk": bool(row.get("kiosk")),
        "lockUntilSignIn": bool(row.get("lock_until_sign_in")),
        "machineGuid": str(row.get("machine_guid") or ""),
        "guidChangedAt": _iso_to_ms(row.get("guid_changed_at")),
        "policyVersion": str(row.get("policy_version") or ""),
        "policySeenAt": _iso_to_ms(row.get("policy_seen_at")),
    }


def _clean_hostname(raw):
    host = str(raw or "").strip()
    return host[:120] if host else ""


def _station_by_host(host):
    q = parse.urlencode({"select": "*", "hostname": f"eq.{host}", "limit": "1"})
    rows = _http_json("GET", f"{SUPABASE_URL}/rest/v1/{STATION_TABLE}?{q}", headers=_headers()) or []
    return rows[0] if rows else None


def _touch_station(host, row, guid, now, policy_version=""):
    """
    Record that the machine is on. A different Windows MachineGuid under the same hostname is flagged. An
    assigned station stays bound to the machine it was assigned to: a cloned hostname must not take over
    its label or look like it is online, so only the flag is written until an administrator releases it.
    """
    previous = str(row.get("machine_guid") or "")
    if guid and previous and guid != previous and row.get("assigned_at"):
        patch = {"guid_changed_at": now}
    else:
        patch = {"last_seen_at": now}
        if guid and guid != previous:
            patch["machine_guid"] = guid
            if previous:  # first sighting is not a change; a replacement is
                patch["guid_changed_at"] = now
        if policy_version:
            patch.update({"policy_version": policy_version[:40], "policy_seen_at": now})
    _http_json(
        "PATCH",
        f"{SUPABASE_URL}/rest/v1/{STATION_TABLE}?hostname=eq.{parse.quote(host, safe='')}",
        payload=patch,
        headers=_headers("return=minimal"),
    )
    return {**row, **patch}


def _op_station_register(body):
    """A machine announces itself. Creates an unassigned row on first sight; afterwards only bumps last_seen_at."""
    host = _clean_hostname(body.get("hostname"))
    if not host:
        return {"ok": False, "error": "hostname required"}
    guid = str(body.get("machineGuid") or "").strip()[:64]
    now = datetime.now(timezone.utc).isoformat()
    existing = _station_by_host(host)
    if existing:
        row = _touch_station(host, existing, guid, now)
        return {"ok": True, "station": _normalize_station_row(row)}
    comlab = str(body.get("comlabId") or "").strip()
    label = str(body.get("workstationLabel") or "").strip().upper()
    payload = {
        "hostname": host,
        "comlab_id": comlab if comlab in STATION_COMLABS else STATION_COMLABS[0],
        "pc_label": label if PC_LABEL_RE.match(label) else "PC-01",
        "assigned_by": "",
        "assigned_at": None,
        "last_seen_at": now,
        "machine_guid": guid,
    }
    _http_json("POST", f"{SUPABASE_URL}/rest/v1/{STATION_TABLE}", payload=payload, headers=_headers("return=minimal"))
    return {"ok": True, "station": _normalize_station_row(payload)}


def _op_station_get(body):
    host = _clean_hostname(body.get("hostname"))
    if not host:
        return {"ok": False, "error": "hostname required"}
    row = _station_by_host(host)
    if row:
        # Each PC asks for its assignment every two minutes, so this doubles as its "I am on" signal
        # that the monitoring view uses to tell a powered-on PC from an offline one, and carries the
        # blocklist version it holds, so a stored policy can be told from one a PC has received.
        row = _touch_station(host, row, str(body.get("machineGuid") or "").strip()[:64], datetime.now(timezone.utc).isoformat(), str(body.get("policyVersion") or "").strip())
    return {"ok": True, "station": _normalize_station_row(row) if row else None}


def _op_station_list():
    q = parse.urlencode({"select": "*", "order": "comlab_id.asc,pc_label.asc"})
    rows = _http_json("GET", f"{SUPABASE_URL}/rest/v1/{STATION_TABLE}?{q}", headers=_headers()) or []
    return {"ok": True, "stations": [_normalize_station_row(r) for r in rows], "policyVersion": _op_list_domains()["version"]}


def _op_station_set(body, ctx=None):
    host = _clean_hostname(body.get("hostname"))
    comlab = str(body.get("comlabId") or "").strip()
    label = str(body.get("workstationLabel") or "").strip().upper()
    if not host:
        return {"ok": False, "error": "hostname required"}
    if comlab not in STATION_COMLABS:
        return {"ok": False, "error": "invalid_comlab"}
    if not PC_LABEL_RE.match(label):
        return {"ok": False, "error": "invalid_pc_label"}
    # Friendly conflict message; the unique index is the real guarantee.
    q = parse.urlencode(
        {
            "select": "hostname",
            "comlab_id": f"eq.{comlab}",
            "pc_label": f"eq.{label}",
            "assigned_at": "not.is.null",
            "hostname": f"neq.{host}",
            "limit": "1",
        }
    )
    clash = _http_json("GET", f"{SUPABASE_URL}/rest/v1/{STATION_TABLE}?{q}", headers=_headers()) or []
    if clash:
        return {"ok": False, "error": f"label_in_use:{clash[0].get('hostname')}"}
    now = datetime.now(timezone.utc).isoformat()
    payload = {
        "hostname": host,
        "comlab_id": comlab,
        "pc_label": label,
        "assigned_by": str((ctx or {}).get("user") or body.get("assignedBy") or "")[:200],
        "assigned_at": now,
        "guid_changed_at": None,  # assigning is the administrator accepting the machine as it is now
    }
    # last_seen_at is left alone: only the machine itself can say it is on.
    try:
        _http_json(
            "POST",
            f"{SUPABASE_URL}/rest/v1/{STATION_TABLE}",
            payload=payload,
            headers=_headers("resolution=merge-duplicates,return=minimal"),
        )
    except RuntimeError as e:
        # Two administrators assigning the same label at once: the unique index decides.
        if "uq_stations_assigned_label" not in str(e):
            raise
        return {"ok": False, "error": "label_in_use:another PC"}
    return {"ok": True, "station": _normalize_station_row(payload)}


def _op_station_settings_set(body):
    """Remote per-PC settings: start with Windows, kiosk, and the sign-in gate."""
    host = _clean_hostname(body.get("hostname"))
    if not host:
        return {"ok": False, "error": "hostname required"}
    payload = {}
    for key, column in (("autoStart", "auto_start"), ("kiosk", "kiosk"), ("lockUntilSignIn", "lock_until_sign_in")):
        if key in body:
            payload[column] = bool(body.get(key))
    if not payload:
        return {"ok": False, "error": "no_settings"}
    updated = _http_json(
        "PATCH",
        f"{SUPABASE_URL}/rest/v1/{STATION_TABLE}?hostname=eq.{parse.quote(host, safe='')}",
        payload=payload,
        headers=_headers("return=representation"),
    ) or []
    if not updated:
        return {"ok": False, "error": "station_not_found"}
    return {"ok": True, "station": _normalize_station_row(updated[0])}


def _op_station_delete(body):
    """Forgets a machine entirely (a retired, re-imaged or test PC). It registers again if Runa runs on it."""
    host = _clean_hostname(body.get("hostname"))
    if not host:
        return {"ok": False, "error": "hostname required"}
    gone = _http_json(
        "DELETE", f"{SUPABASE_URL}/rest/v1/{STATION_TABLE}?hostname=eq.{parse.quote(host, safe='')}", headers=_headers("return=representation")
    ) or []
    return {"ok": True, "deleted": len(gone)}


def _op_station_clear(body):
    """Release a machine's label (it stays registered, unassigned)."""
    host = _clean_hostname(body.get("hostname"))
    if not host:
        return {"ok": False, "error": "hostname required"}
    url = f"{SUPABASE_URL}/rest/v1/{STATION_TABLE}?hostname=eq.{parse.quote(host, safe='')}"
    _http_json("PATCH", url, payload={"assigned_at": None, "assigned_by": ""}, headers=_headers("return=minimal"))
    return {"ok": True}


def _is_keepalive(event):
    """
    A scheduled EventBridge ping. Function URL requests always carry requestContext, so this path cannot
    be reached from the internet; it only runs one tiny read so a free Supabase project is never paused
    for inactivity.
    """
    return isinstance(event, dict) and event.get("source") == "aws.events" and "requestContext" not in event


def lambda_handler(event, _context):
    if _is_keepalive(event):
        _ensure_config()
        _http_json("GET", f"{SUPABASE_URL}/rest/v1/{TABLE}?select=domain&limit=1", headers=_headers())
        return {"ok": True, "keepalive": True}
    method = event.get("requestContext", {}).get("http", {}).get("method", "")
    if method == "OPTIONS":
        return _resp(200, {"ok": True})
    try:
        body = _parse_event_body(event)
        op = str(body.get("op", "")).strip()
        ctx, denied = _authorize(event, op, OP_ROLES)
        if denied:
            return _resp(denied[0], {"ok": False, "error": denied[1]})
        _ensure_config()
        ip = str(event.get("requestContext", {}).get("http", {}).get("sourceIp") or "")
        if op == "list_blocked_domains":
            result = _op_list_domains()
        elif op == "upsert_blocked_domain":
            result = _op_upsert_domain(body.get("domain"))
        elif op == "delete_blocked_domain":
            result = _op_delete_domain(body.get("domain"))
        elif op == "get_exam_mode":
            result = _op_get_exam_mode(body.get("comlabId"))
        elif op == "set_exam_mode":
            result = _op_set_exam_mode(body, ctx)
        elif op == "station_register":
            result = _op_station_register(body)
        elif op == "station_get":
            result = _op_station_get(body)
        elif op == "station_list":
            result = _op_station_list()
        elif op == "station_set":
            result = _op_station_set(body, ctx)
        elif op == "station_clear":
            result = _op_station_clear(body)
        elif op == "station_delete":
            result = _op_station_delete(body)
        elif op == "policy_adoption_list":
            result = _op_adoption_list()
        elif op == "policy_adoption_set":
            result = _op_adoption_set(body, ctx)
        elif op == "schema_status":
            result = _op_schema_status()
        elif op == "station_settings_set":
            result = _op_station_settings_set(body)
        elif op == "auth_google":
            result = _op_auth_google(body)
        elif op == "auth_code":
            result = _op_auth_code(body, ip)
        elif op == "auth_class_code":
            result = _op_auth_class_code(body, ip)
        elif op == "auth_admin":
            result = _op_auth_admin(body, ip)
        elif op == "auth_config":
            result = _op_auth_config()
        elif op == "account_list":
            result = _op_account_list()
        elif op == "account_set":
            result = _op_account_set(body, ctx)
        elif op == "access_code_issue":
            result = _op_access_code_issue(body, ctx)
        elif op == "access_code_list":
            result = _op_access_code_list(ctx)
        elif op == "access_code_revoke":
            result = _op_access_code_revoke(body, ctx)
        elif op == "consent_get":
            result = _op_consent_get(body, ctx)
        elif op == "consent_accept":
            result = _op_consent_accept(body, ctx)
        else:
            return _resp(400, {"ok": False, "error": "unsupported_op"})
        status = 403 if result.get("error") == "forbidden" else 200
        return _resp(status, result)
    except Exception as e:
        # The detail goes to the log, not the caller: it can name tables, columns and the database host.
        print(f"[{op if 'op' in locals() else 'request'}] failed: {e}")
        return _resp(500, {"ok": False, "error": "server_error"})
