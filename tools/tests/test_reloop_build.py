"""Tests for reloop_build: Vite's build of reloop/web and the update of the served folder (server last, nothing on failure).

The build tests run the real Vite from reloop/node_modules (`bun install` in reloop/, with the kit's Bun); without it they
are skipped.

Run with the kit's Python, from tools/: ../python/Scripts/python.exe -m pytest
"""
import concurrent.futures
import http.server
import json
import os
import shutil
import socket
import sys
import tempfile
import threading
import time
import unittest

TOOLS_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, TOOLS_DIR)

import reloop_build  # noqa: E402
import ff  # noqa: E402


def write(folder, relative_path, content):
    path = os.path.join(folder, *relative_path.split("/"))
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="") as handle:
        handle.write(content)
    return path


def read(folder, relative_path):
    with open(os.path.join(folder, *relative_path.split("/")), encoding="utf-8", newline="") as handle:
        return handle.read()


class ServerCommandTests(unittest.TestCase):
    def test_every_wrangler_can_have_its_own_inspector_port(self):
        command = reloop_build.server_command(8801, "data", inspector_port=8802)
        self.assertEqual(command[command.index("--inspector-port") + 1], "8802")
        self.assertNotIn("--inspector-port", reloop_build.server_command(8801, "data"))


class SyncOutputTests(unittest.TestCase):
    def setUp(self):
        self.staging = tempfile.mkdtemp(prefix="reloop-build-test-staging-")
        self.served = tempfile.mkdtemp(prefix="reloop-build-test-served-")
        self.addCleanup(shutil.rmtree, self.staging, ignore_errors=True)
        self.addCleanup(shutil.rmtree, self.served, ignore_errors=True)

    def test_copies_only_what_changed_with_the_server_last_and_removes_what_is_gone(self):
        for folder in (self.staging, self.served):
            write(folder, "client/igual.js", "igual")
        unchanged = os.path.join(self.served, "client", "igual.js")
        os.utime(unchanged, (1_000_000_000, 1_000_000_000))
        write(self.staging, "reloop/index.js", "servidor nuevo")
        write(self.staging, "client/reloop-app.html", "página nueva")
        write(self.staging, "client/fuentes/a.woff2", "fuente")
        write(self.served, "reloop/index.js", "servidor viejo")
        write(self.served, "client/viejo/borrado.js", "ya no está")

        result = reloop_build.sync_output(self.staging, self.served)

        self.assertEqual(result, {"changed": ["client/fuentes/a.woff2", "client/reloop-app.html", "reloop/index.js"],
                                  "removed": ["client/viejo/borrado.js"]})
        self.assertEqual(reloop_build.file_hashes(self.served), reloop_build.file_hashes(self.staging))
        self.assertEqual(os.path.getmtime(unchanged), 1_000_000_000)   # an unchanged file is not rewritten
        self.assertFalse(os.path.exists(os.path.join(self.served, "client", "viejo")))

    def test_the_compiled_server_goes_last_after_its_config(self):
        """wrangler reloads Reloop when the compiled server (reloop/index.js) changes: the pages it serves (client/) and
        the rest of its folder (its config, its map, its build id) have to be in place before."""
        self.assertEqual(reloop_build.order_for_copy(["reloop/index.js", "reloop/wrangler.json", "client/reloop-app.html",
                                                     "reloop/server-build.json", "reloop/index.js.map", "client/tw.css"]),
                         ["client/reloop-app.html", "client/tw.css", "reloop/index.js.map", "reloop/server-build.json",
                          "reloop/wrangler.json", "reloop/index.js"])

    def test_the_server_sources_go_last_in_a_deploy(self):
        self.assertEqual(reloop_build.order_for_copy(["src/server/routes/review.ts", "reloop-app.html", "src/app/main.tsx"]),
                         ["reloop-app.html", "src/app/main.tsx", "src/server/routes/review.ts"])
        self.assertTrue(reloop_build.is_worker("src/server/app.ts"))
        self.assertFalse(reloop_build.is_worker("src/app/api/api-client.ts"))


class FakeReloopHandler(http.server.BaseHTTPRequestHandler):
    """Answers GET /api/server-build with the id the test sets (404 while it is None, like a server from before)."""

    def do_GET(self):
        build = self.server.current_build
        if self.path != reloop_build.SERVER_BUILD_ROUTE or build is None:
            self.send_response(404)
            self.end_headers()
            return
        body = json.dumps({"id": build}).encode()
        self.send_response(200)
        self.send_header("content-type", "application/json")
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


class SyncWithReloopOnTests(unittest.TestCase):
    """With Reloop on, what is gone is removed only once Reloop answers with the new server."""

    def setUp(self):
        self.staging = tempfile.mkdtemp(prefix="reloop-build-test-staging-")
        self.served = tempfile.mkdtemp(prefix="reloop-build-test-served-")
        self.addCleanup(shutil.rmtree, self.staging, ignore_errors=True)
        self.addCleanup(shutil.rmtree, self.served, ignore_errors=True)
        write(self.staging, "reloop/index.js", "servidor nuevo")
        write(self.staging, "reloop/server-build.json", json.dumps({"id": "nuevo"}))
        write(self.served, "reloop/index.js", "servidor viejo")
        write(self.served, "reloop/server-build.json", json.dumps({"id": "viejo"}))
        write(self.served, "client/studio.html", "la página que el servidor viejo sirve")
        self.reloop = http.server.ThreadingHTTPServer(("127.0.0.1", 0), FakeReloopHandler)
        self.reloop.current_build = "viejo"
        threading.Thread(target=self.reloop.serve_forever, daemon=True).start()
        self.addCleanup(self.reloop.server_close)
        self.addCleanup(self.reloop.shutdown)
        self.url = f"http://127.0.0.1:{self.reloop.server_address[1]}"

    def old_page_is_there(self):
        return os.path.exists(os.path.join(self.served, "client", "studio.html"))

    def test_removes_what_is_gone_only_after_reloop_serves_the_new_server(self):
        progress = []
        with concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
            sync = pool.submit(reloop_build.sync_output, self.staging, self.served, self.url, progress.append)
            deadline = time.monotonic() + 10
            while reloop_build.build_id(self.served) != "nuevo" and time.monotonic() < deadline:
                time.sleep(0.02)
            time.sleep(4 * reloop_build.SERVER_POLL_SECONDS)   # Reloop still on the old server for a while
            self.assertTrue(self.old_page_is_there(), "ERROR: sync_output borró studio.html mientras Reloop seguía con "
                            "el servidor viejo. POR QUÉ: ese servidor todavía la sirve y daría 404. CÓMO: esperá a que "
                            "/api/server-build responda el id nuevo antes de borrar (reloop_build.sync_output).")
            self.assertFalse(sync.done())
            self.reloop.current_build = "nuevo"
            result = sync.result(timeout=10)

        self.assertEqual(result["removed"], ["client/studio.html"])
        self.assertFalse(self.old_page_is_there())
        self.assertTrue(any("Servidor nuevo andando" in line for line in progress), progress)

    def test_a_server_from_before_the_id_counts_as_old(self):
        self.reloop.current_build = None   # 404 on /api/server-build
        with concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
            sync = pool.submit(reloop_build.sync_output, self.staging, self.served, self.url)
            time.sleep(4 * reloop_build.SERVER_POLL_SECONDS)
            self.assertTrue(self.old_page_is_there())
            self.reloop.current_build = "nuevo"
            sync.result(timeout=10)
        self.assertFalse(self.old_page_is_there())

    def test_fails_without_removing_anything_if_the_new_server_never_shows_up(self):
        with self.assertRaises(reloop_build.ReloopBuildError) as raised:
            reloop_build.sync_output(self.staging, self.served, self.url, reload_timeout_seconds=1)

        self.assertIn("no cargó el servidor nuevo en 1 s", str(raised.exception))
        self.assertIn("no borré", str(raised.exception))
        self.assertTrue(self.old_page_is_there())
        self.assertEqual(read(self.served, "reloop/index.js"), "servidor nuevo")   # the new files are in place

    def test_with_the_same_server_it_removes_right_away(self):
        """Nothing for wrangler to reload: no wait."""
        write(self.staging, "reloop/index.js", "servidor viejo")
        write(self.staging, "reloop/server-build.json", json.dumps({"id": "viejo"}))
        progress = []
        result = reloop_build.sync_output(self.staging, self.served, self.url, progress.append, reload_timeout_seconds=1)
        self.assertEqual(result["removed"], ["client/studio.html"])
        self.assertEqual(progress, [])

    def test_something_that_is_not_http_does_not_count_as_reloop(self):
        """On Windows a connection to a port nobody listens on yet can land on itself and read back its own request
        (seen while wrangler was starting: BadStatusLine «GET /api/me HTTP/1.1»). That is not Reloop answering."""
        echo = socket.socket()
        echo.bind(("127.0.0.1", 0))
        echo.listen(1)
        self.addCleanup(echo.close)

        def answer_with_the_request():
            connection, _ = echo.accept()
            with connection:
                connection.sendall(connection.recv(1024))

        threading.Thread(target=answer_with_the_request, daemon=True).start()
        self.assertEqual(reloop_build.served_build_id(f"http://127.0.0.1:{echo.getsockname()[1]}"), (False, None))

    def test_with_reloop_off_it_removes_right_away(self):
        self.reloop.shutdown()
        self.reloop.server_close()
        result = reloop_build.sync_output(self.staging, self.served, self.url, reload_timeout_seconds=1)
        self.assertEqual(result["removed"], ["client/studio.html"])
        self.assertFalse(self.old_page_is_there())


@unittest.skipIf(reloop_build.vite_missing_reason(), reloop_build.vite_missing_reason() or "")
class ViteBuildTests(unittest.TestCase):
    def setUp(self):
        self.workspace = tempfile.mkdtemp(prefix="reloop-build-test-")
        self.addCleanup(shutil.rmtree, self.workspace, ignore_errors=True)

    def test_builds_the_pages_and_the_server_with_its_id_and_config(self):
        out_dir = os.path.join(self.workspace, "dist")
        result = reloop_build.build_and_sync(ff.RELOOP_WEB, out_dir)

        pages = sorted(name for name in os.listdir(ff.RELOOP_WEB) if name.endswith(".html"))
        self.assertTrue(pages)
        for page in pages:
            self.assertIn(f"{reloop_build.CLIENT_FOLDER}/{page}", result["changed"])
        self.assertEqual(result["changed"][-2:], [reloop_build.SERVER_CONFIG_PATH, reloop_build.WORKER_PATH])   # the server, last
        server_id = reloop_build.build_id(out_dir)
        self.assertRegex(server_id or "", r"^[a-f0-9]{64}$")
        self.assertIn(server_id, read(out_dir, reloop_build.WORKER_PATH), "ERROR: el servidor compilado no lleva el id "
                      "de server-build.json. POR QUÉ: reloop.py build espera ese id en /api/server-build. CÓMO: revisá "
                      "reloop/vite-plugins/server-build.ts.")
        config = json.loads(read(out_dir, reloop_build.SERVER_CONFIG_PATH))
        self.assertEqual((config["main"], config["assets"]["directory"], config["r2_buckets"][0]["bucket_name"]),
                         ("index.js", f"../{reloop_build.CLIENT_FOLDER}", "videos"))
        self.assertIn(f"{reloop_build.CLIENT_FOLDER}/comun.js", result["changed"])
        self.assertIn("<head>", read(out_dir, "client/404.html"))
        self.assertFalse(os.path.exists(os.path.join(out_dir, reloop_build.CLIENT_FOLDER, "assets")))

    def test_builds_the_react_app_with_fixed_names_and_the_head_marks_for_the_server(self):
        """The React app (web/reloop-app.html + web/src/app) lands in dist next to the old pages: its scripts under
        reloop-app/ with fixed names (no hashed assets/), and the reloop:head marks the server replaces kept as is."""
        out_dir = os.path.join(self.workspace, "dist")
        result = reloop_build.build_and_sync(ff.RELOOP_WEB, out_dir)

        shell = read(out_dir, "client/reloop-app.html")
        self.assertIn("<!--reloop:head-->", shell, "ERROR: dist/reloop-app.html perdió la marca <!--reloop:head-->. POR QUÉ: "
                      "el servidor arma ahí el <title> y la vista previa de cada ruta. CÓMO: dejala en web/reloop-app.html.")
        self.assertIn("<!--/reloop:head-->", shell)
        self.assertIn("<head>", shell)   # the server injects its local script right after it
        self.assertIn('src="/comun.js"', shell)
        self.assertNotIn("/claude-atento.js", shell, "ERROR: reloop-app.html carga /claude-atento.js. POR QUÉ: en la app "
                         "el botón de Claude atento lo monta el layout compartido; cargarlo también lo duplica. CÓMO: "
                         "sacá el <script> de web/reloop-app.html (lo pone ClaudeAttentiveDock).")
        self.assertIn("reloop-atento", read(out_dir, "client/reloop-app/reloop-app.js"))   # the layout's «Claude atento» button
        self.assertRegex(shell, r'<script type="module" crossorigin src="/reloop-app/reloop-app\.js"></script>')
        self.assertIn("client/reloop-app/reloop-app.js", result["changed"])
        self.assertTrue(any(path.startswith("client/reloop-app/") and path.endswith(".css") for path in result["changed"]),
                        result["changed"])
        self.assertFalse(os.path.exists(os.path.join(out_dir, "client", "assets")))

    def test_builds_a_copy_outside_reloop_with_its_own_config(self):
        """reloop.py sandbox and the integration tests build a copy of web/ (and its wrangler.toml) in a temporary
        folder: the packages (react, TanStack, hono) still come from reloop/node_modules."""
        copy = os.path.join(self.workspace, "copia")
        shutil.copytree(ff.RELOOP_WEB, os.path.join(copy, "web"), ignore=shutil.ignore_patterns(".wrangler"))
        shutil.copy2(os.path.join(ff.RELOOP, "wrangler.toml"), copy)
        out_dir = os.path.join(copy, "dist")

        result = reloop_build.build_and_sync(os.path.join(copy, "web"), out_dir)

        self.assertIn("client/reloop-app/reloop-app.js", result["changed"])
        self.assertIn("La app de Reloop anda", read(out_dir, "client/reloop-app/reloop-app.js"))
        self.assertIn(reloop_build.WORKER_PATH, result["changed"])

    def test_a_failed_build_leaves_the_served_folder_as_it_was(self):
        copy = os.path.join(self.workspace, "copia")
        shutil.copytree(ff.RELOOP_WEB, os.path.join(copy, "web"), ignore=shutil.ignore_patterns(".wrangler"))
        shutil.copy2(os.path.join(ff.RELOOP, "wrangler.toml"), copy)
        write(copy, "web/src/server/app.ts", "export const app = ;\n")   # the server does not compile
        out_dir = os.path.join(copy, "dist")
        write(out_dir, reloop_build.WORKER_PATH, "el servidor que anda")

        with self.assertRaises(reloop_build.ReloopBuildError) as raised:
            reloop_build.build_and_sync(os.path.join(copy, "web"), out_dir)

        self.assertIn("vite build falló", str(raised.exception))
        self.assertEqual(sorted(reloop_build.file_hashes(out_dir)), [reloop_build.WORKER_PATH])
        self.assertEqual(read(out_dir, reloop_build.WORKER_PATH), "el servidor que anda")


if __name__ == "__main__":
    unittest.main()
