"""«Claude atento» end to end: reloop.py launches tools/watcher.py, the watcher asks a real test Reloop (ReloopServer, on a
free port) and opens a fake `claude` when something needs it.

The external edge is Claude's executable: a script that records argv, folder, environment and whether it has a visible
window, and answers stream-json with one step and a result (RELOOP_WATCHER_CLAUDE points to it). The real Claude is never
launched and the user's Reloop is never touched: Claude atento's state goes to a temporary folder (RELOOP_ATENTO_DIR) and
the kit to another one (EKIA_HOME).

Each test class has its own test Reloop: the switch, the card and the pending changes belong to a Reloop, so two watchers on
the same one would take each other's jobs. That lets pytest-xdist (`--dist loadscope`) run each class in its own worker.

Run with the kit's Python, from tools/: ../python/Scripts/python.exe -m pytest
"""
import ctypes
import glob
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import unittest

TOOLS_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, TOOLS_DIR)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import reloop_sandbox  # noqa: E402
from test_reloop_integration import ReloopServer, wrangler_missing_reason  # noqa: E402

GREEN_WITHIN_SECONDS = 45
JOB_WITHIN_SECONDS = 60
LISTENED_WITHIN_SECONDS = 45
# The watcher's loop is synchronous: a poll that brings a job runs it to the end before the next poll. So once two more
# polls reached Reloop, a job that was going to be (wrongly) opened already left its run record.
POLLS_TO_SETTLE = 2
LISTENER_POLL_LOG_LINE = "GET /api/watch/listen "   # what wrangler writes in the test Reloop's log for each poll
RELOOP_OFF_SECONDS = 12   # without Reloop there is no poll to count: the watcher must still be alive after this long
BOARD_ID = "prueba-atento"

FAKE_CLAUDE = r'''
import ctypes, json, os, sys, time
record_dir = os.environ["FAKE_CLAUDE_DIR"]
args = sys.argv[1:]
if args[:2] == ["login", "status"]:
    with open(os.path.join(record_dir, "codex-consultado"), "w", encoding="utf-8") as marker:
        marker.write("1")
    print("Logged in using API key" if os.path.exists(os.path.join(record_dir,"api")) else "Logged in using ChatGPT", file=sys.stderr)
    sys.exit(0)
if args[:2] == ["auth", "status"]:
    authorized_file = os.path.join(record_dir, "autorizado")
    authorized = not os.path.exists(authorized_file) or open(authorized_file).read().strip() == "1"
    print(json.dumps({"loggedIn": authorized}))
    sys.exit(0)
window_visible = None
if os.name == "nt":
    window = ctypes.windll.kernel32.GetConsoleWindow()
    window_visible = bool(window) and bool(ctypes.windll.user32.IsWindowVisible(window))
record = {"argv": args, "cwd": os.getcwd(), "pid": os.getpid(), "start": time.time(), "window_visible": window_visible,
          "faro": os.getenv("RELOOP_FARO_TASK"),
          "api_keys": sorted(key for key in ("OPENAI_API_KEY","CODEX_API_KEY") if os.getenv(key)),
          "claude_env": sorted(k for k in os.environ if k.startswith("CLAUDE") or k.startswith("ANTHROPIC")),
          "prompt": sys.stdin.read(), "reloop_url": os.environ.get("RELOOP_URL")}
# What a real Claude would do with an idea: run the kit's tool as is, with the environment Claude atento gave it
organize_file = os.path.join(record_dir, "organizar.json")
if os.path.exists(organize_file):
    import subprocess
    with open(organize_file, encoding="utf-8") as f:
        organize = json.load(f)
    done = subprocess.run([sys.executable, organize["ideas_tool"], "organize", organize["id"], "--title", organize["title"]],
                          capture_output=True, text=True, encoding="utf-8", errors="replace")
    record["organize"] = {"exit": done.returncode, "output": done.stdout + done.stderr}
path = os.path.join(record_dir, "runs", "%d.json" % os.getpid())
os.makedirs(os.path.dirname(path), exist_ok=True)
with open(path, "w", encoding="utf-8") as f:
    json.dump(record, f)
step = {"type": "assistant", "message": {"content": [{"type": "tool_use", "name": "Bash", "input": {"description": "Leyendo el feedback del video"}}]}}
print(json.dumps(step), flush=True)
production_file = os.path.join(record_dir, "production.json")
if os.path.exists(production_file):
    with open(production_file, encoding="utf-8") as reply:
        production = json.load(reply)
    if production.get("checkpoint"):
        item = {"type": "text", "text": "RELOOP_LISTO " + production["checkpoint"]}
        print(json.dumps({"type": "assistant", "message": {"content": [item]}}), flush=True)
seconds_file = os.path.join(record_dir, "segundos")
time.sleep(float(open(seconds_file).read()) if os.path.exists(seconds_file) else 0)
final = "Corregí el video.\nARCHIVO: -\nVIDEO: -\nLISTOS: 1\nRESULTADO: listo"
if os.path.exists(production_file):
    final = production["result"]
if "exec" in args:
    if os.path.exists(os.path.join(record_dir, "sin_entrega")):
        final = "No pude abrir el archivo para editarlo."
    print(json.dumps({"type":"item.completed","item":{"type":"command_execution","aggregated_output":"RELOOP_LISTO video:abcdeabcde"}}))
    print(json.dumps({"type":"item.completed","item":{"type":"agent_message","text":final}}),flush=True)
    print(json.dumps({"type":"turn.completed"}),flush=True)
else:
    print(json.dumps({"type": "result", "is_error": False, "result": final}), flush=True)
record["end"] = time.time()
with open(path, "w", encoding="utf-8") as f:
    json.dump(record, f)
'''


def process_alive(pid):
    """Is that process still running? (Windows: os.kill would terminate it, so it asks the system instead.)"""
    if os.name == "nt":
        handle = ctypes.windll.kernel32.OpenProcess(0x1000, False, int(pid))   # PROCESS_QUERY_LIMITED_INFORMATION
        if not handle:
            return False
        exit_code = ctypes.c_ulong()
        ctypes.windll.kernel32.GetExitCodeProcess(handle, ctypes.byref(exit_code))
        ctypes.windll.kernel32.CloseHandle(handle)
        return exit_code.value == 259   # STILL_ACTIVE
    try:
        os.kill(int(pid), 0)
        return True
    except OSError:
        return False


def wait_for(condition, timeout, message):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        value = condition()
        if value:
            return value
        time.sleep(0.5)
    raise AssertionError(message)


@unittest.skipIf(wrangler_missing_reason(), wrangler_missing_reason() or "")
class ClaudeAtentoCase(unittest.TestCase):
    """Base of the Claude atento tests: one test Reloop per class (see the module docstring); it has no tests of its own."""

    @classmethod
    def setUpClass(cls):
        cls.workspace = tempfile.mkdtemp(prefix="reloop-atento-")
        cls.server = ReloopServer(cls.workspace)
        cls.server.prepare()
        cls.server.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.stop()
        shutil.rmtree(cls.workspace, ignore_errors=True)

    def setUp(self):
        self.started_ms = int(time.time() * 1000)
        self.case_dir = tempfile.mkdtemp(prefix="caso-", dir=self.workspace)
        self.state_dir, self.fake_dir, self.work_folder, self.kit_dir = (os.path.join(self.case_dir, x) for x in ("estado", "claude", "trabajo", "kit"))
        for folder in (self.state_dir, self.fake_dir, self.work_folder, self.kit_dir):
            os.makedirs(folder)
        with open(os.path.join(self.fake_dir, "fake_claude.py"), "w", encoding="utf-8") as f:
            f.write(FAKE_CLAUDE)
        if os.name == "nt":
            self.claude = os.path.join(self.fake_dir, "claude.cmd")
            with open(self.claude, "w", encoding="utf-8") as f:
                f.write(f'@"{sys.executable}" "{os.path.join(self.fake_dir, "fake_claude.py")}" %*\n')
        else:
            self.claude = os.path.join(self.fake_dir, "claude")
            with open(self.claude, "w", encoding="utf-8") as f:
                f.write(f'#!/bin/sh\nexec "{sys.executable}" "{os.path.join(self.fake_dir, "fake_claude.py")}" "$@"\n')
            os.chmod(self.claude, 0o755)
        self.env = {**os.environ, "RELOOP_PORT": str(self.server.port), "RELOOP_ATENTO_DIR": self.state_dir, "EKIA_HOME": self.kit_dir,
                    "RELOOP_WATCHER_CLAUDE": self.claude, "FAKE_CLAUDE_DIR": self.fake_dir,
                    "RELOOP_WATCHER_CODEX": self.claude,
                    "RELOOP_PHONE_PORT": str(reloop_sandbox.pick_free_port())}
        self.env.pop("RELOOP_URL", None)
        self.switch(False)
        # The --notify program goes before the Mac or Windows notification: Python (which just exits) keeps toasts off the screen
        self.run_tool("watcher.py", "install", "--kit", "--folder", self.work_folder, "--no-login", "--no-background", "--notify", sys.executable)

    def tearDown(self):
        self.run_tool("reloop.py", "stop")
        self.switch(False)

    # ---------------------------------------------------------------- helpers
    def run_tool(self, script, *args, env=None, timeout=120):
        result = subprocess.run([sys.executable, os.path.join(TOOLS_DIR, script), *args], capture_output=True, text=True,
                                encoding="utf-8", errors="replace", env=env or self.env, timeout=timeout)
        self.assertEqual(result.returncode, 0, f"{script} {' '.join(args)} falló:\n{result.stdout}\n{result.stderr}")
        return result.stdout + result.stderr

    def switch(self, on):
        status, body = self.server.request("PUT", "/api/watch", {"enabled": on})
        self.assertEqual(status, 200, body)
        return body

    def attentive(self):
        status, body = self.server.request("GET", "/api/watch")
        self.assertEqual(status, 200, body)
        return body

    def start_with_reloop(self):
        """What happens every time Reloop starts: reloop.py (here through «list», which calls ensure_running) launches the watcher."""
        self.run_tool("reloop.py", "list")
        return wait_for(lambda: self.attentive().get("listening"), GREEN_WITHIN_SECONDS,
                        f"ERROR: Claude atento no se puso verde en {GREEN_WITHIN_SECONDS} s después de reloop.py. POR QUÉ: la persona "
                        "ve «no está corriendo» con todo prendido. CÓMO: revisá reloop.start_watcher_if_enabled y watcher.run_loop "
                        f"(log en {self.state_dir}).")

    def runs(self, finished_only=False):
        out = []
        for path in glob.glob(os.path.join(self.fake_dir, "runs", "*.json")):
            try:
                with open(path, encoding="utf-8") as f:
                    run = json.load(f)
            except ValueError:   # being written right now
                continue
            if not finished_only or "end" in run:
                out.append(run)
        return sorted(out, key=lambda run: run["start"])

    def finished_progress(self, ok):
        """The card's last job of THIS test (Reloop keeps the previous one for 2 h), once it finished with that result."""
        progress = self.attentive().get("progress") or {}
        fresh = (progress.get("startedAt") or 0) >= self.started_ms and progress.get("finishedAt") and progress.get("ok") is ok
        return progress if fresh else None

    def watcher_pid(self):
        with open(os.path.join(self.state_dir, "correr.pid")) as f:
            return int(f.read().strip())

    def ask_to_redo(self, title):
        status, body = self.server.request("POST", "/api/upload/start", {"title": title, "type": "video/mp4", "duration": 12})
        self.assertEqual(status, 200, body)
        status, meta = self.server.request("PATCH", f"/api/meta/{body['vid']}", {"status": "redo"})
        self.assertEqual(status, 200, meta)
        return body["vid"]

    def set_fake(self, name, value):
        with open(os.path.join(self.fake_dir, name), "w") as f:
            f.write(str(value))

    def listener_polls(self):
        return self.server.log_text().count(LISTENER_POLL_LOG_LINE)

    def wait_until_listened(self):
        """Waits until the watcher asked Reloop POLLS_TO_SETTLE more times: by then it saw what changed and did its part."""
        target = self.listener_polls() + POLLS_TO_SETTLE
        wait_for(lambda: self.listener_polls() >= target, LISTENED_WITHIN_SECONDS,
                 f"ERROR: Claude atento no le preguntó a Reloop {POLLS_TO_SETTLE} veces en {LISTENED_WITHIN_SECONDS} s. POR QUÉ: "
                 "sin esas preguntas no se puede afirmar que no hizo nada. CÓMO: revisá watcher.run_loop y que wrangler siga "
                 f"anotando «{LISTENER_POLL_LOG_LINE.strip()}» en {self.server.log_path}.")


class CardTests(ClaudeAtentoCase):
    def test_the_card_no_longer_offers_a_chat_request(self):
        body = self.attentive()
        for removed in ("pedido", "chat", "ayudante"):
            self.assertNotIn(removed, body, f"ERROR: /api/watch todavía trae «{removed}». POR QUÉ: el modo chat se borró; "
                                            "Claude atento lo lanza el kit. CÓMO: sacalo de statusOf() en reloop/web/src/server/routes/watch.ts.")


class ProductionQueueTests(ClaudeAtentoCase):
    def test_codex_uses_the_selected_chatgpt_session_for_automatic_jobs(self):
        self.env.update({"OPENAI_API_KEY":"clave-de-prueba","CODEX_API_KEY":"otra-clave-de-prueba"})
        status, _ = self.server.request("PUT", "/api/watch", {"provider": "codex"})
        self.assertEqual(status, 200)
        self.addCleanup(self.server.request, "PUT", "/api/watch", {"provider": "claude"})
        path = self.produce("dd1234567890abcd", json.dumps({"event": "complete", "message": "Revisá la apertura", "outputs": []}))
        self.assertEqual(self.wait_for_job(path, "completed")["message"], "Revisá la apertura")
        run, = self.runs()
        self.assertIn("exec", run["argv"])
        self.assertEqual(run["faro"], "1")
        self.assertFalse(run["api_keys"])
        self.assertNotIn("danger-full-access",run["argv"])
        self.assertIn("--json", run["argv"])
        self.assertIn('forced_login_method="chatgpt"', run["argv"])
        self.assertNotIn('"lease":', run["prompt"])
        self.assertIn("Proponé un tema sencillo", run["prompt"])

    def produce(self, job_id, result, checkpoint=None, seconds=0):
        with open(os.path.join(self.fake_dir, "production.json"), "w", encoding="utf-8") as reply:
            json.dump({"result": result, "checkpoint": checkpoint}, reply)
        with open(os.path.join(self.fake_dir, "segundos"), "w", encoding="utf-8") as duration:
            duration.write(str(seconds))
        self.switch(True)
        self.start_with_reloop()
        path = "/api/production/jobs/" + job_id
        status, body = self.server.request("PUT", path, {"kind": "suggest", "mode": "auto", "request": "Proponé un tema sencillo",
                                                        "projectId": "project:" + job_id, "resources": []})
        self.assertEqual(status, 200, body)
        return path

    def wait_for_job(self, path, state, outputs=None):
        def reached():
            status, job = self.server.request("GET", path)
            self.assertEqual(status, 200, job)
            return job if job["state"] == state and (outputs is None or outputs == job["outputs"]) else None
        return wait_for(reached, JOB_WITHIN_SECONDS, f"ERROR: faltó {state}. POR QUÉ: no se puede seguir el pedido. "
                        f"CÓMO: revisá {path}, watcher.run_loop y el registro del asistente en {self.state_dir}.")

    def test_a_local_request_gets_a_verified_answer_without_sharing_the_lease(self):
        path = self.produce("aa1234567890abcd", json.dumps({"event": "complete", "message": "Mostrá el primer paso", "outputs": []}))
        job = self.wait_for_job(path, "completed")
        self.assertEqual(job["message"], "Mostrá el primer paso")
        run, = self.runs()
        self.assertIn("Proponé un tema sencillo", run["prompt"])
        self.assertNotIn('"lease":', run["prompt"])
        self.assertEqual(run["reloop_url"].rstrip("/"), f"http://127.0.0.1:{self.server.port}")

    def test_a_bad_answer_reports_the_failure_without_showing_private_output(self):
        path = self.produce("bb1234567890abcd", "Error privado del ejecutable")
        job = self.wait_for_job(path, "failed")
        self.assertNotIn("privado", job["message"])
        self.assertIn("respuesta", job["message"])

    def test_a_verified_checkpoint_survives_cancelling_the_worker(self):
        status, entry = self.server.request("POST", "/api/ideas", {"title": "Un ejemplo de idea", "body": "El paso inicial"})
        self.assertEqual(status, 200, entry)
        checkpoint = "idea:" + entry["id"]
        path = self.produce("cc1234567890abcd", "Tarde", checkpoint, 90)
        job = self.wait_for_job(path, "running", [checkpoint])
        active = self.attentive()
        self.assertTrue(active["working"], "ERROR: Claude aparece inactivo durante la edición. POR QUÉ: el pedido "
                        "frena el sondeo. CÓMO: actualizá la actividad al tomarlo y al informar avances.")
        self.assertIsNone(active["progress"]["finishedAt"])
        run, = self.runs()
        self.server.request("PATCH", path, {"revision": job["revision"], "action": "cancel"})
        self.wait_for_job(path, "cancelled", [checkpoint])
        wait_for(lambda: not self.attentive()["working"], JOB_WITHIN_SECONDS,
                 "ERROR: la actividad sigue después de cancelar. POR QUÉ: confunde al retomar. "
                 "CÓMO: avisá el fin a Reloop cuando termine el asistente.")
        self.assertTrue(self.attentive()["progress"]["finishedAt"])
        self.assertFalse(process_alive(run["pid"]))


class RedoTests(ClaudeAtentoCase):
    def test_redo_opens_a_hidden_clean_claude_and_the_card_shows_its_steps(self):
        self.switch(True)
        self.start_with_reloop()
        self.ask_to_redo("Reel de prueba")
        run = wait_for(lambda: (self.runs(finished_only=True) or [None])[0], JOB_WITHIN_SECONDS,
                       "ERROR: pasar un video a «Hacer de nuevo» no abrió a Claude. POR QUÉ: es lo que promete el switch. "
                       "CÓMO: seguí /api/watch/listen → watcher.handle_job → run_claude.")
        for flag in ("-p", "--output-format", "stream-json", "--permission-mode", "dontAsk", "--strict-mcp-config", "--session-id"):
            self.assertIn(flag, run["argv"])
        self.assertEqual(run["argv"][run["argv"].index("--tools") + 1], "Bash,Read,Write,Edit,Glob,Grep,Skill,TodoWrite")
        self.assertEqual(os.path.normcase(os.path.realpath(run["cwd"])), os.path.normcase(os.path.realpath(self.work_folder)))
        self.assertEqual(run["claude_env"], [], "ERROR: el Claude lanzado hereda variables CLAUDE*/ANTHROPIC*. POR QUÉ: usaría "
                                               "la sesión o la llave de otro. CÓMO: watcher.claude_environment.")
        if os.name == "nt":
            self.assertFalse(run["window_visible"], "ERROR: Claude se abrió con una ventana visible. POR QUÉ: trabaja de fondo. "
                                                    "CÓMO: CREATE_NO_WINDOW en watcher.WIN_CLAUDE_FLAGS.")
        self.assertIn("Hacer de nuevo", run["prompt"])
        progress = wait_for(lambda: self.finished_progress(True), 20, "ERROR: la tarjeta no muestra el fin del trabajo.")
        self.assertIn("Leyendo el feedback del video", progress["steps"])
        notes = wait_for(lambda: glob.glob(os.path.join(self.work_folder, "Lo que hizo Claude atento", "*.md")), 10,
                         "ERROR: no quedó la nota del trabajo en «Lo que hizo Claude atento».")
        self.assertEqual(len(notes), 1)


class IdeasTests(ClaudeAtentoCase):
    def test_an_idea_saved_raw_opens_claude_to_organize_it(self):
        """Ideas (30/11/2026): what the person writes or dictates on /ideas is saved raw and Claude atento organizes it with
        `ideas.py organize`. The card says «Ordenar 1 idea» (never the person's words as the task) and a good run of an
        idea sends no «listo para revisar» notification: the page shows it organized by itself."""
        self.switch(True)
        self.start_with_reloop()
        status, idea = self.server.request("POST", "/api/ideas", {"raw": "un reel de los errores de luz"})
        self.assertEqual(status, 200, idea)
        run = wait_for(lambda: (self.runs(finished_only=True) or [None])[0], JOB_WITHIN_SECONDS,
                       "ERROR: guardar una idea cruda en /ideas no abrió a Claude. POR QUÉ: Claude atento la tiene que "
                       "ordenar. CÓMO: seguí POST /api/ideas → notifyWatch (kind idea) → /api/watch/listen → watcher.handle_job.")
        # only ASCII pieces: the fake Claude reads its stdin with the system's encoding
        self.assertIn("- Ordenar ideas: 1 idea sin ordenar en la p", run["prompt"])
        self.assertIn('Ideas ("un reel de los errores de luz").', run["prompt"])
        self.assertIn("python ideas.py list --unorganized", run["prompt"])
        self.assertIn("ideas.py organize", run["prompt"])
        progress = wait_for(lambda: self.finished_progress(True), 20, "ERROR: la tarjeta no muestra el fin del trabajo.")
        self.assertEqual(progress["task"], "Ordenar 1 idea", "ERROR: la tarjeta de Claude atento no dice qué hace con las "
                         "ideas. CÓMO: watcher.task_title con RX_IDEAS.")
        self.wait_until_listened()   # the batch closes on the next poll: that is when a notification would go out
        log_path = os.path.join(self.state_dir, "ayudante.log")
        with open(log_path, encoding="utf-8", errors="replace") as log:
            self.assertNotIn("listo para revisar", log.read(), "ERROR: ordenar una idea avisó «listo para revisar». POR QUÉ: "
                             "no hay ningún video para revisar. CÓMO: watcher.notify_batch con tipo «ideas».")


class IdeaChatTests(ClaudeAtentoCase):
    def test_a_message_about_an_idea_opens_claude_to_edit_it(self):
        """«Editar con Faro» (30/11/2026): a message of the person about an idea opens Claude atento to answer it with
        `ideas.py reply`. The card says «Editar 1 idea» (never the person's words as the task) and a good run sends no
        «listo para revisar» notification: the panel shows the answer by itself."""
        status, idea = self.server.request("POST", "/api/ideas", {"title": "Reel de luz"})
        self.assertEqual(status, 200, idea)
        self.switch(True)
        self.start_with_reloop()
        status, waiting = self.server.request("POST", f"/api/ideas/{idea['id']}/messages",
                                              {"id": "a1b2c3d4e5f6", "text": "que sea de noche", "provider": "claude"})
        self.assertEqual(status, 200, waiting)
        run = wait_for(lambda: (self.runs(finished_only=True) or [None])[0], JOB_WITHIN_SECONDS,
                       "ERROR: mandar un mensaje sobre una idea no abrió a Claude. POR QUÉ: Claude atento lo tiene que "
                       "responder. CÓMO: seguí POST /api/ideas/:id/messages → notifyWatch (kind chat) → /api/watch/listen "
                       "→ watcher.handle_job.")
        # only ASCII pieces: the fake Claude reads its stdin with the system's encoding
        self.assertIn("- Editar ideas: 1 idea con mensajes de la persona esperando respuesta en la p", run["prompt"])
        self.assertIn('Ideas ("Reel de luz").', run["prompt"])
        self.assertIn("python ideas.py pending-chats", run["prompt"])
        self.assertIn("ideas.py reply", run["prompt"])
        progress = wait_for(lambda: self.finished_progress(True), 20, "ERROR: la tarjeta no muestra el fin del trabajo.")
        self.assertEqual(progress["task"], "Editar 1 idea", "ERROR: la tarjeta de Claude atento no dice qué hace con la "
                         "conversación. CÓMO: watcher.task_title con RX_TEXT_JOBS.")
        self.wait_until_listened()   # the batch closes on the next poll: that is when a notification would go out
        log_path = os.path.join(self.state_dir, "ayudante.log")
        with open(log_path, encoding="utf-8", errors="replace") as log:
            self.assertNotIn("listo para revisar", log.read(), "ERROR: responder una conversación avisó «listo para "
                             "revisar». POR QUÉ: no hay ningún video para revisar. CÓMO: watcher.notify_batch con tipo «chats».")


class OneAtATimeTests(ClaudeAtentoCase):
    def test_one_watcher_per_computer_and_one_claude_at_a_time(self):
        self.switch(True)
        self.start_with_reloop()
        second = subprocess.run([sys.executable, os.path.join(TOOLS_DIR, "watcher.py"), "run", "--with-reloop"], capture_output=True,
                                text=True, encoding="utf-8", errors="replace", env=self.env, timeout=30)
        self.assertIn("ya está corriendo", second.stdout, "ERROR: un segundo watcher.py run no salió. POR QUÉ: dos abrirían dos "
                                                         "Claude por cada botón. CÓMO: watcher.take_single_instance_lock.")
        self.set_fake("segundos", 4)
        self.ask_to_redo("Primero")
        wait_for(lambda: self.runs(), JOB_WITHIN_SECONDS, "ERROR: el primer cambio no abrió a Claude.")
        self.ask_to_redo("Segundo")
        first, then = wait_for(lambda: (lambda done: done if len(done) >= 2 else None)(self.runs(finished_only=True)), JOB_WITHIN_SECONDS,
                               "ERROR: el segundo cambio no se hizo después del primero.")
        self.assertGreaterEqual(then["start"], first["end"], "ERROR: dos Claude trabajaron a la vez. POR QUÉ: se pisan en la misma "
                                                             "carpeta. CÓMO: un trabajo por vez en watcher.run_loop.")


class StopTests(ClaudeAtentoCase):
    def test_stop_takes_claude_down_and_the_cut_job_is_not_repeated(self):
        self.switch(True)
        self.start_with_reloop()
        self.set_fake("segundos", 120)
        self.ask_to_redo("Se corta a la mitad")
        run = wait_for(lambda: (self.runs() or [None])[0], JOB_WITHIN_SECONDS, "ERROR: el cambio no abrió a Claude.")
        watcher_pid = self.watcher_pid()
        self.run_tool("reloop.py", "stop")
        wait_for(lambda: not process_alive(watcher_pid) and not process_alive(run["pid"]), 20,
                 "ERROR: reloop.py stop dejó vivos a Claude atento o al Claude que trabajaba. POR QUÉ: seguiría trabajando sin "
                 "Reloop. CÓMO: reloop.stop_watcher → watcher.stop_running (taskkill /T en Windows).")
        self.set_fake("segundos", 0)
        self.start_with_reloop()
        progress = wait_for(lambda: self.finished_progress(False), 20, "ERROR: el trabajo cortado no figura como falla en la tarjeta.")
        self.assertIn("Se cortó a la mitad", progress["reason"])
        self.wait_until_listened()
        self.assertEqual(len(self.runs()), 1, "ERROR: el trabajo cortado se repitió al volver. POR QUÉ: la persona no lo pidió de "
                                              "nuevo y gasta del plan. CÓMO: guardá «desde» antes de lanzar (watcher.handle_job).")


class AuthorizationTests(ClaudeAtentoCase):
    def test_a_codex_turn_without_confirmation_does_not_mark_the_video_done(self):
        self.server.request("PUT", "/api/watch", {"provider": "codex"})
        self.addCleanup(self.server.request, "PUT", "/api/watch", {"provider": "claude"})
        self.set_fake("sin_entrega", 1)
        self.switch(True)
        self.start_with_reloop()
        video = self.ask_to_redo("No hay entrega")
        wait_for(lambda: self.attentive()["videos"][video]["state"] in ("done", "failed"), 35,
                 "Faro no cerró el pedido con la respuesta de Codex.")
        self.assertEqual(self.attentive()["videos"][video]["state"], "failed")

    def test_claude_listens_without_waiting_for_a_codex_login_check(self):
        self.switch(True)
        self.start_with_reloop()
        self.assertFalse(os.path.exists(os.path.join(self.fake_dir, "codex-consultado")),
                         "La escucha de Claude no necesita consultar la sesión de Codex.")

    def test_expired_codex_session_keeps_the_video_until_chatgpt_is_available(self):
        self.server.request("PUT", "/api/watch", {"provider": "codex"})
        self.addCleanup(self.server.request, "PUT", "/api/watch", {"provider": "claude"})
        self.switch(True)
        self.start_with_reloop()
        wait_for(lambda: self.attentive().get("codex") == "ready", 30, "Falta la sesión inicial de ChatGPT.")
        self.set_fake("api", 1)
        video = self.ask_to_redo("Se venció la sesión")
        wait_for(lambda: self.attentive().get("codex") == "needs_authorization", 35,
                 "Faro siguió anunciando una sesión de ChatGPT vencida.")
        self.assertEqual(self.attentive()["videos"][video]["state"], "requested")
        self.assertEqual(self.runs(), [])
        os.remove(os.path.join(self.fake_dir, "api"))
        wait_for(lambda: len(self.runs()) == 1, 40, "No retomó el pedido al volver la sesión.")
        self.assertIn("exec", self.runs()[0]["argv"])

    def test_codex_does_not_dispatch_with_an_api_key_or_switch_to_claude(self):
        self.set_fake("api",1)
        status, _ = self.server.request("PUT","/api/watch",{"provider":"codex"})
        self.assertEqual(status,200)
        self.addCleanup(self.server.request, "PUT", "/api/watch", {"provider": "claude"})
        self.switch(True)
        self.start_with_reloop()
        wait_for(lambda: self.attentive().get("codex")=="needs_authorization", 30,
                 "Faro debe pedir una sesión de ChatGPT cuando el CLI solo tiene una clave de API.")
        video = self.ask_to_redo("Sin ChatGPT")
        self.wait_until_listened()
        self.assertEqual(self.runs(), [])
        self.assertEqual(self.attentive()["videos"][video]["state"], "requested")

    def test_without_authorization_the_job_fails_with_the_reason_and_is_not_repeated(self):
        self.set_fake("autorizado", 0)
        self.switch(True)
        self.start_with_reloop()
        wait_for(lambda: self.attentive().get("claude") == "needs_authorization", 30,
                 "ERROR: la tarjeta no sabe que falta autorizar a Claude. CÓMO: watcher manda claude=needs_authorization al escuchar (listen_url).")
        self.ask_to_redo("Sin autorizar")
        progress = wait_for(lambda: self.finished_progress(False), JOB_WITHIN_SECONDS,
                            "ERROR: sin autorizar, el trabajo no falló con su motivo en la tarjeta.")
        self.assertIn("Falta autorizar", progress["reason"])
        self.set_fake("autorizado", 1)
        self.wait_until_listened()
        self.assertEqual(self.runs(), [], "ERROR: el trabajo que falló por falta de autorización se repitió solo.")


class ReloopOffTests(ClaudeAtentoCase):
    def test_with_reloop_off_claude_is_never_opened(self):
        dead_port = str(reloop_sandbox.pick_free_port())
        env = {**self.env, "RELOOP_PORT": dead_port, "RELOOP_ATENTO_DIR": os.path.join(self.case_dir, "estado-sin-reloop")}
        self.run_tool("watcher.py", "install", "--kit", "--folder", self.work_folder, "--no-login", "--no-background", env=env)
        watcher = subprocess.Popen([sys.executable, os.path.join(TOOLS_DIR, "watcher.py"), "run", "--with-reloop"], env=env,
                                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            time.sleep(RELOOP_OFF_SECONDS)
            self.assertIsNone(watcher.poll(), "ERROR: sin Reloop, watcher.py se cerró enseguida (tiene que esperar ~10 min).")
            self.assertEqual(self.runs(), [], "ERROR: con Reloop apagado se abrió Claude.")
        finally:
            reloop_sandbox.kill_tree(watcher.pid)
            watcher.wait(timeout=30)


class TwoReloopsTests(ClaudeAtentoCase):
    """Claude atento listening to two kit Reloops at once (the one of reloop.py start and the one of reloop.py dev): the
    Claude it opens works on the Reloop its job came from, and one that is off does not hold up the other."""

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.second_workspace = tempfile.mkdtemp(prefix="reloop-atento-segundo-")
        cls.second_server = ReloopServer(cls.second_workspace)
        try:
            cls.second_server.prepare()
            cls.second_server.start()
        except Exception:
            super().tearDownClass()
            raise

    @classmethod
    def tearDownClass(cls):
        cls.second_server.stop()
        shutil.rmtree(cls.second_workspace, ignore_errors=True)
        super().tearDownClass()

    def tearDown(self):
        super().tearDown()
        status, body = self.second_server.request("PUT", "/api/watch", {"enabled": False})
        self.assertEqual(status, 200, body)

    def listen_also_to(self, url):
        self.run_tool("watcher.py", "install", "--kit", "--reloop", url, "--folder", self.work_folder, "--no-login", "--no-background")

    def test_an_idea_in_the_second_reloop_is_organized_there_and_not_in_the_first(self):
        second_url = f"http://127.0.0.1:{self.second_server.port}"
        self.listen_also_to(second_url)
        status, body = self.second_server.request("PUT", "/api/watch", {"enabled": True})
        self.assertEqual(status, 200, body)
        self.start_with_reloop()   # the first Reloop launches it, as reloop.py start does
        status, idea = self.second_server.request("POST", "/api/ideas", {"raw": "un reel del segundo Reloop"})
        self.assertEqual(status, 200, idea)
        with open(os.path.join(self.fake_dir, "organizar.json"), "w", encoding="utf-8") as handle:
            json.dump({"ideas_tool": os.path.join(TOOLS_DIR, "ideas.py"), "id": idea["id"], "title": "Ordenada en el segundo"}, handle)
        run = wait_for(lambda: (self.runs(finished_only=True) or [None])[0], JOB_WITHIN_SECONDS,
                       "ERROR: una idea guardada en el segundo Reloop no abrió a Claude. CÓMO: watcher.run_loop con dos fuentes kit.")
        self.assertEqual(run["reloop_url"], second_url,
                         "ERROR: el Claude que abrió Claude atento para un trabajo del segundo Reloop no recibió RELOOP_URL de "
                         "ese Reloop. POR QUÉ: ideas.py, scale.py y las demás herramientas del kit escribirían en el Reloop del "
                         "8795 (reloop.BASE) y no en el del trabajo. CÓMO: run_claude en tools/watcher.py le pasa "
                         "RELOOP_URL=<url de la fuente> a las fuentes kit.")
        self.assertEqual(run["organize"]["exit"], 0, run["organize"]["output"])
        status, listed = self.second_server.request("GET", "/api/ideas")
        self.assertEqual(status, 200, listed)
        organized = next((item for item in listed["ideas"] if item["id"] == idea["id"]), None)
        self.assertEqual((organized or {}).get("title"), "Ordenada en el segundo",
                         "ERROR: la idea del segundo Reloop no quedó ordenada en el segundo. CÓMO: RELOOP_URL en watcher.run_claude.")
        status, first_listed = self.server.request("GET", "/api/ideas")
        self.assertEqual(status, 200, first_listed)
        self.assertEqual([item["id"] for item in first_listed["ideas"] if item["id"] == idea["id"]], [],
                         "ERROR: la idea del segundo Reloop apareció en el primero.")

    def test_a_kit_reloop_that_is_off_does_not_hold_up_the_jobs_of_the_other(self):
        dead_url = f"http://127.0.0.1:{reloop_sandbox.pick_free_port()}"
        self.listen_also_to(dead_url)
        self.switch(True)
        self.start_with_reloop()
        self.ask_to_redo("Con el otro Reloop apagado")
        run = wait_for(lambda: (self.runs(finished_only=True) or [None])[0], JOB_WITHIN_SECONDS,
                       "ERROR: con una fuente kit apagada, Claude atento no hizo el trabajo del Reloop prendido. POR QUÉ: el "
                       "Reloop de desarrollo casi siempre está apagado y no puede frenar al de todos los días. CÓMO: en "
                       "watcher.run_loop, una fuente que no responde se reintenta más tarde sin trabar a las demás.")
        self.assertEqual(run["reloop_url"], f"http://127.0.0.1:{self.server.port}",
                         "ERROR: el Claude del trabajo del Reloop prendido no recibió su RELOOP_URL. CÓMO: watcher.run_claude.")
        wait_for(lambda: self.finished_progress(True), 20, "ERROR: la tarjeta del Reloop prendido no muestra el fin del trabajo.")
        self.assertTrue(process_alive(self.watcher_pid()), "ERROR: Claude atento se cerró con una fuente apagada.")


class RenderTests(ClaudeAtentoCase):
    def test_a_plain_render_does_not_open_claude_but_one_that_needs_it_does(self):
        board = {"id": BOARD_ID, "nombre": "Prueba atento", "videos": [],
                 "fuentes": [{"id": "f1", "perfume": "Prueba", "versiones": [{"vid": "a"}],
                              "partes": [{"id": "H1", "tipo": "hook", "texto": "Hola", "d": 3}, {"id": "C1", "tipo": "cuerpo", "texto": "Cuerpo", "d": 5}]}]}
        status, body = self.server.request("PUT", f"/api/scale/{BOARD_ID}", board)
        self.assertEqual(status, 200, body)
        self.switch(True)
        self.start_with_reloop()
        status, body = self.server.request("POST", "/api/scale-helper", {})   # the automatic render is on
        self.assertEqual(status, 200, body)
        status, body = self.server.request("POST", f"/api/scale/{BOARD_ID}/render", {"fuente": "f1", "piezas": ["H1", "C1"], "nombre": "Simple"})
        self.assertEqual((status, body["trabajo"]["estado"]), (200, "pendiente"), body)
        self.wait_until_listened()
        self.assertEqual(self.runs(), [], "ERROR: un pedido «pendiente» (lo hace gratis el render automático) abrió a Claude. "
                                          "POR QUÉ: gasta del plan sin necesidad. CÓMO: notificá solo needsClaude en reloop/web/src/server.")
        status, body = self.server.request("POST", f"/api/scale/{BOARD_ID}/render",
                                           {"fuente": "f1", "pasos": [{"id": "H1", "nota": "más rápido"}, {"id": "C1"}], "nombre": "Con nota"})
        self.assertEqual((status, body["trabajo"]["estado"]), (200, "aclaude"), body)
        run = wait_for(lambda: (self.runs() or [None])[0], JOB_WITHIN_SECONDS, "ERROR: un pedido que espera a Claude no lo abrió.")
        self.assertIn(f"tablero {BOARD_ID}", run["prompt"])
        status, body = self.server.request("DELETE", f"/api/scale/{BOARD_ID}")
        self.assertEqual(status, 200, body)


def pause_item(pause_id, start):
    """One pause as cut.py measures it (`slate.cut_pauses/1`)."""
    return {"id": pause_id, "segment": 1, "before": {"index": 1, "word": "que"}, "after": {"index": 2, "word": "escriba"},
            "start": start, "end": start + 0.4, "duration": 0.4, "kind": "unintentional", "reasons": ["duda"], "signals": {},
            "confidence": "high", "confidence_reasons": [], "decided_by": "classifier", "result_duration": 0.13,
            "shortened": True, "mark": None}


class PauseMarksSyncTests(ClaudeAtentoCase):
    """03/12/2026 · «Sí, sincronizalas»: the pause marks made on the page reach `<raw>.pause_marks.json` by themselves,
    without running `reloop.py pauses sync` and without opening Claude: right after the mark (the listener's
    `pauses:<ms>`) and, as a backup, every RELOOP_PAUSE_SYNC_SECONDS."""

    def project_with_pauses(self, name, pause_ids):
        """A project in the work folder with a cut's pauses and a reel, uploaded to the test Reloop with its pauses
        (what `reloop.py upload --pauses` does). Returns (vid, marks file)."""
        raw = os.path.join(self.work_folder, "2 Raw", f"{name}.MOV")
        project = os.path.join(self.work_folder, "3 Edited", name)
        os.makedirs(os.path.dirname(raw), exist_ok=True)
        os.makedirs(project)
        open(raw, "wb").close()
        reel = os.path.join(project, "reel_v1.mp4")
        open(reel, "wb").close()
        with open(os.path.join(project, "project.txt"), "w", encoding="utf-8") as handle:
            handle.write("para: guido\n")
        with open(os.path.join(project, f"{name}_cut.pauses.json"), "w", encoding="utf-8") as handle:
            json.dump({"schema": "slate.cut_pauses/1", "source": f"../../2 Raw/{name}.MOV",
                       "pauses": [pause_item(pause_id, 2.0 + 3 * index) for index, pause_id in enumerate(pause_ids)]}, handle)
        with open(os.path.join(project, "reel_v1.cuts.json"), "w", encoding="utf-8") as handle:
            json.dump({"fuente": f"../../2 Raw/{name}.MOV", "segmentos": [[0.0, 20.0]]}, handle)
        status, body = self.server.request("POST", "/api/upload/start", {"title": name, "type": "video/mp4", "duration": 20})
        self.assertEqual(status, 200, body)
        import pauses
        status, saved = self.server.request("PUT", f"/api/pauses/{body['vid']}", pauses.build_upload(reel, [project]))
        self.assertEqual(status, 200, saved)
        return body["vid"], os.path.join(project, f"{name}.pause_marks.json")

    def marks_in(self, marks_file):
        try:
            with open(marks_file, encoding="utf-8") as handle:
                return json.load(handle)["marks"]
        except (OSError, ValueError, KeyError):
            return None

    def sync_status(self):
        return read_state_json(os.path.join(self.state_dir, "pause_sync.json")).get(f"http://127.0.0.1:{self.server.port}") or {}

    def log_text(self):
        with open(os.path.join(self.state_dir, "ayudante.log"), encoding="utf-8", errors="replace") as log:
            return log.read()

    def test_a_mark_on_the_page_reaches_the_file_right_away_without_claude(self):
        self.env["RELOOP_PAUSE_SYNC_SECONDS"] = "3600"   # only the event can bring it within the test
        vid, marks_file = self.project_with_pauses("IMG_EVENTO", ["pa11111111", "pb22222222"])
        self.switch(True)   # with it on, Claude atento asks every few seconds (off, every 30 s: the sync goes the same)
        self.start_with_reloop()
        wait_for(lambda: self.sync_status().get("last_sync_at"), 30,
                 "ERROR: Claude atento no hizo la primera sincronización de pausas al arrancar. CÓMO: watcher.run_loop lanza "
                 "PauseMarksSync.run_forever.")
        status, body = self.server.request("POST", f"/api/pauses/{vid}/mark", {"id": "pa11111111", "decision": "keep"})
        self.assertEqual(status, 200, body)
        marks = wait_for(lambda: self.marks_in(marks_file), 30,
                         "ERROR: una marca hecha en la página no llegó sola al .pause_marks.json. POR QUÉ: cut.py lee ese "
                         "archivo al volver a cortar y nadie corrió reloop.py pauses sync. CÓMO: POST /api/pauses/<vid>/mark → "
                         "notePauseMark → «pauses:<ms>» en /api/watch/listen → watcher.PauseMarksSync.notice.")
        self.assertEqual([(mark["id"], mark["author"], mark["decision"]) for mark in marks], [("pa11111111", "guido", "keep")])
        self.wait_until_listened()   # a poll that would (wrongly) open Claude for it already happened
        with open(marks_file, encoding="utf-8") as handle:
            self.assertEqual(json.load(handle)["schema"], "slate.pause_marks/1")
        self.assertEqual(self.runs(), [], "ERROR: sincronizar las marcas de pausas abrió a Claude. POR QUÉ: es copiar "
                                          "archivos y gasta del plan. CÓMO: watcher.PauseMarksSync no pasa por handle_job.")
        self.assertIn("1 marca de Reloop en", self.log_text())
        status_text = self.run_tool("watcher.py", "status")
        self.assertIn("1 marca de pausas llevada a 1 archivo", status_text,
                      "ERROR: watcher.py status no dice cuántas marcas de pausas sincronizó. CÓMO: watcher.pause_sync_summary.")

    def test_the_backup_sync_brings_marks_rewrites_nothing_unchanged_and_a_broken_project_does_not_stop_it(self):
        self.env["RELOOP_PAUSE_SYNC_SECONDS"] = "2"
        good_vid, good_file = self.project_with_pauses("IMG_BUENO", ["pc33333333"])
        gone_vid, gone_file = self.project_with_pauses("IMG_MOVIDO", ["pd44444444"])
        shutil.rmtree(os.path.dirname(gone_file))   # the project was moved after uploading the reel
        self.start_with_reloop()
        # a mark that reaches Reloop without the event (POST /sync does not announce it): only the backup sync brings it
        person_mark = {"id": "pc33333333", "decision": "shorten", "author": "guido", "at": "2026-12-03T12:00:00.000Z",
                       "needs_review": False}
        status, body = self.server.request("POST", f"/api/pauses/{good_vid}/sync", {"marksFile": good_file, "marks": [person_mark]})
        self.assertEqual(status, 200, body)
        marks = wait_for(lambda: self.marks_in(good_file), 30,
                         "ERROR: la sincronización de respaldo no trajo una marca de Reloop. CÓMO: watcher.PauseMarksSync.run_forever "
                         "cada PAUSE_SYNC_SECONDS.")
        self.assertEqual([(mark["id"], mark["decision"]) for mark in marks], [("pc33333333", "shorten")])

        written_at = os.stat(good_file).st_mtime_ns
        status, before = self.server.request("GET", f"/api/pauses/{good_vid}")
        self.assertEqual(status, 200, before)
        rounds_from = self.sync_status().get("last_sync_at") or 0
        wait_for(lambda: (self.sync_status().get("last_sync_at") or 0) > rounds_from + 2500, 30,
                 "ERROR: la sincronización de respaldo no volvió a correr. CÓMO: watcher.PauseMarksSync.run_forever.")
        self.assertEqual(os.stat(good_file).st_mtime_ns, written_at,
                         "ERROR: la sincronización reescribió un .pause_marks.json que no cambió. CÓMO: pauses.sync_source "
                         "escribe solo si la mezcla cambió.")
        status, after = self.server.request("GET", f"/api/pauses/{good_vid}")
        self.assertEqual(after["updatedAt"], before["updatedAt"],
                         "ERROR: cada vuelta de la sincronización reescribe las pausas en Reloop. CÓMO: POST /api/pauses/<vid>/sync "
                         "devuelve false a editPauses cuando el archivo no trae nada nuevo.")

        log = self.log_text()
        problem_line = f"no pude sincronizar {gone_file} (video {gone_vid}"
        self.assertEqual(log.count(problem_line), 1,
                         "ERROR: el proyecto que ya no está no quedó anotado una sola vez en el log, con su archivo y su video. "
                         f"CÓMO: watcher.PauseMarksSync.log_problems. Log:\n{log[-2000:]}")
        self.assertIn("ya no está", log)
        self.assertFalse(os.path.exists(os.path.dirname(gone_file)), "ERROR: la sincronización creó la carpeta de un proyecto movido.")
        self.assertTrue(process_alive(self.watcher_pid()), "ERROR: Claude atento se cerró por un proyecto que ya no está.")
        self.assertEqual(self.runs(), [])
        self.assertIn("1 con problemas", self.run_tool("watcher.py", "status"))


def read_state_json(path):
    try:
        with open(path, encoding="utf-8") as handle:
            return json.load(handle)
    except (OSError, ValueError):
        return {}


if __name__ == "__main__":
    unittest.main()
