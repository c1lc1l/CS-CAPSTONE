"""
The pilot's workflows, end to end through the real Lambda handlers (local_cloud.py).

One administrator, two laboratories, one professor in each, students on assigned PCs. Synthetic people
only; the database is an in-memory stand-in, so these say nothing about the deployed cloud.

    python aws/lambda/test_workflows.py
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import time
import unittest
from datetime import datetime, timedelta, timezone

from local_cloud import ADMIN_EMAIL, KEY, PASSPHRASE, SECRET, LocalCloud

PROF_A, PROF_B = "prof.a@pcu.edu.ph", "prof.b@pcu.edu.ph"
A1, A2 = "student.a1@pcu.edu.ph", "student.a2@pcu.edu.ph"
B1 = "student.b1@pcu.edu.ph"
MONDAY_10AM = datetime(2026, 10, 12, 10, 0)


def forge(claims, secret=SECRET):
    body = base64.urlsafe_b64encode(json.dumps(claims, separators=(",", ":"), sort_keys=True).encode()).rstrip(b"=").decode()
    sig = hmac.new(secret.encode(), f"v1.{body}".encode(), hashlib.sha256).digest()
    return f"v1.{body}." + base64.urlsafe_b64encode(sig).rstrip(b"=").decode()


class Pilot(unittest.TestCase):
    def setUp(self):
        self.cloud = LocalCloud(local_now=lambda: MONDAY_10AM)
        self.a = self.cloud.seed_lab("08", PROF_A, "Prof. A", ["LAB08-PC01", "LAB08-PC02"], "A234", roster=[A1, A2])
        self.b = self.cloud.seed_lab("09", PROF_B, "Prof. B", ["LAB09-PC01"], "B234", roster=[B1])
        self.db = self.cloud.db

    def student(self, email, cls, host, comlab=None, ip="203.0.113.7", **extra):
        status, body = self.cloud.call("policy", {
            "op": "auth_class_code", "code": cls["join_code"], "identity": email,
            "comlabId": comlab or cls["comlab_id"], "hostname": host, "machineGuid": f"guid-{host}", **extra,
        }, ip=ip)
        self.assertEqual(status, 200)
        return body

    def signed_in(self, email, cls, host):
        body = self.student(email, cls, host)
        self.assertTrue(body.get("ok"), body)
        return body["token"]

    def professor(self, cls):
        _, body = self.cloud.call("policy", {"op": "auth_class_code", "code": cls["faculty_code"], "comlabId": cls["comlab_id"]})
        self.assertTrue(body.get("ok"), body)
        return body["token"]

    def admin(self):
        _, body = self.cloud.call("policy", {"op": "auth_admin", "email": ADMIN_EMAIL, "passphrase": PASSPHRASE, "hostname": "ADMIN-PC"})
        self.assertTrue(body.get("ok"), body)
        return body["token"]

    def attendance(self):
        # Rows as Postgres returns them: a column nobody wrote reads as NULL.
        return [{"time_out": None, **r} for r in self.db.rows("lab_attendance_sessions")]


class Workflow1Administrator(Pilot):
    def test_sees_both_labs_and_can_manage_them(self):
        token = self.admin()
        _, classes = self.cloud.call("audit", {"op": "class_list"}, token=token)
        self.assertEqual({c["comlabId"] for c in classes["rows"]}, {"08", "09"})
        self.assertTrue(all(c["joinCode"] for c in classes["rows"]))
        _, stations = self.cloud.call("policy", {"op": "station_list"}, token=token)
        self.assertEqual({s["comlabId"] for s in stations["stations"]}, {"08", "09"})
        status, _ = self.cloud.call("audit", {"op": "roster_replace", "classId": self.a["id"], "rows": [{"studentEmail": A1}, {"studentEmail": A2}]}, token=token)
        self.assertEqual(status, 200)
        self.assertTrue([r for r in self.db.rows("audit_log") if r["event_type"] == "roster_replaced"])
        _, new = self.cloud.call("audit", {"op": "class_upsert", "class": {"courseCode": "CS500", "professorEmail": PROF_B, "comlabId": "09", "startTime": "13:00", "endTime": "15:00"}}, token=token)
        self.assertTrue(new.get("ok"), new)


class Workflow2And3Professors(Pilot):
    def test_each_professor_sees_only_their_own_class(self):
        for cls, own, other in ((self.a, "08", "09"), (self.b, "09", "08")):
            token = self.professor(cls)
            _, listing = self.cloud.call("audit", {"op": "class_list"}, token=token)
            self.assertEqual({c["comlabId"] for c in listing["rows"]}, {own})
            # Asking for the other lab, or the other professor, by name changes nothing.
            for ask in ({"comlabId": other}, {"professorEmail": PROF_B if own == "08" else PROF_A}):
                _, listing = self.cloud.call("audit", {"op": "class_list", **ask}, token=token)
                self.assertNotIn(other, {c["comlabId"] for c in listing["rows"]}, ask)

    def test_a_professor_cannot_reach_into_the_other_class(self):
        token = self.professor(self.a)
        other = self.b["id"]
        for fn, body in (
            ("audit", {"op": "attendance_list", "classId": other}),
            ("audit", {"op": "roster_list", "classId": other}),
            ("audit", {"op": "roster_replace", "classId": other, "rows": []}),
            ("audit", {"op": "class_code_rotate", "classId": other, "which": "join"}),
            ("audit", {"op": "attendance_override_list", "classId": other}),
            ("audit", {"op": "exam_report", "classId": other, "comlabId": "09", "since": "2026-01-01", "until": "2027-01-01"}),
            ("audit", {"op": "class_upsert", "class": {"id": other, "courseCode": "X", "professorEmail": PROF_A, "comlabId": "09", "startTime": "08:00", "endTime": "09:00"}}),
            ("audit", {"op": "class_exception_add", "classId": other, "date": "2026-10-20", "kind": "cancelled"}),
        ):
            status, res = self.cloud.call(fn, body, token=token)
            self.assertEqual((status, res.get("error")), (403, "forbidden"), body["op"])

    def test_a_professor_cannot_create_a_class_in_the_other_lab(self):
        token = self.professor(self.a)
        new = {"courseCode": "X1", "professorEmail": PROF_A, "comlabId": "09", "startTime": "13:00", "endTime": "15:00"}
        status, res = self.cloud.call("audit", {"op": "class_upsert", "class": new}, token=token)
        self.assertEqual((status, res.get("error")), (403, "lab_not_assigned"))
        # In their own lab it still works, and it stays theirs whatever the request names.
        _, res = self.cloud.call("audit", {"op": "class_upsert", "class": {**new, "comlabId": "08", "professorEmail": PROF_B}}, token=token)
        self.assertTrue(res.get("ok"), res)
        self.assertEqual(res["row"]["professorEmail"], PROF_A)

    def test_adding_a_stranger_to_a_roster_does_not_open_their_trail(self):
        student = self.signed_in(B1, self.b, "LAB09-PC01")
        self.cloud.call("audit", {"op": "attendance_check_in"}, token=student)
        self.cloud.call("audit", {"op": "insert", "row": {"eventType": "presence_heartbeat", "actorUserId": B1, "actorRole": "student", "createdAt": int(time.time() * 1000)}}, token=student)
        token = self.professor(self.a)
        self.cloud.call("audit", {"op": "roster_replace", "classId": self.a["id"], "rows": [{"studentEmail": A1}, {"studentEmail": B1}]}, token=token)
        _, res = self.cloud.call("audit", {"op": "audit_for_users", "emails": [B1]}, token=token)
        self.assertEqual(res["rows"], [])
        # Prof B, whose class that student actually attended, still sees them.
        _, res = self.cloud.call("audit", {"op": "audit_for_users", "emails": [B1]}, token=self.professor(self.b))
        self.assertEqual(len(res["rows"]), 1)

    def test_two_professors_work_at_once_without_interfering(self):
        ta, tb = self.professor(self.a), self.professor(self.b)
        sa = self.signed_in(A1, self.a, "LAB08-PC01")
        sb = self.signed_in(B1, self.b, "LAB09-PC01")
        self.cloud.call("audit", {"op": "attendance_check_in"}, token=sa)
        self.cloud.call("audit", {"op": "attendance_check_in"}, token=sb)
        _, la = self.cloud.call("audit", {"op": "attendance_list", "classId": self.a["id"]}, token=ta)
        _, lb = self.cloud.call("audit", {"op": "attendance_list", "classId": self.b["id"]}, token=tb)
        self.assertEqual([r["studentEmail"] for r in la["rows"]], [A1])
        self.assertEqual([r["studentEmail"] for r in lb["rows"]], [B1])


class Workflow4Students(Pilot):
    def test_a_whole_session(self):
        token = self.signed_in(A1, self.a, "LAB08-PC01")
        self.cloud.call("audit", {"op": "attendance_check_in", "opId": "s1"}, token=token)
        row = self.attendance()[0]
        self.assertEqual((row["student_email"], row["comlab_id"], row["workstation_label"], row["class_id"], row["professor_name"]), (A1, "08", "PC-01", self.a["id"], "Prof. A"))
        self.assertIsNone(row["time_out"])
        status, res = self.cloud.call("ai", {"prompt": "Outline my report"}, token=token)
        self.assertEqual((status, res["response"]), (200, "Here is a study outline."))
        before = row["last_seen_at"]
        time.sleep(0.01)
        self.cloud.call("audit", {"op": "attendance_touch"}, token=token)
        self.assertNotEqual(self.attendance()[0]["last_seen_at"], before)
        self.cloud.call("audit", {"op": "attendance_check_out"}, token=token)
        self.assertIsNotNone(self.attendance()[0]["time_out"])
        self.assertEqual(len(self.attendance()), 1)

    def test_the_request_cannot_change_where_the_session_says_they_are(self):
        token = self.signed_in(A1, self.a, "LAB08-PC01")
        for body in (
            {"studentEmail": A2},
            {"comlabId": "09"},
            {"classId": self.b["id"]},
        ):
            status, res = self.cloud.call("audit", {"op": "attendance_check_in", **body}, token=token)
            self.assertEqual((status, res.get("error")), (403, "forbidden"), body)
        self.assertEqual(self.attendance(), [])
        # A PC label in the request is ignored: the session's station decides.
        self.cloud.call("audit", {"op": "attendance_check_in", "workstationLabel": "PC-99", "professorName": "Someone"}, token=token)
        self.assertEqual((self.attendance()[0]["workstation_label"], self.attendance()[0]["professor_name"]), ("PC-01", "Prof. A"))

    def test_a_late_arrival_cannot_be_written_as_on_time(self):
        token = self.signed_in(A1, self.a, "LAB08-PC01")
        self.cloud.call("audit", {"op": "attendance_check_in", "timeIn": "2020-01-01T00:00:00Z"}, token=token)
        self.assertGreater(self.attendance()[0]["time_in"], "2026")

    def test_a_pc_not_assigned_to_this_lab_cannot_sign_a_student_in(self):
        self.assertEqual(self.student(A1, self.a, "LAB09-PC01", comlab="08")["error"], "wrong_lab")
        self.assertEqual(self.student(A1, self.a, "NEVER-SEEN")["error"], "unassigned_pc")
        self.assertEqual(self.student(A1, self.a, "")["error"], "unassigned_pc")

    def test_a_code_from_the_other_lab_is_refused(self):
        self.assertEqual(self.student(B1, self.b, "LAB08-PC01", comlab="08")["error"], "wrong_lab")

    def test_a_retry_after_a_lost_answer_keeps_one_row_and_keeps_it_open(self):
        token = self.signed_in(A1, self.a, "LAB08-PC01")
        for _ in range(3):
            status, _res = self.cloud.call("audit", {"op": "attendance_check_in", "opId": "same-op"}, token=token)
            self.assertEqual(status, 200)
        self.assertEqual(len(self.attendance()), 1)
        self.assertIsNone(self.attendance()[0]["time_out"])

    def test_signing_in_again_on_the_same_pc_closes_the_earlier_session_only_there(self):
        first = self.signed_in(A1, self.a, "LAB08-PC01")
        self.cloud.call("audit", {"op": "attendance_check_in", "opId": "one"}, token=first)
        other = self.signed_in(A1, self.a, "LAB08-PC02")
        self.cloud.call("audit", {"op": "attendance_check_in", "opId": "two"}, token=other)
        self.assertEqual(sum(r["time_out"] is None for r in self.attendance()), 2, "two PCs stay visible")
        again = self.signed_in(A1, self.a, "LAB08-PC01")
        self.cloud.call("audit", {"op": "attendance_check_in", "opId": "three"}, token=again)
        open_ops = {r["client_op_id"] for r in self.attendance() if r["time_out"] is None}
        self.assertEqual(open_ops, {"two", "three"})


class Workflow5Recovery(Pilot):
    def replay(self, token, row, key=KEY):
        return self.cloud.call("audit", {"op": "attendance_replay", "token": token, "row": row}, key=key)

    def test_offline_session_is_recovered_once_after_the_token_expired(self):
        now = int(time.time())
        token = forge({"sub": A1, "role": "student", "name": "x", "iat": now - 7200, "exp": now - 3600, "lab": "08", "ws": "PC-01", "cid": self.a["id"], "prof": "Prof. A"})
        t_in = datetime.fromtimestamp(now - 7000, tz=timezone.utc).isoformat()
        t_out = datetime.fromtimestamp(now - 4000, tz=timezone.utc).isoformat()
        row = {"opId": "offline-1", "studentEmail": A1, "comlabId": "08", "classId": self.a["id"], "timeIn": t_in, "timeOut": t_out}
        for _ in range(3):  # the PC retries until it hears an answer
            status, _res = self.replay(token, row)
            self.assertEqual(status, 200)
        self.assertEqual(len(self.attendance()), 1)
        saved = self.attendance()[0]
        self.assertEqual((saved["time_in"], saved["time_out"]), (t_in, t_out))

    def test_a_replay_cannot_be_made_with_the_shared_key_alone(self):
        row = {"opId": "x", "studentEmail": A1, "comlabId": "08"}
        for token in ("", "junk", forge({"sub": A1, "role": "student", "iat": 1, "exp": 9999999999, "lab": "08", "ws": "PC-01"}, secret="guessed")):
            status, res = self.replay(token, row)
            self.assertIn(res.get("error"), ("invalid_request", "forbidden"), token)
        self.assertEqual(self.attendance(), [])

    def test_a_replay_is_held_to_its_own_session(self):
        now = int(time.time())
        claims = {"sub": A1, "role": "student", "iat": now - 3600, "exp": now + 3600, "lab": "08", "ws": "PC-01", "cid": self.a["id"]}
        token = forge(claims)
        for bad in ({"studentEmail": A2}, {"comlabId": "09"}, {"classId": self.b["id"]}):
            status, res = self.replay(token, {"opId": "b", **bad})
            self.assertEqual((status, res.get("error")), (403, "forbidden"), bad)
        # Times outside the token's life are pulled back into it.
        self.replay(token, {"opId": "c", "timeIn": "2001-01-01T00:00:00Z", "timeOut": "2099-01-01T00:00:00Z"})
        saved = self.attendance()[0]
        self.assertGreaterEqual(saved["time_in"], datetime.fromtimestamp(now - 3600, tz=timezone.utc).isoformat()[:19])
        self.assertLess(saved["time_out"], "2030")

    def test_a_professor_or_very_old_token_cannot_replay(self):
        now = int(time.time())
        self.assertEqual(self.replay(forge({"sub": PROF_A, "role": "professor", "iat": now, "exp": now + 60, "lab": "08"}), {"opId": "p"})[1]["error"], "forbidden")
        old = forge({"sub": A1, "role": "student", "iat": now - 40 * 86400, "exp": now - 39 * 86400, "lab": "08", "ws": "PC-01"})
        self.assertEqual(self.replay(old, {"opId": "o"})[1]["error"], "forbidden")

    def test_an_expired_session_is_refused_live(self):
        now = int(time.time())
        token = forge({"sub": A1, "role": "student", "iat": now - 100, "exp": now - 1, "lab": "08", "ws": "PC-01"})
        for op in ("attendance_check_in", "attendance_touch", "attendance_check_out"):
            status, res = self.cloud.call("audit", {"op": op}, token=token)
            self.assertEqual((status, res["error"]), (401, "session_expired"), op)

    def test_a_database_failure_is_not_reported_as_a_wrong_code_or_counted(self):
        self.db.down = True
        status, res = self.cloud.call("policy", {"op": "auth_class_code", "code": self.a["join_code"], "identity": A1, "comlabId": "08", "hostname": "LAB08-PC01"})
        self.assertEqual((status, res["error"]), (500, "server_error"))
        self.db.down = False
        self.assertEqual(self.db.rows("auth_failures"), [])
        self.assertTrue(self.student(A1, self.a, "LAB08-PC01").get("ok"))

    def test_a_server_error_never_reveals_database_detail(self):
        self.db.down = True
        for fn, body in (("audit", {"op": "class_list"}), ("policy", {"op": "station_list"}), ("approvals", {"op": "list"})):
            status, res = self.cloud.call(fn, body, token=forge({"sub": ADMIN_EMAIL, "role": "admin", "iat": 1, "exp": 9999999999}))
            self.assertEqual(status, 500, fn)
            self.assertEqual(res["error"], "server_error", fn)
        self.db.down = False


class Workflow6Security(Pilot):
    def test_no_token_means_no_records(self):
        for fn, body in (
            ("audit", {"op": "list"}),
            ("audit", {"op": "attendance_list"}),
            ("audit", {"op": "class_list"}),
            ("audit", {"op": "roster_list", "classId": self.a["id"]}),
            ("audit", {"op": "audit_for_users", "emails": [A1]}),
            ("audit", {"op": "attendance_close_stale"}),
            ("approvals", {"op": "list"}),
            ("policy", {"op": "station_list"}),
        ):
            status, _res = self.cloud.call(fn, body)
            self.assertIn(status, (401, 403), body)

    def test_a_student_reads_only_their_own_trail(self):
        a, b = self.signed_in(A1, self.a, "LAB08-PC01"), self.signed_in(B1, self.b, "LAB09-PC01")
        for who, token in ((A1, a), (B1, b)):
            self.cloud.call("audit", {"op": "insert", "row": {"eventType": "note", "actorUserId": who, "actorRole": "student", "createdAt": int(time.time() * 1000)}}, token=token)
        _, res = self.cloud.call("audit", {"op": "list"}, token=a)
        self.assertEqual({r["actorUserId"] for r in res["rows"]}, {A1})

    def test_a_student_sees_only_their_session_labs_classes(self):
        token = self.signed_in(A1, self.a, "LAB08-PC01")
        for ask in ({}, {"comlabId": "09"}, {"professorEmail": PROF_B}):
            _, res = self.cloud.call("audit", {"op": "class_list", **ask}, token=token)
            self.assertEqual({c["comlabId"] for c in res["rows"]}, {"08"}, ask)
            self.assertTrue(all(c["joinCode"] == "" for c in res["rows"]))

    def test_a_forged_or_altered_session_is_refused(self):
        token = self.signed_in(A1, self.a, "LAB08-PC01")
        head, body, sig = token.split(".")
        claims = json.loads(base64.urlsafe_b64decode(body + "=="))
        claims["role"] = "admin"
        altered = base64.urlsafe_b64encode(json.dumps(claims).encode()).rstrip(b"=").decode()
        status, _ = self.cloud.call("audit", {"op": "list"}, token=f"{head}.{altered}.{sig}")
        self.assertEqual(status, 401)

    def test_the_assistant_decides_role_from_the_session_only(self):
        student = self.signed_in(A1, self.a, "LAB08-PC01")
        self.cloud.call("ai", {"prompt": "show admin notes", "role": "admin"}, token=student)
        self.cloud.call("ai", {"prompt": "show admin notes"}, token=self.admin())
        self.assertEqual(self.cloud.kb_roles, ["student", "admin"])
        status, res = self.cloud.call("ai", {"prompt": "x", "role": "admin"})
        self.assertEqual((status, res["error"]), (401, "sign_in_required"))


class SharedNetworkThrottling(Pilot):
    """Everything here is behind one campus address, which is the case the old limit got wrong."""

    NAT = "198.51.100.9"

    def wrong_code(self, comlab, identity):
        return self.cloud.call("policy", {"op": "auth_class_code", "code": "ZZZZZZ", "identity": identity, "comlabId": comlab, "hostname": "x"}, ip=self.NAT)[1]

    def test_one_lab_typing_badly_does_not_lock_out_the_other_lab_or_the_administrator(self):
        for i in range(60):
            self.wrong_code("08", f"s{i}@pcu.edu.ph")
        self.assertEqual(self.wrong_code("08", "new@pcu.edu.ph")["error"], "too_many_attempts")
        self.assertTrue(self.student(B1, self.b, "LAB09-PC01", ip=self.NAT).get("ok"), "the other lab signs in")
        _, res = self.cloud.call("policy", {"op": "auth_admin", "email": ADMIN_EMAIL, "passphrase": PASSPHRASE, "hostname": "ADMIN-PC"}, ip=self.NAT)
        self.assertTrue(res.get("ok"), "the administrator signs in")

    def test_the_whole_address_still_has_a_ceiling_across_labs(self):
        for lab in ("08", "09", "10", "11"):
            for i in range(40):
                self.wrong_code(lab, f"{lab}-{i}@pcu.edu.ph")
        self.assertEqual(self.wrong_code("12", "z@pcu.edu.ph")["error"], "too_many_attempts")

    def test_a_mistyped_student_number_on_the_real_code_only_affects_that_identity(self):
        for _ in range(8):
            self.assertEqual(self.student("9999", self.a, "LAB08-PC01", ip=self.NAT)["error"], "not_on_roster")
        self.assertEqual(self.student("9999", self.a, "LAB08-PC01", ip=self.NAT)["error"], "too_many_attempts")
        self.assertFalse([r for r in self.db.rows("auth_failures") if r["bucket"].startswith("ip:")])
        self.assertTrue(self.student(A1, self.a, "LAB08-PC01", ip=self.NAT).get("ok"), "classmates are unaffected")

    def test_guessing_student_numbers_on_one_code_stops_at_its_own_limit(self):
        for i in range(60):
            self.student(f"guess-{i}", self.a, "LAB08-PC01", ip=self.NAT)
        self.assertEqual(self.student("guess-next", self.a, "LAB08-PC01", ip=self.NAT)["error"], "too_many_attempts")

    def admin_try(self, passphrase, host):
        return self.cloud.call("policy", {"op": "auth_admin", "email": ADMIN_EMAIL, "passphrase": passphrase, "hostname": host}, ip=self.NAT)[1]

    def test_guessing_at_a_student_pc_does_not_lock_the_administrator_at_theirs(self):
        for _ in range(5):
            self.assertEqual(self.admin_try("wrong", "LAB08-PC01")["error"], "invalid_credentials")
        self.assertEqual(self.admin_try("wrong", "LAB08-PC01")["error"], "too_many_attempts")
        self.assertTrue(self.admin_try(PASSPHRASE, "ADMIN-PC").get("ok"))

    def test_moving_between_pcs_does_not_escape_the_overall_administrator_limit(self):
        for i in range(30):
            self.admin_try("wrong", f"PC-{i}")
        self.assertEqual(self.admin_try("wrong", "PC-NEXT")["error"], "too_many_attempts")

    def test_a_hostile_identity_cannot_break_the_failure_query(self):
        res = self.cloud.call("policy", {"op": "auth_class_code", "code": "ZZZZZZ", "identity": 'x"),or=(bucket.eq.y', "comlabId": "08"}, ip=self.NAT)[1]
        self.assertEqual(res["error"], "invalid_code")

    def test_old_failures_stop_counting(self):
        old = (datetime.now(timezone.utc) - timedelta(minutes=11)).isoformat()
        for _ in range(50):
            self.db.insert("auth_failures", bucket=f"ip:{self.NAT}:lab:08", at=old)
        self.assertEqual(self.wrong_code("08", "a@pcu.edu.ph")["error"], "invalid_code")


class Stations(Pilot):
    def get(self, host, guid=None, policy=""):
        return self.cloud.call("policy", {"op": "station_get", "hostname": host, "machineGuid": guid or f"guid-{host}", "policyVersion": policy})[1]

    def row(self, host):
        return next(r for r in self.db.rows("stations") if r["hostname"] == host)

    def test_assigning_a_pc_never_makes_it_look_online(self):
        self.cloud.call("policy", {"op": "station_register", "hostname": "NEW-PC", "machineGuid": "g"})
        seen = self.row("NEW-PC")["last_seen_at"]
        time.sleep(0.01)
        status, res = self.cloud.call("policy", {"op": "station_set", "hostname": "NEW-PC", "comlabId": "10", "workstationLabel": "PC-03"}, token=self.admin())
        self.assertTrue(res.get("ok"), res)
        self.assertEqual(self.row("NEW-PC")["last_seen_at"], seen)
        # A machine that never ran Runa has no last-seen time at all.
        self.cloud.call("policy", {"op": "station_set", "hostname": "NEVER-RAN", "comlabId": "10", "workstationLabel": "PC-04"}, token=self.admin())
        self.assertIsNone(self.row("NEVER-RAN").get("last_seen_at"))

    def test_a_heartbeat_establishes_online_and_a_change_reaches_the_right_pc(self):
        self.assertIsNone(self.row("LAB08-PC01")["last_seen_at"])
        self.assertEqual(self.get("LAB08-PC01")["station"]["workstationLabel"], "PC-01")
        self.assertIsNotNone(self.row("LAB08-PC01")["last_seen_at"])
        self.cloud.call("policy", {"op": "station_set", "hostname": "LAB08-PC01", "comlabId": "08", "workstationLabel": "PC-07"}, token=self.admin())
        self.assertEqual(self.get("LAB08-PC01")["station"]["workstationLabel"], "PC-07")
        self.assertEqual(self.get("LAB08-PC02")["station"]["workstationLabel"], "PC-02")

    def test_a_label_already_taken_is_refused_clearly(self):
        _, res = self.cloud.call("policy", {"op": "station_set", "hostname": "LAB08-PC02", "comlabId": "08", "workstationLabel": "PC-01"}, token=self.admin())
        self.assertEqual(res["error"], "label_in_use:LAB08-PC01")

    def test_a_lost_race_for_a_label_is_refused_clearly_not_a_server_error(self):
        policy = self.cloud.handlers["policy"]
        real = policy._http_json
        policy._http_json = lambda m, u, payload=None, headers=None: [] if (m == "GET" and "pc_label=" in u) else real(m, u, payload, headers)
        _, res = self.cloud.call("policy", {"op": "station_set", "hostname": "LAB08-PC02", "comlabId": "08", "workstationLabel": "PC-01"}, token=self.admin())
        policy._http_json = real
        self.assertTrue(str(res.get("error")).startswith("label_in_use:"), res)

    def test_a_cloned_hostname_does_not_take_over_an_assigned_station(self):
        self.get("LAB08-PC01")
        seen = self.row("LAB08-PC01")["last_seen_at"]
        time.sleep(0.01)
        self.get("LAB08-PC01", guid="guid-of-a-clone")
        row = self.row("LAB08-PC01")
        self.assertEqual(row["machine_guid"], "guid-LAB08-PC01", "the assignment stays with the original machine")
        self.assertEqual(row["last_seen_at"], seen, "the clone does not count as this PC being on")
        self.assertIsNotNone(row["guid_changed_at"])
        res = self.student(A1, self.a, "LAB08-PC01", machineGuid="guid-of-a-clone")
        self.assertEqual(res["error"], "station_conflict")

    def test_a_released_station_can_be_taken_by_replacement_hardware(self):
        token = self.admin()
        self.cloud.call("policy", {"op": "station_clear", "hostname": "LAB08-PC01"}, token=token)
        self.get("LAB08-PC01", guid="new-board")
        self.cloud.call("policy", {"op": "station_set", "hostname": "LAB08-PC01", "comlabId": "08", "workstationLabel": "PC-01"}, token=token)
        self.assertEqual(self.row("LAB08-PC01")["machine_guid"], "new-board")
        self.assertIsNone(self.row("LAB08-PC01").get("guid_changed_at"), "the warning ends once the swap is accepted")
        self.assertTrue(self.student(A1, self.a, "LAB08-PC01", machineGuid="new-board").get("ok"))

    def test_a_released_pc_cannot_sign_students_in(self):
        self.cloud.call("policy", {"op": "station_clear", "hostname": "LAB08-PC01"}, token=self.admin())
        self.assertEqual(self.student(A1, self.a, "LAB08-PC01")["error"], "unassigned_pc")

    def test_stored_policy_and_received_policy_are_told_apart(self):
        token = self.admin()
        self.cloud.call("policy", {"op": "upsert_blocked_domain", "domain": "harmless-test.example"}, token=token)
        _, listing = self.cloud.call("policy", {"op": "list_blocked_domains"})
        self.assertTrue(listing["version"])
        self.get("LAB08-PC01", policy=listing["version"])
        _, stations = self.cloud.call("policy", {"op": "station_list"}, token=token)
        by = {s["hostname"]: s for s in stations["stations"]}
        self.assertEqual(stations["policyVersion"], listing["version"])
        self.assertEqual(by["LAB08-PC01"]["policyVersion"], listing["version"])
        self.assertEqual(by["LAB08-PC02"]["policyVersion"], "", "stored is not the same as received")
        self.cloud.call("policy", {"op": "delete_blocked_domain", "domain": "harmless-test.example"}, token=token)
        _, stations = self.cloud.call("policy", {"op": "station_list"}, token=token)
        self.assertNotEqual(stations["policyVersion"], listing["version"], "a removal is a new version")

    def test_only_an_administrator_changes_the_blocklist(self):
        for token in (self.professor(self.a), self.signed_in(A1, self.a, "LAB08-PC01"), None):
            status, _ = self.cloud.call("policy", {"op": "upsert_blocked_domain", "domain": "x.example"}, token=token)
            self.assertEqual(status, 403)
        self.assertEqual(self.db.rows("blocked_domains"), [])


class AuditIdempotency(Pilot):
    def test_a_retried_audit_row_is_stored_once(self):
        token = self.signed_in(A1, self.a, "LAB08-PC01")
        row = {"eventType": "note", "actorUserId": A1, "actorRole": "student", "createdAt": 1793900000000, "rowHash": "a" * 64}
        for _ in range(3):
            self.cloud.call("audit", {"op": "insert", "row": row}, token=token)
        self.assertEqual(len([r for r in self.db.rows("audit_log") if r["event_type"] == "note"]), 1)

    def test_rows_without_a_hash_are_never_treated_as_duplicates(self):
        token = self.signed_in(A1, self.a, "LAB08-PC01")
        row = {"eventType": "note", "actorUserId": A1, "actorRole": "student", "createdAt": 1793900000000}
        for _ in range(2):
            self.cloud.call("audit", {"op": "insert", "row": row}, token=token)
        self.assertEqual(len([r for r in self.db.rows("audit_log") if r["event_type"] == "note"]), 2)


if __name__ == "__main__":
    unittest.main(verbosity=1)
