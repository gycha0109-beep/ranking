"""Pure configuration and status contracts; never contacts a database."""
import contextlib
import io
import json
import os
from pathlib import Path
import runpy
import tempfile
import unittest
from unittest.mock import patch

runtime = runpy.run_path(str(Path(__file__).resolve().parents[2] / "scripts/v2-runtime.py"))
configure = runtime["configuration"]
HOSTED = runtime["HOSTED"]

class RuntimeContract(unittest.TestCase):
    def test_default_disabled(self):
        with patch.dict(os.environ, {}, clear=True):
            with self.assertRaises(ValueError):
                configure(None, False)

    def test_fixture_rejects_persistent_or_unknown_target(self):
        with self.assertRaises(ValueError):
            configure("production", True)
        with self.assertRaises(ValueError):
            configure("supabase_db_rankingwiki-v2-replay-abcdef0123", False)

    def test_fixture_scrubs_keys(self):
        with patch.dict(os.environ, {"RW_V2_SERVICE_ROLE_KEY": "untrusted", "RW_V2_GEMINI_KEY": "untrusted"}, clear=True):
            _, args, env = configure("supabase_db_rankingwiki-v2-replay-abcdef0123", True)
            self.assertEqual(args, ["--fixture-container", "supabase_db_rankingwiki-v2-replay-abcdef0123"])
            self.assertNotIn("RW_V2_SERVICE_ROLE_KEY", env)
            self.assertNotIn("RW_V2_GEMINI_KEY", env)
            self.assertEqual(env["RW_V2_EXTERNAL_EXTRACTION_ENABLED"], "0")

    def test_explicit_approval_and_exact_url(self):
        with tempfile.TemporaryDirectory() as tmp:
            key = Path(tmp) / "key"
            key.write_text("synthetic-fixture-credential-only", encoding="utf-8")
            env = {"RW_V2_RUNTIME_ENABLED": "1", "RW_V2_SUPABASE_URL": HOSTED,
                   "RW_V2_SERVICE_ROLE_KEY_FILE": str(key)}
            with patch.dict(os.environ, env, clear=True):
                with self.assertRaises(ValueError):
                    configure(None, False)
                os.environ["RW_V2_HOSTED_WORKER_APPROVED"] = "1"
                with self.assertRaises(ValueError):
                    configure(None, True)
                scope, args, cfg = configure(None, False)
                self.assertEqual(scope, HOSTED)
                self.assertEqual(args, [])
                self.assertEqual(cfg["RW_V2_SERVICE_ROLE_KEY"], key.read_text())
                self.assertEqual(cfg["HF_HUB_OFFLINE"], "1")
                os.environ["RW_V2_SUPABASE_URL"] = HOSTED + ".invalid"
                with self.assertRaises(ValueError):
                    configure(None, False)

    def test_local_target_requires_separate_test_opt_in(self):
        with tempfile.TemporaryDirectory() as tmp:
            key = Path(tmp) / "key"
            key.write_text("synthetic-fixture-credential-only", encoding="utf-8")
            env = {"RW_V2_RUNTIME_ENABLED": "1", "RW_V2_SUPABASE_URL": "http://127.0.0.1:8000",
                   "RW_V2_SERVICE_ROLE_KEY_FILE": str(key)}
            with patch.dict(os.environ, env, clear=True):
                with self.assertRaises(ValueError):
                    configure(None, True)
                os.environ["RW_V2_LOCAL_RUNTIME_TEST"] = "1"
                self.assertEqual(configure(None, True)[0], env["RW_V2_SUPABASE_URL"])

    def test_atomic_count_only_status(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "status.json"
            with contextlib.redirect_stdout(io.StringIO()):
                runtime["record"](path, {"role": "topic", "state": "ok", "completed": 2})
            result = json.loads(path.read_text())
            self.assertEqual(set(result), {"role", "state", "completed", "checked_at"})
            self.assertFalse(path.with_suffix(".tmp").exists())

if __name__ == "__main__":
    unittest.main()
