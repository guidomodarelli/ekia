"""Tests for reloop_sandbox: deploy planning, ordering, build detection and the CLI contract without a terminal.

Run with the kit's Python, from tools/: ../python/Scripts/python.exe -m pytest tests/test_reloop_sandbox.py
"""
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import unittest

TOOLS_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, TOOLS_DIR)

import reloop_sandbox  # noqa: E402


class PlanDeployTests(unittest.TestCase):
    def test_only_files_edited_in_the_sandbox_are_deployed_with_the_worker_last(self):
        baseline = {"src/server/app.ts": "a", "app.js": "b", "lite.html": "c"}
        sandbox = {"src/server/app.ts": "A", "app.js": "B", "lite.html": "c", "nuevo.js": "n"}
        plan = reloop_sandbox.plan_deploy(sandbox, baseline, dict(baseline))
        self.assertEqual(plan["changed"], ["app.js", "nuevo.js", "src/server/app.ts"])
        self.assertEqual(plan["conflicts"], [])

    def test_a_file_also_edited_in_the_real_reloop_is_a_conflict(self):
        baseline = {"menu.js": "a", "app.js": "b"}
        plan = reloop_sandbox.plan_deploy({"menu.js": "A", "app.js": "b"}, baseline, {"menu.js": "real", "app.js": "b"})
        self.assertEqual(plan["conflicts"], ["menu.js"])

    def test_files_deleted_in_the_sandbox_are_reported_not_deployed(self):
        plan = reloop_sandbox.plan_deploy({"app.js": "b"}, {"app.js": "b", "viejo.js": "v"}, {"app.js": "b", "viejo.js": "v"})
        self.assertEqual(plan["changed"], [])
        self.assertEqual(plan["removed"], ["viejo.js"])

    def test_sources_are_planned_with_the_server_sources_last(self):
        baseline = {"index.html": "a", "src/server/index.ts": "w", "public/menu.js": "m", "src/comun.ts": "c"}
        sandbox = {"index.html": "A", "src/server/index.ts": "W", "public/menu.js": "M", "src/comun.ts": "C"}
        plan = reloop_sandbox.plan_deploy(sandbox, baseline, dict(baseline))
        self.assertEqual(plan["changed"], ["index.html", "public/menu.js", "src/comun.ts", "src/server/index.ts"])


class LatestBackupTests(unittest.TestCase):
    def setUp(self):
        self.reloop_dir = tempfile.mkdtemp(prefix="reloop-sandbox-backups-")
        self.addCleanup(shutil.rmtree, self.reloop_dir, ignore_errors=True)

    def add_backup(self, name, with_manifest=True):
        folder = os.path.join(self.reloop_dir, "backups", name)
        os.makedirs(folder)
        if with_manifest:
            with open(os.path.join(folder, "manifest.json"), "w", encoding="utf-8") as handle:
                handle.write('{"objects": []}')

    def test_the_newest_dated_backup_with_its_manifest_is_loaded(self):
        self.add_backup("2026-11-28_171810")
        self.add_backup("2026-11-29_090000")
        self.add_backup("2026-11-30_090000", with_manifest=False)   # half made: no manifest
        self.add_backup("copia-a-mano")                              # not a daily backup name
        self.assertEqual(reloop_sandbox.latest_backup(self.reloop_dir), os.path.join(self.reloop_dir, "backups", "2026-11-29_090000"),
                         "ERROR: sandbox start --with-my-data no carga la copia diaria más nueva. CÓMO: revisá latest_backup en "
                         "tools/reloop_sandbox.py.")

    def test_without_backups_there_is_nothing_to_load(self):
        self.assertIsNone(reloop_sandbox.latest_backup(self.reloop_dir))


class UnbuiltChangesTests(unittest.TestCase):
    def test_sources_edited_after_the_last_build_are_listed(self):
        built = {"index.html": "a", "src/comun.ts": "c", "viejo.html": "v"}
        now = {"index.html": "a", "src/comun.ts": "C", "nuevo.html": "n"}
        self.assertEqual(reloop_sandbox.unbuilt_changes(now, built), ["nuevo.html", "src/comun.ts", "viejo.html"])

    def test_nothing_is_listed_right_after_a_build(self):
        hashes = {"index.html": "a"}
        self.assertEqual(reloop_sandbox.unbuilt_changes(hashes, dict(hashes)), [])


class BuildOutcomeTests(unittest.TestCase):
    def test_reads_wrangler_messages(self):
        self.assertEqual(reloop_sandbox.build_outcome("⎔ Reloading local server...\n⎔ Local server updated and ready\n"), "ok")
        self.assertEqual(reloop_sandbox.build_outcome("X [ERROR] Build failed with 1 error"), "failed")
        self.assertIsNone(reloop_sandbox.build_outcome("[wrangler:info] GET /api/me 200 OK"))


class AnswersTests(unittest.TestCase):
    def test_something_that_is_not_http_does_not_count_as_reloop(self):
        """On Windows a connection to a port nobody listens on yet can land on itself and read back its own request
        (seen while a test Reloop was starting: BadStatusLine «GET /api/me HTTP/1.1»). That is not Reloop answering."""
        import threading
        echo = socket.socket()
        echo.bind(("127.0.0.1", 0))
        echo.listen(1)
        self.addCleanup(echo.close)

        def answer_with_the_request():
            connection, _ = echo.accept()
            with connection:
                connection.sendall(connection.recv(1024))

        threading.Thread(target=answer_with_the_request, daemon=True).start()
        self.assertFalse(reloop_sandbox.answers(echo.getsockname()[1]))


class PortTests(unittest.TestCase):
    def test_free_port_is_bindable_and_never_a_protected_one(self):
        port = reloop_sandbox.pick_free_port()
        self.assertNotIn(port, reloop_sandbox.PROTECTED_PORTS)
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
            probe.bind(("127.0.0.1", port))


class CliWithoutTerminalTests(unittest.TestCase):
    """Without a terminal the command never asks: help on stdout, usage errors with exit 2, no state to deploy is exit 1."""

    def run_cli(self, *args):
        with tempfile.TemporaryDirectory() as temporary:
            environment = dict(os.environ, NO_COLOR="1", TEMP=temporary, TMP=temporary, TMPDIR=temporary, PYTHONIOENCODING="utf-8")
            return subprocess.run([sys.executable, "-X", "utf8", os.path.join(TOOLS_DIR, "reloop_sandbox.py"), *args],
                                  stdin=subprocess.DEVNULL, capture_output=True, text=True, encoding="utf-8", env=environment, timeout=60)

    def test_help_goes_to_stdout_without_escape_codes(self):
        result = self.run_cli("--help")
        self.assertEqual(result.returncode, 0)
        self.assertIn("deploy", result.stdout)
        self.assertNotIn("\033[", result.stdout)

    def test_no_action_without_terminal_is_usage_error(self):
        result = self.run_cli()
        self.assertEqual(result.returncode, 2)
        self.assertEqual(result.stdout, "")
        self.assertIn("start", result.stderr)

    def test_unknown_flag_is_usage_error(self):
        self.assertEqual(self.run_cli("--bogus").returncode, 2)

    def test_deploy_without_a_sandbox_fails_with_what_to_do(self):
        result = self.run_cli("deploy", "--yes")
        self.assertEqual(result.returncode, 1)
        self.assertIn("sandbox start", result.stderr)

    def test_build_without_a_sandbox_fails_with_what_to_do(self):
        result = self.run_cli("build")
        self.assertEqual(result.returncode, 1)
        self.assertIn("sandbox start", result.stderr)

    def test_status_and_stop_without_a_sandbox_are_fine(self):
        self.assertEqual(self.run_cli("status").returncode, 0)
        self.assertEqual(self.run_cli("stop").returncode, 0)


if __name__ == "__main__":
    unittest.main()
