"""
The sidecar must refuse callers that do not hold the per-launch token.

    python python-service/test_local_token.py

Imports the real service module (so it exercises the real routes) with the token set. Skipped if the
sidecar's own dependencies are not installed in this Python.
"""

from __future__ import annotations

import importlib
import os
import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
TOKEN = "per-launch-token-123"


def load_service(token):
    for k in ("RUNA_LOCAL_TOKEN",):
        os.environ.pop(k, None)
    if token is not None:
        os.environ["RUNA_LOCAL_TOKEN"] = token
    sys.path.insert(0, str(HERE))
    sys.modules.pop("service", None)
    return importlib.import_module("service")


class LocalTokenTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        try:
            cls.svc = load_service(TOKEN)
        except Exception as e:  # missing flask / sklearn etc.
            raise unittest.SkipTest(f"sidecar dependencies unavailable: {e}")
        cls.client = cls.svc.app.test_client()

    def routes(self):
        return sorted(
            (rule.rule, sorted(m for m in rule.methods if m in ("GET", "POST")))
            for rule in self.svc.app.url_map.iter_rules()
            if rule.endpoint != "static"
        )

    def test_every_route_rejects_a_caller_with_no_token(self):
        routes = self.routes()
        self.assertGreaterEqual(len(routes), 8)
        for path, methods in routes:
            for method in methods:
                res = self.client.open(path, method=method, json={})
                self.assertEqual(res.status_code, 401, f"{method} {path} answered without a token")
                self.assertEqual(res.get_json(), {"ok": False, "error": "unauthorized"})

    def test_a_wrong_token_is_rejected(self):
        for bad in ("", "nope", TOKEN[:-1], TOKEN + "x", TOKEN.upper()):
            res = self.client.get("/health", headers={"X-Runa-Local": bad})
            self.assertEqual(res.status_code, 401, repr(bad))

    def test_the_right_token_gets_through(self):
        res = self.client.get("/health", headers={"X-Runa-Local": TOKEN})
        self.assertEqual(res.status_code, 200)

    def test_the_token_is_not_accepted_as_a_query_parameter_or_cookie(self):
        self.assertEqual(self.client.get(f"/health?X-Runa-Local={TOKEN}").status_code, 401)
        self.client.set_cookie("X-Runa-Local", TOKEN)
        self.assertEqual(self.client.get("/health").status_code, 401)

    def test_standalone_development_runs_open_when_no_token_is_configured(self):
        svc = load_service(None)
        self.assertEqual(svc.app.test_client().get("/health").status_code, 200)
        load_service(TOKEN)  # restore for the other tests


if __name__ == "__main__":
    unittest.main(verbosity=2)
