"""Claude atento's sources (the Reloops it listens to) and the steps it shows while Claude works.

The sources live in Claude atento's own config.json (RELOOP_ATENTO_DIR, a temporary folder here: never the real
~/.config). Their address goes under the key `url`, without the app's name, so renaming the app does not leave Claude
atento without sources. `watcher.py install` runs for real, as a separate process; Reloop is not on (a closed port),
which install only reports.

Correr con el Python del kit, desde tools/: ../python/Scripts/python.exe -m pytest tests/test_watcher_sources.py
"""
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

TOOLS_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, TOOLS_DIR)

import watcher  # noqa: E402


def closed_port():
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        return probe.getsockname()[1]


class WatcherSourcesTests(unittest.TestCase):
    def test_codex_studio_writes_both_versions_in_the_selected_workspace(self):
        from pathlib import Path
        import ff
        import watcher_codex
        with tempfile.TemporaryDirectory() as kit, tempfile.TemporaryDirectory() as workspace:
            root = Path(workspace).resolve()
            (Path(kit) / "tools").mkdir()
            shutil.copy(Path(TOOLS_DIR, "slides.py"), Path(kit, "tools"))
            shutil.copytree(ff.FONTS_DIR, Path(kit, "fonts"))
            Path(kit, ".instalado").write_text(f"kit={kit}\n", encoding="utf-8")
            Path(root, "test.json").write_text(json.dumps({"formato": "historias", "placas": [{"texto": ["Prueba"]}]}), encoding="utf-8")
            env = watcher_codex.environment({**os.environ, "EKIA_HOME": kit, "PYTHONPATH": TOOLS_DIR}, workspace)
            probe = """
import studio, preproduction, json, os
for number in (1,2):
    config, paths = studio._draw("test.json", "Prueba", number)
    saved = studio._save_config("e0000000001",number,config)
    print(json.dumps([paths[0], saved, preproduction.work_folder(), preproduction.STYLES_DIR]))
"""
            result = subprocess.run([sys.executable, "-c", probe], cwd=workspace, env=env,
                                    capture_output=True, text=True, timeout=60)
            self.assertEqual(result.returncode, 0, result.stderr)
            deliveries = [json.loads(line) for line in result.stdout.splitlines()]
            self.assertEqual(len(deliveries), 2)
            for number, (output, saved, work, styles) in enumerate(deliveries, 1):
                self.assertEqual(Path(output).parent.parent, root / "3 Edited" / "Estudio")
                self.assertTrue(Path(output).stat().st_size > 0)
                self.assertEqual(Path(saved), root / ".editorial" / "studio" / "e0000000001" / f"v{number}.json")
                self.assertEqual(json.loads(Path(saved).read_text(encoding="utf-8"))["salida"], os.path.dirname(output))
                self.assertEqual(Path(work), root)
                self.assertEqual(Path(styles), root / ".editorial" / "preproduction" / "styles")
            self.assertFalse((Path(kit) / "studio").exists())

    def test_codex_builds_scale_segments_without_writing_to_the_kit(self):
        import watcher_codex
        import threading
        from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

        downloads = []

        class Versions(BaseHTTPRequestHandler):
            def do_GET(self):
                downloads.append(self.path)
                self.send_response(200)
                self.end_headers()
                self.wfile.write(b"una version de prueba")

        with tempfile.TemporaryDirectory() as kit, tempfile.TemporaryDirectory() as workspace, \
                ThreadingHTTPServer(("127.0.0.1", 0), Versions) as server:
            worker = threading.Thread(target=server.serve_forever, daemon=True)
            worker.start()
            try:
                env = watcher_codex.environment({**os.environ, "EKIA_HOME": kit,
                                                "RELOOP_URL": f"http://127.0.0.1:{server.server_port}"}, workspace)
                probe = """
import scale
segments, missing = scale.step_segments([dict(n=1,vid="a000000012",a=0,b=2), dict(n=2,vid="a000000012",a=3,b=5)])
assert not missing and len(segments) == 2 and segments[0]["arch"] == segments[1]["arch"]
print(segments[0]["arch"])
"""
                result = subprocess.run([sys.executable, "-c", probe], cwd=TOOLS_DIR, env=env,
                                        capture_output=True, text=True, timeout=15)
                self.assertEqual(result.returncode, 0, result.stderr)
                version = os.path.realpath(result.stdout.strip())
                self.assertEqual(os.path.commonpath([os.path.realpath(workspace), version]), os.path.realpath(workspace))
                self.assertEqual(version, os.path.join(os.path.realpath(workspace), ".editorial", "scale", "versions", "a000000012.mp4"))
                self.assertFalse(os.path.exists(os.path.join(kit, "scale")))
                with open(version, "rb") as saved:
                    self.assertEqual(saved.read(), b"una version de prueba")
                self.assertEqual(downloads, ["/raw/a000000012"])
            finally:
                server.shutdown()
                worker.join(timeout=2)

    def test_local_reloop_tools_share_the_network_path_of_the_sandbox(self):
        from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
        import threading

        class LocalProxy(BaseHTTPRequestHandler):
            def do_GET(self):
                self.send_response(200)
                self.end_headers()
                self.wfile.write(b'{"ok":true}')

        with ThreadingHTTPServer(("127.0.0.1", 0), LocalProxy) as server:
            worker = threading.Thread(target=server.serve_forever, daemon=True)
            worker.start()
            try:
                proxy = "http://127.0.0.1:" + str(server.server_port)
                env = {**os.environ, "CODEX_NETWORK_PROXY_ACTIVE": "1", "HTTP_PROXY": proxy, "NO_PROXY": "", "no_proxy": ""}
                probe = """
import compare_edits, pauses, reloop
base = "http://127.0.0.1:" + str(PORT)
assert pauses.api(base, "GET", "/api/pauses") == {"ok": True}
with compare_edits._read(base + "/api/edits", "fija", 3) as response:
    assert response.read() == b'{"ok":true}'
"""
                result = subprocess.run([sys.executable, "-c", probe.replace("PORT", str(closed_port()))],
                                        cwd=TOOLS_DIR, env=env, capture_output=True, text=True, timeout=15)
                self.assertEqual(result.returncode, 0, result.stderr)
            finally:
                server.shutdown()
                worker.join(timeout=2)

    def test_codex_uses_the_path_of_the_work_environment(self):
        import watcher_codex
        with tempfile.TemporaryDirectory() as directory:
            cli = os.path.join(directory, "codex.exe" if os.name == "nt" else "codex")
            with open(cli, "w", encoding="utf-8") as stream:
                stream.write("prueba")
            os.chmod(cli, 0o700)
            self.assertEqual(watcher_codex.executable({"PATH": directory}), cli)

    def test_faro_pins_codex_and_only_its_tools_get_the_model(self):
        import watcher_codex
        inherited = {"RELOOP_CODEX_MODEL": "otro", "RELOOP_CODEX_EFFORT": "high"}
        with mock.patch.dict(os.environ, inherited):
            base = watcher.claude_environment()
        message = ("ERROR: Faro mezcló la configuración de asistentes. POR QUÉ: una respuesta puede quedar "
                   "atribuida a otro modelo. CÓMO: revisá watcher_codex.command y el entorno de cada proveedor.")
        self.assertFalse(inherited.keys() & base.keys(), message)
        env = watcher_codex.environment(base, self.work_folder)
        command = watcher_codex.command("codex", self.folder, self.work_folder, [])
        self.assertIn("--ignore-user-config", command, message)
        selector = os.path.join(TOOLS_DIR, "..", "reloop", "web", "src", "comun", "faro-codex.json")
        with open(selector, encoding="utf-8") as source:
            shown = json.load(source)
        self.assertEqual(shown, {"model": watcher_codex.MODEL, "effort": watcher_codex.EFFORT}, message)
        for flag, key, value in (("--model", "RELOOP_CODEX_MODEL", "gpt-6.3-astra"),
                                 ("--effort", "RELOOP_CODEX_EFFORT", "medium")):
            self.assertEqual(command.count(flag), 1, message)
            self.assertEqual(command[command.index(flag) + 1], value, message)
            self.assertEqual(env.get(key), value, message)

    def test_codex_rejects_a_different_reported_model_despite_the_assistant_claim(self):
        import watcher_codex
        turn = watcher_codex.Turn()
        turn.read({"type": "item.completed", "item": {"type": "agent_message",
                   "text": "Modelo: gpt-6.3-astra\nRESULTADO: listo"}})
        result = turn.read({"type": "turn.completed", "model": "otro"})
        message = ("ERROR: Faro aceptó otro modelo. POR QUÉ: el texto del asistente no comprueba el modelo. "
                   "CÓMO: validá los metadatos del CLI en watcher_codex.Turn.")
        self.assertTrue(result["is_error"], message)
        self.assertIn("gpt-6.3-astra", result["result"], message)
        self.assertNotIn("RESULTADO: listo", result["result"], message)

    def test_codex_rejects_a_model_mismatch_before_completion(self):
        import watcher_codex
        message = ("ERROR: Faro aceptó una respuesta de otro modelo. POR QUÉ: el cierre del turno no revierte "
                   "la discrepancia. CÓMO: revisá los metadatos del mensaje en watcher_codex.Turn.")
        turn = watcher_codex.Turn()
        turn.read({"type": "item.completed", "item": {"type": "agent_message", "model": "otro",
                   "text": "RESULTADO: listo"}})
        result = turn.read({"type": "turn.completed"})
        self.assertTrue(result["is_error"], message)
        self.assertIn("otro modelo", result["result"], message)

    def test_codex_only_reports_messages_from_a_complete_turn(self):
        import watcher_codex
        stream=watcher_codex.Turn()
        self.assertIsNone(stream.read({"type":"item.completed","item":{"type":"command_execution","aggregated_output":"datos privados"}}))
        self.assertIsNone(stream.read({"type":"item.completed","item":None}))
        reply=stream.read({"type":"item.completed","item":{"type":"agent_message","text":"una propuesta"}})
        self.assertEqual(reply["message"]["content"],[{"type":"text","text":"una propuesta"}])
        failed=stream.read({"type":"turn.failed","error":{"message":"datos privados"}})
        self.assertTrue(failed["is_error"])
        self.assertNotIn("datos privados",failed["result"])
        self.assertNotIn("una propuesta",failed["result"])
        self.assertTrue(watcher_codex.Turn().read({"type":"turn.completed"})["is_error"])

    def setUp(self):
        self.folder = tempfile.mkdtemp(prefix="reloop-atento-fuentes-")
        self.addCleanup(shutil.rmtree, self.folder, ignore_errors=True)
        self.state_dir = os.path.join(self.folder, "estado")
        self.work_folder = os.path.join(self.folder, "trabajo")
        os.makedirs(self.work_folder)

    def test_install_saves_the_kit_source_under_url_without_the_app_name(self):
        port = closed_port()
        env = {**os.environ, "RELOOP_ATENTO_DIR": self.state_dir, "RELOOP_PORT": str(port), "EKIA_HOME": self.folder,
               "PYTHONIOENCODING": "utf-8"}
        env.pop("RELOOP_URL", None)
        result = subprocess.run([sys.executable, os.path.join(TOOLS_DIR, "watcher.py"), "install", "--kit", "--folder", self.work_folder,
                                 "--no-login", "--no-background", "--notify", sys.executable],
                                capture_output=True, text=True, encoding="utf-8", errors="replace", env=env, timeout=120)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

        with open(os.path.join(self.state_dir, "config.json"), encoding="utf-8") as handle:
            sources = json.load(handle)["fuentes"]
        self.assertEqual([(source.get("tipo"), source.get("url")) for source in sources], [("kit", f"http://127.0.0.1:{port}")],
                         "ERROR: install no guardó la dirección del Reloop del kit en «url». POR QUÉ: un dato guardado no "
                         "lleva el nombre de la app (AGENTS.md, «Datos guardados»). CÓMO: revisá install en tools/watcher.py.")
        self.assertFalse(any("reloop" in source for source in sources), sources)

    def test_install_rejects_removed_session_options_before_writing_configuration(self):
        env = {**os.environ, "RELOOP_ATENTO_DIR": self.state_dir, "EKIA_HOME": self.folder}
        for args in (["--legacy"], ["--session", "archivo"]):
            with self.subTest(args=args):
                result = subprocess.run([sys.executable, os.path.join(TOOLS_DIR, "watcher.py"), "install", *args],
                                        capture_output=True, text=True, env=env, timeout=15)
                self.assertEqual(result.returncode, 2)
                self.assertEqual(result.stdout, "")
                self.assertIn(args[0], result.stderr)
                self.assertFalse(os.path.exists(self.state_dir))

    def test_only_kit_and_online_sources_can_start_jobs(self):
        kit = {"tipo": "kit", "url": "http://127.0.0.1:1234"}
        online = {"tipo": "saas", "url": "https://example.invalid", "llave": "prueba"}
        config = {"fuentes": [kit, None, {"tipo": "legacy", "url": online["url"]}, {}, online]}
        self.assertEqual(watcher.sources(config), [kit, online])

    def test_sources_reads_the_url_key(self):
        config_path = os.path.join(self.folder, "config.json")
        with open(config_path, "w", encoding="utf-8") as handle:
            json.dump({"fuentes": [{"tipo": "kit", "url": "http://127.0.0.1:8795", "carpeta": self.work_folder}]}, handle)
        with mock.patch.object(watcher, "CONF", config_path):
            self.assertEqual([source["url"] for source in watcher.sources()], ["http://127.0.0.1:8795"],
                             "ERROR: Claude atento no ve la fuente guardada con «url». CÓMO: revisá sources en tools/watcher.py.")

    def test_the_online_reloop_tools_show_their_step(self):
        event = {"message": {"content": [{"type": "tool_use", "name": "mcp__reloop__get_feedback", "input": {}},
                                         {"type": "tool_use", "name": "mcp__reloop__upload_video", "input": {}}]}}
        self.assertEqual(watcher.steps_of(event), ["Leyendo los comentarios", "Subiendo el video a Reloop"],
                         "ERROR: la tarjeta no muestra qué hace Claude con las herramientas del conector de Reloop. POR QUÉ: "
                         "steps_of cortaba el nombre con el largo de otro prefijo y no encontraba la herramienta. CÓMO: "
                         "cortá con el largo del prefijo (RELOOP_TOOL_PREFIX) en tools/watcher.py.")


class DevSourceTests(unittest.TestCase):
    """`reloop.py dev` makes Claude atento listen to the dev Reloop while it is on (watcher.add_dev_source and
    remove_dev_source), with the kit source's work folder: Guido's switch in the dev page works without installing anything."""

    KIT_URL = "http://127.0.0.1:8795"

    def setUp(self):
        self.folder = tempfile.mkdtemp(prefix="reloop-atento-dev-")
        self.addCleanup(shutil.rmtree, self.folder, ignore_errors=True)
        self.config_path = os.path.join(self.folder, "config.json")
        self.state_path = os.path.join(self.folder, "estado.json")
        for name, path in (("CONF", self.config_path), ("STATE_FILE", self.state_path)):
            patcher = mock.patch.object(watcher, name, path)
            patcher.start()
            self.addCleanup(patcher.stop)

    def save_sources(self, sources):
        with open(self.config_path, "w", encoding="utf-8") as handle:
            json.dump({"fuentes": sources, "aviso": "programa"}, handle)

    def saved_config(self):
        with open(self.config_path, encoding="utf-8") as handle:
            return json.load(handle)

    def test_the_dev_reloop_is_listened_with_the_kit_source_s_folder_and_replaces_a_stale_one(self):
        kit = {"tipo": "kit", "url": self.KIT_URL, "carpeta": self.folder, "dirs": ["otra"], "modelo": "sonnet"}
        stale = {"tipo": "kit", "url": "http://127.0.0.1:5174", "carpeta": self.folder, "dev": True}
        self.save_sources([kit, stale])

        self.assertTrue(watcher.add_dev_source("http://127.0.0.1:5173", self.KIT_URL))

        config = self.saved_config()
        self.assertEqual(config["fuentes"], [kit, {"tipo": "kit", "url": "http://127.0.0.1:5173", "carpeta": self.folder,
                                                   "dirs": ["otra"], "modelo": "sonnet", "dev": True}],
                         "ERROR: reloop.py dev no sumó el Reloop de desarrollo como fuente kit con la carpeta de la del kit, o "
                         "dejó la de un dev anterior. POR QUÉ: sin ella Claude atento no escucha el switch del dev, y una vieja "
                         "lo haría preguntarle a un puerto que ya no es. CÓMO: watcher.add_dev_source.")
        self.assertEqual(config["aviso"], "programa")
        with open(self.state_path, encoding="utf-8") as handle:
            self.assertIn("desde", json.load(handle)["http://127.0.0.1:5173"],
                          "ERROR: la fuente del dev no arranca desde ahora. CÓMO: watcher.add_dev_source guarda «desde».")

    def test_without_claude_atento_set_up_for_the_kit_the_dev_adds_nothing(self):
        self.save_sources([])
        self.assertFalse(watcher.add_dev_source("http://127.0.0.1:5173", self.KIT_URL))
        self.assertEqual(self.saved_config()["fuentes"], [], "ERROR: el dev sumó una fuente sin Claude atento instalado. "
                         "POR QUÉ: no hay carpeta de trabajo para abrir a Claude. CÓMO: watcher.add_dev_source devuelve False.")

    def test_closing_the_dev_removes_only_its_source(self):
        kit = {"tipo": "kit", "url": self.KIT_URL, "carpeta": self.folder}
        self.save_sources([kit, {"tipo": "kit", "url": "http://127.0.0.1:5173", "carpeta": self.folder, "dev": True}])

        watcher.remove_dev_source("http://127.0.0.1:5173")

        self.assertEqual(self.saved_config()["fuentes"], [kit], "ERROR: al apagar el dev quedó su fuente o se fue otra. "
                         "CÓMO: watcher.remove_dev_source saca solo la fuente con «dev» y esa dirección.")

    def test_only_supported_source_types_receive_jobs(self):
        active = [{"tipo": "kit", "url": self.KIT_URL}, {"tipo": "saas", "url": "https://online"}]
        self.save_sources([*active, {"tipo": "viejo", "url": "https://anterior"}, {"url": "https://otro"}])
        self.assertEqual(watcher.sources(), active)

    def test_a_kit_job_gets_its_reloop_s_address(self):
        self.assertEqual(watcher.job_environment({"tipo": "kit", "url": "http://127.0.0.1:5173/"}), {"RELOOP_URL": "http://127.0.0.1:5173"})
        self.assertEqual(watcher.job_environment({"tipo": "saas", "url": "https://online", "llave": "k"}), {"RELOOP_AYUDANTE_LLAVE": "k"})


class PauseMarkTokenTests(unittest.TestCase):
    """03/12/2026 · the listener's first line says when a pause was marked last («pauses:<ms>»), after the command and the
    other tokens: only a new one wakes the pause sync up, and never for the dev Reloop or an online one."""

    def test_the_token_is_read_after_any_other_word(self):
        self.assertEqual(watcher.pause_mark_ms("wait 5 reveal pauses:1796344098060"), 1796344098060)
        self.assertEqual(watcher.pause_mark_ms("changes 17 pauses:42"), 42)
        self.assertIsNone(watcher.pause_mark_ms("wait 5 reveal"))
        self.assertIsNone(watcher.pause_mark_ms("pauses:12"))   # the first word is the command, never a token
        self.assertIsNone(watcher.pause_mark_ms("sleep 30 pauses:nope"))

    def test_only_a_new_mark_of_a_kit_reloop_wakes_the_sync(self):
        sync = watcher.PauseMarksSync()
        kit = {"tipo": "kit", "url": "http://127.0.0.1:8795"}
        sync.notice(kit, "wait 5 pauses:10")
        self.assertTrue(sync.wake.is_set())
        sync.wake.clear()
        sync.notice(kit, "wait 5 pauses:10")
        self.assertFalse(sync.wake.is_set(), "ERROR: la misma marca despertó otra vez la sincronización.")
        for other in ({**kit, "dev": True, "url": "http://127.0.0.1:5173"}, {"tipo": "saas", "url": "https://online"}):
            sync.notice(other, "wait 5 pauses:11")
            self.assertFalse(sync.wake.is_set(), f"ERROR: «pauses:» despertó la sincronización para {other}.")
        sync.notice(kit, "wait 5 pauses:12")
        self.assertTrue(sync.wake.is_set())


if __name__ == "__main__":
    unittest.main()
