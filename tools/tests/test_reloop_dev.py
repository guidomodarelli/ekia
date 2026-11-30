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


def run_dev(data_dir, atento_dir, extra_args=(), kit_port=None):
    """Starts `reloop.py dev --no-browser` with its store in `data_dir`, with plain output (as an agent sees it).

    Claude atento's config goes to `atento_dir` (never the real ~/.config/reloop-atento) and its Claude is a missing
    executable (never the real one). `kit_port` is the kit's Reloop (RELOOP_PORT): never 8795 here."""
    environment = dict(os.environ, RELOOP_DEV_DATA_DIR=data_dir, NO_COLOR="1", PYTHONIOENCODING="utf-8",
                       RELOOP_ATENTO_DIR=atento_dir, RELOOP_WATCHER_CLAUDE=os.path.join(atento_dir, "sin-claude"),
                       RELOOP_PORT=str(kit_port or reloop_sandbox.pick_free_port()))
    environment.pop("RELOOP_URL", None)
    return subprocess.Popen([sys.executable, RELOOP_SCRIPT, "dev", "--no-browser", *extra_args], cwd=TOOLS_DIR,
                            env=environment, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                            text=True, encoding="utf-8", errors="replace")


class RealDataTests(unittest.TestCase):
    def test_refuses_reloop_s_own_data_and_says_why(self):
        atento_dir = tempfile.mkdtemp(prefix="reloop-dev-atento-")
        self.addCleanup(shutil.rmtree, atento_dir, ignore_errors=True)
        process = run_dev(os.path.join(ff.RELOOP, "data"), atento_dir)
        output, _ = process.communicate(timeout=120)

        self.assertNotEqual(process.returncode, 0, output)
        self.assertIn("son los datos del Reloop real", output, "ERROR: reloop.py dev aceptó guardar en reloop/data. "
                      "POR QUÉ: dos procesos sobre el mismo almacén cuelgan el Reloop que está andando. CÓMO: el chequeo "
                      "vive en reloop/vite-plugins/dev-state.ts (devStateDir).")


@unittest.skipIf(reloop_build.vite_missing_reason(), reloop_build.vite_missing_reason() or "")
class DevServerCase(unittest.TestCase):
    """Base: a `reloop.py dev` per test, with its own store and Claude atento's config in temporary folders."""

    def setUp(self):
        self.data_dir = tempfile.mkdtemp(prefix="reloop-dev-test-")
        self.addCleanup(shutil.rmtree, self.data_dir, ignore_errors=True)
        self.atento_dir = tempfile.mkdtemp(prefix="reloop-dev-atento-")
        self.addCleanup(shutil.rmtree, self.atento_dir, ignore_errors=True)
        self.kit_port = reloop_sandbox.pick_free_port()   # the kit's Reloop: off, on a port of its own
        self.before_dev()
        self.process = run_dev(self.data_dir, self.atento_dir, kit_port=self.kit_port)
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

    def before_dev(self):
        """What a test sets up before `reloop.py dev` starts (nothing by default)."""


class DevServerTests(DevServerCase):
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


class ClaudeAtentoListensToDevTests(DevServerCase):
    """With Claude atento set up for the kit's Reloop, `reloop.py dev` makes it listen to the dev Reloop too: the switch
    of the dev page (its own store) turns green without installing anything."""

    LISTENING_WITHIN_SECONDS = 90   # Vite starts after the watcher's first poll: the next one comes 30 s later

    def before_dev(self):
        self.work_folder = os.path.join(self.atento_dir, "trabajo")
        os.makedirs(self.work_folder)
        with open(os.path.join(self.atento_dir, "config.json"), "w", encoding="utf-8") as handle:
            json.dump({"fuentes": [{"tipo": "kit", "url": f"http://127.0.0.1:{self.kit_port}", "carpeta": self.work_folder}]}, handle)
        self.addCleanup(self.stop_watcher)

    def stop_watcher(self):
        try:
            with open(os.path.join(self.atento_dir, "correr.pid")) as handle:
                reloop_sandbox.kill_tree(int(handle.read().strip()))
        except (OSError, ValueError):   # it never started: the test already failed on that
            pass

    def dev_watch(self, url, method="GET", body=None):
        data = None if body is None else json.dumps(body).encode()
        request = urllib.request.Request(url + "/api/watch", data=data, method=method, headers={"content-type": "application/json"})
        with _local.open(request, timeout=30) as response:
            return json.loads(response.read())

    def test_the_dev_reloop_is_listened_while_it_is_on(self):
        url = self.dev_url()
        with open(os.path.join(self.atento_dir, "config.json"), encoding="utf-8") as handle:
            sources = json.load(handle)["fuentes"]
        self.assertIn({"tipo": "kit", "url": url, "carpeta": self.work_folder, "dev": True}, sources,
                      "ERROR: reloop.py dev no le avisó a Claude atento que escuche el Reloop de desarrollo. POR QUÉ: el switch "
                      "«Claude atento» de la página del dev no haría nada. CÓMO: reloop_dev.run llama a watcher.add_dev_source "
                      "con la dirección en la que prende Vite (--port).")
        self.dev_watch(url, "PUT", {"enabled": True})
        deadline = time.monotonic() + self.LISTENING_WITHIN_SECONDS
        while time.monotonic() < deadline and not self.dev_watch(url).get("listening"):
            time.sleep(1)
        self.assertTrue(self.dev_watch(url).get("listening"),
                        "ERROR: con el dev prendido y el Reloop del kit apagado, Claude atento no escucha el dev. POR QUÉ: Guido "
                        "prende el switch en el dev y no pasa nada. CÓMO: reloop_dev.run lanza Claude atento si no está corriendo "
                        f"(reloop.launch_watcher); log en {self.atento_dir}.")


if __name__ == "__main__":
    unittest.main()
