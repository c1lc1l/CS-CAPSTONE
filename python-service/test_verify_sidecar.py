"""
The sidecar release gate must refuse an old or mismatched sidecar (release blocker B-1). A small stand-in
server plays each kind of sidecar; the "current" one uses the real chrome_history module.

    python python-service/test_verify_sidecar.py
"""

import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import verify_sidecar as vs  # noqa: E402

STAND_IN = r'''
import json, os, sys
from http.server import BaseHTTPRequestHandler, HTTPServer
sys.path.insert(0, sys.argv[2])
from enforcement import chrome_history as ch
mode = sys.argv[1]
class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def send(self, body):
        data = json.dumps(body).encode()
        self.send_response(200); self.send_header("content-length", str(len(data))); self.end_headers(); self.wfile.write(data)
    def do_GET(self):
        loaded = mode != "no-models"
        self.send({"status": "ok", "models": {"url": {"loaded": loaded}, "behavioral": {"loaded": True}}})
    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["content-length"])))
        if mode == "old":  # as the 2026-10-15 sidecar: ignores sinceMs, sends no visit time
            r = ch.check_blocked_chrome_visits(body["blockedDomains"])
            for v in r["violations"]: v.pop("visitedAtMs", None)
        else:
            r = ch.check_blocked_chrome_visits(body["blockedDomains"], since_ms=body.get("sinceMs", 0))
        self.send(r)
HTTPServer(("127.0.0.1", int(os.environ["FLASK_PORT"])), H).serve_forever()
'''


class Gate(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)
        self.script = self.dir / "stand_in.py"
        self.script.write_text(STAND_IN, encoding="utf-8")
        self.service = self.dir / "service"
        self.service.mkdir()
        # A small source tree, so these tests need neither the real models nor a real build.
        self.root = self.dir / "repo"
        for rel in vs.TEXT_SOURCES + vs.MODELS:
            p = self.root / rel
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_bytes(b"line one\nline two\n")

    def tearDown(self):
        self.tmp.cleanup()

    def cmd(self, mode):
        return [sys.executable, str(self.script), mode, str(Path(vs.__file__).parent)]

    def stamp(self, **over):
        info = {"sourceFingerprint": vs.source_fingerprint(self.root), "exeSha256": "x", **over}
        (self.service / vs.BUILD_INFO).write_text(json.dumps(info), encoding="utf-8")

    def failures(self, checks):
        return [k for k, ok in checks.items() if not ok]

    def test_a_current_sidecar_passes(self):
        self.stamp()
        checks = vs.verify(self.service, self.root, self.cmd("current"))
        self.assertEqual(self.failures(checks), [])
        self.assertIn("returns visitedAtMs", checks)

    def test_an_old_sidecar_with_a_matching_record_is_still_caught_by_behaviour(self):
        self.stamp()
        bad = self.failures(vs.verify(self.service, self.root, self.cmd("old")))
        self.assertIn("returns visitedAtMs", bad)
        self.assertIn("reports nothing past the last hit", bad)

    def test_a_missing_sidecar_fails(self):
        self.assertEqual(vs.verify(self.service, self.root), {"sidecar is present": False})

    def test_a_sidecar_without_a_build_record_fails_clearly(self):
        (self.service / "service.exe").write_bytes(b"exe")
        bad = self.failures(vs.verify(self.service, self.root))
        self.assertEqual(len(bad), 1)
        self.assertIn("predates this gate", bad[0])

    def test_changed_source_after_the_build_fails_even_if_file_dates_are_newer(self):
        self.stamp()
        (self.root / "python-service/enforcement/chrome_history.py").write_bytes(b"changed\n")
        os.utime(self.service / vs.BUILD_INFO)  # dates prove nothing here
        self.assertIn("built from the current sources and models", self.failures(vs.verify(self.service, self.root, self.cmd("current"))))

    def test_a_changed_model_fails(self):
        self.stamp()
        (self.root / vs.MODELS[0]).write_bytes(b"other model")
        self.assertIn("built from the current sources and models", self.failures(vs.verify(self.service, self.root, self.cmd("current"))))

    def test_an_exe_that_does_not_match_its_record_fails(self):
        exe = self.service / "service.exe"
        exe.write_bytes(b"exe")
        vs.write_build_info(self.service, self.root)
        exe.write_bytes(b"swapped")
        checks = {}
        real_probe = vs.probe
        vs.probe = lambda cmd, fingerprint=None: {}
        try:
            checks = vs.verify(self.service, self.root)
        finally:
            vs.probe = real_probe
        self.assertEqual(self.failures(checks), ["exe matches its build record"])

    def test_a_sidecar_whose_model_failed_fails(self):
        self.stamp()
        self.assertIn("URL model loaded", self.failures(vs.verify(self.service, self.root, self.cmd("no-models"))))

    def test_line_endings_do_not_change_the_fingerprint(self):
        before = vs.source_fingerprint(self.root)
        for rel in vs.TEXT_SOURCES:
            p = self.root / rel
            p.write_bytes(p.read_bytes().replace(b"\n", b"\r\n"))
        self.assertEqual(vs.source_fingerprint(self.root), before)

    def test_the_build_record_holds_the_revision_and_hashes(self):
        (self.service / "service.exe").write_bytes(b"exe")
        info = vs.write_build_info(self.service, self.root)
        self.assertEqual(info["exeSha256"], vs.sha256_file(self.service / "service.exe"))
        self.assertEqual(json.loads((self.service / vs.BUILD_INFO).read_text(encoding="utf-8")), info)
        self.assertIn("commit", info["git"])


class Pipeline(unittest.TestCase):
    def test_build_win_cannot_skip_the_sidecar(self):
        pkg = json.loads((vs.ROOT / "package.json").read_text(encoding="utf-8"))
        steps = pkg["scripts"]["build:win"]
        order = [steps.index(s) for s in ("build:sidecar", "verify:sidecar", "build_release.mjs")]
        self.assertEqual(order, sorted(order), "sidecar, then its gate, then packaging")
        script = (vs.ROOT / "scripts" / "build_release.mjs").read_text(encoding="utf-8")
        self.assertLess(script.index("electron-builder"), script.index("release_manifest.mjs"), "the manifest comes last")
        self.assertIn("service/**/*", pkg["build"]["extraResources"][0]["filter"])

    def test_packaging_cannot_overwrite_the_rollback_exe(self):
        script = (vs.ROOT / "scripts" / "build_release.mjs").read_text(encoding="utf-8")
        self.assertIn("release/rc-${version}", script)
        self.assertIn("already exists", script)


if __name__ == "__main__":
    unittest.main()
