"""Tests for `reloop.py dev`: it runs `bun run dev` (Vite's dev server with HMR for the React app and Reloop's server in the
same process, with its own store) and opens the browser.

They run the real command (the kit's Bun, Node and Vite from reloop/node_modules) with its store in a temporary folder
(RELOOP_DEV_DATA_DIR): never reloop/data nor the ports 8795 and 8796, and no wrangler. Without Node or Vite they are
skipped. The dev server's own rules (its port, its store, the reload of a server route) are tested in
reloop/tests/reloop-dev-server.test.ts and reloop/tests/package-scripts.test.ts.

Run with the kit's Python, from tools/: ../python/Scripts/python.exe -m pytest
"""
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import urllib.request

TOOLS_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, TOOLS_DIR)

import reloop_build  # noqa: E402
import reloop_sandbox  # noqa: E402
import ff  # noqa: E402

RELOOP_SCRIPT = os.path.join(TOOLS_DIR, "reloop.py")
READY_TIMEOUT_SECONDS = 90
_local = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def run_dev(data_dir, extra_args=()):
    """Starts `reloop.py dev --no-browser` with its store in `data_dir`, with plain output (as an agent sees it)."""
    environment = dict(os.environ, RELOOP_DEV_DATA_DIR=data_dir, NO_COLOR="1", PYTHONIOENCODING="utf-8")
    return subprocess.Popen([sys.executable, RELOOP_SCRIPT, "dev", "--no-browser", *extra_args], cwd=TOOLS_DIR,
                            env=environment, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                            text=True, encoding="utf-8", errors="replace")


class RealDataTests(unittest.TestCase):
    def test_refuses_reloop_s_own_data_and_says_why(self):
        process = run_dev(os.path.join(ff.RELOOP, "data"))
        output, _ = process.communicate(timeout=120)

        self.assertNotEqual(process.returncode, 0, output)
        self.assertIn("son los datos del Reloop real", output, "ERROR: reloop.py dev aceptó guardar en reloop/data. "
                      "POR QUÉ: dos procesos sobre el mismo almacén cuelgan el Reloop que está andando. CÓMO: el chequeo "
                      "vive en reloop/vite-plugins/dev-state.ts (devStateDir).")


@unittest.skipIf(reloop_build.vite_missing_reason(), reloop_build.vite_missing_reason() or "")
class DevServerTests(unittest.TestCase):
    def setUp(self):
        self.data_dir = tempfile.mkdtemp(prefix="reloop-dev-test-")
        self.addCleanup(shutil.rmtree, self.data_dir, ignore_errors=True)
        self.process = run_dev(self.data_dir)
        self.addCleanup(self.stop_dev)
        self.output_lines = []
        threading.Thread(target=self.read_output, daemon=True).start()

    def read_output(self):
        for line in self.process.stdout:
            self.output_lines.append(line)

    def stop_dev(self):
        if self.process.poll() is None:
            reloop_sandbox.kill_tree(self.process.pid)
            self.process.wait(timeout=30)

    def dev_url(self):
        deadline = time.monotonic() + READY_TIMEOUT_SECONDS
        while time.monotonic() < deadline:
            match = re.search(r"Local:\s+(http://127\.0\.0\.1:\d+)", "".join(self.output_lines))   # Vite's own banner
            if match:
                return match.group(1)
            if self.process.poll() is not None:
                break
            time.sleep(0.2)
        self.fail("reloop.py dev no mostró su link. Salida:\n" + "".join(self.output_lines)[-2000:])

    def test_serves_the_app_with_hmr_and_answers_the_api_itself_with_its_own_data(self):
        url = self.dev_url()
        port = int(url.rsplit(":", 1)[1])
        self.assertNotIn(port, reloop_sandbox.PROTECTED_PORTS)

        with _local.open(url + "/prueba-app", timeout=60) as response:
            page = response.read().decode("utf-8")
        self.assertIn("<title>Prueba de la app | Reloop</title>", page)
        self.assertIn("/@vite/client", page, "ERROR: la app en reloop.py dev no trae el cliente de HMR de Vite. POR QUÉ: "
                      "sin él, editar un componente no se ve al instante. CÓMO: el shell pasa por transformIndexHtml.")
        with _local.open(url + "/api/me", timeout=30) as response:
            self.assertEqual(json.loads(response.read())["email"], "local")
        self.assertIn(self.data_dir, "".join(self.output_lines), "ERROR: el servidor de desarrollo no dice dónde guarda. "
                      "POR QUÉ: quien lo prende tiene que ver que no son los datos del Reloop real. CÓMO: el aviso lo "
                      "escribe reloop/vite-plugins/reloop-dev-server.ts al quedar escuchando.")


if __name__ == "__main__":
    unittest.main()
