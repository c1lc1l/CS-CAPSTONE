"""
A reproducible workload model of the pilot, for planning. It is a SIMULATION, not a measurement of AWS.

    python scripts/workload_sim.py                 all scenarios, printed and written to JSON
    python scripts/workload_sim.py --out FILE

What is real: every request runs through the real Lambda handlers (aws/lambda/local_cloud.py), so the
authorization, the attendance rows and the number of database calls per operation are what the code does.
What is assumed, and stated in the report: the time per database call, the cold-start share, the
concurrency limit, and how people behave. Time is simulated from a fixed seed, so a run repeats exactly.

A request that finds the concurrency limit full is answered 429 and never runs, as Lambda does. Clients
follow the schedules and retry rules in the app (`SCHEDULES` below mirrors electron/main.ts,
electron/cloudScheduler.ts and the renderer's polls; update it when they change).
"""

from __future__ import annotations

import argparse
import heapq
import json
import logging
import random
import sys
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "aws" / "lambda"))

from local_cloud import ADMIN_EMAIL, PASSPHRASE, LocalCloud  # noqa: E402

CALL_MS = 60          # assumed: one Supabase round trip from a warm Lambda
BASE_MS = 25          # assumed: Lambda overhead per invocation
COLD_MS = 900         # assumed: added to a cold start
COLD_SHARE = 0.03     # assumed: share of invocations that start cold
AI_MS = 2500          # assumed: model provider time for an assistant answer
LIMIT = 10            # the last recorded account limit; the real value must be read from AWS
RUN_S = 30 * 60
MONDAY_10AM = datetime(2026, 10, 12, 10, 0)

# Seconds between calls while signed in: (name, fn, body, every). rc.1 is the previous release, kept for comparison.
SCHEDULES = {
    "rc.1": {
        "student": [("exam", "policy", {"op": "get_exam_mode", "comlabId": "@lab"}, 15), ("dispatch", "approvals", {"op": "list", "limit": 100}, 20), ("blocklist", "policy", {"op": "list_blocked_domains"}, 60), ("station", "policy", {"op": "station_get", "hostname": "@host"}, 120), ("mine", "approvals", {"op": "list", "limit": 100}, 30), ("panel", "audit", {"op": "list", "limit": 200}, 30)],
        "professor": [("class", "audit", {"op": "attendance_list", "classId": "@class"}, 15), ("class2", "audit", {"op": "roster_list", "classId": "@class"}, 15), ("exam", "policy", {"op": "get_exam_mode", "comlabId": "@lab"}, 15), ("risk", "audit", {"op": "audit_for_users", "emails": []}, 15), ("codes", "policy", {"op": "access_code_list"}, 30)],
        "admin": [("a1", "audit", {"op": "list", "limit": 500}, 15), ("a2", "audit", {"op": "attendance_list"}, 15), ("a3", "audit", {"op": "class_list"}, 15), ("a4", "policy", {"op": "station_list"}, 15), ("a5", "approvals", {"op": "list", "limit": 100}, 10), ("a6", "policy", {"op": "list_blocked_domains"}, 15), ("a7", "policy", {"op": "get_exam_mode", "comlabId": "08"}, 15), ("a8", "policy", {"op": "get_exam_mode", "comlabId": "09"}, 15), ("a9", "audit", {"op": "list", "limit": 200}, 30), ("a10", "approvals", {"op": "list", "limit": 500}, 30)],
        "jitter": 0.0, "gate": 10**6, "reuse_s": 0.0, "read_retries": 3, "cooldown": False, "burst_phase": True,
    },
    "rc.2": {
        "student": [("exam", "policy", {"op": "get_exam_mode", "comlabId": "@lab"}, 20), ("dispatch", "approvals", {"op": "list", "limit": 100}, 30), ("blocklist", "policy", {"op": "list_blocked_domains"}, 60), ("station", "policy", {"op": "station_get", "hostname": "@host"}, 120), ("mine", "approvals", {"op": "list", "limit": 100}, 30), ("panel", "audit", {"op": "list", "limit": 200}, 30)],
        "professor": [("class", "audit", {"op": "attendance_list", "classId": "@class"}, 15), ("class2", "audit", {"op": "roster_list", "classId": "@class"}, 15), ("exam", "policy", {"op": "get_exam_mode", "comlabId": "@lab"}, 15), ("risk", "audit", {"op": "audit_for_users", "emails": []}, 15), ("codes", "policy", {"op": "access_code_list"}, 30)],
        "admin": [("a1", "audit", {"op": "list", "limit": 500}, 15), ("a2", "audit", {"op": "attendance_list"}, 15), ("a3", "audit", {"op": "class_list"}, 15), ("a4", "policy", {"op": "station_list"}, 15), ("a5", "approvals", {"op": "list", "limit": 100}, 15), ("a6", "policy", {"op": "list_blocked_domains"}, 15), ("a7", "policy", {"op": "get_exam_mode", "comlabId": "08"}, 15), ("a8", "policy", {"op": "get_exam_mode", "comlabId": "09"}, 15), ("a9", "audit", {"op": "list", "limit": 200}, 30), ("a10", "approvals", {"op": "list", "limit": 500}, 30)],
        "jitter": 0.1, "gate": 3, "reuse_s": 3.0, "read_retries": 1, "cooldown": True, "burst_phase": False,
    },
}
WRITE_RETRIES = 3


@dataclass
class Totals:
    requests: int = 0
    ran: int = 0
    throttled: int = 0
    retries: int = 0
    gave_up: int = 0
    errors: int = 0
    durations: list = field(default_factory=list)
    peak: int = 0
    samples: list = field(default_factory=list)


class Done:
    """What to do with a request's final outcome, and how many retries it has used."""

    def __init__(self, fn=None):
        self.fn = fn or (lambda *a: None)
        self.attempt = 0

    def __call__(self, *a):
        self.fn(*a)


class Sim:
    def __init__(self, pcs, build, seed=7, limit=LIMIT, synchronized=True, ai_share=0.25, call_ms=CALL_MS):
        self.rng = random.Random(seed)
        self.call_ms = call_ms
        self.sched = SCHEDULES[build]
        self.limit = limit
        self.synchronized = synchronized
        self.ai_share = ai_share
        self.t = Totals()
        self.queue = []
        self.seq = 0
        self.running = 0
        self.cloud = LocalCloud(local_now=lambda: MONDAY_10AM)
        self.db = self.cloud.db
        self.expected_open = {}
        self.signin_ok = 0
        self.signin_refused = 0
        half = (pcs + 1) // 2
        self.students = []
        self.classes = {}
        for lab, n, suffix, prof in (("08", half, "A234", "prof.a@pcu.edu.ph"), ("09", pcs - half, "B234", "prof.b@pcu.edu.ph")):
            hosts = [f"LAB{lab}-PC{i + 1:02d}" for i in range(n)]
            roster = [f"s{lab}.{i + 1}@pcu.edu.ph" for i in range(n)]
            cls = self.cloud.seed_lab(lab, prof, prof, hosts, suffix, roster=roster)
            self.classes[lab] = cls
            self.students += [{"lab": lab, "host": h, "email": e, "cls": cls, "token": None, "cool_until": 0.0, "streak": 0, "busy": 0, "cache": {}} for h, e in zip(hosts, roster)]
        self.staff = []

    def at(self, when, fn, *args):
        self.seq += 1
        heapq.heappush(self.queue, (when, self.seq, fn, args))

    def duration(self, calls, ai=False):
        ms = BASE_MS + calls * self.call_ms + (AI_MS if ai else 0)
        if self.rng.random() < COLD_SHARE:
            ms += COLD_MS
        return ms / 1000.0

    def invoke(self, now, fn, body, token, retries, done):
        """One attempt, with the app's retry rule behind it. `done(ok, body)` gets the final outcome."""
        self.t.requests += 1
        if self.running >= self.limit:
            self.t.throttled += 1
            if done.attempt < retries:
                wait = 0.5 * 2 ** done.attempt + self.rng.random() * 0.4
                done.attempt += 1
                self.t.retries += 1
                self.at(now + wait, self.invoke, fn, body, token, retries, done)
            else:
                self.t.gave_up += 1
                self.at(now, done, False, {"error": "server_busy"})
            return
        before = self.db.calls
        status, answer = self.cloud.call(fn, body, token=token, ip="198.51.100.9")
        took = self.duration(self.db.calls - before, ai=fn == "ai")
        self.t.ran += 1
        self.t.durations.append(took)
        if status >= 500:
            self.t.errors += 1
        self.running += 1
        self.t.peak = max(self.t.peak, self.running)

        def finish(when):
            self.running -= 1
            done(when, status < 400 and answer.get("ok", True) is not False, answer)

        self.at(now + took, lambda when: finish(when))

    def client(self, who, now, name, fn, body, every):
        """A polling loop: read gate, sharing and cool-down follow cloudCall when the build has them."""
        real = {k: (who.get("lab") if v == "@lab" else who.get("host") if v == "@host" else who.get("cls", {}).get("id") if v == "@class" else v) for k, v in body.items()}
        again = lambda t: self.at(t + every * (1 + (self.rng.random() * 2 - 1) * self.sched["jitter"]), self.poll, who, name, fn, body, every)
        s = self.sched
        key = json.dumps([fn, real], sort_keys=True)
        hit = who["cache"].get(key)
        if s["cooldown"] and now < who["cool_until"]:
            return again(now)
        if s["reuse_s"] and hit is not None and now - hit < s["reuse_s"]:
            return again(now)
        if who["busy"] >= s["gate"]:
            return self.at(now + 0.2, self.poll, who, name, fn, body, every)
        who["busy"] += 1

        def done(when, ok=False, answer=None):
            who["busy"] -= 1
            if ok:
                who["cache"][key] = when
                who["streak"] = 0
            elif (answer or {}).get("error") == "server_busy" and s["cooldown"]:
                who["streak"] += 1
                who["cool_until"] = when + min(120, 15 * 2 ** (who["streak"] - 1)) * (1 + 0.25 * self.rng.random())
            again(when)

        self.invoke(now, fn, real, who["token"], s["read_retries"], Done(done))

    def poll(self, now, who, name, fn, body, every):
        if who.get("token") and now < RUN_S:
            self.client(who, now, name, fn, body, every)

    def sign_in(self, now, st):
        body = {"op": "auth_class_code", "code": st["cls"]["join_code"], "identity": st["email"], "comlabId": st["lab"], "hostname": st["host"], "machineGuid": f"guid-{st['host']}"}

        def done(when, ok=False, answer=None):
            if ok and (answer or {}).get("token"):
                st["token"] = answer["token"]
                self.signin_ok += 1
                self.check_in(when, st)
                for name, fn, b, every in self.sched["student"]:
                    self.at(when + self.phase(every), self.poll, st, name, fn, b, every)
                self.at(when + 300 + self.rng.random() * 30, self.heartbeat, st)
                if self.rng.random() < self.ai_share:
                    self.at(when + self.rng.random() * 600, self.ask, st)
            else:
                self.signin_refused += 1
                self.at(when + 3 + self.rng.random() * 5, self.sign_in, st)  # the student presses the button again

        self.invoke(now, "policy", body, None, WRITE_RETRIES, Done(done))

    def phase(self, every):
        return 0.0 if self.sched["burst_phase"] else self.rng.random() * every

    def check_in(self, now, st, tries=0):
        op_id = f"op-{st['email']}"
        self.expected_open[st["email"]] = op_id

        def done(when, ok=False, answer=None):
            if not ok and tries < 40:  # kept on the PC and replayed by the queue every 2 minutes; same op id
                self.at(when + 120, self.check_in, st, tries + 1)

        self.invoke(now, "audit", {"op": "attendance_check_in", "opId": op_id}, st["token"], WRITE_RETRIES, Done(done))

    def heartbeat(self, now, st):
        if now >= RUN_S:
            return
        self.invoke(now, "audit", {"op": "insert", "row": {"eventType": "presence_heartbeat", "actorUserId": st["email"], "actorRole": "student", "createdAt": 1793900000000 + int(now * 1000), "rowHash": f"{st['email']}{now}"}}, st["token"], WRITE_RETRIES, Done())
        self.invoke(now, "audit", {"op": "attendance_touch"}, st["token"], WRITE_RETRIES, Done())
        self.at(now + 300, self.heartbeat, st)

    def ask(self, now, st):
        if now < RUN_S:
            self.invoke(now, "ai", {"prompt": "Help me outline my report", "useKnowledgeBase": False}, st["token"], WRITE_RETRIES, Done())
            self.at(now + 300 + self.rng.random() * 300, self.ask, st)

    def staff_client(self, role, token, lab=None):
        who = {"role": role, "token": token, "lab": lab, "cls": self.classes.get(lab, {}), "host": "", "cool_until": 0.0, "streak": 0, "busy": 0, "cache": {}}
        self.staff.append(who)
        for name, fn, b, every in self.sched[role]:
            self.at(self.phase(every), self.poll, who, name, fn, b, every)

    def sample(self, now):
        self.t.samples.append(self.running)
        if now < RUN_S:
            self.at(now + 1, self.sample)

    def run(self):
        admin = self.cloud.call("policy", {"op": "auth_admin", "email": ADMIN_EMAIL, "passphrase": PASSPHRASE, "hostname": "ADMIN-PC"})[1]["token"]
        self.staff_client("admin", admin)
        for lab, cls in self.classes.items():
            prof = self.cloud.call("policy", {"op": "auth_class_code", "code": cls["faculty_code"], "comlabId": lab})[1]["token"]
            self.staff_client("professor", prof, lab)
        for st in self.students:
            self.at(5 + (self.rng.random() * 2 if self.synchronized else self.rng.random() * 120), self.sign_in, st)
        self.at(0, self.sample)
        while self.queue:
            when, _seq, fn, args = heapq.heappop(self.queue)
            if when > RUN_S + 60:
                break
            fn(when, *args)
        return self.report()

    def report(self):
        t = self.t
        d = sorted(t.durations) or [0]
        rows = self.db.rows("lab_attendance_sessions")
        by_student = {}
        for r in rows:
            by_student.setdefault(r["student_email"], []).append(r)
        missing = [s["email"] for s in self.students if s["token"] and s["email"] not in by_student]
        doubled = [e for e, v in by_student.items() if len(v) > 1]
        wrong = [r for r in rows if not any(s["email"] == r["student_email"] and s["lab"] == r["comlab_id"] and s["cls"]["id"] == r.get("class_id") for s in self.students)]
        return {
            "requests": t.requests,
            "requestsPerSecond": round(t.requests / RUN_S, 2),
            "invocations": t.ran,
            "peakConcurrency": t.peak,
            "busySeconds": sum(1 for s in t.samples if s >= self.limit),
            "meanConcurrency": round(sum(t.samples) / max(1, len(t.samples)), 2),
            "durationP50Ms": round(d[len(d) // 2] * 1000),
            "durationP95Ms": round(d[int(len(d) * 0.95)] * 1000),
            "throttleRatePct": round(100 * t.throttled / max(1, t.requests), 2),
            "retries": t.retries,
            "gaveUp": t.gave_up,
            "serverErrors": t.errors,
            "signedIn": self.signin_ok,
            "signInRetries": self.signin_refused,
            "attendanceRows": len(rows),
            "attendanceMissing": len(missing),
            "attendanceDuplicated": len(doubled),
            "attendanceWrongPlace": len(wrong),
        }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", default=str(ROOT / "docs" / "demo-preflight" / "workload-simulation.json"))
    args = parser.parse_args()
    logging.disable(logging.CRITICAL)  # the AI handler logs every request
    results = []
    # The first two rows of scenarios are the plan; the rest show where it stops holding.
    for build, limit, call_ms, sizes in (
        ("rc.1", LIMIT, CALL_MS, (2, 4, 10, 20)),
        ("rc.2", LIMIT, CALL_MS, (2, 4, 10, 20)),
        ("rc.2", LIMIT, 150, (10, 20)),
        ("rc.2", LIMIT, 300, (10, 20)),
        ("rc.2", 4, CALL_MS, (10, 20)),
        ("rc.2", 2, 150, (20,)),
    ):
        for pcs in sizes:
            results.append({"build": build, "studentPcs": pcs, "staffClients": 3, "limit": limit, "callMs": call_ms, **Sim(pcs, build, limit=limit, call_ms=call_ms).run()})
    print(f"{'build':6}{'lim':>4}{'dbms':>5}{'PCs':>4}{'rps':>7}{'peak':>6}{'meanC':>7}{'p95ms':>7}{'429%':>7}{'retry':>7}{'gaveUp':>7}{'5xx':>5}{'in':>4}{'att':>4}{'miss':>5}{'dup':>4}{'bad':>4}")
    for r in results:
        print(f"{r['build']:6}{r['limit']:>4}{r['callMs']:>5}{r['studentPcs']:>4}{r['requestsPerSecond']:>7}{r['peakConcurrency']:>6}{r['meanConcurrency']:>7}{r['durationP95Ms']:>7}{r['throttleRatePct']:>7}{r['retries']:>7}{r['gaveUp']:>7}{r['serverErrors']:>5}{r['signedIn']:>4}{r['attendanceRows']:>4}{r['attendanceMissing']:>5}{r['attendanceDuplicated']:>4}{r['attendanceWrongPlace']:>4}")
    assumptions = {"callMsDefault": CALL_MS, "baseMs": BASE_MS, "coldMs": COLD_MS, "coldShare": COLD_SHARE, "aiMs": AI_MS, "limit": LIMIT, "runSeconds": RUN_S, "seed": 7}
    Path(args.out).write_text(json.dumps({"kind": "SIMULATION, not an AWS measurement", "assumptions": assumptions, "results": results}, indent=2) + "\n", encoding="utf-8")
    return 0 if all(r["attendanceMissing"] == 0 and r["attendanceDuplicated"] == 0 and r["attendanceWrongPlace"] == 0 for r in results if r["build"] == "rc.2") else 1


if __name__ == "__main__":
    sys.exit(main())
