import base64
import hashlib
import hmac
import http.client
import json
import os
import time
from datetime import datetime, timezone
from urllib import error, parse, request

SUPABASE_URL = os.environ.get("SUPABASE_URL", "").strip().rstrip("/")
SUPABASE_SERVICE_ROLE_KEY = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "").strip()
TABLE = "approval_requests"

# Reading is filtered by role (see _visible_to) and only an admin may change a request's decision.
# A signed-in machine may append its own execution result to an approved request.
OP_ROLES = {
    "list": ("admin", "professor", "student"),
    "upsert": ("admin", "professor", "student"),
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


def _normalize_out(row):
    created_at = str(row.get("created_at", ""))
    return {
        "id": str(row.get("id", "")),
        "createdAt": created_at,
        "requesterId": str(row.get("requester_id", "")),
        "requesterRole": row.get("requester_role") if row.get("requester_role") in ("admin", "professor") else "student",
        "action": row.get("action") or {},
        "riskTier": str(row.get("risk_tier") or "high"),
        "evidence": row.get("evidence"),
        "status": str(row.get("status") or "pending"),
        "decision": row.get("decision"),
        "comments": row.get("comments"),
    }


def _visible_to(row, ctx):
    """
    What each role may read of the queue.
    Admins see everything. A professor sees only their own requests. A student sees their own requests
    plus approved actions addressed to them, their PC or their lab (the machine polls for these), with
    other people's evidence and comments removed.
    """
    role, me = ctx["role"], ctx["user"]
    if role == "admin":
        return row
    mine = str(row.get("requesterId") or "").strip().lower() == me
    if mine:
        return row
    if role != "student" or row.get("status") != "approved":
        return None
    dispatch = (row.get("decision") or {}).get("dispatch") or {}
    target = dispatch.get("target") or {}
    kind = target.get("kind")
    if kind == "user" and str(target.get("userId") or "").strip().lower() != me:
        return None
    if kind not in ("user", "station", "lab"):
        return None
    return {**row, "evidence": None, "comments": None}


def _op_list(limit: int, ctx):
    safe_limit = max(1, min(int(limit or 100), 500))
    q = parse.urlencode(
        {
            "select": "*",
            "order": "created_at.desc",
            "limit": safe_limit,
        }
    )
    url = f"{SUPABASE_URL}/rest/v1/{TABLE}?{q}"
    rows = _http_json("GET", url, headers=_headers()) or []
    normalized = [_normalize_out(r) for r in rows]
    visible = [v for v in (_visible_to(r, ctx) for r in normalized) if v is not None]
    return {"ok": True, "rows": visible}


def _existing_rows(ids):
    """id -> stored row (id, status, decision, comments) for the ids that already exist."""
    if not ids:
        return {}
    quoted = ",".join('"' + i.replace('"', "") + '"' for i in ids)
    q = parse.urlencode({"select": "id,status,decision,comments", "id": f"in.({quoted})"})
    rows = _http_json("GET", f"{SUPABASE_URL}/rest/v1/{TABLE}?{q}", headers=_headers()) or []
    return {str(r.get("id")): r for r in rows}


def _merge_own_executions(stored, incoming, me):
    """
    The decision stored for an approved request, plus any execution results the caller reports for
    THEIR OWN machine. Nothing else about the request can change. Returns the new decision, or None
    if there is nothing new to record.
    """
    if stored.get("status") != "approved":
        return None
    decision = dict(stored.get("decision") or {})
    dispatch = dict(decision.get("dispatch") or {})
    if not dispatch:
        return None
    have = list(dispatch.get("executions") or [])
    seen = {(str(e.get("userId") or "").lower(), e.get("at")) for e in have}
    claimed = ((incoming.get("decision") or {}).get("dispatch") or {}).get("executions") or []
    added = []
    for e in claimed:
        if not isinstance(e, dict) or str(e.get("userId") or "").strip().lower() != me:
            continue
        key = (me, e.get("at"))
        if key in seen:
            continue
        seen.add(key)
        added.append({
            "userId": me,
            "workstation": str(e.get("workstation") or "")[:60],
            "at": e.get("at"),
            "ok": bool(e.get("ok")),
            "message": str(e.get("message") or "")[:300],
        })
    if not added:
        return None
    dispatch["executions"] = have + added
    decision["dispatch"] = dispatch
    return decision


OPEN_STATUSES = ("pending", "info_requested")
STATUSES = OPEN_STATUSES + ("approved", "rejected")


def _same(a, b):
    return json.dumps(a, sort_keys=True) == json.dumps(b, sort_keys=True)


def _admin_decisions(candidates, known):
    """
    Applies an administrator's changes to requests that already exist. A decision only lands on a
    request that is still open in the database at that instant (a conditional update on its status),
    so two administrators cannot both decide one request, and a stale copy sent by a PC can neither
    reopen nor re-decide a decided one. Only the status, decision and comments change; what was asked
    stays as filed. Returns the ids that could not be applied.
    """
    conflicts = []
    for r in candidates:
        rid = str(r.get("id", ""))
        stored = known.get(rid)
        if stored is None:
            continue
        status = str(r.get("status") or "pending")
        unchanged = (
            status == stored.get("status")
            and _same(r.get("decision"), stored.get("decision"))
            and _same(r.get("comments"), stored.get("comments"))
        )
        if unchanged:
            continue
        if stored.get("status") not in OPEN_STATUSES or status not in STATUSES:
            conflicts.append(rid)
            continue
        applied = _http_json(
            "PATCH",
            f"{SUPABASE_URL}/rest/v1/{TABLE}?id=eq.{parse.quote(rid, safe='')}&status=eq.{parse.quote(str(stored.get('status')), safe='')}",
            payload={"status": status, "decision": r.get("decision"), "comments": r.get("comments")},
            headers=_headers("return=representation"),
        )
        if not applied:
            conflicts.append(rid)
    return conflicts


def _op_upsert(rows, ctx):
    if not isinstance(rows, list):
        return {"ok": False, "error": "rows must be an array"}
    is_admin = ctx["role"] == "admin"
    candidates = [r for r in rows[-500:] if isinstance(r, dict)]
    conflicts = []

    if is_admin:
        known = _existing_rows([str(r.get("id", "")) for r in candidates if r.get("id")])
        conflicts = _admin_decisions(candidates, known)
        candidates = [r for r in candidates if r.get("id") and str(r.get("id")) not in known]
    else:
        # Machines re-send the whole queue they last read, so most incoming rows are unchanged
        # copies. A non-admin may ADD requests (forced to pending, under their own identity). For a
        # request that already exists, the only thing they may add is their own machine's execution
        # result; the decision itself is left exactly as stored.
        known = _existing_rows([str(r.get("id", "")) for r in candidates if r.get("id")])
        fresh = []
        for r in candidates:
            rid = str(r.get("id", ""))
            if not rid:
                continue
            if rid in known:
                merged = _merge_own_executions(known[rid], r, ctx["user"])
                if merged is not None:
                    _http_json(
                        "PATCH",
                        f"{SUPABASE_URL}/rest/v1/{TABLE}?id=eq.{parse.quote(rid, safe='')}",
                        payload={"decision": merged},
                        headers=_headers("return=minimal"),
                    )
                continue
            if str(r.get("requesterId", "")).strip().lower() != ctx["user"]:
                continue
            fresh.append(
                {
                    **r,
                    "requesterRole": ctx["role"],
                    "status": "pending",
                    "decision": None,
                    "comments": None,
                }
            )
        candidates = fresh

    payload = []
    for r in candidates:
        payload.append(
            {
                "id": str(r.get("id", "")),
                "created_at": _to_iso(r.get("createdAt")),
                "requester_id": str(r.get("requesterId", "")),
                "requester_role": r.get("requesterRole") if r.get("requesterRole") in ("admin", "professor") else "student",
                "action": r.get("action") or {},
                "risk_tier": str(r.get("riskTier") or "high"),
                "evidence": r.get("evidence"),
                "status": str(r.get("status") or "pending"),
                "decision": r.get("decision"),
                "comments": r.get("comments"),
            }
        )
    if payload:
        url = f"{SUPABASE_URL}/rest/v1/{TABLE}"
        _http_json(
            "POST",
            url,
            payload=payload,
            headers=_headers("resolution=merge-duplicates,return=minimal"),
        )
    return {"ok": True, "conflicts": conflicts}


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
        if op == "list":
            result = _op_list(int(body.get("limit", 100)), ctx)
        elif op == "upsert":
            result = _op_upsert(body.get("rows"), ctx)
        else:
            return _resp(400, {"ok": False, "error": "unsupported_op"})
        return _resp(200, result)
    except Exception as e:
        # The detail goes to the log, not the caller: it can name tables, columns and the database host.
        print(f"[{op if 'op' in locals() else 'request'}] failed: {e}")
        return _resp(500, {"ok": False, "error": "server_error"})
