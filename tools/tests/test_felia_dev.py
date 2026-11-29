"""Tests for `felia.py dev`: Vite's dev server with HMR for the Solid app, in front of the running Felia.

They run the real command (the kit's Node and Vite from felia/node_modules) against a small HTTP server that plays the
running Felia on a free port: never 8795 or 8796, and no wrangler. Without Node or Vite they are skipped.

Run with the kit's Python, from tools/: ../python/Scripts/python.exe -m pytest
"""
import http.server
import json
import os
import re
import subprocess
import sys
import threading
import time
import unittest
import urllib.request

TOOLS_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, TOOLS_DIR)

import felia_build  # noqa: E402
import felia_dev  # noqa: E402
import felia_sandbox  # noqa: E402

FELIA_SCRIPT = os.path.join(TOOLS_DIR, "felia.py")
READY_TIMEOUT_SECONDS = 90
_local = urllib.request.build_opener(urllib.request.ProxyHandler({}))


class FakeFelia(http.server.ThreadingHTTPServer):
    """Answers /api/me like Felia does on the computer, and an old page for anything else."""

    def __init__(self):
        super().__init__(("127.0.0.1", 0), FakeFeliaHandler)
        self.thread = threading.Thread(target=self.serve_forever, daemon=True)
        self.thread.start()

    @property
    def port(self):
        return self.server_address[1]

    def close(self):
        self.shutdown()
        self.server_close()


class FakeFeliaHandler(http.server.BaseHTTPRequestHandler):
    def do_GET(self):  # noqa: N802 (http.server's name)
        is_api = self.path.startswith("/api/")
        body = json.dumps({"email": "local", "name": "Guido"}).encode() if is_api else b"<title>Pagina vieja</title>"
        self.send_response(200)
        self.send_header("content-type", "application/json" if is_api else "text/html")
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


def run_dev(felia_port, extra_args=()):
    """Starts `felia.py dev --no-browser` pointing at `felia_port`, with plain output (as an agent sees it)."""
    environment = dict(os.environ, FELIA_PORT=str(felia_port), NO_COLOR="1", PYTHONIOENCODING="utf-8")
    return subprocess.Popen([sys.executable, FELIA_SCRIPT, "dev", "--no-browser", *extra_args], cwd=TOOLS_DIR,
                            env=environment, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                            text=True, encoding="utf-8", errors="replace")


class FeliaOffTests(unittest.TestCase):
    def test_says_felia_is_off_and_how_to_turn_it_on(self):
        closed_port = felia_sandbox.pick_free_port()

        process = run_dev(closed_port)
        output, _ = process.communicate(timeout=60)

        self.assertNotEqual(process.returncode, 0, output)
        self.assertIn(f"Felia está apagada (http://127.0.0.1:{closed_port})", output)
        self.assertIn("python tools/felia.py open", output, "ERROR: felia.py dev no dice cómo prender Felia. POR QUÉ: "
                      "sin Felia el servidor de desarrollo no tiene API. CÓMO: revisá felia_dev.check_felia.")


class DevServerPortTests(unittest.TestCase):
    def test_never_takes_the_ports_of_the_real_felia(self):
        for _ in range(20):
            self.assertNotIn(felia_dev.pick_dev_port(), felia_sandbox.PROTECTED_PORTS)

    def test_opens_the_first_route_of_the_app(self):
        self.assertEqual(felia_dev.start_url(51234, [{"path": "/prueba-app", "title": "Prueba"}]),
                         "http://127.0.0.1:51234/prueba-app")


@unittest.skipIf(felia_build.vite_missing_reason(), felia_build.vite_missing_reason() or "")
class DevServerTests(unittest.TestCase):
    def setUp(self):
        self.felia = FakeFelia()
        self.addCleanup(self.felia.close)
        self.process = run_dev(self.felia.port)
        self.addCleanup(self.stop_dev)
        self.output_lines = []
        reader = threading.Thread(target=self.read_output, daemon=True)
        reader.start()

    def read_output(self):
        for line in self.process.stdout:
            self.output_lines.append(line)

    def stop_dev(self):
        if self.process.poll() is None:
            felia_sandbox.kill_tree(self.process.pid)
            self.process.wait(timeout=30)

    def dev_url(self):
        deadline = time.monotonic() + READY_TIMEOUT_SECONDS
        while time.monotonic() < deadline:
            match = re.search(r"Link: (http://127\.0\.0\.1:\d+)", "".join(self.output_lines))
            if match:
                return match.group(1)
            if self.process.poll() is not None:
                break
            time.sleep(0.2)
        self.fail("felia.py dev no mostró su link. Salida:\n" + "".join(self.output_lines)[-2000:])

    def test_serves_the_app_with_hmr_and_sends_the_api_to_felia(self):
        url = self.dev_url()
        port = int(url.rsplit(":", 1)[1])
        self.assertNotIn(port, felia_sandbox.PROTECTED_PORTS)

        with _local.open(url + "/prueba-app", timeout=30) as response:
            page = response.read().decode("utf-8")
        self.assertIn("<title>Prueba de la app | Felia</title>", page)
        self.assertIn("/@vite/client", page, "ERROR: la app en felia.py dev no trae el cliente de HMR de Vite. POR QUÉ: "
                      "sin él, editar un componente no se ve al instante. CÓMO: el shell pasa por transformIndexHtml.")
        with _local.open(url + "/api/me", timeout=30) as response:
            self.assertEqual(json.loads(response.read()), {"email": "local", "name": "Guido"})
        with _local.open(url + "/pagina-sin-migrar", timeout=30) as response:   # not in app-routes.json: goes to Felia
            self.assertIn("Pagina vieja", response.read().decode("utf-8"))
        output = "".join(self.output_lines)
        self.assertIn(f"http://127.0.0.1:{self.felia.port}", output)
        self.assertIn("/prueba-app", output)


if __name__ == "__main__":
    unittest.main()
