import base64
import hashlib
import hmac
import http.client
import json
import os
import re
import secrets
import time
from datetime import datetime, timedelta, timezone
from urllib import error, parse, request

SUPABASE_URL = os.environ.get("SUPABASE_URL", "").strip().rstrip("/")
SUPABASE_SERVICE_ROLE_KEY = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "").strip()
TABLE = "audit_log"
ATT_TABLE = "lab_attendance_sessions"
CLASS_TABLE = "classes"
ROSTER_TABLE = "class_roster"
EXCEPTION_TABLE = "class_exceptions"
OVERRIDE_TABLE = "attendance_overrides"
ACCOUNT_TABLE = "accounts"
CONSENT_TABLE = "consents"
CODE_TABLE = "access_codes"
APPROVALS_TABLE = "approval_requests"
ALLOWED_DOMAIN = (os.environ.get("RUNA_ALLOWED_DOMAIN", "pcu.edu.ph") or "pcu.edu.ph").strip().lower()
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
TIME_RE = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")
OVERRIDE_STATUSES = ("present", "late", "absent", "excused")
# Class sign-in codes: 6 characters, no I, L, O, 0 or 1. Must match policy_handler.CLASS_CODE_RE.
CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
CLASS_CODE_RE = re.compile(r"^[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{6}$")
FAILURE_TABLE = "auth_failures"

ALL = ("admin", "professor", "student", "system")
STAFF = ("admin", "professor")

# Which roles may call which op. Anything not listed is rejected.
OP_ROLES = {
    "list": ("admin", "student"),
    "insert": ALL,
    "insert_late": ("system",),
    "audit_for_users": STAFF,
    # A person's own session. The shared key alone can write nothing here: it ships in every copy of the
    # app, so holding it says nothing about who is in the room. attendance_replay needs a session token too.
    "attendance_check_in": ("admin", "student"),
    "attendance_check_out": ("admin", "student"),
    "attendance_touch": ("admin", "student"),
    "attendance_replay": ("system",),
    "attendance_list": STAFF,
    "attendance_close_stale": STAFF,
    "class_list": ("admin", "professor", "student"),
    "class_upsert": STAFF,
    "class_code_rotate": STAFF,
    "roster_list": STAFF,
    "roster_replace": STAFF,
    "class_exception_add": STAFF,
    "class_exception_remove": STAFF,
    "attendance_override_list": STAFF,
    "attendance_override_set": STAFF,
    "attendance_override_clear": STAFF,
    "exam_report": STAFF,
    "privacy_export": ("admin", "professor", "student"),
    "privacy_erase": ("admin",),
    "retention_sweep": ("admin",),
}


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


def _to_iso(v):
    if isinstance(v, (int, float)):
        return datetime.fromtimestamp(v / 1000.0, tz=timezone.utc).isoformat()
    if isinstance(v, str) and v:
        return v
    return datetime.now(timezone.utc).isoformat()


def _iso_bound(v):
    """A caller-supplied time bound as a canonical UTC ISO string, or None if absent or not a time."""
    if v is None or v == "":
        return None
    try:
        if isinstance(v, (int, float)):
            return datetime.fromtimestamp(v / 1000.0, tz=timezone.utc).isoformat()
        d = datetime.fromisoformat(str(v).replace("Z", "+00:00"))
        return (d if d.tzinfo else d.replace(tzinfo=timezone.utc)).astimezone(timezone.utc).isoformat()
    except (ValueError, OverflowError, OSError):
        return None


def _time_window(params, since, before):
    """Adds created_at bounds (since inclusive, before inclusive) so callers can page back in time."""
    since, before = _iso_bound(since), _iso_bound(before)
    if since and before:
        params["and"] = f"(created_at.gte.{since},created_at.lte.{before})"
    elif since:
        params["created_at"] = f"gte.{since}"
    elif before:
        params["created_at"] = f"lte.{before}"


def _normalize_out(row, idx):
    created_at = str(row.get("created_at", ""))
    return {
        "id": int(row.get("id", idx + 1)),
        "createdAt": created_at,
        "eventType": str(row.get("event_type") or "unknown"),
        "eventDescription": row.get("event_description"),
        "threatLevel": row.get("threat_level"),
        "actorUserId": str(row.get("actor_user_id") or "unknown"),
        "actorRole": str(row.get("actor_role") or "system"),
        "detail": str(row.get("detail") or ""),
        "approvalId": row.get("approval_id"),
        "approverUserId": row.get("approver_user_id"),
        "riskTier": row.get("risk_tier"),
        "confidenceScore": row.get("confidence_score"),
        "workstationId": row.get("workstation_id"),
    }


_EVENT_TYPE_RE = re.compile(r"^[a-z0-9_]{1,64}$")


def _op_list(limit: int, ctx, exclude_types=None, since=None, before=None):
    safe_limit = max(1, min(int(limit or 200), 1000))
    params = {
        "select": "*",
        "order": "created_at.desc",
        "limit": safe_limit,
    }
    # Presence heartbeats are by far the most frequent rows; callers that want the notable events
    # ask for them to be left out so they are not pushed past the limit.
    skip = [t for t in (exclude_types or []) if isinstance(t, str) and _EVENT_TYPE_RE.match(t)][:10]
    if skip:
        params["event_type"] = f"not.in.({','.join(skip)})"
    _time_window(params, since, before)
    if ctx["role"] == "student":
        # A student only ever reads their own trail, never other students'.
        if not ctx["user"]:
            return {"ok": False, "error": "forbidden"}
        params["actor_user_id"] = f"eq.{ctx['user']}"
    q = parse.urlencode(params)
    url = f"{SUPABASE_URL}/rest/v1/{TABLE}?{q}"
    rows = _http_json("GET", url, headers=_headers()) or []
    normalized = [_normalize_out(r, i) for i, r in enumerate(rows)]
    return {"ok": True, "rows": normalized}


def _may_write_audit_row(row, ctx) -> bool:
    """
    Who an audit row may claim to be from. An admin may write anything. Everyone else may write
    only rows about themselves (or the machine), and only in their own role, so a student cannot
    plant rows that look like they came from staff or from another student.
    """
    role = str(row.get("actorRole") or "system")
    actor = str(row.get("actorUserId") or "unknown").strip().lower()
    r = ctx["role"]
    if r == "admin":
        return True
    if r == "system":  # the machine, before anyone signs in
        return role == "system"
    return role in (r, "system", "agent") and actor in (ctx["user"], "system", "unknown", "agent")


LATE_INSERT_MAX_AGE_DAYS = 14


def _op_insert_late(body):
    """
    Uploads an audit row that a PC recorded while it was offline, after the session that wrote it
    has ended. The PC sends the session token it held when it wrote the row. The token must be
    genuine and must have been valid at the row's own time, and the row must pass the same
    ownership rules as a live insert under that session. Rows older than 14 days are refused.
    """
    row, token = body.get("row"), str(body.get("token") or "").strip()
    if not isinstance(row, dict) or not token:
        return {"ok": False, "error": "invalid_request"}
    created = row.get("createdAt")
    if not isinstance(created, (int, float)):
        return {"ok": False, "error": "invalid_request"}
    at = created / 1000.0
    now = time.time()
    if at > now + 300 or at < now - LATE_INSERT_MAX_AGE_DAYS * 86400:
        return {"ok": False, "error": "forbidden"}
    if not RUNA_TOKEN_SECRET:
        return {"ok": False, "error": "server_not_configured"}
    # Verified as of the row's time: an expired token is fine if it was valid when the row was written.
    claims, _why = _verify_token(token, RUNA_TOKEN_SECRET, at)
    if claims is None or float(claims.get("iat", 0)) > at + 60:
        return {"ok": False, "error": "forbidden"}
    ctx = {"role": claims["role"], "user": claims["sub"].strip().lower(), "name": str(claims.get("name") or "")}
    return _op_insert(row, ctx)


def _op_insert(row, ctx):
    if not isinstance(row, dict):
        return {"ok": False, "error": "row must be an object"}
    if not _may_write_audit_row(row, ctx):
        return {"ok": False, "error": "forbidden"}
    desc = row.get("eventDescription") or row.get("event_description")
    threat = row.get("threatLevel") or row.get("threat_level") or row.get("riskTier")
    payload = {
        "created_at": _to_iso(row.get("createdAt")),
        "event_type": str(row.get("eventType") or "unknown"),
        "actor_user_id": str(row.get("actorUserId") or "unknown"),
        "actor_role": str(row.get("actorRole") or "system"),
        "detail": str(row.get("detail") or ""),
        "approval_id": row.get("approvalId"),
        "approver_user_id": row.get("approverUserId"),
        "risk_tier": row.get("riskTier"),
        "confidence_score": row.get("confidenceScore"),
    }
    if desc:
        payload["event_description"] = str(desc)
    if threat:
        payload["threat_level"] = threat
    workstation = row.get("workstationId") or row.get("workstation_id")
    if workstation:
        payload["workstation_id"] = str(workstation)[:120]
    # A row's hash is unique to it, so a retry whose first answer was lost does not add a copy.
    if row.get("rowHash"):
        payload["client_op_id"] = str(row["rowHash"])[:80]
    url = f"{SUPABASE_URL}/rest/v1/{TABLE}?on_conflict=client_op_id"
    _http_json("POST", url, payload=payload, headers=_headers("resolution=ignore-duplicates,return=minimal"))
    return {"ok": True}


def _now_iso():
    return datetime.now(timezone.utc).isoformat()


def _safe_eq(val: str) -> str:
    return parse.quote(str(val or "").strip(), safe="")


def _opt_int(v):
    try:
        return int(v) if v not in (None, "") else None
    except (TypeError, ValueError):
        return None


def _same_user(a, b) -> bool:
    return str(a or "").strip().lower() == str(b or "").strip().lower()


def _professor_owns_class(ctx, class_id) -> bool:
    """Admins own everything; a professor owns only classes listed under their email."""
    if ctx["role"] != "professor":
        return True
    if class_id is None or not ctx["user"]:
        return False
    q = parse.urlencode({"select": "professor_email", "id": f"eq.{class_id}", "limit": "1"})
    rows = _http_json("GET", f"{SUPABASE_URL}/rest/v1/{CLASS_TABLE}?{q}", headers=_headers()) or []
    return bool(rows) and _same_user(rows[0].get("professor_email"), ctx["user"])


def _professor_roster_emails(ctx) -> set:
    """Every student email on any roster of this professor's classes."""
    q = parse.urlencode({"select": "id", "professor_email": f"eq.{ctx['user'].lower()}"})
    classes = _http_json("GET", f"{SUPABASE_URL}/rest/v1/{CLASS_TABLE}?{q}", headers=_headers()) or []
    ids = [str(c["id"]) for c in classes if c.get("id") is not None]
    if not ids:
        return set()
    q = parse.urlencode({"select": "student_email", "class_id": f"in.({','.join(ids)})", "limit": "5000"})
    rows = _http_json("GET", f"{SUPABASE_URL}/rest/v1/{ROSTER_TABLE}?{q}", headers=_headers()) or []
    rostered = {str(r.get("student_email") or "").strip().lower() for r in rows}
    # A professor can edit their own roster, so a name on it proves nothing: adding someone must not open
    # that person's trail. Attendance rows are bound to a signed session, which the professor cannot write.
    q = parse.urlencode({"select": "student_email", "class_id": f"in.({','.join(ids)})", "limit": "5000"})
    rows = _http_json("GET", f"{SUPABASE_URL}/rest/v1/{ATT_TABLE}?{q}", headers=_headers()) or []
    return rostered & {str(r.get("student_email") or "").strip().lower() for r in rows}


def _op_audit_for_users(body: dict, ctx):
    """Audit rows for specific students. A professor only ever gets their own rostered students."""
    emails = body.get("emails")
    if not isinstance(emails, list):
        return {"ok": False, "error": "emails required"}
    wanted = {str(e or "").strip().lower() for e in emails[:300] if str(e or "").strip()}
    if ctx["role"] == "professor":
        wanted &= _professor_roster_emails(ctx)
    if not wanted:
        return {"ok": True, "rows": []}
    safe_limit = max(1, min(int(body.get("limit", 500)), 1000))
    quoted = ",".join('"' + e.replace('"', "") + '"' for e in sorted(wanted))
    params = {
        "select": "*",
        "actor_user_id": f"in.({quoted})",
        "order": "created_at.desc",
        "limit": str(safe_limit),
    }
    _time_window(params, body.get("since"), body.get("before"))
    q = parse.urlencode(params)
    rows = _http_json("GET", f"{SUPABASE_URL}/rest/v1/{TABLE}?{q}", headers=_headers()) or []
    return {"ok": True, "rows": [_normalize_out(r, i) for i, r in enumerate(rows)]}


def _op_attendance_close_stale(body: dict):
    """
    Close sessions whose machine stopped reporting (lid closed, power cut, crash).
    time_out becomes the last time the machine was seen, not now, so the record
    shows when the student actually left.
    """
    try:
        stale_min = int(body.get("staleMinutes", 20))
    except (TypeError, ValueError):
        stale_min = 20
    # Heartbeats come every 5 minutes, so anything shorter could close a student who is still here.
    stale_min = max(15, min(stale_min, 240))
    cutoff = (datetime.now(timezone.utc) - timedelta(minutes=stale_min)).isoformat()
    q = parse.urlencode(
        {
            "select": "id,last_seen_at,time_in",
            "time_out": "is.null",
            "last_seen_at": f"lt.{cutoff}",
            "limit": "200",
        }
    )
    rows = _http_json("GET", f"{SUPABASE_URL}/rest/v1/{ATT_TABLE}?{q}", headers=_headers()) or []
    now = _now_iso()
    closed = 0
    for r in rows:
        rid = r.get("id")
        if rid is None:
            continue
        out = r.get("last_seen_at") or r.get("time_in") or now
        _http_json(
            "PATCH",
            f"{SUPABASE_URL}/rest/v1/{ATT_TABLE}?id=eq.{int(rid)}&time_out=is.null",
            payload={"time_out": out, "updated_at": now},
            headers=_headers("return=minimal"),
        )
        closed += 1
    return {"ok": True, "closed": closed}


def _bound_attendance(body, ctx):
    """
    The fields an attendance row may hold, or None if the request is not allowed to write one.

    For a student every field comes from the signed session: who, which class, which lab and which PC
    were settled at sign-in, so an edited request cannot place them anywhere else. Fields the request
    sends must agree with the session. Administrators correct records, so theirs are taken as sent.
    """
    sent_email = str(body.get("studentEmail") or body.get("student_email") or "").strip()
    sent_lab = str(body.get("comlabId") or body.get("comlab_id") or "").strip()
    sent_class = _opt_int(body.get("classId") or body.get("class_id"))
    if ctx["role"] == "admin":
        return {
            "studentEmail": sent_email,
            "comlabId": sent_lab,
            "comlabLabel": str(body.get("comlabLabel") or body.get("comlab_label") or ""),
            "workstationLabel": str(body.get("workstationLabel") or body.get("workstation_label") or ""),
            "professorName": str(body.get("professorName") or body.get("professor_name") or ""),
            "classId": sent_class,
        }
    claims = ctx.get("claims") or {}
    lab, class_id = str(claims.get("lab") or ""), claims.get("cid")
    if not lab or not ctx["user"]:
        return None
    if (sent_email and not _same_user(sent_email, ctx["user"])) or (sent_lab and sent_lab != lab):
        return None
    if class_id is not None and sent_class is not None and sent_class != class_id:
        return None
    return {
        "studentEmail": ctx["user"],
        "comlabId": lab,
        "comlabLabel": f"COMLAB {lab}",
        "workstationLabel": str(claims.get("ws") or ""),
        "professorName": str(claims.get("prof") or ""),
        "classId": class_id,
    }


def _within(moment, lo, hi):
    """`moment` (a time or None) held between two epoch seconds, as an ISO string."""
    bound = _iso_bound(moment)
    at = datetime.fromisoformat(bound).timestamp() if bound else hi
    return datetime.fromtimestamp(max(lo, min(at, hi)), tz=timezone.utc).isoformat()


def _attendance_add(place, time_in, op_id):
    """
    Adds a session once. Returns True if this call added it. `op_id` makes a retry the same operation,
    so a check-in whose answer was lost cannot become a second row or close the first one.
    """
    now = _now_iso()
    payload = {
        "student_email": place["studentEmail"],
        "comlab_id": place["comlabId"],
        "comlab_label": place["comlabLabel"],
        "workstation_label": place["workstationLabel"],
        "professor_name": place["professorName"],
        "time_in": time_in,
        "last_seen_at": now,
        "updated_at": now,
        "client_op_id": op_id,
    }
    if place["classId"] is not None:
        payload["class_id"] = place["classId"]
    added = _http_json(
        "POST",
        f"{SUPABASE_URL}/rest/v1/{ATT_TABLE}?on_conflict=client_op_id",
        payload=payload,
        headers=_headers("resolution=ignore-duplicates,return=representation"),
    ) or []
    if not added:
        return False
    # A re-login on the same PC ends the earlier session there. A session on a different PC stays open,
    # so the same account on two machines is visible instead of silently ending the first one.
    q = (
        f"student_email=eq.{_safe_eq(place['studentEmail'])}&comlab_id=eq.{_safe_eq(place['comlabId'])}"
        f"&workstation_label=eq.{_safe_eq(place['workstationLabel'])}&time_out=is.null&id=neq.{int(added[0]['id'])}"
    )
    _http_json("PATCH", f"{SUPABASE_URL}/rest/v1/{ATT_TABLE}?{q}", payload={"time_out": now, "updated_at": now, "last_seen_at": now}, headers=_headers("return=minimal"))
    return True


def _op_id(body, email, time_in):
    """The caller's operation id, or one derived from the check-in itself: the same student and time-in is the same check-in."""
    given = str(body.get("opId") or "").strip()[:80]
    return given or hashlib.sha256(f"{email.lower()}|{time_in}".encode("utf-8")).hexdigest()[:40]


def _op_attendance_check_in(body: dict, ctx):
    place = _bound_attendance(body, ctx)
    if place is None:
        return {"ok": False, "error": "forbidden"}
    if not place["studentEmail"] or not place["comlabId"]:
        return {"ok": False, "error": "studentEmail and comlabId required"}
    if ctx["role"] == "admin":
        time_in = _to_iso(body.get("timeIn") or body.get("time_in"))
    else:
        # Not earlier than the sign-in, so arriving late cannot be written as arriving on time.
        time_in = _within(body.get("timeIn") or body.get("time_in"), float(ctx["claims"].get("iat", 0)), time.time())
    added = _attendance_add(place, time_in, _op_id(body, place["studentEmail"], time_in))
    return {"ok": True} if added else {"ok": True, "duplicate": True}


def _op_attendance_replay(body: dict):
    """
    Uploads a session a PC recorded while it could not reach the cloud, usually after the session ended.
    The shared key alone proves nothing, so the row must come with the session token it was recorded
    under, and is held to that session: its person, class, lab and PC, and times inside the token's life.
    """
    row, token = body.get("row"), str(body.get("token") or "").strip()
    if not isinstance(row, dict) or not token:
        return {"ok": False, "error": "invalid_request"}
    if not RUNA_TOKEN_SECRET:
        return {"ok": False, "error": "server_not_configured"}
    # Time 0 checks the signature and shape; the expiry is enforced by holding the times inside it.
    claims, _why = _verify_token(token, RUNA_TOKEN_SECRET, 0)
    if claims is None or claims.get("role") != "student":
        return {"ok": False, "error": "forbidden"}
    now = time.time()
    issued, expires = float(claims.get("iat", 0)), float(claims.get("exp", 0))
    if expires < now - LATE_INSERT_MAX_AGE_DAYS * 86400:
        return {"ok": False, "error": "forbidden"}
    place = _bound_attendance(row, {"role": "student", "user": claims["sub"].strip().lower(), "claims": claims})
    if place is None:
        return {"ok": False, "error": "forbidden"}
    last = min(expires, now)
    time_in = _within(row.get("timeIn"), issued, last)
    op_id = _op_id(row, place["studentEmail"], time_in)
    added = _attendance_add(place, time_in, op_id)
    if row.get("timeOut"):
        left = _within(row.get("timeOut"), datetime.fromisoformat(time_in).timestamp(), last)
        _http_json(
            "PATCH",
            f"{SUPABASE_URL}/rest/v1/{ATT_TABLE}?client_op_id=eq.{_safe_eq(op_id)}&time_out=is.null",
            payload={"time_out": left, "updated_at": _now_iso()},
            headers=_headers("return=minimal"),
        )
    return {"ok": True} if added else {"ok": True, "duplicate": True}


def _open_rows_filter(place, ctx):
    """This person's open sessions: for a student, only the one on the PC the session was issued for."""
    q = f"student_email=eq.{_safe_eq(place['studentEmail'])}&time_out=is.null"
    if place["comlabId"]:
        q += f"&comlab_id=eq.{_safe_eq(place['comlabId'])}"
    if ctx["role"] != "admin":
        q += f"&workstation_label=eq.{_safe_eq(place['workstationLabel'])}"
    return q


def _op_attendance_check_out(body: dict, ctx):
    place = _bound_attendance(body, ctx)
    if place is None:
        return {"ok": False, "error": "forbidden"}
    if not place["studentEmail"]:
        return {"ok": False, "error": "studentEmail required"}
    now = _now_iso()
    q = _open_rows_filter(place, ctx)
    stamp = now
    # An administrator's correction may name one session and when the person really left.
    if ctx["role"] == "admin":
        time_in = _iso_bound(body.get("timeIn"))
        if time_in:
            q += f"&time_in=eq.{parse.quote(time_in, safe='')}"
        left_at = _iso_bound(body.get("timeOut"))
        stamp = left_at if left_at and left_at <= now else now
    _http_json("PATCH", f"{SUPABASE_URL}/rest/v1/{ATT_TABLE}?{q}", payload={"time_out": stamp, "updated_at": now}, headers=_headers("return=minimal"))
    return {"ok": True}


def _normalize_attendance_row(row, idx):
    def _iso(col):
        v = row.get(col)
        if v is None:
            return None
        return str(v)

    return {
        "id": int(row.get("id", idx + 1)),
        "studentEmail": str(row.get("student_email") or ""),
        "comlabId": str(row.get("comlab_id") or ""),
        "comlabLabel": str(row.get("comlab_label") or ""),
        "workstationLabel": str(row.get("workstation_label") or ""),
        "professorName": str(row.get("professor_name") or ""),
        "classId": row.get("class_id"),
        "timeIn": _iso("time_in"),
        "timeOut": _iso("time_out"),
        "lastSeenAt": _iso("last_seen_at"),
    }


def _op_attendance_list(body: dict):
    safe_limit = max(1, min(int(body.get("limit", 500)), 1000))
    comlab_id = str(body.get("comlabId") or body.get("comlab_id") or "").strip()
    class_id = _opt_int(body.get("classId") or body.get("class_id"))
    since = str(body.get("since") or "").strip()
    parts = [
        ("select", "*"),
        ("order", "time_in.desc"),
        ("limit", str(safe_limit)),
    ]
    if comlab_id:
        parts.append(("comlab_id", f"eq.{comlab_id}"))
    if class_id is not None:
        parts.append(("class_id", f"eq.{class_id}"))
    if since:
        parts.append(("time_in", f"gte.{since}"))
    q = parse.urlencode(parts)
    url = f"{SUPABASE_URL}/rest/v1/{ATT_TABLE}?{q}"
    rows = _http_json("GET", url, headers=_headers()) or []
    normalized = [_normalize_attendance_row(r, i) for i, r in enumerate(rows)]
    return {"ok": True, "rows": normalized}


def _op_attendance_touch(body: dict, ctx):
    """Heartbeat: bump last_seen_at on this student's open session."""
    place = _bound_attendance(body, ctx)
    if place is None:
        return {"ok": False, "error": "forbidden"}
    if not place["studentEmail"]:
        return {"ok": False, "error": "studentEmail required"}
    now = _now_iso()
    url = f"{SUPABASE_URL}/rest/v1/{ATT_TABLE}?{_open_rows_filter(place, ctx)}"
    _http_json("PATCH", url, payload={"last_seen_at": now, "updated_at": now}, headers=_headers("return=minimal"))
    return {"ok": True}


def _normalize_exception(e):
    return {
        "id": int(e.get("id") or 0),
        "date": str(e.get("exception_date") or "")[:10],
        "kind": str(e.get("kind") or ""),
        "startTime": str(e.get("start_time") or "")[:5],
        "endTime": str(e.get("end_time") or "")[:5],
        "note": str(e.get("note") or ""),
    }


def _may_see_codes(row, ctx):
    """Class sign-in codes are shown only to an administrator and to the class's own professor."""
    if not ctx:
        return False
    if ctx["role"] == "admin":
        return True
    return ctx["role"] == "professor" and _same_user(row.get("professor_email"), ctx["user"])


def _normalize_class_row(row, exceptions=(), ctx=None):
    def _hm(v):
        return str(v or "")[:5]

    def _day(v):
        return str(v)[:10] if v else ""

    return {
        "id": int(row.get("id")),
        "courseCode": str(row.get("course_code") or ""),
        "section": str(row.get("section") or ""),
        "subject": str(row.get("subject") or ""),
        "professorEmail": str(row.get("professor_email") or ""),
        "professorName": str(row.get("professor_name") or ""),
        "comlabId": str(row.get("comlab_id") or ""),
        "days": [int(d) for d in (row.get("days") or [])],
        "startTime": _hm(row.get("start_time")),
        "endTime": _hm(row.get("end_time")),
        "lateGraceMin": int(row.get("late_grace_min") if row.get("late_grace_min") is not None else 15),
        "term": str(row.get("term") or ""),
        "termStart": _day(row.get("term_start")),
        "termEnd": _day(row.get("term_end")),
        "exceptions": [_normalize_exception(e) for e in exceptions],
        # Everyone else (students, machines) gets blanks: a student who could read the codes could
        # sign in as the professor or for a class they are not in.
        "joinCode": str(row.get("join_code") or "") if _may_see_codes(row, ctx) else "",
        "facultyCode": str(row.get("faculty_code") or "") if _may_see_codes(row, ctx) else "",
    }


def _class_code_taken(code):
    q = parse.urlencode({"select": "id", "or": f"(join_code.eq.{code},faculty_code.eq.{code})", "limit": "1"})
    return bool(_http_json("GET", f"{SUPABASE_URL}/rest/v1/{CLASS_TABLE}?{q}", headers=_headers()) or [])


def _fresh_class_code():
    """A code no class uses in either column. The unique indexes are the last line of defence."""
    for _ in range(12):
        code = "".join(secrets.choice(CODE_ALPHABET) for _ in range(6))
        if not _class_code_taken(code):
            return code
    raise RuntimeError("could not generate a unique class code")


def _op_class_list(body: dict, ctx=None):
    parts = [("select", "*"), ("order", "start_time.asc")]
    prof = str(body.get("professorEmail") or "").strip()
    comlab_id = str(body.get("comlabId") or "").strip()
    role = (ctx or {}).get("role")
    # Only an administrator browses every class: a professor gets their own, a student their session's lab.
    if role == "professor":
        prof = ctx["user"]
    elif role == "student":
        prof, comlab_id = "", str((ctx.get("claims") or {}).get("lab") or "")
        if not comlab_id:
            return {"ok": True, "rows": []}
    if prof:
        parts.append(("professor_email", f"eq.{prof.lower()}"))
    if comlab_id:
        parts.append(("comlab_id", f"eq.{comlab_id}"))
    url = f"{SUPABASE_URL}/rest/v1/{CLASS_TABLE}?{parse.urlencode(parts)}"
    rows = _http_json("GET", url, headers=_headers()) or []
    # Each class carries its cancelled and make-up meetings from yesterday onward, so a PC can
    # decide offline whether a class is in session without a second request.
    by_class = {}
    ids = [str(r["id"]) for r in rows if r.get("id") is not None]
    if ids:
        since = (datetime.now(timezone.utc) - timedelta(days=2)).date().isoformat()
        eq = parse.urlencode({"select": "*", "class_id": f"in.({','.join(ids)})", "exception_date": f"gte.{since}", "order": "exception_date.asc"})
        for e in _http_json("GET", f"{SUPABASE_URL}/rest/v1/{EXCEPTION_TABLE}?{eq}", headers=_headers()) or []:
            by_class.setdefault(e.get("class_id"), []).append(e)
    return {"ok": True, "rows": [_normalize_class_row(r, by_class.get(r.get("id"), []), ctx) for r in rows]}


def _ensure_professor_account(email, display_name, created_by):
    """
    Assigning someone as a class's professor makes them one. Without this the new professor would
    sign in with Google as an ordinary student and could not open their own class. An existing
    admin is never downgraded.
    """
    q = parse.urlencode({"select": "role,active", "email": f"eq.{email}", "limit": "1"})
    rows = _http_json("GET", f"{SUPABASE_URL}/rest/v1/{ACCOUNT_TABLE}?{q}", headers=_headers()) or []
    if rows and rows[0].get("role") in ("admin", "professor") and rows[0].get("active", True):
        return
    _http_json(
        "POST",
        f"{SUPABASE_URL}/rest/v1/{ACCOUNT_TABLE}",
        payload={
            "email": email, "role": "professor", "display_name": display_name, "active": True,
            "created_by": created_by, "updated_at": _now_iso(),
        },
        headers=_headers("resolution=merge-duplicates,return=minimal"),
    )


def _op_class_upsert(body: dict, ctx):
    c = body.get("class")
    if not isinstance(c, dict):
        return {"ok": False, "error": "class must be an object"}
    required = ("courseCode", "professorEmail", "comlabId", "startTime", "endTime")
    for k in required:
        if not str(c.get(k) or "").strip():
            return {"ok": False, "error": f"{k} required"}
    professor_email = str(c["professorEmail"]).strip().lower()
    if not professor_email.endswith("@" + ALLOWED_DOMAIN):
        return {"ok": False, "error": "invalid_professor_email"}
    start, end = str(c["startTime"]).strip(), str(c["endTime"]).strip()
    if not TIME_RE.match(start[:5]) or not TIME_RE.match(end[:5]) or end[:5] <= start[:5]:
        return {"ok": False, "error": "invalid_times"}
    term_start = str(c.get("termStart") or "").strip() or None
    term_end = str(c.get("termEnd") or "").strip() or None
    for d in (term_start, term_end):
        if d is not None and not DATE_RE.match(d):
            return {"ok": False, "error": "invalid_term_dates"}
    if term_start and term_end and term_end < term_start:
        return {"ok": False, "error": "invalid_term_dates"}
    payload = {
        "course_code": str(c["courseCode"]).strip(),
        "section": str(c.get("section") or "").strip(),
        "subject": str(c.get("subject") or "").strip(),
        "professor_email": professor_email,
        "professor_name": str(c.get("professorName") or "").strip(),
        "comlab_id": str(c["comlabId"]).strip(),
        "days": [int(d) for d in (c.get("days") or [])],
        "start_time": start,
        "end_time": end,
        "late_grace_min": int(c.get("lateGraceMin") if c.get("lateGraceMin") is not None else 15),
        "term": str(c.get("term") or "").strip(),
        "term_start": term_start,
        "term_end": term_end,
        "updated_at": _now_iso(),
    }
    class_id = _opt_int(c.get("id"))
    if class_id is not None:
        url = f"{SUPABASE_URL}/rest/v1/{CLASS_TABLE}?id=eq.{class_id}"
        rows = _http_json("PATCH", url, payload=payload, headers=_headers("return=representation")) or []
    else:
        url = f"{SUPABASE_URL}/rest/v1/{CLASS_TABLE}"
        payload["join_code"] = _fresh_class_code()
        payload["faculty_code"] = _fresh_class_code()
        rows = _http_json("POST", url, payload=payload, headers=_headers("return=representation")) or []
    if not rows:
        return {"ok": False, "error": "class_not_found"}
    if ctx["role"] == "admin":
        _ensure_professor_account(professor_email, payload["professor_name"], ctx["user"])
    return {"ok": True, "row": _normalize_class_row(rows[0], (), ctx)}


def _op_class_code_rotate(body: dict, ctx):
    """Replaces a class's student code (`join`) or professor code (`faculty`), for example after it leaked."""
    class_id = _opt_int(body.get("classId"))
    which = str(body.get("which") or "join")
    if class_id is None or which not in ("join", "faculty"):
        return {"ok": False, "error": "invalid_request"}
    column = "join_code" if which == "join" else "faculty_code"
    code = _fresh_class_code()
    rows = _http_json(
        "PATCH",
        f"{SUPABASE_URL}/rest/v1/{CLASS_TABLE}?id=eq.{class_id}",
        payload={column: code, "updated_at": _now_iso()},
        headers=_headers("return=representation"),
    ) or []
    if not rows:
        return {"ok": False, "error": "class_not_found"}
    _audit(ctx, "class_code_rotated", {"classId": class_id, "which": which}, "medium")
    return {"ok": True, "which": which, "code": code}


def _op_roster_list(body: dict):
    class_id = _opt_int(body.get("classId"))
    if class_id is None:
        return {"ok": False, "error": "classId required"}
    parts = [("select", "*"), ("class_id", f"eq.{class_id}"), ("order", "full_name.asc")]
    url = f"{SUPABASE_URL}/rest/v1/{ROSTER_TABLE}?{parse.urlencode(parts)}"
    rows = _http_json("GET", url, headers=_headers()) or []
    return {
        "ok": True,
        "rows": [
            {
                "studentEmail": str(r.get("student_email") or ""),
                "studentNo": str(r.get("student_no") or ""),
                "fullName": str(r.get("full_name") or ""),
            }
            for r in rows
        ],
    }


def _op_roster_replace(body: dict, ctx):
    """Replace a class roster with the given rows (deduplicated by email)."""
    class_id = _opt_int(body.get("classId"))
    rows = body.get("rows")
    if class_id is None or not isinstance(rows, list):
        return {"ok": False, "error": "classId and rows required"}
    if len(rows) > 500:
        return {"ok": False, "error": "roster_too_large"}
    seen = set()
    payload = []
    for r in rows:
        if not isinstance(r, dict):
            continue
        email = str(r.get("studentEmail") or "").strip().lower()
        if not email or "@" not in email or email in seen:
            continue
        seen.add(email)
        payload.append(
            {
                "class_id": class_id,
                "student_email": email,
                "student_no": str(r.get("studentNo") or "").strip(),
                "full_name": str(r.get("fullName") or "").strip(),
            }
        )
    del_url = f"{SUPABASE_URL}/rest/v1/{ROSTER_TABLE}?class_id=eq.{class_id}"
    _http_json("DELETE", del_url, headers=_headers("return=minimal"))
    if payload:
        _http_json("POST", f"{SUPABASE_URL}/rest/v1/{ROSTER_TABLE}", payload=payload, headers=_headers("return=minimal"))
    _audit(ctx, "roster_replaced", {"classId": class_id, "count": len(payload)}, "medium")
    return {"ok": True, "count": len(payload)}


def _audit(ctx, event_type, detail, risk="low"):
    """Server-side audit row for sensitive staff actions, so they are recorded even if the client never logs them."""
    try:
        _http_json(
            "POST",
            f"{SUPABASE_URL}/rest/v1/{TABLE}",
            payload={
                "event_type": event_type, "actor_user_id": ctx["user"] or "system", "actor_role": ctx["role"],
                "detail": json.dumps(detail, separators=(",", ":")), "risk_tier": risk, "threat_level": risk,
            },
            headers=_headers("return=minimal"),
        )
    except RuntimeError:
        pass


def _class_of(exception_id):
    q = parse.urlencode({"select": "class_id", "id": f"eq.{exception_id}", "limit": "1"})
    rows = _http_json("GET", f"{SUPABASE_URL}/rest/v1/{EXCEPTION_TABLE}?{q}", headers=_headers()) or []
    return rows[0].get("class_id") if rows else None


def _op_class_exception_add(body, ctx):
    class_id = _opt_int(body.get("classId"))
    date = str(body.get("date") or "").strip()
    kind = str(body.get("kind") or "").strip()
    if class_id is None or not DATE_RE.match(date) or kind not in ("cancelled", "extra"):
        return {"ok": False, "error": "invalid_exception"}
    start = str(body.get("startTime") or "").strip()[:5] or None
    end = str(body.get("endTime") or "").strip()[:5] or None
    if kind == "extra" and not (start and end and TIME_RE.match(start) and TIME_RE.match(end) and end > start):
        return {"ok": False, "error": "invalid_times"}
    if kind == "cancelled":
        start = end = None
        q = parse.urlencode({"select": "id", "class_id": f"eq.{class_id}", "exception_date": f"eq.{date}", "kind": "eq.cancelled", "limit": "1"})
        if _http_json("GET", f"{SUPABASE_URL}/rest/v1/{EXCEPTION_TABLE}?{q}", headers=_headers()):
            return {"ok": True, "duplicate": True}  # already cancelled; adding again changes nothing
    row = {
        "class_id": class_id, "exception_date": date, "kind": kind, "start_time": start, "end_time": end,
        "note": str(body.get("note") or "").strip()[:200], "created_by": ctx["user"],
    }
    saved = _http_json("POST", f"{SUPABASE_URL}/rest/v1/{EXCEPTION_TABLE}", payload=row, headers=_headers("return=representation")) or []
    _audit(ctx, "class_exception_added", {"classId": class_id, "date": date, "kind": kind})
    return {"ok": True, "row": _normalize_exception(saved[0]) if saved else None}


def _op_class_exception_remove(body, ctx):
    exc_id = _opt_int(body.get("id"))
    if exc_id is None:
        return {"ok": False, "error": "id required"}
    _http_json("DELETE", f"{SUPABASE_URL}/rest/v1/{EXCEPTION_TABLE}?id=eq.{exc_id}", headers=_headers("return=minimal"))
    _audit(ctx, "class_exception_removed", {"id": exc_id})
    return {"ok": True}


def _normalize_override(r):
    return {
        "classId": r.get("class_id"),
        "date": str(r.get("meeting_date") or "")[:10],
        "studentEmail": str(r.get("student_email") or ""),
        "status": str(r.get("status") or ""),
        "reason": str(r.get("reason") or ""),
        "setBy": str(r.get("set_by") or ""),
        "setAt": str(r.get("set_at") or ""),
    }


def _op_override_list(body):
    class_id = _opt_int(body.get("classId"))
    if class_id is None:
        return {"ok": False, "error": "classId required"}
    parts = [("select", "*"), ("class_id", f"eq.{class_id}"), ("order", "meeting_date.desc"), ("limit", "2000")]
    since = str(body.get("since") or "").strip()
    if since:
        if not DATE_RE.match(since):
            return {"ok": False, "error": "invalid_date"}
        parts.append(("meeting_date", f"gte.{since}"))
    rows = _http_json("GET", f"{SUPABASE_URL}/rest/v1/{OVERRIDE_TABLE}?{parse.urlencode(parts)}", headers=_headers()) or []
    return {"ok": True, "rows": [_normalize_override(r) for r in rows]}


def _op_override_set(body, ctx):
    class_id = _opt_int(body.get("classId"))
    date = str(body.get("date") or "").strip()
    email = str(body.get("studentEmail") or "").strip().lower()
    status = str(body.get("status") or "").strip()
    reason = str(body.get("reason") or "").strip()
    if class_id is None or not DATE_RE.match(date) or not email:
        return {"ok": False, "error": "invalid_override"}
    if status not in OVERRIDE_STATUSES:
        return {"ok": False, "error": "invalid_status"}
    if len(reason) < 3:
        return {"ok": False, "error": "reason_required"}
    rq = parse.urlencode({"select": "student_email", "class_id": f"eq.{class_id}", "student_email": f"eq.{email}", "limit": "1"})
    if not (_http_json("GET", f"{SUPABASE_URL}/rest/v1/{ROSTER_TABLE}?{rq}", headers=_headers()) or []):
        return {"ok": False, "error": "not_on_roster"}
    payload = {
        "class_id": class_id, "meeting_date": date, "student_email": email, "status": status,
        "reason": reason[:300], "set_by": ctx["user"], "set_at": _now_iso(),
    }
    _http_json(
        "POST",
        f"{SUPABASE_URL}/rest/v1/{OVERRIDE_TABLE}?on_conflict=class_id,meeting_date,student_email",
        payload=payload,
        headers=_headers("resolution=merge-duplicates,return=minimal"),
    )
    _audit(ctx, "attendance_override_set", {"classId": class_id, "date": date, "student": email, "status": status, "reason": reason[:300]}, "medium")
    return {"ok": True, "row": _normalize_override(payload)}


def _op_override_clear(body, ctx):
    class_id = _opt_int(body.get("classId"))
    date = str(body.get("date") or "").strip()
    email = str(body.get("studentEmail") or "").strip().lower()
    if class_id is None or not DATE_RE.match(date) or not email:
        return {"ok": False, "error": "invalid_override"}
    q = parse.urlencode({"class_id": f"eq.{class_id}", "meeting_date": f"eq.{date}", "student_email": f"eq.{email}"})
    _http_json("DELETE", f"{SUPABASE_URL}/rest/v1/{OVERRIDE_TABLE}?{q}", headers=_headers("return=minimal"))
    _audit(ctx, "attendance_override_cleared", {"classId": class_id, "date": date, "student": email}, "medium")
    return {"ok": True}


def _class_roster_emails(class_id):
    q = parse.urlencode({"select": "student_email", "class_id": f"eq.{class_id}", "limit": "1000"})
    rows = _http_json("GET", f"{SUPABASE_URL}/rest/v1/{ROSTER_TABLE}?{q}", headers=_headers()) or []
    return {str(r.get("student_email") or "").strip().lower() for r in rows}


def _op_exam_report(body, ctx):
    """
    How many times each student's clipboard was cleared during an exam window. Counts only: the
    audit rows never held what was copied. A professor gets their own class's students; an admin
    gets everyone in the lab.
    """
    comlab = str(body.get("comlabId") or "").strip()
    since, until = str(body.get("since") or "").strip(), str(body.get("until") or "").strip()
    if not comlab or not since or not until:
        return {"ok": False, "error": "comlabId, since and until required"}
    allowed = None
    if ctx["role"] == "professor":
        allowed = _class_roster_emails(_opt_int(body.get("classId")))
        if not allowed:
            return {"ok": True, "rows": [], "totalAttempts": 0, "students": 0}
    q = parse.urlencode(
        [
            ("select", "actor_user_id,created_at,detail"),
            ("event_type", "eq.exam_clipboard_blocked"),
            ("created_at", f"gte.{since}"),
            ("created_at", f"lte.{until}"),
            ("workstation_id", f"ilike.*@{comlab}"),
            ("order", "created_at.asc"),
            ("limit", "5000"),
        ]
    )
    rows = _http_json("GET", f"{SUPABASE_URL}/rest/v1/{TABLE}?{q}", headers=_headers()) or []
    per = {}
    for r in rows:
        user = str(r.get("actor_user_id") or "").strip().lower()
        if allowed is not None and user not in allowed:
            continue
        try:
            n = max(1, int(json.loads(r.get("detail") or "{}").get("count", 1)))
        except (ValueError, TypeError, AttributeError):
            n = 1
        e = per.setdefault(user, {"userId": user, "attempts": 0, "events": 0, "firstAt": r.get("created_at"), "lastAt": r.get("created_at")})
        e["attempts"] += n
        e["events"] += 1
        e["lastAt"] = r.get("created_at")
    out = sorted(per.values(), key=lambda e: (-e["attempts"], e["userId"]))
    return {"ok": True, "rows": out, "totalAttempts": sum(e["attempts"] for e in out), "students": len(out)}


def _pseudonym(email):
    return "erased-" + hashlib.sha256(email.encode("utf-8")).hexdigest()[:12]


def _op_privacy_export(body, ctx):
    """Everything Runa holds about one person. Anyone can export their own; an admin can export anyone's."""
    email = ctx["user"] if ctx["role"] != "admin" else str(body.get("email") or ctx["user"]).strip().lower()
    if not email:
        return {"ok": False, "error": "invalid_request"}

    def get(table, filters, order=None, limit=5000):
        params = {"select": "*", "limit": str(limit), **filters}
        if order:
            params["order"] = order
        return _http_json("GET", f"{SUPABASE_URL}/rest/v1/{table}?{parse.urlencode(params)}", headers=_headers()) or []

    return {
        "ok": True,
        "email": email,
        "exportedAt": _now_iso(),
        "account": get(ACCOUNT_TABLE, {"email": f"eq.{email}"}, limit=1),
        "consents": get(CONSENT_TABLE, {"user_email": f"eq.{email}"}),
        "attendance": get(ATT_TABLE, {"student_email": f"eq.{email}"}, "time_in.desc"),
        "attendanceCorrections": get(OVERRIDE_TABLE, {"student_email": f"eq.{email}"}, "meeting_date.desc"),
        "rosterEntries": get(ROSTER_TABLE, {"student_email": f"eq.{email}"}),
        "auditEvents": get(TABLE, {"actor_user_id": f"eq.{email}"}, "created_at.desc"),
        "approvalRequests": get(APPROVALS_TABLE, {"requester_id": f"eq.{email}"}, "created_at.desc"),
    }


# --- approval requests in the privacy lifecycle (sprint task T-21) ----------------------------------
# An approval row can name a person in several places: requester_id, the action's payload (a target
# student, a vault path built from their address), the decision (decider, dispatch target, each PC's
# execution report) and comments. Erasure rewrites every mention to the same one-way alias used for
# audit rows, so approval ids, and the audit rows that point at them, stay linked. Free text the
# person wrote themselves (an escalated request) is removed. Retention deletes a request only when its
# whole life ended before the cutoff, so no kept audit row points at a deleted request and no open
# request is lost.

APPROVAL_PAGE = 1000
APPROVAL_SCAN_LIMIT = 20000


def _scrub(value, email, alias):
    """Every string inside a JSON value with the address (any letter case) replaced by the alias."""
    if isinstance(value, str):
        return re.sub(re.escape(email), alias, value, flags=re.IGNORECASE)
    if isinstance(value, list):
        return [_scrub(v, email, alias) for v in value]
    if isinstance(value, dict):
        return {k: _scrub(v, email, alias) for k, v in value.items()}
    return value


def _approval_rows(select, filters=None):
    """Approval rows in id order, in pages, up to APPROVAL_SCAN_LIMIT."""
    out = []
    for offset in range(0, APPROVAL_SCAN_LIMIT, APPROVAL_PAGE):
        params = {"select": select, "order": "id", "limit": str(APPROVAL_PAGE), "offset": str(offset), **(filters or {})}
        rows = _http_json("GET", f"{SUPABASE_URL}/rest/v1/{APPROVALS_TABLE}?{parse.urlencode(params)}", headers=_headers()) or []
        out.extend(rows)
        if len(rows) < APPROVAL_PAGE:
            break
    return out


def _pseudonymise_approvals(email, alias):
    """Rewrites every approval row that mentions the address; returns how many rows changed."""
    changed = 0
    for row in _approval_rows("id,requester_id,action,evidence,decision,comments"):
        if email not in json.dumps(row).lower():
            continue
        new = {k: _scrub(row.get(k), email, alias) for k in ("requester_id", "action", "evidence", "decision", "comments")}
        if str(row.get("requester_id") or "").strip().lower() == email:
            payload = (new.get("action") or {}).get("payload")
            if isinstance(payload, dict) and payload.get("prompt"):
                payload["prompt"] = "[erased]"
        _http_json(
            "PATCH",
            f"{SUPABASE_URL}/rest/v1/{APPROVALS_TABLE}?id=eq.{parse.quote(str(row.get('id')), safe='')}",
            payload=new,
            headers=_headers("return=minimal"),
        )
        changed += 1
    return changed


def _approval_ended_before(row, cutoff_ms):
    """Decided, and decided (and every reported execution) before the cutoff."""
    if row.get("status") not in ("approved", "rejected"):
        return False
    decision = row.get("decision") or {}
    times = [decision.get("decidedAt")] + [
        e.get("at") for e in ((decision.get("dispatch") or {}).get("executions") or []) if isinstance(e, dict)
    ]
    return all(isinstance(t, (int, float)) and not isinstance(t, bool) and t < cutoff_ms for t in times)


def _delete_ended_approvals(cutoff_iso):
    """Deletes approval requests whose whole life ended before the cutoff; returns how many."""
    cutoff_ms = datetime.fromisoformat(cutoff_iso).timestamp() * 1000
    doomed = [
        str(r.get("id"))
        for r in _approval_rows("id,status,decision", {"created_at": f"lt.{cutoff_iso}"})
        if _approval_ended_before(r, cutoff_ms)
    ]
    for i in range(0, len(doomed), 500):
        ids = ",".join('"' + x.replace('"', "") + '"' for x in doomed[i : i + 500])
        _http_json("DELETE", f"{SUPABASE_URL}/rest/v1/{APPROVALS_TABLE}?id=in.({ids})", headers=_headers("return=minimal"))
    return len(doomed)


def _op_privacy_erase(body, ctx):
    """
    Remove a person from Runa's records. Audit and attendance rows are kept for their security value
    but re-pointed at a one-way pseudonym; consent, account and roster entries are deleted. The
    free-text `detail` of old audit rows may still mention the address and is not rewritten.
    """
    email = str(body.get("email") or "").strip().lower()
    if not email or "@" not in email:
        return {"ok": False, "error": "invalid_email"}
    if email == ctx["user"]:
        return {"ok": False, "error": "cannot_erase_self"}
    alias, e = _pseudonym(email), parse.quote(email, safe="")
    counts = {}
    for label, table, column in (
        ("auditEvents", TABLE, "actor_user_id"),
        ("approvers", TABLE, "approver_user_id"),
        ("attendance", ATT_TABLE, "student_email"),
        ("attendanceCorrections", OVERRIDE_TABLE, "student_email"),
    ):
        done = _http_json("PATCH", f"{SUPABASE_URL}/rest/v1/{table}?{column}=eq.{e}", payload={column: alias}, headers=_headers("return=representation")) or []
        counts[label] = len(done)
    for label, table, column in (
        ("consents", CONSENT_TABLE, "user_email"),
        ("rosterEntries", ROSTER_TABLE, "student_email"),
        ("account", ACCOUNT_TABLE, "email"),
    ):
        gone = _http_json("DELETE", f"{SUPABASE_URL}/rest/v1/{table}?{column}=eq.{e}", headers=_headers("return=representation")) or []
        counts[label] = len(gone)
    counts["approvalRequests"] = _pseudonymise_approvals(email, alias)
    _audit(ctx, "privacy_erase", {"alias": alias, "counts": counts}, "high")
    return {"ok": True, "alias": alias, "counts": counts}


def _delete_older(table, column, cutoff_iso, key="id"):
    """Delete rows older than the cutoff in batches; returns how many."""
    total = 0
    for _ in range(40):  # at most 40 x 500 rows per call
        q = parse.urlencode({"select": key, column: f"lt.{cutoff_iso}", "limit": "500"})
        rows = _http_json("GET", f"{SUPABASE_URL}/rest/v1/{table}?{q}", headers=_headers()) or []
        if not rows:
            break
        ids = ",".join('"' + str(r[key]).replace('"', "") + '"' for r in rows)
        _http_json("DELETE", f"{SUPABASE_URL}/rest/v1/{table}?{key}=in.({ids})", headers=_headers("return=minimal"))
        total += len(rows)
        if len(rows) < 500:
            break
    return total


def _op_retention_sweep(body, ctx):
    """Delete audit events and attendance sessions older than N days (at least 30), and long-expired visitor codes."""
    try:
        raw = body.get("olderThanDays")
        days = 365 if raw is None else int(raw)
    except (TypeError, ValueError):
        return {"ok": False, "error": "invalid_days"}
    if days < 30:
        return {"ok": False, "error": "minimum_30_days"}
    cutoff = (datetime.now(timezone.utc) - timedelta(days=days)).isoformat()
    counts = {
        "auditEvents": _delete_older(TABLE, "created_at", cutoff),
        "attendance": _delete_older(ATT_TABLE, "time_in", cutoff),
        "visitorCodes": _delete_older(CODE_TABLE, "expires_at", (datetime.now(timezone.utc) - timedelta(days=7)).isoformat(), key="code"),
        "failedSignIns": _delete_older(FAILURE_TABLE, "at", (datetime.now(timezone.utc) - timedelta(days=2)).isoformat()),
        "approvalRequests": _delete_ended_approvals(cutoff),
    }
    _audit(ctx, "retention_sweep", {"olderThanDays": days, "counts": counts}, "high")
    return {"ok": True, "cutoff": cutoff, "counts": counts}


def _guard_attendance_list(body, ctx):
    if ctx["role"] != "professor":
        return None
    class_id = _opt_int(body.get("classId") or body.get("class_id"))
    if not _professor_owns_class(ctx, class_id):
        return {"ok": False, "error": "forbidden"}
    return None


def _guard_class_upsert(body, ctx):
    c = body.get("class")
    if ctx["role"] != "professor" or not isinstance(c, dict):
        return None
    # A professor can only create or edit classes under their own email.
    c["professorEmail"] = ctx["user"].lower()
    class_id = _opt_int(c.get("id"))
    if class_id is not None and not _professor_owns_class(ctx, class_id):
        return {"ok": False, "error": "forbidden"}
    # Exam mode, visitor codes and join codes in a lab follow from having a class there, so a professor
    # may create or move a class only into a lab where an administrator already gave them one.
    comlab = str(c.get("comlabId") or "").strip()
    q = parse.urlencode({"select": "id", "professor_email": f"eq.{c['professorEmail']}", "comlab_id": f"eq.{comlab}", "limit": "1"})
    if not comlab or not (_http_json("GET", f"{SUPABASE_URL}/rest/v1/{CLASS_TABLE}?{q}", headers=_headers()) or []):
        return {"ok": False, "error": "lab_not_assigned"}
    return None


def _guard_roster(body, ctx):
    if not _professor_owns_class(ctx, _opt_int(body.get("classId"))):
        return {"ok": False, "error": "forbidden"}
    return None


def _guard_class_ownership(class_id, ctx):
    return None if _professor_owns_class(ctx, class_id) else {"ok": False, "error": "forbidden"}


def lambda_handler(event, _context):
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

        refused = None
        if op == "attendance_list":
            refused = _guard_attendance_list(body, ctx)
        elif op == "class_upsert":
            refused = _guard_class_upsert(body, ctx)
        elif op in ("roster_list", "roster_replace"):
            refused = _guard_roster(body, ctx)
        elif op == "class_code_rotate":
            refused = _guard_class_ownership(_opt_int(body.get("classId")), ctx)
        elif op in ("class_exception_add", "attendance_override_list", "attendance_override_set", "attendance_override_clear", "exam_report"):
            refused = _guard_class_ownership(_opt_int(body.get("classId")), ctx) if (ctx["role"] == "professor" or op != "exam_report") else None
        elif op == "class_exception_remove":
            refused = _guard_class_ownership(_class_of(_opt_int(body.get("id"))), ctx)
        if refused:
            return _resp(403, refused)

        if op == "list":
            result = _op_list(int(body.get("limit", 200)), ctx, body.get("excludeTypes"), body.get("since"), body.get("before"))
        elif op == "insert":
            result = _op_insert(body.get("row"), ctx)
        elif op == "insert_late":
            result = _op_insert_late(body)
        elif op == "audit_for_users":
            result = _op_audit_for_users(body, ctx)
        elif op == "attendance_check_in":
            result = _op_attendance_check_in(body, ctx)
        elif op == "attendance_replay":
            result = _op_attendance_replay(body)
        elif op == "attendance_check_out":
            result = _op_attendance_check_out(body, ctx)
        elif op == "attendance_list":
            result = _op_attendance_list(body)
        elif op == "attendance_touch":
            result = _op_attendance_touch(body, ctx)
        elif op == "attendance_close_stale":
            result = _op_attendance_close_stale(body)
        elif op == "class_list":
            result = _op_class_list(body, ctx)
        elif op == "class_upsert":
            result = _op_class_upsert(body, ctx)
        elif op == "class_code_rotate":
            result = _op_class_code_rotate(body, ctx)
        elif op == "roster_list":
            result = _op_roster_list(body)
        elif op == "roster_replace":
            result = _op_roster_replace(body, ctx)
        elif op == "class_exception_add":
            result = _op_class_exception_add(body, ctx)
        elif op == "class_exception_remove":
            result = _op_class_exception_remove(body, ctx)
        elif op == "attendance_override_list":
            result = _op_override_list(body)
        elif op == "attendance_override_set":
            result = _op_override_set(body, ctx)
        elif op == "attendance_override_clear":
            result = _op_override_clear(body, ctx)
        elif op == "exam_report":
            result = _op_exam_report(body, ctx)
        elif op == "privacy_export":
            result = _op_privacy_export(body, ctx)
        elif op == "privacy_erase":
            result = _op_privacy_erase(body, ctx)
        elif op == "retention_sweep":
            result = _op_retention_sweep(body, ctx)
        else:
            return _resp(400, {"ok": False, "error": "unsupported_op"})
        status = 403 if result.get("error") == "forbidden" else 200
        return _resp(status, result)
    except Exception as e:
        # The detail goes to the log, not the caller: it can name tables, columns and the database host.
        print(f"[{op if 'op' in locals() else 'request'}] failed: {e}")
        return _resp(500, {"ok": False, "error": "server_error"})
