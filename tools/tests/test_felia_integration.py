"""Integration tests for the promises in the README, against a real Felia (wrangler + local R2), never the user's one.

Each run copies the sources (`felia/web`) and `wrangler.toml` to a temporary folder, compiles them with Vite into that
folder's `dist/` and serves it on a free port (never 8795 or 8796), with its own empty storage. They need the kit's Node
and `felia/node_modules` (`bun install` in `felia/`, with the kit's Bun); without them they are skipped and say why.

Run with the kit's Python, from tools/: ../python/Scripts/python.exe -m pytest
"""
import concurrent.futures
import json
import os
import re
import shutil
import sys
import tempfile
import time
import unittest
import urllib.error
import urllib.request

TOOLS_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, TOOLS_DIR)

import felia_build  # noqa: E402
import felia_sandbox  # noqa: E402
import ff  # noqa: E402
import backup  # noqa: E402

READY_TIMEOUT_SECONDS = 120
SIMULTANEOUS_COMMENTS = 20
SCRIPT_ID = "20261128-120000"


def wrangler_missing_reason():
    """Why the integration tests cannot run here, or None when they can."""
    return ff.wrangler_missing_reason() or felia_build.vite_missing_reason()


class FeliaServer:
    """A throwaway Felia: its own folder, port and storage. `stop` kills the whole wrangler process tree."""

    def __init__(self, workspace):
        self.folder = workspace
        self.data_folder = os.path.join(workspace, felia_sandbox.SANDBOX_DATA_FOLDER)
        self.log_path = os.path.join(workspace, "felia.log")
        self.port = None
        self.process = None

    def prepare(self, change_sources=None):
        """Copies the sources (`felia/web`) and `wrangler.toml`, and compiles them into the copy's own `dist/`.

        `change_sources(web_dir)`, if given, edits the copy's sources before compiling (never `felia/web`).
        """
        felia_sandbox.copy_sources(ff.FELIA, self.folder)
        if change_sources:
            change_sources(os.path.join(self.folder, felia_sandbox.SOURCES_FOLDER))
        felia_sandbox.build_copy(self.folder)

    def start(self):
        self.port = felia_sandbox.pick_free_port()
        self.process = felia_sandbox.launch_wrangler(self.folder, self.port, self.log_path)
        deadline = time.monotonic() + READY_TIMEOUT_SECONDS
        while time.monotonic() < deadline:
            if self.process.poll() is not None:
                break
            if felia_sandbox.answers(self.port, timeout=2):
                return
            time.sleep(0.5)
        self.stop()
        raise RuntimeError(f"FeliaServer.start: no respondió en el puerto {self.port} en {READY_TIMEOUT_SECONDS} s. "
                           f"Últimas líneas del log:\n{self.log_text()[-1500:]}")

    def stop(self):
        if self.process and self.process.poll() is None:
            felia_sandbox.kill_tree(self.process.pid)
            try:
                self.process.wait(timeout=30)
            except Exception as wait_error:   # the tree is already killed; a slow exit must not hide the test result
                print(f"FeliaServer.stop: wrangler (pid {self.process.pid}) tardó en salir: {wait_error}", file=sys.stderr)
        self.process = None

    def log_text(self):
        """What wrangler wrote so far (one `[wrangler:info] <METHOD> <path> <status>` line per request it answered)."""
        with open(self.log_path, encoding="utf-8", errors="replace") as log:
            return log.read()

    def fetch_text(self, path):
        """GET of a page or file. Returns (status, content type, body as text)."""
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{self.port}{path}", timeout=30) as response:
                return response.status, response.headers.get("content-type", ""), response.read().decode("utf-8")
        except urllib.error.HTTPError as http_error:
            return http_error.code, http_error.headers.get("content-type", ""), http_error.read().decode("utf-8", errors="replace")

    def request(self, method, path, body=None):
        """Calls the API like the pages do. Returns (status, parsed JSON)."""
        data = None if body is None else json.dumps(body).encode()
        headers = {"content-type": "application/json"} if data is not None else {}
        request = urllib.request.Request(f"http://127.0.0.1:{self.port}{path}", data=data, method=method, headers=headers)
        try:
            with urllib.request.urlopen(request, timeout=30) as response:
                return response.status, json.loads(response.read() or b"null")
        except urllib.error.HTTPError as http_error:
            return http_error.code, json.loads(http_error.read() or b"null")


@unittest.skipIf(wrangler_missing_reason(), wrangler_missing_reason() or "")
class FeliaPromisesTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.workspace = tempfile.mkdtemp(prefix="felia-integration-")
        cls.server = FeliaServer(cls.workspace)
        cls.server.prepare()
        cls.server.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.stop()
        shutil.rmtree(cls.workspace, ignore_errors=True)

    def new_video(self, title):
        status, body = self.server.request("POST", "/api/upload/start", {"title": title, "type": "video/mp4", "duration": 12})
        self.assertEqual(status, 200, body)
        return body["vid"]

    def new_video_with_file(self, title):
        """A video with an uploaded file (a few bytes), so it shows in the library (`/api/videos` lists `v/`)."""
        vid = self.new_video(title)
        status, opened = self.server.request("POST", f"/api/upload/open?vid={vid}&type=video/mp4")
        self.assertEqual(status, 200, opened)
        request = urllib.request.Request(f"http://127.0.0.1:{self.server.port}/api/upload/part?vid={vid}"
                                         f"&uploadId={opened['uploadId']}&n=1", data=b"not really a video", method="PUT")
        with urllib.request.urlopen(request, timeout=30) as response:
            part = json.loads(response.read())
        status, body = self.server.request("POST", "/api/upload/finish", {"vid": vid, "uploadId": opened["uploadId"], "parts": [part]})
        self.assertEqual(status, 200, body)
        return vid

    def library_row(self, vid):
        status, rows = self.server.request("GET", "/api/videos")
        self.assertEqual(status, 200, rows)
        return next(row for row in rows if row["vid"] == vid)

    def comments_of(self, vid):
        status, body = self.server.request("GET", f"/api/feedback/{vid}")
        self.assertEqual(status, 200, body)
        return body["comments"]

    def test_compiled_pages_load_comun_first_and_keep_the_server_markers(self):
        """The Vite build: each page loads the compiled `/comun.js` as a classic script before any other, and `/v/<id>`
        still gets its title, id and origin from the server."""
        vid = self.new_video("Título <de> prueba")
        status, content_type, page = self.server.fetch_text(f"/v/{vid}")
        self.assertEqual((status, content_type.split(";")[0]), (200, "text/html"), page[:300])
        self.assertNotIn("{{", page)
        self.assertIn(f"/raw/{vid}", page)
        self.assertIn("<title>Título de prueba · Felia</title>", page)
        self.assertIn(f'content="http://127.0.0.1:{self.server.port}/thumb/{vid}"', page)
        head = page.split("</head>", 1)[0]
        first_external_script = head.split('src="', 1)[1].split('"', 1)[0]
        self.assertEqual(first_external_script, "/comun.js")
        self.assertNotIn('type="module"', head)

        status, content_type, common_script = self.server.fetch_text("/comun.js")
        self.assertEqual(status, 200)
        self.assertIn("javascript", content_type)
        self.assertNotRegex(common_script, r"(?m)^\s*(import|export)\b")   # a classic script, it runs before the inline ones
        for route in ("/", "/lite", "/preproduction", "/scale", "/studio"):
            with self.subTest(route=route):
                status, _, page = self.server.fetch_text(route)
                self.assertEqual(status, 200)
                self.assertIn("window.FELIA_LOCAL=1", page)
                self.assertIn('src="/comun.js"', page)

    def test_review_offers_both_fullscreens_with_their_compiled_script(self):
        """The review player has two fullscreens, like YouTube: «Llenar la ventana» and the browser's «Pantalla completa».
        `/v/<id>` serves both buttons and loads `/review-fullscreen.js` (compiled from `web/src`) before its inline script."""
        vid = self.new_video("Dos pantallas completas")
        status, _, page = self.server.fetch_text(f"/v/{vid}")
        self.assertEqual(status, 200, page[:300])
        for button in ('id="fsWindow"', 'id="fs"'):
            with self.subTest(button=button):
                self.assertIn(button, page, f"ERROR: /v/<id> no trae el botón {button}. POR QUÉ: el reproductor ofrece las "
                                            "dos pantallas completas. CÓMO: revisá la barra #ctl de felia/web/review.html.")
        script_tag = re.search(r'<script\s+src="/review-fullscreen\.js"></script>', page)   # Vite drops `vite-ignore`
        self.assertIsNotNone(script_tag, "ERROR: /v/<id> no carga /review-fullscreen.js como script clásico. POR QUÉ: "
                                         "sin él no hay pantallas completas. CÓMO: <script vite-ignore src=...> en review.html.")
        self.assertLess(script_tag.start(), page.index("window.installReviewFullscreen("),
                        "ERROR: review.html usa installReviewFullscreen antes de cargar /review-fullscreen.js. POR QUÉ: el "
                        "script inline fallaría al leerse. CÓMO: dejá el <script src> antes del <script> inline.")

        status, content_type, fullscreen_script = self.server.fetch_text("/review-fullscreen.js")
        self.assertEqual(status, 200, "ERROR: /review-fullscreen.js no se sirve. POR QUÉ: sin él los botones de pantalla "
                                      "completa no andan. CÓMO: registrá classicScript en felia/vite.config.ts.")
        self.assertIn("javascript", content_type)
        self.assertNotRegex(fullscreen_script, r"(?m)^\s*(import|export)\b")   # classic, it runs before the inline script
        self.assertIn("installReviewFullscreen", fullscreen_script)

    def test_the_migrated_routes_get_the_solid_app_and_the_rest_keep_their_old_page(self):
        """While the pages move to Solid: the routes of web/public/app-routes.json get the app (felia-app.html) with
        the <head> the server builds and its local script; any other route keeps its old page."""
        for route in ("/prueba-app", "/prueba-app/error"):
            with self.subTest(route=route):
                status, content_type, page = self.server.fetch_text(route)
                self.assertEqual((status, content_type.split(";")[0]), (200, "text/html"), page[:300])
                self.assertIn("<title>Prueba de la app | Felia</title>", page, "ERROR: la ruta migrada no trae el "
                              "<title> de app-routes.json. POR QUÉ: el servidor arma el <head> de la app. CÓMO: revisá "
                              "serveApp en felia/web/public/_worker.js.")
                self.assertNotIn("<!--felia:head-->", page)
                self.assertTrue(page.startswith('<!doctype html><html lang="es"><head><script>window.FELIA_LOCAL=1;'),
                                "ERROR: la app no trae el script local del servidor apenas abre el <head>. POR QUÉ: "
                                "comun.js y la app lo leen antes que nada. CÓMO: inyectá localJs() en serveApp.")
                self.assertIn('src="/felia-app/felia-app.js"', page)
        status, content_type, script = self.server.fetch_text("/felia-app/felia-app.js")
        self.assertEqual(status, 200)
        self.assertIn("javascript", content_type)
        self.assertIn("La app de Felia anda", script)

        for route in ("/scale", "/preproduction", "/lite", "/studio"):
            with self.subTest(old_page=route):
                status, _, page = self.server.fetch_text(route)
                self.assertEqual(status, 200)
                self.assertNotIn("/felia-app/", page, f"ERROR: {route} sirve la app Solid sin estar en "
                                 "app-routes.json. POR QUÉ: las páginas no migradas siguen con su página vieja. CÓMO: "
                                 "fijate qué decide appRouteFor en felia/web/public/_worker.js.")
                self.assertIn("window.FELIA_LOCAL=1", page)
        status, _, page = self.server.fetch_text("/prueba-app/no-esta-en-la-lista")
        self.assertEqual(status, 404)
        self.assertIn("Esta página no existe", page)

    def test_the_library_is_the_solid_app_and_its_actions_reach_felia(self):
        """The library (`/`, with its `?carpeta=` and `?estado=`) is served by the Solid app, the old page and its
        scripts are gone, the classic scripts it still loads on demand are there, and the calls it makes reach the real
        server: create a folder, move to it, send to the trash and back, and the 409 while Claude has the video."""
        for route in ("/", "/?carpeta=abc12345&estado=revisar"):
            with self.subTest(route=route):
                status, content_type, page = self.server.fetch_text(route)
                self.assertEqual((status, content_type.split(";")[0]), (200, "text/html"), page[:300])
                self.assertIn('src="/felia-app/felia-app.js"', page, "ERROR: / no sirve la app Solid. POR QUÉ: la "
                              "biblioteca se migró a la app. CÓMO: sumá / a felia/web/public/app-routes.json.")
                self.assertIn("<title>Videos | Felia</title>", page)
                self.assertTrue(page.startswith('<!doctype html><html lang="es"><head><script>window.FELIA_LOCAL=1;'))
                self.assertNotIn("/claude-atento.js", page)   # the app's layout puts the floating button
        for removed in ("/app.js", "/rec.js", "/index.html"):
            with self.subTest(removed=removed):
                status, content_type, _ = self.server.fetch_text(removed)
                self.assertFalse(status == 200 and "javascript" in content_type, f"ERROR: {removed} se sigue sirviendo. "
                                 "POR QUÉ: la biblioteca vieja se borró al migrarla. CÓMO: borrala de felia/web.")
        for on_demand in ("/proyecto.js", "/mp4fix.js"):   # «Nuevo proyecto» and the recorder load them when needed
            with self.subTest(on_demand=on_demand):
                status, content_type, script = self.server.fetch_text(on_demand)
                self.assertEqual(status, 200, f"ERROR: {on_demand} no se sirve. POR QUÉ: la biblioteca lo carga al "
                                 "abrir «Nuevo proyecto» o al terminar de grabar. CÓMO: dejalo en felia/web/public/.")
                self.assertIn("javascript", content_type)
        _, _, bundle = self.server.fetch_text("/felia-app/felia-app.js")
        for text in ("Tus videos", "Papelera", "¿Qué grabamos?"):
            self.assertIn(text, bundle, f"ERROR: la app compilada no trae «{text}». CÓMO: revisá web/src/app/routes/library.")

        vid = self.new_video_with_file("Reel para la biblioteca")
        status, folder = self.server.request("POST", "/api/folders", {"name": "Clientes de prueba", "parent": None})
        self.assertEqual(status, 200, folder)
        status, body = self.server.request("POST", "/api/videos/bulk", {"vids": [vid], "action": "move", "value": folder["id"]})
        self.assertEqual(status, 200, body)
        self.assertEqual(self.library_row(vid).get("folder"), folder["id"])

        status, body = self.server.request("POST", "/api/videos/bulk", {"vids": [vid], "action": "delete", "value": None})
        self.assertEqual((status, body.get("papelera")), (200, True), body)
        _, rows = self.server.request("GET", "/api/videos")
        self.assertNotIn(vid, [row["vid"] for row in rows])
        _, trash = self.server.request("GET", "/api/papelera")
        self.assertIn(vid, [row["vid"] for row in trash["videos"]])
        status, body = self.server.request("POST", "/api/videos/bulk", {"vids": [vid], "action": "restore", "value": None})
        self.assertEqual(status, 200, body)
        self.assertEqual(self.library_row(vid).get("folder"), folder["id"])

        status, body = self.server.request("PUT", "/api/atento", {"prendido": True})
        self.assertEqual(status, 200, body)
        try:
            status, body = self.server.request("POST", "/api/atento/pedir", {"vid": vid})
            self.assertEqual(status, 200, body)
            status, body = self.server.request("POST", "/api/videos/bulk", {"vids": [vid], "action": "status", "value": "aprobado"})
            self.assertEqual(status, 409, body)
            self.assertIn("Claude está corrigiendo", body.get("error", ""), "ERROR: el 409 no trae el motivo para la "
                          "persona. POR QUÉ: la biblioteca lo muestra tal cual. CÓMO: revisá statusLockedReply en _worker.js.")
            self.assertEqual(body.get("ocupados"), [vid])
        finally:
            self.server.request("PUT", "/api/atento", {"prendido": False})

    def test_the_removed_links_and_youtube_features_are_gone(self):
        """Links and YouTube were removed from Felia: their API routes answer 404 and no page offers them."""
        for method, path in (("GET", "/api/yt"), ("POST", "/api/yt"), ("GET", "/api/links"), ("POST", "/api/links"), ("GET", "/api/enlaces-config")):
            with self.subTest(method=method, path=path):
                status, body = self.server.request(method, path, {} if method == "POST" else None)
                self.assertEqual(status, 404, body)
        for route in ("/enlaces", "/youtube"):
            with self.subTest(route=route):
                status, _, _ = self.server.fetch_text(route)
                self.assertEqual(status, 404)
        vid = self.new_video("Sin enlaces")
        for route in ("/", "/lite", "/preproduction", "/scale", "/studio", f"/v/{vid}", "/menu.js"):
            with self.subTest(page=route):   # menu.js builds the review's ☰
                _, _, page = self.server.fetch_text(route)
                self.assertNotIn("/enlaces", page)
                self.assertNotIn("/youtube", page)

    def test_simultaneous_comments_are_all_kept(self):
        """README: «Nada se pisa»: comments arriving at once from the computer, the phone and Claude."""
        vid = self.new_video("Comentarios a la vez")

        def comment(number):
            return self.server.request("POST", f"/api/comment/{vid}", {"name": f"Persona {number % 3}", "text": f"comentario {number}", "t": number})

        with concurrent.futures.ThreadPoolExecutor(max_workers=SIMULTANEOUS_COMMENTS) as pool:
            statuses = [status for status, _ in pool.map(comment, range(SIMULTANEOUS_COMMENTS))]
        self.assertEqual(statuses, [200] * SIMULTANEOUS_COMMENTS)
        texts = sorted(comment["text"] for comment in self.comments_of(vid))
        self.assertEqual(texts, sorted(f"comentario {number}" for number in range(SIMULTANEOUS_COMMENTS)))

    def test_a_deleted_video_goes_to_the_trash_and_comes_back(self):
        """README: «Papelera de 30 días»: deleting is not forever."""
        vid = self.new_video("Para la papelera")
        status, body = self.server.request("DELETE", f"/api/videos/{vid}")
        self.assertEqual((status, body.get("papelera"), body.get("dias")), (200, True, 30), body)
        _, trash = self.server.request("GET", "/api/papelera")
        self.assertIn(vid, json.dumps(trash))
        status, body = self.server.request("POST", "/api/videos/bulk", {"action": "restore", "vids": [vid]})
        self.assertEqual((status, body.get("n")), (200, 1), body)
        _, trash = self.server.request("GET", "/api/papelera")
        self.assertNotIn(vid, json.dumps(trash))

    def test_a_script_edited_in_the_meantime_is_not_overwritten(self):
        """README: «Guiones sin pisotones»: if Claude saved in the meantime, the page gets 409 with the current version."""
        script = {"titulo": "Guion de prueba", "ganchos": [{"dice": "Esto cambia todo"}], "partes": [{"texto": "Primera parte"}]}
        status, created = self.server.request("PUT", f"/api/pre/guiones/{SCRIPT_ID}", script)
        self.assertEqual(status, 200, created)
        page_base = created["editado"]   # what the page had when it opened the script

        status, claude_edit = self.server.request("POST", f"/api/pre/guiones/{SCRIPT_ID}", {"partes": ["Lo corrigió Claude"], "editado_base": page_base})
        self.assertEqual(status, 200, claude_edit)
        time.sleep(0.01)
        status, conflict = self.server.request("POST", f"/api/pre/guiones/{SCRIPT_ID}", {"partes": ["Lo pisaría la página"], "editado_base": page_base - 60})
        self.assertEqual(status, 409, conflict)
        self.assertTrue(conflict.get("conflicto"))
        self.assertEqual(conflict["guion"]["partes"][0]["texto"], "Lo corrigió Claude")

    def test_videos_have_no_reactions(self):
        """Reactions were removed from Felia (29/11/2026): no route to leave one, nothing about them in a new video's
        meta, and the video page has neither the emoji picker nor the marks over the bar."""
        vid = self.new_video_with_file("Sin reacciones")
        self.assertNotIn("reactions", self.library_row(vid))
        status, _ = self.server.request("POST", f"/api/react/{vid}", {"e": "👏", "t": 3})
        self.assertEqual(status, 404, "ERROR: /api/react/<vid> sigue respondiendo. POR QUÉ: las reacciones se sacaron "
                                      "de Felia. CÓMO: borrá la ruta en felia/web/public/_worker.js.")
        status, meta = self.server.request("GET", f"/api/meta/{vid}")
        self.assertEqual(status, 200, meta)
        self.assertNotIn("reactions", meta)
        self.assertNotIn("rx", meta)
        status, _, page = self.server.fetch_text(f"/v/{vid}")
        self.assertEqual(status, 200)
        for leftover in ('id="react"', 'id="marks"', "/api/react/", "EMOJIS"):
            self.assertNotIn(leftover, page, f"ERROR: la página del video todavía tiene {leftover}. POR QUÉ: las "
                                             "reacciones se sacaron de Felia. CÓMO: borralo de felia/web/review.html.")

    def test_zz_a_backup_brings_back_a_deleted_comment(self):
        """README: «Copia de seguridad diaria» and restoring. Runs last: it stops and starts the test Felia."""
        vid = self.new_video("Para el respaldo")
        status, _ = self.server.request("POST", f"/api/comment/{vid}", {"name": "Guido", "text": "esto no se pierde", "t": 1})
        self.assertEqual(status, 200)
        [saved_comment] = self.comments_of(vid)
        backups = os.path.join(self.workspace, "respaldos")
        backup_folder, manifest = backup.create(self.server.data_folder, backups, reason="test")
        meta_key = f"m/{vid}.json"
        self.assertIn(meta_key, [item["clave"] for item in manifest["objetos"]])

        status, _ = self.server.request("DELETE", f"/api/comment/{vid}?cid={saved_comment['id']}")
        self.assertEqual(status, 200)
        self.assertEqual(self.comments_of(vid), [])

        self.server.stop()   # restoring needs Felia off: another wrangler in the same folder breaks its build
        restored = backup.restore(backup_folder, [meta_key], felia_dir=self.server.folder, data_dir=self.server.data_folder)
        self.assertEqual(restored, [meta_key])
        self.server.start()
        self.assertEqual([comment["text"] for comment in self.comments_of(vid)], ["esto no se pierde"])

    def test_zz_b_reactions_saved_before_are_not_returned(self):
        """The reactions already saved in a video (before they were removed) stay in its meta file, but Felia neither
        returns them when reading the video nor after changing it. Runs last: it stops and starts the test Felia."""
        vid = self.new_video("Con reacciones viejas")
        listed_vid = self.new_video_with_file("En la biblioteca desde antes")
        self.library_row(listed_vid)   # leaves its row in the library summary (i/resumen.json)
        backups = os.path.join(self.workspace, "respaldos-reacciones")
        backup_folder, _ = backup.create(self.server.data_folder, backups, reason="test")
        summary_file = os.path.join(backup_folder, "i", "resumen.json")
        with open(summary_file, encoding="utf-8") as file:
            summary = json.load(file)
        summary[listed_vid]["fila"]["reactions"] = 3   # a row saved while the library still counted reactions
        with open(summary_file, "w", encoding="utf-8") as file:
            json.dump(summary, file)
        meta_key = f"m/{vid}.json"
        meta_file = os.path.join(backup_folder, *meta_key.split("/"))
        with open(meta_file, encoding="utf-8") as file:
            old_meta = json.load(file)
        old_meta.update(reactions={"👏": 2}, rx=[{"e": "👏", "t": 1}, {"e": "👏", "t": 2}])
        with open(meta_file, "w", encoding="utf-8") as file:
            json.dump(old_meta, file)
        self.server.stop()   # restoring needs Felia off: another wrangler in the same folder breaks its build
        backup.restore(backup_folder, [meta_key, "i/resumen.json"], felia_dir=self.server.folder, data_dir=self.server.data_folder)
        self.server.start()

        self.assertNotIn("reactions", self.library_row(listed_vid), "ERROR: la biblioteca devuelve el conteo de "
                         "reacciones de una fila guardada antes. POR QUÉ: las reacciones se sacaron. CÓMO: descartalo al "
                         "leer i/resumen.json en librarySummary (felia/web/public/_worker.js).")
        status, meta = self.server.request("GET", f"/api/meta/{vid}")
        self.assertEqual(status, 200, meta)
        status, after_comment = self.server.request("POST", f"/api/comment/{vid}", {"name": "Guido", "text": "hola", "t": 1})
        self.assertEqual(status, 200, after_comment)
        for answer in (meta, after_comment):
            self.assertNotIn("reactions", answer, "ERROR: Felia devuelve las reacciones viejas de un video. POR QUÉ: "
                                                  "las reacciones se sacaron. CÓMO: descartalas al leer la meta en "
                                                  "felia/web/public/_worker.js.")
            self.assertNotIn("rx", answer)


def list_the_video_route_as_migrated(web_dir):
    """Edits a copy's app-routes.json as the subagent that migrates /v/<id> will: the server must then give the app
    the video's <head> (title and link preview) that review.html gets from the {{...}} markers today."""
    routes_file = os.path.join(web_dir, "public", "app-routes.json")
    with open(routes_file, encoding="utf-8") as file:
        routes = json.load(file)
    routes["routes"].append({"path": "/v/$id", "title": "Video"})
    with open(routes_file, "w", encoding="utf-8") as file:
        json.dump(routes, file, ensure_ascii=False)


@unittest.skipIf(wrangler_missing_reason(), wrangler_missing_reason() or "")
class FeliaVideoRouteInTheAppTests(unittest.TestCase):
    """A Felia whose /v/<id> is already in the Solid app (only in this test's copy)."""

    @classmethod
    def setUpClass(cls):
        cls.workspace = tempfile.mkdtemp(prefix="felia-integration-app-")
        cls.server = FeliaServer(cls.workspace)
        cls.server.prepare(change_sources=list_the_video_route_as_migrated)
        cls.server.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.stop()
        shutil.rmtree(cls.workspace, ignore_errors=True)

    def test_the_video_page_in_the_app_keeps_its_title_and_link_preview(self):
        status, body = self.server.request("POST", "/api/upload/start", {"title": 'Reel "uno" <final>', "type": "video/mp4"})
        self.assertEqual(status, 200, body)
        vid = body["vid"]
        origin = f"http://127.0.0.1:{self.server.port}"

        status, content_type, page = self.server.fetch_text(f"/v/{vid}")

        self.assertEqual((status, content_type.split(";")[0]), (200, "text/html"), page[:300])
        self.assertIn('src="/felia-app/felia-app.js"', page, "ERROR: /v/<id> en app-routes.json no sirve la app. "
                      "CÓMO: revisá la rama /v/ de felia/web/public/_worker.js.")
        head = page.split("</head>", 1)[0]
        for expected in ("<title>Reel uno final · Felia</title>", '<meta property="og:title" content="Reel uno final">',
                         '<meta property="og:description" content="Video para revisar">',
                         f'<meta property="og:image" content="{origin}/thumb/{vid}">',
                         '<meta name="twitter:card" content="summary_large_image">'):
            self.assertIn(expected, head, f"ERROR: la app en /v/<id> no trae {expected} en el <head>. POR QUÉ: la "
                          "vista previa del link (WhatsApp, Slack) no corre JavaScript: el servidor la arma. CÓMO: "
                          "revisá videoHead en felia/web/public/_worker.js.")
        self.assertTrue(page.startswith('<!doctype html><html lang="es"><head><script>window.FELIA_LOCAL=1;'))
        self.assertNotIn("{{", page)

        for missing_video in ("/v/abcdef0123", "/v/no-es-un-id"):   # one that does not exist, one that is not an id
            with self.subTest(missing_video=missing_video):
                status, _, missing = self.server.fetch_text(missing_video)
                self.assertEqual(status, 404, f"ERROR: {missing_video} sirve la app. POR QUÉ: un video que no existe "
                                 f"responde 404, como antes. CÓMO: la app va solo para un video con meta. {missing[:120]}")


if __name__ == "__main__":
    unittest.main()
