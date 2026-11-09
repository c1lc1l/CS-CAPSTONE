"""
A local stand-in for the cloud, for tests only: the REAL Lambda handlers on top of a small in-memory
database that answers the PostgREST calls they make, with the same unique indexes as the migrations.

Used three ways:
  - test_workflows.py calls the handlers directly;
  - scripts/workload_sim.py counts the database calls each operation really makes;
  - `python aws/lambda/local_cloud.py <port>` serves them over HTTP for the packaged end-to-end test.

Nothing here reaches AWS or Supabase, and all identities are synthetic. A pass against this proves how
the handlers behave against this stand-in. It is not evidence about the deployed cloud.
"""

from __future__ import annotations

import importlib.util
import itertools
import json
import os
import re
import sys
import threading
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib import parse

HERE = Path(__file__).resolve().parent
KEY = "local-test-key-not-a-real-one"
SECRET = "local-test-token-secret"
ADMIN_EMAIL = "admin.one@pcu.edu.ph"
PASSPHRASE = "local test passphrase"

PRIMARY_KEYS = {
    "stations": "hostname",
    "blocked_domains": "domain",
    "accounts": "email",
    "exam_mode": "comlab_id",
    "approval_requests": "id",
    "access_codes": "code",
}
# (table, columns, index name, only when this column is set)
UNIQUE = [
    ("stations", ("comlab_id", "pc_label"), "uq_stations_assigned_label", "assigned_at"),
    ("lab_attendance_sessions", ("client_op_id",), "uq_attendance_client_op", "client_op_id"),
    ("audit_log", ("client_op_id",), "uq_audit_client_op", "client_op_id"),
    ("class_roster", ("class_id", "student_email"), "class_roster_key", None),
    ("classes", ("join_code",), "classes_join_code_key", "join_code"),
    ("classes", ("faculty_code",), "classes_faculty_code_key", "faculty_code"),
]
DEFAULT_TIME = {"auth_failures": "at", "audit_log": "created_at", "classes": "created_at", "blocked_domains": "created_at"}


def _when(v):
    try:
        d = datetime.fromisoformat(str(v).replace("Z", "+00:00"))
        return d if d.tzinfo else d.replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def _compare(a, b):
    """-1, 0 or 1, comparing as times or numbers when both sides are."""
    ta, tb = _when(a), _when(b)
    if ta and tb:
        return (ta > tb) - (ta < tb)
    try:
        fa, fb = float(a), float(b)
        return (fa > fb) - (fa < fb)
    except (TypeError, ValueError):
        sa, sb = str(a), str(b)
        return (sa > sb) - (sa < sb)


def _split_list(text):
    """The items of `a,"b,c",d`."""
    out, cur, quoted = [], "", False
    for ch in text:
        if ch == '"':
            quoted = not quoted
        elif ch == "," and not quoted:
            out.append(cur)
            cur = ""
        else:
            cur += ch
    out.append(cur)
    return out


def _matches(value, expr):
    negate = expr.startswith("not.")
    if negate:
        expr = expr[4:]
    op, _, arg = expr.partition(".")
    if op == "eq":
        ok = value is not None and str(value) == arg
    elif op == "neq":
        ok = value is not None and str(value) != arg
    elif op == "is":
        ok = value is None if arg == "null" else str(value).lower() == arg
    elif op == "in":
        ok = value is not None and str(value) in _split_list(arg.strip("()"))
    elif op in ("lt", "lte", "gt", "gte"):
        if value is None:
            ok = False
        else:
            c = _compare(value, arg)
            ok = {"lt": c < 0, "lte": c <= 0, "gt": c > 0, "gte": c >= 0}[op]
    elif op == "ilike":
        ok = value is not None and re.fullmatch(re.escape(arg).replace(r"\*", ".*"), str(value), re.I) is not None
    else:
        raise RuntimeError(f"supabase_http_400: unsupported filter {expr}")
    return ok != negate


def _group(row, text, want_all):
    results = []
    for term in _split_list(text.strip("()")):
        col, _, expr = term.partition(".")
        results.append(_matches(row.get(col), expr))
    return all(results) if want_all else any(results)


class FakeSupabase:
    """Stands in for each handler's _http_json."""

    def __init__(self):
        self.tables: dict[str, list[dict]] = {}
        self.ids = itertools.count(1)
        self.calls = 0
        self.down = False

    def rows(self, table):
        return self.tables.setdefault(table, [])

    def insert(self, table, **row):
        row.setdefault("id", next(self.ids))
        self.rows(table).append(row)
        return row

    def _select(self, table, query):
        out = list(self.rows(table))
        limit = None
        order = None
        for key, val in query:
            if key == "select" or key == "on_conflict":
                continue
            if key == "limit":
                limit = int(val)
            elif key == "order":
                order = val
            elif key == "or":
                out = [r for r in out if _group(r, val, False)]
            elif key == "and":
                out = [r for r in out if _group(r, val, True)]
            else:
                out = [r for r in out if _matches(r.get(key), val)]
        if order:
            for part in reversed(order.split(",")):
                col, _, way = part.partition(".")
                out.sort(key=lambda r: str(r.get(col) or ""), reverse=way == "desc")
        return out[:limit] if limit is not None else out

    def _conflict(self, table, row, ignoring=None):
        """Raises as Postgres would if `row` breaks a unique index."""
        for t, cols, name, when in UNIQUE:
            if t != table or (when and row.get(when) is None):
                continue
            for other in self.rows(table):
                if other is ignoring or (when and other.get(when) is None):
                    continue
                if all(str(other.get(c)) == str(row.get(c)) for c in cols):
                    raise RuntimeError(f'supabase_http_409: duplicate key value violates unique constraint "{name}"')

    def _existing(self, table, row, on_conflict):
        col = on_conflict or PRIMARY_KEYS.get(table)
        if not col or row.get(col) is None:
            return None
        return next((r for r in self.rows(table) if str(r.get(col)) == str(row.get(col))), None)

    def __call__(self, method, url, payload=None, headers=None):
        self.calls += 1
        if self.down:
            raise RuntimeError("supabase_http_503: database unavailable")
        parts = parse.urlsplit(url)
        table = parts.path.rsplit("/", 1)[-1]
        query = parse.parse_qsl(parts.query, keep_blank_values=True)
        prefer = str((headers or {}).get("Prefer") or "")
        want = "return=representation" in prefer
        if method == "GET":
            return [dict(r) for r in self._select(table, query)]
        if method == "POST":
            on_conflict = dict(query).get("on_conflict")
            written = []
            for incoming in payload if isinstance(payload, list) else [payload]:
                row = dict(incoming)
                existing = self._existing(table, row, on_conflict)
                if existing is not None:
                    if "ignore-duplicates" in prefer:
                        continue
                    if "merge-duplicates" in prefer:
                        self._conflict(table, {**existing, **row}, ignoring=existing)
                        existing.update(row)
                        written.append(existing)
                        continue
                    raise RuntimeError(f"supabase_http_409: duplicate key in {table}")
                self._conflict(table, row)
                row.setdefault("id", next(self.ids))
                if table in DEFAULT_TIME:
                    row.setdefault(DEFAULT_TIME[table], datetime.now(timezone.utc).isoformat())
                self.rows(table).append(row)
                written.append(row)
            return [dict(r) for r in written] if want else None
        if method == "PATCH":
            hit = self._select(table, query)
            for r in hit:
                self._conflict(table, {**r, **payload}, ignoring=r)
                r.update(payload)
            return [dict(r) for r in hit] if want else None
        if method == "DELETE":
            hit = self._select(table, query)
            self.tables[table] = [r for r in self.rows(table) if not any(r is h for h in hit)]
            return [dict(r) for r in hit] if want else None
        raise RuntimeError(f"supabase_http_405: {method}")


def _load(name, env):
    saved = {k: os.environ.get(k) for k in env}
    os.environ.update(env)
    try:
        spec = importlib.util.spec_from_file_location(f"{name}_local", HERE / f"{name}.py")
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        return mod
    finally:
        for k, v in saved.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v


class LocalCloud:
    """The four real handlers sharing one in-memory database."""

    def __init__(self, local_now=None):
        env = {
            "SUPABASE_URL": "https://local.invalid",
            "SUPABASE_SERVICE_ROLE_KEY": "local",
            "RUNA_API_KEY": KEY,
            "RUNA_TOKEN_SECRET": SECRET,
            "RUNA_ADMIN_PASSPHRASE": PASSPHRASE,
            "RUNA_BOOTSTRAP_ADMINS": ADMIN_EMAIL,
            "GROQ_API_KEY": "local",
        }
        self.db = FakeSupabase()
        self.handlers = {
            "audit": _load("runa_audit_handler", env),
            "policy": _load("runa_policy_handler", env),
            "approvals": _load("runa_approvals_handler", env),
            "ai": _load("runa_ai_task_handler", env),
        }
        for name in ("audit", "policy", "approvals"):
            self.handlers[name]._http_json = self.db
        if local_now is not None:
            self.handlers["policy"]._local_now = local_now
        self.kb_roles: list[str] = []
        ai = self.handlers["ai"]

        def kb(role):
            self.kb_roles.append(role)
            return []

        ai._kb_fetch_chunks = kb

        class Answer:
            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False

            def read(self):
                return json.dumps({"choices": [{"message": {"content": "Here is a study outline."}}]}).encode()

        ai.request.urlopen = lambda req, timeout=None: Answer()

    def call(self, fn, body, token=None, key=KEY, ip="203.0.113.7"):
        headers = {}
        if key:
            headers["x-runa-key"] = key
        if token:
            headers["x-runa-token"] = token
        event = {"requestContext": {"http": {"method": "POST", "sourceIp": ip}}, "headers": headers, "body": json.dumps(body)}
        res = self.handlers[fn].lambda_handler(event, None)
        return res["statusCode"], json.loads(res["body"])

    def seed_lab(self, comlab, professor, name, hostnames, code_suffix, days=(0, 1, 2, 3, 4, 5, 6), roster=()):
        """One class in one lab, its assigned PCs and its roster. Returns the class row."""
        for i, host in enumerate(hostnames, 1):
            self.db.insert(
                "stations", hostname=host, comlab_id=comlab, pc_label=f"PC-{i:02d}", assigned_by=ADMIN_EMAIL,
                assigned_at="2026-10-01T00:00:00+00:00", last_seen_at=None, machine_guid=f"guid-{host}",
            )
        cls = self.db.insert(
            "classes", course_code=f"CS{comlab}", section="A", subject="Pilot", professor_email=professor, professor_name=name,
            comlab_id=comlab, days=list(days), start_time="00:00:00", end_time="23:59:00", late_grace_min=15,
            term="", term_start=None, term_end=None, join_code=f"JN{code_suffix}", faculty_code=f"FC{code_suffix}",
        )
        for i, email in enumerate(roster, 1):
            self.db.insert("class_roster", class_id=cls["id"], student_email=email, student_no=f"{comlab}-{i:04d}", full_name=email.split("@")[0])
        return cls


def serve(port):
    """HTTP front for the packaged test. Control routes start with /__ and exist only here."""
    cloud = LocalCloud()
    lock = threading.Lock()
    state = {"throttle": 0, "requests": [], "offline": False, "failOps": []}
    roster_a = [f"student.a{i}@pcu.edu.ph" for i in range(1, 6)]
    roster_b = [f"student.b{i}@pcu.edu.ph" for i in range(1, 6)]

    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, *a):
            pass

        def _send(self, status, body):
            raw = json.dumps(body).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def do_GET(self):
            if self.path == "/__state":
                with lock:
                    return self._send(200, {"tables": cloud.db.tables, "requests": state["requests"], "kbRoles": cloud.kb_roles})
            self._send(404, {"ok": False})

        def do_POST(self):
            raw = self.rfile.read(int(self.headers.get("content-length") or 0))
            if self.path == "/__control":
                c = json.loads(raw or b"{}")
                with lock:
                    if "throttle" in c:
                        state["throttle"] = int(c["throttle"])
                    if "failOps" in c:
                        state["failOps"] = list(c["failOps"])
                    if "offline" in c:
                        state["offline"] = bool(c["offline"])
                    if "supabaseDown" in c:
                        cloud.db.down = bool(c["supabaseDown"])
                    if "seedStation" in c:
                        s = c["seedStation"]
                        cloud.db.insert("stations", hostname=s["hostname"], comlab_id=s["comlabId"], pc_label=s["label"], assigned_by=ADMIN_EMAIL, assigned_at="2026-10-01T00:00:00+00:00", last_seen_at=None, machine_guid="")
                    # Rows the real handlers cannot create on demand, such as check-ins on past days.
                    for row in c.get("insert", {}).get("rows", []):
                        cloud.db.insert(c["insert"]["table"], **row)
                    if "seedLabs" in c:
                        cloud.seed_lab("08", "prof.a@pcu.edu.ph", "Prof. A", [], "A234", roster=roster_a)
                        cloud.seed_lab("09", "prof.b@pcu.edu.ph", "Prof. B", ["LAB09-PC01"], "B234", roster=roster_b)
                return self._send(200, {"ok": True})
            fn = self.path.strip("/")
            if fn not in cloud.handlers:
                return self._send(404, {"ok": False})
            with lock:
                body = json.loads(raw or b"{}")
                state["requests"].append({"fn": fn, "op": body.get("op", ""), "token": bool(self.headers.get("x-runa-token"))})
                if state["offline"]:
                    self.close_connection = True
                    self.connection.close()
                    return None
                if body.get("op") in state["failOps"]:
                    return self._send(500, {"ok": False, "error": "server_error"})
                if state["throttle"] > 0:
                    state["throttle"] -= 1
                    return self._send(429, {"message": "Too Many Requests"})
                event = {
                    "requestContext": {"http": {"method": "POST", "sourceIp": self.client_address[0]}},
                    "headers": {k.lower(): v for k, v in self.headers.items()},
                    "body": raw.decode("utf-8"),
                }
                res = cloud.handlers[fn].lambda_handler(event, None)
            self.send_response(res["statusCode"])
            out = res["body"].encode()
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(out)))
            self.end_headers()
            self.wfile.write(out)

    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    print(f"local cloud on {server.server_address[1]}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    serve(int(sys.argv[1]) if len(sys.argv) > 1 else 0)
