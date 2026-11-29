"""Tests for felia_build: Vite's build of felia/web and the update of the served folder (server last, nothing on failure).

The build tests run the real Vite from felia/node_modules (`bun install` in felia/, with the kit's Bun); without it they
are skipped.

Run with the kit's Python, from tools/: ../python/Scripts/python.exe -m pytest
"""
import os
import shutil
import sys
import tempfile
import unittest

TOOLS_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, TOOLS_DIR)

import felia_build  # noqa: E402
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


class SyncOutputTests(unittest.TestCase):
    def setUp(self):
        self.staging = tempfile.mkdtemp(prefix="felia-build-test-staging-")
        self.served = tempfile.mkdtemp(prefix="felia-build-test-served-")
        self.addCleanup(shutil.rmtree, self.staging, ignore_errors=True)
        self.addCleanup(shutil.rmtree, self.served, ignore_errors=True)

    def test_copies_only_what_changed_with_the_server_last_and_removes_what_is_gone(self):
        for folder in (self.staging, self.served):
            write(folder, "igual.js", "igual")
        unchanged = os.path.join(self.served, "igual.js")
        os.utime(unchanged, (1_000_000_000, 1_000_000_000))
        write(self.staging, "_worker.js", "servidor nuevo")
        write(self.staging, "index.html", "página nueva")
        write(self.staging, "fuentes/a.woff2", "fuente")
        write(self.served, "_worker.js", "servidor viejo")
        write(self.served, "viejo/borrado.js", "ya no está")

        result = felia_build.sync_output(self.staging, self.served)

        self.assertEqual(result, {"changed": ["fuentes/a.woff2", "index.html", "_worker.js"], "removed": ["viejo/borrado.js"]})
        self.assertEqual(felia_build.file_hashes(self.served), felia_build.file_hashes(self.staging))
        self.assertEqual(os.path.getmtime(unchanged), 1_000_000_000)   # an unchanged file is not rewritten
        self.assertFalse(os.path.exists(os.path.join(self.served, "viejo")))

    def test_the_list_of_app_routes_goes_with_the_server(self):
        """The server imports app-routes.json and wrangler rebuilds it as soon as it changes: if it arrived before the
        app's new files, Felia would serve the app on a route for a moment without its script."""
        self.assertEqual(felia_build.order_for_copy(["app-routes.json", "felia-app/felia-app.js", "_worker.js", "index.html"]),
                         ["felia-app/felia-app.js", "index.html", "_worker.js", "app-routes.json"])

    def test_the_server_goes_last_in_the_sources_too(self):
        self.assertEqual(felia_build.order_for_copy(["public/_worker.js", "review.html", "public/app.js"]),
                         ["public/app.js", "review.html", "public/_worker.js"])


@unittest.skipIf(felia_build.vite_missing_reason(), felia_build.vite_missing_reason() or "")
class ViteBuildTests(unittest.TestCase):
    def setUp(self):
        self.workspace = tempfile.mkdtemp(prefix="felia-build-test-")
        self.addCleanup(shutil.rmtree, self.workspace, ignore_errors=True)

    def test_builds_every_page_with_the_server_untouched_and_comun_compiled(self):
        out_dir = os.path.join(self.workspace, "dist")
        result = felia_build.build_and_sync(ff.FELIA_WEB, out_dir)

        pages = sorted(name for name in os.listdir(ff.FELIA_WEB) if name.endswith(".html"))
        self.assertTrue(pages)
        for page in pages:
            self.assertIn(page, result["changed"])
        with open(os.path.join(ff.FELIA_WEB, "public", "_worker.js"), "rb") as source, open(os.path.join(out_dir, "_worker.js"), "rb") as built:
            self.assertEqual(built.read(), source.read())
        self.assertEqual(result["changed"][-2:], ["_worker.js", "app-routes.json"])   # the server and what it imports, last
        self.assertIn("comun.js", result["changed"])
        review_page = read(out_dir, "review.html")
        for marker in ("{{TITLE}}", "{{VID}}", "{{ORIGIN}}", "{{AR}}"):
            self.assertIn(marker, review_page)
        self.assertIn("<head>", review_page)   # the server injects its local script right after it
        self.assertFalse(os.path.exists(os.path.join(out_dir, "assets")))

    def test_builds_the_solid_app_with_fixed_names_and_the_head_marks_for_the_server(self):
        """The Solid app (web/felia-app.html + web/src/app) lands in dist next to the old pages: its scripts under
        felia-app/ with fixed names (no hashed assets/), and the felia:head marks the server replaces kept as is."""
        out_dir = os.path.join(self.workspace, "dist")
        result = felia_build.build_and_sync(ff.FELIA_WEB, out_dir)

        shell = read(out_dir, "felia-app.html")
        self.assertIn("<!--felia:head-->", shell, "ERROR: dist/felia-app.html perdió la marca <!--felia:head-->. POR QUÉ: "
                      "el servidor arma ahí el <title> y la vista previa de cada ruta. CÓMO: dejala en web/felia-app.html.")
        self.assertIn("<!--/felia:head-->", shell)
        self.assertIn("<head>", shell)   # the server injects its local script right after it
        self.assertIn('src="/comun.js"', shell)
        self.assertNotIn("/claude-atento.js", shell, "ERROR: felia-app.html carga /claude-atento.js. POR QUÉ: en la app "
                         "el botón de Claude atento lo monta el layout compartido; cargarlo también lo duplica. CÓMO: "
                         "sacá el <script> de web/felia-app.html (lo pone ClaudeAttentiveDock).")
        self.assertIn("felia-atento", read(out_dir, "felia-app/felia-app.js"))   # the layout's «Claude atento» button
        self.assertRegex(shell, r'<script type="module" crossorigin src="/felia-app/felia-app\.js"></script>')
        self.assertIn("felia-app/felia-app.js", result["changed"])
        self.assertTrue(any(path.startswith("felia-app/") and path.endswith(".css") for path in result["changed"]),
                        result["changed"])
        self.assertEqual(result["changed"][-2:], ["_worker.js", "app-routes.json"])   # the server and what it imports, last
        self.assertFalse(os.path.exists(os.path.join(out_dir, "assets")))

    def test_builds_the_solid_app_from_a_copy_outside_felia(self):
        """felia.py sandbox and the integration tests build a copy of web/ in a temporary folder: the app's packages
        (solid-js, TanStack) still come from felia/node_modules."""
        web_copy = os.path.join(self.workspace, "copia", "web")
        shutil.copytree(ff.FELIA_WEB, web_copy)
        out_dir = os.path.join(self.workspace, "copia", "dist")

        result = felia_build.build_and_sync(web_copy, out_dir)

        self.assertIn("felia-app/felia-app.js", result["changed"])
        self.assertIn("La app de Felia anda", read(out_dir, "felia-app/felia-app.js"))

    def test_a_failed_build_leaves_the_served_folder_as_it_was(self):
        web_dir = os.path.join(self.workspace, "web")
        write(web_dir, "index.html", '<!doctype html><html><head><script type="module" src="/src/no-existe.ts"></script></head></html>')
        write(web_dir, "public/_worker.js", "export default {};")
        write(web_dir, "src/comun.ts", "export {};")
        out_dir = os.path.join(self.workspace, "dist")
        write(out_dir, "_worker.js", "el servidor que anda")

        with self.assertRaises(felia_build.FeliaBuildError) as raised:
            felia_build.build_and_sync(web_dir, out_dir)

        self.assertIn("vite build falló", str(raised.exception))
        self.assertEqual(sorted(felia_build.file_hashes(out_dir)), ["_worker.js"])
        self.assertEqual(read(out_dir, "_worker.js"), "el servidor que anda")


if __name__ == "__main__":
    unittest.main()
