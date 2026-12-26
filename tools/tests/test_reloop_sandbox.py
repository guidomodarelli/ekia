"""Tests for reloop_sandbox: deploy planning, ordering, build detection and the CLI contract without a terminal.

Run with the kit's Python, from tools/: ../python/Scripts/python.exe -m pytest tests/test_reloop_sandbox.py
"""
import os
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import time
import unittest
import unittest.mock

TOOLS_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, TOOLS_DIR)

import reloop_sandbox  # noqa: E402


class PlanDeployTests(unittest.TestCase):
    def test_only_files_edited_in_the_sandbox_are_deployed_with_the_worker_last(self):
        baseline = {"src/server/app.ts": "a", "app.js": "b", "reloop-app.html": "c"}
        sandbox = {"src/server/app.ts": "A", "app.js": "B", "reloop-app.html": "c", "nuevo.js": "n"}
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


    def test_ports_picked_and_not_yet_bound_are_never_repeated(self):
        # a port is bound only seconds after it is picked (wrangler takes that long to start): the next pick cannot be the same
        with unittest.mock.patch.dict(os.environ):
            os.environ.pop("PYTEST_XDIST_WORKER", None)   # outside a worker, any free port
            picked = [reloop_sandbox.pick_free_port() for _ in range(2000)]
        self.assertEqual(len(set(picked)), len(picked))

    def test_each_xdist_worker_picks_from_its_own_range_below_the_kernel_ephemeral_ports(self):
        # the kernel hands out 32768+ (Linux) or 49152+ (Mac, Windows) to any process binding port 0, wrangler's inner ones included
        ranges = {}
        for worker in ("gw0", "gw1", "gw15"):
            with unittest.mock.patch.dict(os.environ, {"PYTEST_XDIST_WORKER": worker}):
                reloop_sandbox._handed_out_ports.clear()
                ranges[worker] = {reloop_sandbox.pick_free_port() for _ in range(100)}
        reloop_sandbox._handed_out_ports.clear()
        everything = [port for ports in ranges.values() for port in ports]
        self.assertEqual(len(set(everything)), len(everything), "dos workers recibieron el mismo puerto")
        self.assertLess(max(everything), 32768)
        self.assertGreaterEqual(min(everything), 1024)

    def test_a_port_another_process_is_listening_on_is_never_picked(self):
        with unittest.mock.patch.dict(os.environ, {"PYTEST_XDIST_WORKER": "gw3"}):
            reloop_sandbox._handed_out_ports.clear()
            busy = reloop_sandbox.pick_free_port()
            with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as listener:
                listener.bind(("127.0.0.1", busy))
                listener.listen(1)
                reloop_sandbox._handed_out_ports.clear()   # as if it had been handed out by another process
                picked = [reloop_sandbox.pick_free_port() for _ in range(reloop_sandbox.WORKER_PORTS_MAX_EACH - 1)]
            reloop_sandbox._handed_out_ports.clear()
        self.assertNotIn(busy, picked)

    def test_with_many_workers_every_range_is_valid_below_the_ephemeral_ports_and_they_do_not_overlap(self):
        workers = 93
        seen = set()
        for index in (0, 1, 45, workers - 1):
            with unittest.mock.patch.dict(os.environ, {"PYTEST_XDIST_WORKER": f"gw{index}", "PYTEST_XDIST_WORKER_COUNT": str(workers)}):
                reloop_sandbox._handed_out_ports.clear()
                ports = {reloop_sandbox.pick_free_port() for _ in range(5)}   # the last worker's range is the one that overflowed
            self.assertTrue(all(1024 <= port < 32768 for port in ports), ports)
            self.assertFalse(seen & ports, "dos workers recibieron el mismo puerto")
            seen |= ports
        reloop_sandbox._handed_out_ports.clear()
        ranges = []
        for index in range(workers):
            with unittest.mock.patch.dict(os.environ, {"PYTEST_XDIST_WORKER": f"gw{index}", "PYTEST_XDIST_WORKER_COUNT": str(workers)}):
                ranges.append(reloop_sandbox._worker_port_range())
        for before, after in zip(ranges, ranges[1:]):
            self.assertLessEqual(before.stop, after.start)
        self.assertLessEqual(ranges[-1].stop, 32768)

    def test_too_many_workers_for_the_ports_fail_with_what_to_do_and_never_with_an_invalid_port(self):
        with unittest.mock.patch.dict(os.environ, {"PYTEST_XDIST_WORKER": "gw0", "PYTEST_XDIST_WORKER_COUNT": "5000"}):
            with self.assertRaises(reloop_sandbox.SandboxError) as raised:
                reloop_sandbox.pick_free_port()
        message = str(raised.exception)
        for part in ("ERROR:", "POR QUÉ:", "CÓMO:"):
            self.assertIn(part, message)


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


# Each process writes its pid and waits; the first argument says how many more it starts below it.
CHAIN_SCRIPT = """
import os, subprocess, sys, time
print(os.getpid(), flush=True)
below = int(sys.argv[1])
if below:
    subprocess.Popen([sys.executable, "-c", sys.argv[2], str(below - 1), sys.argv[2]])
time.sleep(60)
"""
# A leader whose grandchild lost its parent: it stays in the leader's group, but it is no longer its descendant.
ORPHAN_SCRIPT = """
import os, subprocess, sys, time
print(os.getpid(), flush=True)
middle = "import subprocess, sys; print(subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(60)'], stdout=subprocess.DEVNULL).pid, flush=True)"
subprocess.run([sys.executable, "-c", middle])
time.sleep(60)
"""


@unittest.skipIf(os.name == "nt", "en Windows lo hace taskkill /T")
class KillTreeTests(unittest.TestCase):
    DIES_WITHIN_SECONDS = 10

    def launch(self, script, *arguments, pid_count, **options):
        """Starts `script` and returns its process and the pids it and the ones below it wrote."""
        process = subprocess.Popen([sys.executable, "-c", script, *arguments], stdout=subprocess.PIPE, text=True, **options)
        self.addCleanup(process.stdout.close)
        self.addCleanup(process.wait)
        pids = []
        self.addCleanup(self.kill_left_over, pids)
        for _ in range(pid_count):
            pids.append(int(process.stdout.readline()))
        return process, pids

    def kill_left_over(self, pids):
        for pid in pids:
            try:
                os.kill(pid, signal.SIGKILL)
            except ProcessLookupError:   # what the test expects
                pass

    def running(self, pids):
        """Which of `pids` still run. A zombie (state Z) already finished: it only waits for its parent to collect it."""
        listing = subprocess.run(["ps", "-o", "pid=", "-o", "stat=", "-p", ",".join(map(str, pids))],
                                 capture_output=True, text=True).stdout
        return [int(pid) for pid, state in map(str.split, listing.splitlines()) if not state.startswith("Z")]

    def still_alive(self, pids):
        """Which of `pids` are alive once they had time to finish."""
        deadline = time.monotonic() + self.DIES_WITHIN_SECONDS
        while time.monotonic() < deadline:
            alive = self.running(pids)
            if not alive:
                break
            time.sleep(0.05)
        return alive

    def test_a_process_that_shares_the_group_of_its_caller_dies_with_all_below_it_and_nobody_else(self):
        neighbour, _ = self.launch(CHAIN_SCRIPT, "0", CHAIN_SCRIPT, pid_count=1)
        process, pids = self.launch(CHAIN_SCRIPT, "2", CHAIN_SCRIPT, pid_count=3)
        self.assertEqual({os.getpgid(pid) for pid in (*pids, neighbour.pid)}, {os.getpgrp()})

        reloop_sandbox.kill_tree(process.pid)

        self.assertEqual(self.still_alive(pids), [], "ERROR: kill_tree dejó procesos vivos. POR QUÉ: reloop.py dev lanza "
                         "Vite en su mismo grupo, y quedaría prendido trabando el próximo dev. CÓMO: kill_tree() termina el "
                         "proceso y sus descendientes aunque no lidere su grupo.")
        self.assertIsNone(neighbour.poll(), "ERROR: kill_tree mató a un proceso de afuera del árbol. POR QUÉ: el grupo es también "
                          "el de quien llama. CÓMO: no señales el grupo de un proceso que no lo lidera.")

    def test_a_leader_also_takes_down_the_ones_of_its_group_that_lost_their_parent(self):
        process, pids = self.launch(ORPHAN_SCRIPT, pid_count=2, start_new_session=True)

        reloop_sandbox.kill_tree(process.pid)

        self.assertEqual(self.still_alive(pids), [], "ERROR: quedó vivo un proceso del grupo que ya no tenía a su padre. "
                         "POR QUÉ: la copia de «sandbox stop» dejaría un workerd ocupando su puerto. CÓMO: kill_tree() suma a "
                         "los descendientes los procesos del grupo que lidera el pid.")

    def test_a_finished_process_that_nobody_collected_does_not_count_as_alive(self):
        process, pids = self.launch(CHAIN_SCRIPT, "0", CHAIN_SCRIPT, pid_count=1)
        self.assertEqual(self.running(pids), pids)

        process.kill()   # without wait() or poll() it stays as a zombie

        self.assertEqual(self.still_alive(pids), [], "ERROR: un zombi cuenta como vivo. POR QUÉ: en un contenedor cuyo PID 1 no "
                         "recoge huérfanos, estos tests fallarían aunque kill_tree ande. CÓMO: running() descarta los de estado Z.")

    def test_a_process_that_already_finished_is_not_an_error(self):
        process = subprocess.Popen([sys.executable, "-c", ""])
        process.wait()
        reloop_sandbox.kill_tree(process.pid)


if __name__ == "__main__":
    unittest.main()
