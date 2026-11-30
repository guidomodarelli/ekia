"""Claude atento's sources (the Reloops it listens to) and the steps it shows while Claude works.

The sources live in Claude atento's own config.json (RELOOP_ATENTO_DIR, a temporary folder here: never the real
~/.config). Their address goes under the key `url`, without the app's name, so renaming the app (Felia became Reloop
on 30/11/2026) does not leave Claude atento without sources again. `watcher.py install` runs for real, as a separate
process; Reloop is not on (a closed port), which install only reports.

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
        self.assertFalse(any(key in source for source in sources for key in ("reloop", "felia")), sources)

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
                         "steps_of cortaba el nombre con el largo de «mcp__doom__» y no encontraba la herramienta. CÓMO: "
                         "cortá con el largo del prefijo (RELOOP_TOOL_PREFIX) en tools/watcher.py.")


if __name__ == "__main__":
    unittest.main()
