"""Integration tests for the promises in the README, against a real Reloop (wrangler + local R2), never the user's one.

Each run copies the sources (`reloop/web`) and `wrangler.toml` to a temporary folder, compiles them with Vite into that
folder's `dist/` and serves it on a free port (never 8795 or 8796), with its own empty storage. They need the kit's Node
and `reloop/node_modules` (`bun install` in `reloop/`, with the kit's Bun); without them they are skipped and say why.

Run with the kit's Python, from tools/: ../python/Scripts/python.exe -m pytest
"""
import concurrent.futures
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.error
import urllib.request

TOOLS_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, TOOLS_DIR)

import reloop_build  # noqa: E402
import reloop_sandbox  # noqa: E402
import ff  # noqa: E402
import backup  # noqa: E402
import data_migration  # noqa: E402
import preproduction  # noqa: E402

READY_TIMEOUT_SECONDS = 120
SIMULTANEOUS_COMMENTS = 20
SCRIPT_ID = "20261128-120000"


def wrangler_missing_reason():
    """Why the integration tests cannot run here, or None when they can."""
    return ff.wrangler_missing_reason() or reloop_build.vite_missing_reason()


class ReloopServer:
    """A throwaway Reloop: its own folder, port and storage. `stop` kills the whole wrangler process tree."""

    def __init__(self, workspace):
        self.folder = workspace
        self.data_folder = os.path.join(workspace, reloop_sandbox.SANDBOX_DATA_FOLDER)
        self.log_path = os.path.join(workspace, "server.log")
        self.port = None
        self.process = None

    def prepare(self, change_sources=None):
        """Copies the sources (`reloop/web`) and `wrangler.toml`, and compiles them into the copy's own `dist/`.

        `change_sources(web_dir)`, if given, edits the copy's sources before compiling (never `reloop/web`).
        """
        reloop_sandbox.copy_sources(ff.RELOOP, self.folder)
        if change_sources:
            change_sources(os.path.join(self.folder, reloop_sandbox.SOURCES_FOLDER))
        reloop_sandbox.build_copy(self.folder)

    def start(self):
        self.port = reloop_sandbox.pick_free_port()
        self.process = reloop_sandbox.launch_wrangler(self.folder, self.port, self.log_path)
        deadline = time.monotonic() + READY_TIMEOUT_SECONDS
        while time.monotonic() < deadline:
            if self.process.poll() is not None:
                break
            if reloop_sandbox.answers(self.port, timeout=2):
                return
            time.sleep(0.5)
        self.stop()
        raise RuntimeError(f"ReloopServer.start: no respondió en el puerto {self.port} en {READY_TIMEOUT_SECONDS} s. "
                           f"Últimas líneas del log:\n{self.log_text()[-1500:]}")

    def stop(self):
        if self.process and self.process.poll() is None:
            reloop_sandbox.kill_tree(self.process.pid)
            try:
                self.process.wait(timeout=30)
            except Exception as wait_error:   # the tree is already killed; a slow exit must not hide the test result
                print(f"ReloopServer.stop: wrangler (pid {self.process.pid}) tardó en salir: {wait_error}", file=sys.stderr)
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
class ReloopPromisesTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.workspace = tempfile.mkdtemp(prefix="reloop-integration-")
        cls.server = ReloopServer(cls.workspace)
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

    def test_compiled_pages_load_comun_first(self):
        """The Vite build: each old page loads the compiled `/comun.js` as a classic script before any other."""
        status, content_type, common_script = self.server.fetch_text("/comun.js")
        self.assertEqual(status, 200)
        self.assertIn("javascript", content_type)
        self.assertNotRegex(common_script, r"(?m)^\s*(import|export)\b")   # a classic script, it runs before the inline ones
        for route in ("/", "/preproduction", "/scale"):
            with self.subTest(route=route):
                status, _, page = self.server.fetch_text(route)
                self.assertEqual(status, 200)
                self.assertIn("window.RELOOP_LOCAL=1", page)
                head = page.split("</head>", 1)[0]
                self.assertEqual(head.split('src="', 1)[1].split('"', 1)[0], "/comun.js")

    def test_the_video_page_is_the_react_app_with_its_head(self):
        """/v/<id> is the React app (reloop-app.html) with the video's title and link preview, which the server builds
        (link previews do not run JavaScript); a video that does not exist still answers 404."""
        status, body = self.server.request("POST", "/api/upload/start", {"title": 'Reel "uno" <final>', "type": "video/mp4"})
        self.assertEqual(status, 200, body)
        vid = body["vid"]
        origin = f"http://127.0.0.1:{self.server.port}"

        status, content_type, page = self.server.fetch_text(f"/v/{vid}")

        self.assertEqual((status, content_type.split(";")[0]), (200, "text/html"), page[:300])
        self.assertIn('src="/reloop-app/reloop-app.js"', page, "ERROR: /v/<id> no sirve la app. "
                      "CÓMO: revisá la rama /v/ de reloop/web/src/server y app-routes.json.")
        head = page.split("</head>", 1)[0]
        for expected in ("<title>Reel uno final · Reloop</title>", '<meta property="og:title" content="Reel uno final">',
                         '<meta property="og:description" content="Video para revisar">',
                         f'<meta property="og:image" content="{origin}/thumb/{vid}">',
                         '<meta name="twitter:card" content="summary_large_image">'):
            self.assertIn(expected, head, f"ERROR: la app en /v/<id> no trae {expected} en el <head>. POR QUÉ: la "
                          "vista previa del link (WhatsApp, Slack) no corre JavaScript: el servidor la arma. CÓMO: "
                          "revisá videoHead en reloop/web/src/server.")
        self.assertTrue(page.startswith('<!doctype html><html lang="es"><head><script>window.RELOOP_LOCAL=1;'))
        self.assertNotIn("{{", page)

        for missing_video in ("/v/abcdef0123", "/v/no-es-un-id"):   # one that does not exist, one that is not an id
            with self.subTest(missing_video=missing_video):
                status, _, missing = self.server.fetch_text(missing_video)
                self.assertEqual(status, 404, f"ERROR: {missing_video} sirve la app. POR QUÉ: un video que no existe "
                                 f"responde 404, como antes. CÓMO: la app va solo para un video con meta. {missing[:120]}")

    def test_the_old_video_page_and_its_scripts_are_gone(self):
        """review.html, its fullscreen script and its ☰ menu were replaced by the app's video page (29/11/2026): they are
        not served anymore, and the app's bundle carries the two fullscreens."""
        for gone in ("/review.html", "/review-fullscreen.js", "/menu.js"):
            with self.subTest(path=gone):
                status, _, _ = self.server.fetch_text(gone)
                self.assertEqual(status, 404, f"ERROR: {gone} se sigue sirviendo. POR QUÉ: la página del video es la "
                                              "app de React. CÓMO: borralo de reloop/web y de vite.config.ts.")
        status, _, bundle = self.server.fetch_text("/reloop-app/reloop-app.js")
        self.assertEqual(status, 200)
        for label in ("Llenar la ventana", "Pantalla completa"):
            self.assertIn(label, bundle, f"ERROR: la app no trae el botón «{label}». POR QUÉ: el reproductor ofrece las "
                                         "dos pantallas completas. CÓMO: revisá web/src/app/routes/video/player/.")

    def test_the_video_page_calls_work_against_the_server(self):
        """The calls the video page makes (web/src/app/api/queries/video.ts), with the same paths and bodies: comment,
        reply, resolve, edit, delete and the owner's settings, each answering the whole meta the page shows."""
        vid = self.new_video("Llamadas de la página")
        status, meta = self.server.request("POST", f"/api/comment/{vid}", {"name": "Ana", "text": "Subí la música", "t": 1.5,
                                                                           "out": 3, "draw": [], "pin": {"x": 0.5, "y": 0.25},
                                                                           "verdict": "bad"})
        self.assertEqual(status, 200, meta)
        [saved] = meta["comments"]
        self.assertEqual((saved["text"], saved["t"], saved["out"], saved["pin"], saved["verdict"]),
                         ("Subí la música", 1.5, 3, {"x": 0.5, "y": 0.25}, "bad"))
        cid = saved["id"]
        status, meta = self.server.request("POST", f"/api/reply/{vid}", {"cid": cid, "name": "Guido", "text": "Listo"})
        self.assertEqual((status, meta["comments"][0]["replies"][0]["text"]), (200, "Listo"), meta)
        status, meta = self.server.request("POST", f"/api/resolve/{vid}", {"cid": cid, "resolved": True, "name": "Guido"})
        self.assertEqual((status, meta["comments"][0]["resolved"]), (200, True), meta)
        status, meta = self.server.request("PATCH", f"/api/comment/{vid}", {"cid": cid, "name": "Ana", "text": "Más corto",
                                                                            "t": 1.5, "out": None, "draw": [], "pin": None,
                                                                            "verdict": None})
        self.assertEqual((status, meta["comments"][0]["text"], meta["comments"][0]["out"]), (200, "Más corto", None), meta)
        status, meta = self.server.request("PATCH", f"/api/meta/{vid}", {"settings": {"com": False}})
        self.assertEqual((status, meta["settings"]), (200, {"tx": True, "com": False, "dl": True}), meta)
        status, meta = self.server.request("DELETE", f"/api/comment/{vid}?cid={cid}")
        self.assertEqual((status, meta["comments"]), (200, []), meta)

    def test_a_video_claude_has_keeps_its_status_with_the_message_the_page_shows(self):
        """While Claude atento has the video («Hacer de nuevo con Claude atento» on the video page), its status does
        not change: PATCH /api/meta answers 409 with the message the page shows next to «No se pudo guardar el estado.»"""
        vid = self.new_video("Lo tiene Claude")
        status, attentive = self.server.request("PUT", "/api/watch", {"enabled": True})
        self.assertEqual(status, 200, attentive)
        try:
            status, attentive = self.server.request("POST", "/api/watch/request", {"vid": vid})
            self.assertEqual((status, attentive["videos"][vid]["state"]), (200, "requested"), attentive)

            status, answer = self.server.request("PATCH", f"/api/meta/{vid}", {"status": "approved"})

            self.assertEqual(status, 409, answer)
            self.assertIn("Claude está corrigiendo este video", answer["error"],
                          "ERROR: el 409 no dice por qué. POR QUÉ: la página del video muestra este mensaje. CÓMO: "
                          "revisá statusLockedReply en reloop/web/src/server.")
            status, meta = self.server.request("GET", f"/api/meta/{vid}")
            self.assertEqual(meta["status"], "redo")
        finally:
            self.server.request("PUT", "/api/watch", {"enabled": False})   # drops the «requested» ones

    def test_the_migrated_routes_get_the_react_app_and_the_rest_keep_their_old_page(self):
        """While the pages move to React: the routes of web/public/app-routes.json get the app (reloop-app.html) with
        the <head> the server builds and its local script; any other route keeps its old page."""
        for route in ("/prueba-app", "/prueba-app/error"):
            with self.subTest(route=route):
                status, content_type, page = self.server.fetch_text(route)
                self.assertEqual((status, content_type.split(";")[0]), (200, "text/html"), page[:300])
                self.assertIn("<title>Prueba de la app | Reloop</title>", page, "ERROR: la ruta migrada no trae el "
                              "<title> de app-routes.json. POR QUÉ: el servidor arma el <head> de la app. CÓMO: revisá "
                              "serveApp en reloop/web/src/server.")
                self.assertNotIn("<!--reloop:head-->", page)
                self.assertTrue(page.startswith('<!doctype html><html lang="es"><head><script>window.RELOOP_LOCAL=1;'),
                                "ERROR: la app no trae el script local del servidor apenas abre el <head>. POR QUÉ: "
                                "comun.js y la app lo leen antes que nada. CÓMO: inyectá localJs() en serveApp.")
                self.assertIn('src="/reloop-app/reloop-app.js"', page)
        status, content_type, script = self.server.fetch_text("/reloop-app/reloop-app.js")
        self.assertEqual(status, 200)
        self.assertIn("javascript", content_type)
        self.assertIn("La app de Reloop anda", script)

        status, _, page = self.server.fetch_text("/prueba-app/no-esta-en-la-lista")
        self.assertEqual(status, 404)
        self.assertIn("Esta página no existe", page)

    def test_contenido_a_escala_is_the_react_app_and_its_queue_reaches_reloop(self):
        """Contenido a escala (`/scale`, with its `?p=` and `?elegir=1`) is served by the React app and the old page is
        gone; the calls the page makes reach the real server: create a project, give it a sheet with a builder, ask
        «Renderizar con Claude» and read its state back as the page does (and as Claude moves it), and the errors the
        page shows (an unknown piece, a missing board)."""
        for route in ("/scale", "/scale?p=mi-proyecto&elegir=1"):
            with self.subTest(route=route):
                status, content_type, page = self.server.fetch_text(route)
                self.assertEqual((status, content_type.split(";")[0]), (200, "text/html"), page[:300])
                self.assertIn('src="/reloop-app/reloop-app.js"', page, "ERROR: /scale no sirve la app de React. POR QUÉ: "
                              "Contenido a escala se migró a la app. CÓMO: sumá /scale a reloop/web/public/app-routes.json.")
                self.assertIn("<title>Contenido a escala | Reloop</title>", page)
                self.assertNotIn("/claude-atento.js", page)   # the app's layout puts the floating button
        _, _, old_page = self.server.fetch_text("/scale.html")
        self.assertNotIn('<script src="/proyecto.js">', old_page, "ERROR: la página vieja de Contenido a escala se sigue "
                         "sirviendo. POR QUÉ: se migró a la app. CÓMO: borrá reloop/web/scale.html.")
        _, _, bundle = self.server.fetch_text("/reloop-app/reloop-app.js")
        for text in ("Armá una variante", "Renderizar con Claude", "Todavía no armaste ningún proyecto"):
            self.assertIn(text, bundle, f"ERROR: la app compilada no trae «{text}». CÓMO: revisá web/src/app/routes/scale.")

        # the page creates a project («+ Nuevo proyecto»), which waits for Claude, and lists it
        status, created = self.server.request("POST", "/api/scale", {"nombre": "Escala de prueba", "grupo": "clientes", "desde": "escala"})
        self.assertEqual(status, 200, created)
        board_id = created["id"]
        status, projects = self.server.request("GET", "/api/scale")
        self.assertEqual(status, 200, projects)
        row = next(project for project in projects if project["id"] == board_id)
        self.assertEqual((row["grupo"], row["pedido"], row["fuentes"]), ("clientes", "esperando", 0))
        status, changed = self.server.request("PATCH", f"/api/scale/{board_id}", {"oculto": True, "nombre": "Escala renombrada"})
        self.assertEqual(status, 200, changed)
        self.assertEqual((changed["tablero"]["nombre"], changed["tablero"]["oculto"]), ("Escala renombrada", True))

        # Claude uploads the sheet: the page's builder sends a variant and reads the queue
        vid = self.new_video_with_file("Crudo cortado de prueba")   # «listo» checks the video file is in Reloop
        sheet = {"fuentes": [{"id": "f1", "nombre": "Prueba", "perfume": "Prueba", "archivo": "prueba", "dur": 10, "base": "A",
                              "versiones": {"A": {"vid": vid, "dur": 10}},
                              "partes": [{"id": "H1", "tipo": "hook", "t": [0, 3], "d": 3, "texto": "Hola", "play": {"A": [0, 3]}},
                                         {"id": "CTA1", "tipo": "cta", "t": [3, 6], "d": 3, "texto": "Comentá", "play": {"A": [3, 6]}}]}],
                 "videos": [], "armador": True}
        status, body = self.server.request("PUT", f"/api/scale/{board_id}", sheet)
        self.assertEqual(status, 200, body)
        status, body = self.server.request("POST", f"/api/scale/{board_id}/render", {"fuente": "f1", "piezas": ["H1", "CTA1"], "estilo": ""})
        self.assertEqual(status, 200, body)
        job = body["trabajo"]
        self.assertEqual((job["piezas"], job["estado"], job["estilo"]), (["H1", "CTA1"], "pendiente", ""))
        status, queue = self.server.request("GET", f"/api/scale/{board_id}/render")
        self.assertEqual(status, 200, queue)
        self.assertEqual([t["id"] for t in queue["trabajos"]], [job["id"]], "ERROR: el pedido no aparece en la cola que lee "
                         "la página. POR QUÉ: la fila «Renderizando» sale de GET /api/scale/<id>/render. CÓMO: revisá "
                         "scaleRenderRoute en reloop/web/src/server.")
        status, helper = self.server.request("GET", "/api/scale-helper")
        self.assertEqual((status, helper), (200, {"alive": False}))   # without the helper the page shows «Espera a Claude»

        # a variant with a note waits for Claude (the page sends its steps)
        status, body = self.server.request("POST", f"/api/scale/{board_id}/render",
                                           {"fuente": "f1", "piezas": ["H1", "CTA1"], "pasos": [{"id": "H1", "nota": "más rápido"}, {"id": "CTA1"}]})
        self.assertEqual(status, 200, body)
        self.assertEqual((body["trabajo"]["estado"], body["trabajo"]["aMano"]), ("aclaude", ["notas"]))

        # Claude takes it and leaves the video: the row says «Revisar →»; the page can retry and discard
        status, _ = self.server.request("POST", f"/api/scale/{board_id}/render/{job['id']}/claim", {"motor": "Claude"})
        self.assertEqual(status, 200)
        status, body = self.server.request("POST", f"/api/scale/{board_id}/render/{job['id']}/done", {"vid": vid})
        self.assertEqual((status, body["trabajo"]["estado"], body["trabajo"]["vid"]), (200, "revisar", vid))
        status, body = self.server.request("POST", f"/api/scale/{board_id}/render/{job['id']}/delete")
        self.assertEqual((status, body), (200, {"trabajo": None}))

        # the errors the page shows as they come
        status, body = self.server.request("POST", f"/api/scale/{board_id}/render", {"fuente": "f1", "piezas": ["H9"]})
        self.assertEqual(status, 400)
        self.assertEqual(body["error"], "La pieza H9 no existe en este tablero")
        status, body = self.server.request("GET", "/api/scale/no-existe-este")
        self.assertEqual(status, 404, body)
        status, body = self.server.request("DELETE", f"/api/scale/{board_id}")
        self.assertEqual((status, body["ok"]), (200, True))

    def upload_hidden_image(self):
        """A slide or capture the way the Studio uploads it: hidden (`hidden=1`), so the library does not list it."""
        capture = os.urandom(5).hex()
        status, opened = self.server.request("POST", f"/api/upload/open?vid={capture}&type=image%2Fjpeg&hidden=1", {})
        self.assertEqual(status, 200, opened)
        request = urllib.request.Request(f"http://127.0.0.1:{self.server.port}/api/upload/part?vid={capture}"
                                         f"&uploadId={opened['uploadId']}&n=1", data=b"\xff\xd8 no es una foto",
                                         method="PUT", headers={"content-type": "image/jpeg"})
        with urllib.request.urlopen(request, timeout=30) as response:
            part = json.loads(response.read())
        status, body = self.server.request("POST", "/api/upload/finish", {"vid": capture, "uploadId": opened["uploadId"],
                                                                          "parts": [part], "kind": "v"})
        self.assertEqual(status, 200, body)
        return capture

    def test_the_studio_is_the_react_app_and_its_calls_reach_reloop(self):
        """The Studio (`/studio`; a piece keeps the old `#/pieza/<id>` address) is served by the React app and its old
        page and scripts are gone. The calls the page makes (web/src/app/api/queries/studio.ts), with the same paths
        and bodies, reach the real server: list the pieces, comment a slide with a mark, change the status (with
        «hacer_de_nuevo»), delete the comment and go back to an older version; a wrong status and a missing piece
        answer the message the page shows."""
        status, content_type, page = self.server.fetch_text("/studio")
        self.assertEqual((status, content_type.split(";")[0]), (200, "text/html"), page[:300])
        self.assertIn('src="/reloop-app/reloop-app.js"', page, "ERROR: /studio no sirve la app de React. POR QUÉ: el Estudio "
                      "se migró a la app. CÓMO: sumá /studio a reloop/web/public/app-routes.json.")
        self.assertIn("<title>Estudio | Reloop</title>", page)
        self.assertNotIn("/claude-atento.js", page)
        for removed in ("/studio.html", "/est-kit.js", "/est-marcas.js", "/est.css"):
            with self.subTest(removed=removed):
                status, removed_type, _ = self.server.fetch_text(removed)
                self.assertFalse(status == 200 and re.search(r"html|javascript|css", removed_type),
                                 f"ERROR: {removed} se sigue sirviendo ({removed_type}). POR QUÉ: el Estudio viejo se "
                                 "borró al migrarlo a la app. CÓMO: borralo de reloop/web.")
        _, _, bundle = self.server.fetch_text("/reloop-app/reloop-app.js")
        for text in ("¿Qué carrusel hacemos?", "Guardar comentario", "Volver a Revisar"):
            self.assertIn(text, bundle, f"ERROR: la app compilada no trae «{text}». CÓMO: revisá web/src/app/routes/studio.")

        slides = [self.upload_hidden_image(), self.upload_hidden_image()]
        _, library = self.server.request("GET", "/api/videos")
        self.assertFalse({row["vid"] for row in library} & set(slides), "ERROR: las placas del Estudio aparecen en la "
                         "biblioteca. POR QUÉ: se suben ocultas. CÓMO: revisá hidden=1 en /api/upload/open.")
        status, created = self.server.request("POST", "/api/studio/pieces", {"pieza": {
            "tipo": "carrusel", "titulo": "Carrusel de la prueba", "fecha": "2026-11-29",
            "placas": [{"archivo": slide, "mime": "image/jpeg"} for slide in slides]}})
        self.assertEqual(status, 200, created)
        eid = created["pieza"]["id"]
        status, listing = self.server.request("GET", "/api/studio/pieces")
        self.assertEqual(status, 200, listing)
        row = next(piece for piece in listing["piezas"] if piece["id"] == eid)
        self.assertEqual((row["tipo"], row["estado"], row["version"], row["n"], row["portada"]),
                         ("carrusel", "revisar", 1, 2, slides[0]))

        mark = {"tool": "text", "color": "#EF4444", "x1": 0.25, "y1": 0.5, "x2": 0.25, "y2": 0.5, "text": "más grande"}
        status, body = self.server.request("POST", f"/api/studio/piece/{eid}/comment",
                                           {"placa": 2, "text": "El título, más grande", "draw": [mark], "name": "Guido"})
        self.assertEqual(status, 200, body)
        [comment] = body["pieza"]["comentarios"]
        self.assertEqual((comment["placa"], comment["version"], comment["text"], comment["name"], comment["resuelto"]),
                         (2, 1, "El título, más grande", "Guido", False))
        self.assertEqual(comment["draw"], [mark], "ERROR: la marca del comentario no vuelve igual. POR QUÉ: la página "
                         "la vuelve a dibujar sobre la placa. CÓMO: revisá studioStrokes en reloop/web/src/server.")
        status, body = self.server.request("POST", f"/api/studio/piece/{eid}/comment",
                                           {"placa": 1, "text": "", "draw": [], "name": "Guido"})
        self.assertEqual((status, body.get("error")), (400, "Escribí algo o marcá la placa"), body)

        for change in ("hacer_de_nuevo", "aprobado", "revisar", "rechazado"):
            with self.subTest(estado=change):
                status, body = self.server.request("PATCH", f"/api/studio/piece/{eid}", {"estado": change})
                self.assertEqual((status, body["pieza"]["estado"]), (200, change), body)
                _, listing = self.server.request("GET", "/api/studio/pieces")
                self.assertEqual(next(piece for piece in listing["piezas"] if piece["id"] == eid)["estado"], change)
        status, body = self.server.request("PATCH", f"/api/studio/piece/{eid}", {"estado": "listo"})
        self.assertEqual(status, 400, body)
        self.assertIn("hacer_de_nuevo", body["error"])

        status, body = self.server.request("DELETE", f"/api/studio/piece/{eid}/comment?cid={comment['id']}")
        self.assertEqual((status, body["pieza"]["comentarios"]), (200, []), body)

        status, body = self.server.request("POST", f"/api/studio/piece/{eid}/version",   # what studio.py sends after redoing
                                           {"placas": [{"archivo": slides[1], "mime": "image/jpeg"}], "cambio": "Una sola placa"})
        self.assertEqual((status, body["pieza"]["version"], body["pieza"]["estado"]), (200, 2, "revisar"), body)
        status, body = self.server.request("POST", f"/api/studio/piece/{eid}/revert", {"version": 1})
        self.assertEqual(status, 200, body)
        self.assertEqual((body["pieza"]["version"], [slide["archivo"] for slide in body["pieza"]["placas"]]), (3, slides))
        self.assertEqual(sorted({version["version"] for version in body["pieza"]["versiones"]}), [1, 2, 3])

        status, body = self.server.request("GET", "/api/studio/piece/e0000000000")
        self.assertEqual((status, body.get("error")), (404, "Esa pieza no existe"), body)

    def test_the_library_is_the_react_app_and_its_actions_reach_reloop(self):
        """The library (`/`, with its `?carpeta=` and `?estado=`) is served by the React app, the old page and its
        scripts are gone, the classic scripts it still loads on demand are there, and the calls it makes reach the real
        server: create a folder, move to it, send to the trash and back, and the 409 while Claude has the video."""
        for route in ("/", "/?carpeta=abc12345&estado=revisar"):
            with self.subTest(route=route):
                status, content_type, page = self.server.fetch_text(route)
                self.assertEqual((status, content_type.split(";")[0]), (200, "text/html"), page[:300])
                self.assertIn('src="/reloop-app/reloop-app.js"', page, "ERROR: / no sirve la app de React. POR QUÉ: la "
                              "biblioteca se migró a la app. CÓMO: sumá / a reloop/web/public/app-routes.json.")
                self.assertIn("<title>Videos | Reloop</title>", page)
                self.assertTrue(page.startswith('<!doctype html><html lang="es"><head><script>window.RELOOP_LOCAL=1;'))
                self.assertNotIn("/claude-atento.js", page)   # the app's layout puts the floating button
        for removed in ("/app.js", "/rec.js", "/index.html"):
            with self.subTest(removed=removed):
                status, content_type, _ = self.server.fetch_text(removed)
                self.assertFalse(status == 200 and "javascript" in content_type, f"ERROR: {removed} se sigue sirviendo. "
                                 "POR QUÉ: la biblioteca vieja se borró al migrarla. CÓMO: borrala de reloop/web.")
        status, content_type, script = self.server.fetch_text("/mp4fix.js")   # the recorder loads it when it finishes
        self.assertEqual(status, 200, "ERROR: /mp4fix.js no se sirve. POR QUÉ: la biblioteca lo carga al terminar de "
                         "grabar. CÓMO: dejalo en reloop/web/public/.")
        self.assertIn("javascript", content_type)
        status, content_type, _ = self.server.fetch_text("/proyecto.js")
        self.assertFalse(status == 200 and "javascript" in content_type, "ERROR: /proyecto.js se sigue sirviendo. "
                         "POR QUÉ: los diálogos de proyecto pasaron a la app (components/project-dialogs.tsx). CÓMO: "
                         "borralo de reloop/web/public/.")
        _, _, bundle = self.server.fetch_text("/reloop-app/reloop-app.js")
        for text in ("Tus videos", "Papelera", "¿Qué grabamos?", "Llevar esta carpeta a Contenido a escala",
                     "¿Pesa mucho? Pegá dónde está en tu compu", "¿Cómo lo trabaja Claude?"):
            self.assertIn(text, bundle, f"ERROR: la app compilada no trae «{text}». CÓMO: revisá web/src/app/routes/library.")

        vid = self.new_video_with_file("Reel para la biblioteca")
        status, folder = self.server.request("POST", "/api/folders", {"name": "Clientes de prueba", "parent": None})
        self.assertEqual(status, 200, folder)
        status, body = self.server.request("POST", "/api/videos/bulk", {"vids": [vid], "action": "move", "value": folder["id"]})
        self.assertEqual(status, 200, body)
        self.assertEqual(self.library_row(vid).get("folder"), folder["id"])

        status, body = self.server.request("POST", "/api/videos/bulk", {"vids": [vid], "action": "delete", "value": None})
        self.assertEqual((status, body.get("trashed")), (200, True), body)
        _, rows = self.server.request("GET", "/api/videos")
        self.assertNotIn(vid, [row["vid"] for row in rows])
        _, trash = self.server.request("GET", "/api/trash")
        self.assertIn(vid, [row["vid"] for row in trash["videos"]])
        status, body = self.server.request("POST", "/api/videos/bulk", {"vids": [vid], "action": "restore", "value": None})
        self.assertEqual(status, 200, body)
        self.assertEqual(self.library_row(vid).get("folder"), folder["id"])

        status, body = self.server.request("PUT", "/api/watch", {"enabled": True})
        self.assertEqual(status, 200, body)
        try:
            status, body = self.server.request("POST", "/api/watch/request", {"vid": vid})
            self.assertEqual(status, 200, body)
            status, body = self.server.request("POST", "/api/videos/bulk", {"vids": [vid], "action": "status", "value": "approved"})
            self.assertEqual(status, 409, body)
            self.assertIn("Claude está corrigiendo", body.get("error", ""), "ERROR: el 409 no trae el motivo para la "
                          "persona. POR QUÉ: la biblioteca lo muestra tal cual. CÓMO: revisá statusLockedReply en reloop/web/src/server.")
            self.assertEqual(body.get("busy"), [vid])
        finally:
            self.server.request("PUT", "/api/watch", {"enabled": False})

    def test_the_removed_links_and_youtube_features_are_gone(self):
        """Links and YouTube were removed from Reloop: their API routes answer 404 and no page offers them."""
        for method, path in (("GET", "/api/yt"), ("POST", "/api/yt"), ("GET", "/api/links"), ("POST", "/api/links"), ("GET", "/api/enlaces-config")):
            with self.subTest(method=method, path=path):
                status, body = self.server.request(method, path, {} if method == "POST" else None)
                self.assertEqual(status, 404, body)
        for route in ("/enlaces", "/youtube"):
            with self.subTest(route=route):
                status, _, _ = self.server.fetch_text(route)
                self.assertEqual(status, 404)
        vid = self.new_video("Sin enlaces")
        for route in ("/", "/lite", "/preproduction", "/scale", "/studio", f"/v/{vid}", "/reloop-app/reloop-app.js"):
            with self.subTest(page=route):   # the app's bundle builds the library's account menu and the video page's ☰
                _, _, page = self.server.fetch_text(route)
                self.assertNotIn("/enlaces", page)
                self.assertNotIn("/youtube", page)

    def test_the_old_spanish_routes_are_gone(self):
        """Schema 2 (29/11/2026): the API speaks English only; an old route answers 404, it never keeps working beside the new one."""
        for path in ("/api/atento", "/api/atento/escuchar", "/api/escala", "/api/ayudante-escala", "/api/estilos", "/api/estados",
                     "/api/papelera", "/api/pre", f"/api/pre/guiones/{SCRIPT_ID}", "/api/est/piezas"):
            with self.subTest(path=path):
                status, body = self.server.request("GET", path)
                self.assertEqual(status, 404, f"ERROR: {path} sigue respondiendo ({body}). POR QUÉ: sin compatibilidad "
                                              "hacia atrás, la ruta vieja no convive con la nueva. CÓMO: borrala de "
                                              "reloop/web/src/server y usá la de inglés.")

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
        self.assertEqual((status, body.get("trashed"), body.get("days")), (200, True, 30), body)
        _, trash = self.server.request("GET", "/api/trash")
        self.assertIn(vid, json.dumps(trash))
        status, body = self.server.request("POST", "/api/videos/bulk", {"action": "restore", "vids": [vid]})
        self.assertEqual((status, body.get("n")), (200, 1), body)
        _, trash = self.server.request("GET", "/api/trash")
        self.assertNotIn(vid, json.dumps(trash))

    def test_guiones_is_the_react_app_and_its_changes_reach_reloop(self):
        """Guiones (`/preproduction`, with the open script in `#/g/<id>`) is served by the React app, the old page is
        gone, and what the page sends reaches the real server: a script Claude saved shows in the list, its status
        changes and comes back, an edit with the version it had is saved, and the trash takes it and gives it back."""
        status, content_type, page = self.server.fetch_text("/preproduction")
        self.assertEqual((status, content_type.split(";")[0]), (200, "text/html"), page[:300])
        self.assertIn('src="/reloop-app/reloop-app.js"', page, "ERROR: /preproduction no sirve la app de React. POR QUÉ: "
                      "Guiones se migró a la app. CÓMO: sumá /preproduction a reloop/web/public/app-routes.json.")
        self.assertIn("<title>Guiones | Reloop</title>", page)
        status, _, _ = self.server.fetch_text("/preproduction.html")
        self.assertNotEqual(status, 200, "ERROR: /preproduction.html se sigue sirviendo. POR QUÉ: la página vieja se "
                            "borró al migrarla a la app. CÓMO: borrá reloop/web/preproduction.html.")
        _, _, bundle = self.server.fetch_text("/reloop-app/reloop-app.js")
        for text in ("Tu próximo guion", "Leer mientras grabo", "Armame un guion de"):
            self.assertIn(text, bundle, f"ERROR: la app compilada no trae «{text}». CÓMO: revisá web/src/app/routes/preproduction.")

        script = {"titulo": "Guion de la app", "ganchos": [{"dice": "Arranco fuerte"}], "partes": [{"texto": "Una línea"}],
                  "cierre": "¿Y vos?", "segundos": 30}
        status, created = self.server.request("PUT", f"/api/preproduction/scripts/{SCRIPT_ID}", script)
        self.assertEqual(status, 200, created)
        status, listed = self.server.request("GET", "/api/preproduction")
        self.assertEqual(status, 200, listed)
        row = next(row for row in listed["guiones"] if row["id"] == SCRIPT_ID)
        self.assertEqual((row["estado"], row["segundos"], row["ganchos"]), ("por grabar", 30, 1), row)

        status, recorded = self.server.request("POST", f"/api/preproduction/scripts/{SCRIPT_ID}", {"estado": "grabado", "editado_base": created["editado"]})
        self.assertEqual((status, recorded.get("estado")), (200, "grabado"), recorded)
        _, listed = self.server.request("GET", "/api/preproduction")
        self.assertEqual(next(row for row in listed["guiones"] if row["id"] == SCRIPT_ID)["estado"], "grabado",
                         "ERROR: «Ya lo grabé» no llega a la lista. POR QUÉ: la lista de Guiones lee /api/preproduction. "
                         "CÓMO: revisá preApplyEdit y preSummary en reloop/web/src/server.")
        status, edited = self.server.request("POST", f"/api/preproduction/scripts/{SCRIPT_ID}", {
            "gancho": "Arranco <em>más</em> fuerte", "partes": ["Una línea cambiada"], "cierre": "¿Y vos?",
            "variantes": [{"dice": "Otro gancho"}], "estado": "por grabar", "editado_base": recorded["editado"]})
        self.assertEqual(status, 200, edited)
        self.assertEqual((edited["ganchos"][0]["dice"], edited["partes"][0]["texto"], edited["variantes"][0]["dice"], edited["estado"]),
                         ("Arranco <em>más</em> fuerte", "Una línea cambiada", "Otro gancho", "por grabar"), edited)

        status, deleted = self.server.request("POST", "/api/preproduction/delete", {"ids": [SCRIPT_ID]})
        self.assertEqual((status, deleted.get("borrados")), (200, 1), deleted)
        self.assertNotIn(SCRIPT_ID, [row["id"] for row in deleted["guiones"]])
        status, restored = self.server.request("POST", "/api/preproduction/restore", {"ids": [SCRIPT_ID]})
        self.assertEqual((status, restored.get("restaurados")), (200, 1), restored)
        self.assertIn(SCRIPT_ID, [row["id"] for row in restored["guiones"]])

    def test_a_script_edited_in_the_meantime_is_not_overwritten(self):
        """README: «Guiones sin pisotones»: if Claude saved in the meantime, the page gets 409 with the current version."""
        script = {"titulo": "Guion de prueba", "ganchos": [{"dice": "Esto cambia todo"}], "partes": [{"texto": "Primera parte"}]}
        status, created = self.server.request("PUT", f"/api/preproduction/scripts/{SCRIPT_ID}", script)
        self.assertEqual(status, 200, created)
        page_base = created["editado"]   # what the page had when it opened the script

        status, claude_edit = self.server.request("POST", f"/api/preproduction/scripts/{SCRIPT_ID}", {"partes": ["Lo corrigió Claude"], "editado_base": page_base})
        self.assertEqual(status, 200, claude_edit)
        time.sleep(0.01)
        status, conflict = self.server.request("POST", f"/api/preproduction/scripts/{SCRIPT_ID}", {"partes": ["Lo pisaría la página"], "editado_base": page_base - 60})
        self.assertEqual(status, 409, conflict)
        self.assertTrue(conflict.get("conflicto"))
        self.assertEqual(conflict["guion"]["partes"][0]["texto"], "Lo corrigió Claude")

    def run_preproduction(self, *arguments):
        """Runs `tools/preproduction.py` against this test Reloop, with a kit of its own (its backup and its phone door
        are a throwaway folder's, never the real kit's)."""
        kit = tempfile.mkdtemp(prefix="reloop-integration-kit-")
        self.addCleanup(shutil.rmtree, kit, ignore_errors=True)
        return subprocess.run([sys.executable, os.path.join(TOOLS_DIR, "preproduction.py"), *arguments], capture_output=True,
                              text=True, encoding="utf-8", errors="replace", timeout=120,
                              env={**os.environ, "PYTHONIOENCODING": "utf-8", "EKIA_HOME": kit,
                                   "RELOOP_URL": f"http://127.0.0.1:{self.server.port}"})

    def test_camera_shots_go_from_the_tool_to_the_page_and_survive_its_edits(self):
        """Guiones' camera shots («tomas», 30/11/2026): `preproduction.py save` sends them in the simple script, the server
        gives them back as they were, `show` lists them, and an edit like the page's (the texts, and the extra hooks with
        what Claude saved) keeps every one. Every value the tool accepts, the server accepts too. A value off the list
        stops the save and says what goes. The page downloads Three.js only when the viewer opens."""
        shots_id = "20261130-090000"
        every_value = [{field: value} for field, values in preproduction.SHOT_VALUES.items() for value in values]
        lines = [{"texto": f"Línea {number} que se dice de un tirón para probar.", "tomas": every_value[start:start + 6]}
                 for number, start in enumerate(range(0, len(every_value), 6), 1)]
        hook_shots = [{"dice": "Arranco fuerte", "plano": "medio", "movimiento": "camina_hacia_camara"},
                      {"plano": "medio", "movimiento": "acercamiento"}, {"plano": "pantalla"}]
        extra_shots = [{"plano": "primer_plano", "angulo": "tres_cuartos", "movimiento": "en_mano"}]
        closing_shots = [{"angulo": "tres_cuartos", "movimiento": "orbita", "lugar": "sillón"}]
        script = {"titulo": "Guion con tomas", "segundos": 30,
                  "gancho": {"dice": "Arranco fuerte con esto que te cambia la forma de grabar.", "tomas": hook_shots},
                  "ganchos_extra": [{"dice": "Nadie te cuenta cómo se graba un reel solo.", "tomas": extra_shots}],
                  "lineas": lines, "cierre": {"texto": "¿Y vos cómo grabás tus reels cuando estás solo?", "tomas": closing_shots}}
        script_file = os.path.join(self.workspace, "guion-con-tomas.json")
        with open(script_file, "w", encoding="utf-8") as file:
            json.dump(script, file, ensure_ascii=False)

        saved = self.run_preproduction("save", script_file, "--id", shots_id)
        self.assertEqual(saved.returncode, 0, saved.stdout + saved.stderr)
        status, stored = self.server.request("GET", f"/api/preproduction/scripts/{shots_id}")
        self.assertEqual(status, 200, stored)
        lost = "ERROR: el servidor no guardó las tomas como las mandó preproduction.py. POR QUÉ: el visor de cámara de la " \
               "página las lee de ahí. CÓMO: revisá cleanShots en reloop/web/src/server/storage/preproduction.ts y SHOT_VALUES en tools/preproduction.py."
        self.assertEqual(stored["ganchos"][0].get("tomas"), hook_shots, lost)
        self.assertEqual([part.get("tomas") for part in stored["partes"]], [line["tomas"] for line in lines], lost)
        self.assertEqual(stored["variantes"][0].get("tomas"), extra_shots, lost)
        self.assertEqual(stored.get("cierre_tomas"), closing_shots, lost)
        shown = self.run_preproduction("show", shots_id)
        self.assertIn("🎥 [medio · camina hacia camara] «Arranco fuerte»", shown.stdout, shown.stdout[:800] + shown.stderr)

        # what the page sends when the person edits the texts: the hook and the lines as texts, the extra hooks whole
        status, edited = self.server.request("POST", f"/api/preproduction/scripts/{shots_id}", {
            "gancho": "Arranco <em>más</em> fuerte con esto.",
            "partes": [f"Línea {number} cambiada en la página." for number in range(1, len(lines) + 1)],
            "cierre": "¿Y vos cómo grabás tus reels?",
            "variantes": [{**variant, "dice": "Nadie te cuenta esto."} for variant in stored["variantes"]],
            "editado_base": stored["editado"]})
        self.assertEqual(status, 200, edited)
        status, after_edit = self.server.request("GET", f"/api/preproduction/scripts/{shots_id}")
        self.assertEqual((after_edit["ganchos"][0]["dice"], after_edit["partes"][0]["texto"]),
                         ("Arranco <em>más</em> fuerte con esto.", "Línea 1 cambiada en la página."))
        erased = "ERROR: editar el texto en la página borró tomas. POR QUÉ: Claude las escribió y el visor las necesita; la " \
                 "página solo cambió textos. CÓMO: editScript tiene que cambiar solo el texto, y cleanVariant conservar «tomas»."
        self.assertEqual(after_edit["ganchos"][0].get("tomas"), hook_shots, erased)
        self.assertEqual([part.get("tomas") for part in after_edit["partes"]], [line["tomas"] for line in lines], erased)
        self.assertEqual(after_edit["variantes"][0].get("tomas"), extra_shots, erased)
        self.assertEqual(after_edit.get("cierre_tomas"), closing_shots, erased)

        # a value off the list: the tool stops before saving and says what goes; the server refuses it too
        wrong = {**script, "lineas": [{"texto": "Una línea que se dice de un tirón.", "tomas": [{"movimiento": "zoom"}]},
                                      "Otra línea que se dice de un tirón."]}
        with open(script_file, "w", encoding="utf-8") as file:
            json.dump(wrong, file, ensure_ascii=False)
        refused = self.run_preproduction("save", script_file, "--id", shots_id)
        self.assertNotEqual(refused.returncode, 0, refused.stdout)
        self.assertIn("la línea 1, toma 1: «movimiento» dice «zoom»", refused.stderr)
        self.assertIn("fija, acercamiento, alejamiento", refused.stderr)
        _, unchanged = self.server.request("GET", f"/api/preproduction/scripts/{shots_id}")
        self.assertEqual(unchanged["partes"][0]["texto"], "Línea 1 cambiada en la página.")
        status, server_refusal = self.server.request("PUT", f"/api/preproduction/scripts/{shots_id}", {
            "ganchos": [{"dice": "Hola", "tomas": [{"plano": "cerquita"}]}], "partes": [{"texto": "Una"}]})
        self.assertEqual(status, 400, server_refusal)
        self.assertIn("«plano» dice «cerquita»", server_refusal["error"])

        # Three.js (about 570 KB) comes only with the viewer, in a chunk of its own
        _, _, app_bundle = self.server.fetch_text("/reloop-app/reloop-app.js")
        # assertFalse and not assertNotIn: the message would carry the whole bundle (more than 1 MB)
        self.assertFalse("WebGLRenderer" in app_bundle, "ERROR: Three.js quedó en el bundle principal de la app. POR QUÉ: "
                         "Guiones (y toda la app) lo bajaría sin abrir el visor. CÓMO: importalo solo desde "
                         "web/src/app/routes/preproduction/camera/camera-stage.ts, que carga load-camera-stage.ts con import().")
        status, _, stage_chunk = self.server.fetch_text("/reloop-app/camera-stage.js")
        self.assertEqual(status, 200, "ERROR: no está el chunk del visor de cámara (reloop-app/camera-stage.js). CÓMO: "
                         "revisá load-camera-stage.ts y chunkFileNames en reloop/vite.config.ts.")
        self.assertIn("WebGLRenderer", stage_chunk)

    def test_videos_have_no_reactions(self):
        """Reactions were removed from Reloop (29/11/2026): no route to leave one, nothing about them in a new video's
        meta, and the video page has neither the emoji picker nor the marks over the bar."""
        vid = self.new_video_with_file("Sin reacciones")
        self.assertNotIn("reactions", self.library_row(vid))
        status, _ = self.server.request("POST", f"/api/react/{vid}", {"e": "👏", "t": 3})
        self.assertEqual(status, 404, "ERROR: /api/react/<vid> sigue respondiendo. POR QUÉ: las reacciones se sacaron "
                                      "de Reloop. CÓMO: borrá la ruta en reloop/web/src/server.")
        status, meta = self.server.request("GET", f"/api/meta/{vid}")
        self.assertEqual(status, 200, meta)
        self.assertNotIn("reactions", meta)
        self.assertNotIn("rx", meta)
        status, _, page = self.server.fetch_text(f"/v/{vid}")
        self.assertEqual(status, 200)
        status, _, bundle = self.server.fetch_text("/reloop-app/reloop-app.js")   # the video page lives in the app
        for leftover in ('id="react"', 'id="marks"', "/api/react/", "EMOJIS"):
            for where, text in (("/v/<id>", page), ("la app", bundle)):
                self.assertNotIn(leftover, text, f"ERROR: {where} todavía tiene {leftover}. POR QUÉ: las reacciones se "
                                                 "sacaron de Reloop. CÓMO: borralo de reloop/web/src/app/routes/video/.")

    def test_zz_a_backup_brings_back_a_deleted_comment(self):
        """README: «Copia de seguridad diaria» and restoring. Runs last: it stops and starts the test Reloop."""
        vid = self.new_video("Para el respaldo")
        status, _ = self.server.request("POST", f"/api/comment/{vid}", {"name": "Guido", "text": "esto no se pierde", "t": 1})
        self.assertEqual(status, 200)
        [saved_comment] = self.comments_of(vid)
        backups = os.path.join(self.workspace, "backups")
        backup_folder, manifest = backup.create(self.server.data_folder, backups, reason="test")
        meta_key = f"m/{vid}.json"
        self.assertIn(meta_key, [item["key"] for item in manifest["objects"]])

        status, _ = self.server.request("DELETE", f"/api/comment/{vid}?cid={saved_comment['id']}")
        self.assertEqual(status, 200)
        self.assertEqual(self.comments_of(vid), [])

        self.server.stop()   # restoring needs Reloop off: another wrangler in the same folder breaks its build
        restored = backup.restore(backup_folder, [meta_key], reloop_dir=self.server.folder, data_dir=self.server.data_folder)
        self.assertEqual(restored, [meta_key])
        self.server.start()
        self.assertEqual([comment["text"] for comment in self.comments_of(vid)], ["esto no se pierde"])

    # ---- Reloop Lite (29/11/2026): the phone's version lives in the React app ----
    def test_lite_routes_get_the_react_app_with_its_title(self):
        vid = self.new_video("Reel para el celu")
        for route in ("/lite", "/lite/guiones", f"/lite/v/{vid}", f"/lite/g/{SCRIPT_ID}"):
            with self.subTest(route=route):
                status, content_type, page = self.server.fetch_text(route)
                self.assertEqual((status, content_type.split(";")[0]), (200, "text/html"), page[:300])
                self.assertIn('src="/reloop-app/reloop-app.js"', page, f"ERROR: {route} no sirve la app de React. POR QUÉ: "
                              "Reloop Lite ya no tiene página vieja (lite.html se borró). CÓMO: revisá que la ruta esté "
                              "en reloop/web/public/app-routes.json.")
                self.assertIn("<title>Reloop Lite | Reloop</title>", page)
                self.assertTrue(page.startswith('<!doctype html><html lang="es"><head><script>window.RELOOP_LOCAL=1;'),
                                "ERROR: Lite no trae el script local (auth_token=local). POR QUÉ: sin él el celu ve "
                                "la pantalla de entrar. CÓMO: serveApp inyecta localJs() en reloop/web/src/server.")
        _, _, script = self.server.fetch_text("/reloop-app/reloop-app.js")
        for text in ("Leer mientras grabo", "Comentar en", "Seleccionar varios"):
            self.assertIn(text, script, f"ERROR: la app compilada no trae «{text}» de Reloop Lite. CÓMO: revisá "
                                        "reloop/web/src/app/routes/lite/ y el router.")
        status, _, _ = self.server.fetch_text("/lite.html")
        self.assertEqual(status, 404, "ERROR: /lite.html todavía se sirve. POR QUÉ: Lite vive en la app y una copia "
                                      "vieja quedaría desactualizada. CÓMO: borrá reloop/web/lite.html.")

    def test_lite_comment_reaches_the_computer_with_its_verdict_drawing_and_range(self):
        """What Lite sends when commenting (reel-page.tsx) is what the computer and Claude read back."""
        vid = self.new_video("Reel comentado desde el celu")
        body = {"name": "Guido", "text": "Cortá antes del gancho", "t": 2.4, "out": 4.1, "pin": None, "verdict": "bad",
                "draw": [{"tool": "rect", "color": "#EF4444", "x1": 0.1, "y1": 0.2, "x2": 0.5, "y2": 0.6}]}
        status, meta = self.server.request("POST", f"/api/comment/{vid}", body)
        self.assertEqual(status, 200, meta)
        saved = meta["comments"][-1]
        self.assertEqual((saved["text"], saved["t"], saved["out"], saved["verdict"]), ("Cortá antes del gancho", 2.4, 4.1, "bad"))
        self.assertEqual(saved["draw"][0]["tool"], "rect")
        feedback = self.comments_of(vid)[-1]
        self.assertEqual((feedback["verdict"], feedback["drawings"], feedback["when"]["from_s"]), ("bad", ["rect"], 2.4),
                         "ERROR: el comentario del celu no llega igual a /api/feedback (lo que lee Claude). CÓMO: "
                         "revisá el cuerpo que arma comment() en reloop/web/src/app/routes/lite/reel-page.tsx.")

    def test_lite_status_is_locked_with_409_while_claude_has_the_video(self):
        """Lite locks its status menu reading GET /api/watch → videos[vid].state (busyVideoIds) and shows the 409's reason."""
        vid = self.new_video("Reel que Claude corrige")
        status, body = self.server.request("PUT", "/api/watch", {"enabled": True})
        self.assertEqual(status, 200, body)
        status, body = self.server.request("POST", "/api/watch/request", {"vid": vid})
        self.assertEqual(status, 200, body)
        try:
            _, attentive = self.server.request("GET", "/api/watch")
            self.assertIn((attentive.get("videos") or {}).get(vid, {}).get("state"), ("requested", "working"),
                          "ERROR: /api/watch no dice que Claude tiene el video. POR QUÉ: Lite bloquea el estado con "
                          "busyVideoIds(videos[vid].state). CÓMO: revisá videoAttentiveStates en reloop/web/src/server.")
            status, answer = self.server.request("PATCH", f"/api/meta/{vid}", {"status": "approved"})
            self.assertEqual(status, 409, answer)
            self.assertIn("Claude está corrigiendo este video", answer.get("error", ""),
                          "ERROR: el 409 no trae el motivo. POR QUÉ: Lite lo muestra en el aviso (reasonOf). CÓMO: "
                          "statusLockedReply en reloop/web/src/server.")
        finally:
            self.server.request("PUT", "/api/watch", {"enabled": False})


@unittest.skipIf(wrangler_missing_reason(), wrangler_missing_reason() or "")
class ReloopPhoneDoorTests(unittest.TestCase):
    """The phone's door (tools/phone.py) in front of a throwaway Reloop: the phone enters with the code and lands on
    Reloop Lite, now served by the React app."""

    @classmethod
    def setUpClass(cls):
        import threading
        import phone
        cls.workspace = tempfile.mkdtemp(prefix="reloop-integration-door-")
        cls.server = ReloopServer(cls.workspace)
        cls.server.prepare()
        cls.server.start()
        cls.phone = phone
        cls.previous_reloop_port = phone.RELOOP_PORT
        phone.RELOOP_PORT = cls.server.port   # the door forwards to this Reloop, never the user's one
        cls.gate = phone.GateServer(("127.0.0.1", 0), phone.GateHandler)
        cls.gate.conf = phone.with_keys({})
        cls.gate_port = cls.gate.server_address[1]
        cls.gate_thread = threading.Thread(target=cls.gate.serve_forever, daemon=True)
        cls.gate_thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.gate.shutdown()
        cls.gate.server_close()
        cls.phone.RELOOP_PORT = cls.previous_reloop_port
        cls.server.stop()
        shutil.rmtree(cls.workspace, ignore_errors=True)

    def through_door(self, method, path, body=None, cookie=None):
        """A request from the phone. Returns (status, headers, text); redirects are not followed."""
        import http.client
        connection = http.client.HTTPConnection("127.0.0.1", self.gate_port, timeout=30)
        headers = {"content-type": "application/json"} if body is not None else {}
        if cookie:
            headers["cookie"] = cookie
        connection.request(method, path, body=None if body is None else json.dumps(body), headers=headers)
        response = connection.getresponse()
        answer = (response.status, {k.lower(): v for k, v in response.getheaders()}, response.read().decode("utf-8", "replace"))
        connection.close()
        return answer

    def test_the_phone_enters_with_the_code_and_lands_on_lite_in_the_app(self):
        status, headers, _ = self.through_door("GET", "/lite")
        self.assertEqual((status, headers.get("location")), (302, "/phone"), "ERROR: sin la cookie del celu, /lite no "
                         "manda a poner el código. CÓMO: revisá handle_request en tools/phone.py.")
        status, headers, _ = self.through_door("POST", "/phone", {"code": self.gate.conf["code"]})
        self.assertEqual(status, 200)
        cookie = headers["set-cookie"].split(";", 1)[0]
        self.assertTrue(cookie.startswith(f"{self.phone.COOKIE_NAME}="))

        status, headers, _ = self.through_door("GET", "/", cookie=cookie)
        self.assertEqual((status, headers.get("location")), (302, "/lite"))
        status, _, page = self.through_door("GET", "/lite", cookie=cookie)
        self.assertEqual(status, 200, page[:300])
        self.assertIn('src="/reloop-app/reloop-app.js"', page, "ERROR: la puerta del celu no llega a Reloop Lite en la "
                      "app de React. CÓMO: revisá app-routes.json y forward() en tools/phone.py.")
        self.assertIn("window.RELOOP_LOCAL=1", page)
        status, _, script = self.through_door("GET", "/reloop-app/reloop-app.js", cookie=cookie)
        self.assertEqual(status, 200, "ERROR: el celu no puede bajar el script de la app. CÓMO: la puerta pasa todo "
                                      "lo que no es /phone a Reloop (forward en tools/phone.py).")

        status, body = self.server.request("POST", "/api/upload/start", {"title": "Desde el celu", "type": "video/mp4"})
        vid = body["vid"]
        status, _, page = self.through_door("GET", f"/lite/v/{vid}", cookie=cookie)
        self.assertEqual(status, 200)
        self.assertIn("<title>Reloop Lite | Reloop</title>", page)
        status, _, comment = self.through_door("POST", f"/api/comment/{vid}", {"name": "Guido", "text": "desde el celu", "t": 1},
                                               cookie=cookie)
        self.assertEqual(status, 200, comment)

        status, _, manifest = self.through_door("GET", "/lite.webmanifest", cookie=cookie)
        self.assertEqual(json.loads(manifest)["start_url"], f"/lite#c={self.gate.conf['code']}",
                         "ERROR: el ícono de inicio del celu no arranca en Lite con el código. CÓMO: manifest() en tools/phone.py.")

    def test_the_old_cookie_becomes_the_new_one(self):
        old_cookie = f"{self.phone.LEGACY_COOKIE_NAME}={self.gate.conf['session_token']}"
        status, headers, _ = self.through_door("GET", "/lite", cookie=old_cookie)
        self.assertEqual((status, headers.get("location")), (302, "/lite"), "ERROR: el celu con la cookie vieja no vuelve a la "
                         "misma página. CÓMO: revisá session_headers y handle_request en tools/phone.py.")
        self.assertIn(f"{self.phone.COOKIE_NAME}={self.gate.conf['session_token']}", headers.get("set-cookie", ""))
        status, _, page = self.through_door("GET", "/lite", cookie=f"{self.phone.COOKIE_NAME}={self.gate.conf['session_token']}")
        self.assertEqual(status, 200, page[:200])
        status, headers, _ = self.through_door("GET", "/lite", cookie=f"{self.phone.LEGACY_COOKIE_NAME}=otra-cosa")
        self.assertEqual((status, headers.get("location")), (302, "/phone"))


LEGACY_BUCKET = "doom-videos"
LEGACY_VID = "a1b2c3d4e5"
LEGACY_BOARD = "tienda-1a2b"


def put_objects(app_dir, objects, bucket=data_migration.BUCKET, data_folder=data_migration.DATA_FOLDER):
    """Writes `objects` ({key: (bytes, content type)}) with wrangler into `app_dir/data_folder`, bucket `bucket`.

    It is the store an older version left (the same miniflare files), made with the real wrangler and not by hand."""
    config_dir = os.path.join(app_dir, "store-wrangler")
    os.makedirs(config_dir, exist_ok=True)
    with open(os.path.join(ff.RELOOP, "wrangler.toml"), encoding="utf-8") as handle:
        config = handle.read().replace(f'bucket_name = "{data_migration.BUCKET}"', f'bucket_name = "{bucket}"')
    with open(os.path.join(config_dir, "wrangler.toml"), "w", encoding="utf-8") as handle:
        handle.write(config)
    files = os.path.join(config_dir, "files")
    os.makedirs(files, exist_ok=True)
    for number, (key, (data, content_type)) in enumerate(objects.items()):
        path = os.path.join(files, str(number))
        with open(path, "wb") as handle:
            handle.write(data)
        result = subprocess.run(ff.wrangler("r2", "object", "put", f"{bucket}/{key}", "--file", path, "--content-type", content_type,
                                            "--local", "--persist-to", os.path.join(app_dir, data_folder)),
                                cwd=config_dir, env=ff.environment(), capture_output=True, text=True, errors="replace")
        if result.returncode != 0:
            raise RuntimeError(f"put_objects: wrangler no pudo escribir {key} en {bucket} (salida {result.returncode}): "
                               f"{(result.stderr or result.stdout)[-600:]}")
    shutil.rmtree(config_dir)


def put_legacy_objects(reloop_dir, objects):
    """A schema 1 store: reloop/datos, bucket doom-videos (see put_objects)."""
    put_objects(reloop_dir, objects, bucket=LEGACY_BUCKET, data_folder=data_migration.LEGACY_DATA_FOLDER)


def legacy_json(data):
    return json.dumps(data, ensure_ascii=False).encode(), "application/json"


@unittest.skipIf(wrangler_missing_reason(), wrangler_missing_reason() or "")
class ReloopDataMigrationTests(unittest.TestCase):
    """Schema 1 data (an older Reloop's store and files, written with the real wrangler) → data_migration → a Reloop of its
    own started on it: the new API returns the same videos, comments, scripts, boards and «Claude atento» state."""

    @classmethod
    def setUpClass(cls):
        cls.kit = tempfile.mkdtemp(prefix="reloop-integration-migration-")
        cls.reloop_dir = os.path.join(cls.kit, "reloop")
        os.makedirs(cls.reloop_dir)
        cls.server = ReloopServer(cls.reloop_dir)
        cls.server.prepare()
        put_legacy_objects(cls.reloop_dir, {
            f"v/{LEGACY_VID}": (b"not really a video", "video/mp4"),
            f"m/{LEGACY_VID}.json": legacy_json({
                "vid": LEGACY_VID, "title": "Reel de antes", "created": "2026-11-20T10:00:00.000Z", "status": "hacer de nuevo",
                "ajustes": {"tx": True, "com": False, "dl": True}, "views": 2, "reactions": {"👏": 1},
                "comments": [{"id": "c1", "name": "Guido", "text": "Más corto", "t": 1.5, "verdict": "mal", "replies": []}]}),
            "i/resumen.json": legacy_json({LEGACY_VID: {"etag": "viejo", "fila": {"vid": LEGACY_VID, "status": "hacer de nuevo"}}}),
            f"p/g/{SCRIPT_ID}.json": legacy_json({"id": SCRIPT_ID, "titulo": "Guion de antes", "ganchos": [{"dice": "Hola"}],
                                                  "elegido": 0, "partes": [{"texto": "Una línea"}], "estado": "por grabar", "creado": 1}),
            "p/atento.json": legacy_json({"prendido": True, "cambios": [], "videos": {LEGACY_VID: {
                "estado": "no_pudo", "titulo": "Reel de antes", "pedido": None, "tomado": None,
                "fin": time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime()), "motivo": "Se cortó", "nueva": None}}}),
            f"e/{LEGACY_BOARD}.json": legacy_json({"id": LEGACY_BOARD, "nombre": "Tienda de antes", "fuentes": [], "videos": []}),
        })
        with open(os.path.join(cls.reloop_dir, "celu.json"), "w", encoding="utf-8") as handle:
            json.dump({"codigo": "ABCD2345", "galleta": "g" * 48, "puerta": "p" * 48, "activo": False}, handle)
        cls.result = data_migration.migrate(data_migration.Paths(kit_dir=cls.kit))
        cls.server.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.stop()
        shutil.rmtree(cls.kit, ignore_errors=True)

    def test_the_new_api_returns_the_videos_and_comments_of_before(self):
        self.assertTrue(self.result.migrated)
        status, rows = self.server.request("GET", "/api/videos")
        self.assertEqual(status, 200, rows)
        self.assertEqual([(row["vid"], row["status"], row["comments"]) for row in rows], [(LEGACY_VID, "redo", 1)],
                         "ERROR: la biblioteca no muestra el video de antes de la migración con su estado en inglés. "
                         "CÓMO: revisá new_key y migrate_video_meta en tools/data_migration.py.")
        status, meta = self.server.request("GET", f"/api/meta/{LEGACY_VID}")
        self.assertEqual((status, meta["settings"], meta["comments"][0]["verdict"], meta["comments"][0]["text"]),
                         (200, {"tx": True, "com": False, "dl": True}, "bad", "Más corto"), meta)
        self.assertNotIn("reactions", meta)

    def test_scripts_boards_and_claude_atento_come_back_under_their_new_names(self):
        status, listed = self.server.request("GET", "/api/preproduction")
        self.assertEqual(status, 200, listed)
        self.assertEqual([row["titulo"] for row in listed["guiones"]], ["Guion de antes"])
        status, boards = self.server.request("GET", "/api/scale")
        self.assertEqual((status, [board["nombre"] for board in boards]), (200, ["Tienda de antes"]), boards)
        status, watch = self.server.request("GET", "/api/watch")
        self.assertEqual((status, watch["enabled"], watch["videos"][LEGACY_VID]["state"]), (200, True, "failed"), watch)

    def test_the_old_names_are_gone_from_disk(self):
        for gone in ("datos", "celu.json"):
            self.assertFalse(os.path.exists(os.path.join(self.reloop_dir, gone)), gone)
        with open(os.path.join(self.reloop_dir, "phone.json"), encoding="utf-8") as handle:
            self.assertEqual(json.load(handle)["code"], "ABCD2345")
        self.assertTrue(os.path.isdir(os.path.join(self.result.backup_dir, "datos")))


@unittest.skipIf(wrangler_missing_reason(), wrangler_missing_reason() or "")
class ReloopDataMigrationFailureTests(unittest.TestCase):
    """Corrupt schema 1 data: `reloop.py start` does not start Reloop, says which object is broken, and touches nothing."""

    def test_corrupt_data_keeps_reloop_off_and_says_why(self):
        kit = tempfile.mkdtemp(prefix="reloop-integration-migration-broken-")
        self.addCleanup(shutil.rmtree, kit, ignore_errors=True)
        reloop_dir = os.path.join(kit, "reloop")
        os.makedirs(reloop_dir)
        shutil.copy2(os.path.join(ff.RELOOP, "wrangler.toml"), reloop_dir)
        put_legacy_objects(reloop_dir, {f"m/{LEGACY_VID}.json": (b"{ esto no es json", "application/json")})
        legacy_data = os.path.join(reloop_dir, data_migration.LEGACY_DATA_FOLDER)
        before = sorted(os.path.relpath(os.path.join(base, name), legacy_data) for base, _, names in os.walk(legacy_data) for name in names)

        result = subprocess.run([sys.executable, os.path.join(TOOLS_DIR, "reloop.py"), "start"], capture_output=True, text=True, encoding="utf-8",
                                errors="replace", timeout=300,
                                env={**os.environ, "PYTHONIOENCODING": "utf-8", "EKIA_HOME": kit, "RELOOP_PORT": str(reloop_sandbox.pick_free_port())})

        self.assertNotEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn(f"m/{LEGACY_VID}.json", result.stderr, "ERROR: reloop.py start no dice qué dato está roto. CÓMO: "
                      "revisá prepare_data en tools/reloop.py y plan_store en tools/data_migration.py.")
        self.assertIn("no toqué nada", result.stderr)
        self.assertFalse(os.path.exists(os.path.join(reloop_dir, "server.log")), "ERROR: reloop.py start prendió wrangler "
                         "con los datos sin migrar. CÓMO: prepare_data va antes de lanzar wrangler en start().")
        self.assertFalse(os.path.exists(os.path.join(reloop_dir, data_migration.DATA_FOLDER)))
        after = sorted(os.path.relpath(os.path.join(base, name), legacy_data) for base, _, names in os.walk(legacy_data) for name in names)
        self.assertEqual(after, before)


RENAMED_VID = "f0e1d2c3b4"


def tool_environment(kit, atento_dir):
    """A run of a kit tool on a temporary kit: its own ports and its own Claude atento folder (never the real ones)."""
    env = {**os.environ, "PYTHONIOENCODING": "utf-8", "EKIA_HOME": kit, "RELOOP_PORT": str(reloop_sandbox.pick_free_port()),
           "RELOOP_PHONE_PORT": str(reloop_sandbox.pick_free_port()), "RELOOP_ATENTO_DIR": atento_dir}
    env.pop("RELOOP_URL", None)
    return env


def write_felia_folder(felia_dir):
    """What Felia left in the kit before the rename (schema 2): its store written with the real wrangler, the schema
    mark, the phone gate's config and the server's keys."""
    put_objects(felia_dir, {
        f"v/{RENAMED_VID}": (b"not really a video", "video/mp4"),
        f"m/{RENAMED_VID}.json": legacy_json({"vid": RENAMED_VID, "title": "Reel de Felia", "created": "2026-11-29T10:00:00.000Z",
                                              "status": "review", "comments": [{"id": "c1", "name": "Guido", "text": "Más corto",
                                                                                "t": 1.5, "replies": []}]}),
    })
    with open(os.path.join(felia_dir, data_migration.DATA_FOLDER, data_migration.SCHEMA_FILE), "w", encoding="utf-8") as handle:
        json.dump({"version": data_migration.SCHEMA_VERSION}, handle)
    with open(os.path.join(felia_dir, "phone.json"), "w", encoding="utf-8") as handle:
        json.dump({"code": "ABCD2345", "enabled": False}, handle)
    with open(os.path.join(felia_dir, ".dev.vars"), "w", encoding="utf-8", newline="\n") as handle:
        handle.write("PHONE_DOOR_KEY=secreto\n")


@unittest.skipIf(wrangler_missing_reason(), wrangler_missing_reason() or "")
class ReloopFolderRenameTests(unittest.TestCase):
    """A kit right after the pull that renamed Felia to Reloop: git moved the code to reloop/ and Felia's store, phone
    config and keys stayed in felia/. `reloop.py migrate` moves them, and a Reloop started on reloop/ returns the same
    videos and comments."""

    @classmethod
    def setUpClass(cls):
        cls.kit = tempfile.mkdtemp(prefix="reloop-integration-rename-")
        cls.reloop_dir, cls.felia_dir = os.path.join(cls.kit, "reloop"), os.path.join(cls.kit, "felia")
        os.makedirs(cls.reloop_dir)
        cls.server = ReloopServer(cls.reloop_dir)
        cls.server.prepare()
        write_felia_folder(cls.felia_dir)
        cls.migrate = subprocess.run([sys.executable, os.path.join(TOOLS_DIR, "reloop.py"), "migrate"], capture_output=True, text=True,
                                     encoding="utf-8", errors="replace", timeout=300,
                                     env=tool_environment(cls.kit, os.path.join(cls.kit, "atento")))
        cls.server.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.stop()
        shutil.rmtree(cls.kit, ignore_errors=True)

    def test_migrate_moves_felia_into_reloop_and_says_so(self):
        self.assertEqual(self.migrate.returncode, 0, self.migrate.stdout + self.migrate.stderr)
        self.assertIn("felia/", self.migrate.stdout, "ERROR: reloop.py migrate no dice que pasó tus datos de felia/ a reloop/. "
                      "CÓMO: revisá prepare_folders en tools/reloop.py.")
        self.assertFalse(os.path.exists(self.felia_dir), "ERROR: quedó felia/ después de migrar. CÓMO: prepare_data corre "
                         "folder_migration antes que data_migration (tools/reloop.py).")
        with open(os.path.join(self.reloop_dir, "phone.json"), encoding="utf-8") as handle:
            self.assertEqual(json.load(handle)["code"], "ABCD2345")
        with open(os.path.join(self.reloop_dir, ".dev.vars"), encoding="utf-8") as handle:
            self.assertIn("PHONE_DOOR_KEY=secreto", handle.read())

    def test_the_videos_and_comments_of_felia_come_back_in_reloop(self):
        status, rows = self.server.request("GET", "/api/videos")
        self.assertEqual(status, 200, rows)
        self.assertEqual([(row["vid"], row["title"], row["comments"]) for row in rows], [(RENAMED_VID, "Reel de Felia", 1)],
                         "ERROR: Reloop no muestra los videos que estaban en felia/data. POR QUÉ: después del cambio de nombre "
                         "la persona perdería su biblioteca. CÓMO: revisá folder_migration.migrate y prepare_data en tools/reloop.py.")


@unittest.skipIf(wrangler_missing_reason(), wrangler_missing_reason() or "")
class ReloopFolderRenameConflictTests(unittest.TestCase):
    """felia/ and reloop/ both have data: `reloop.py start` does not start Reloop, says which files, and moves nothing."""

    def test_the_same_file_in_both_folders_keeps_reloop_off_and_says_which(self):
        kit = tempfile.mkdtemp(prefix="reloop-integration-rename-conflict-")
        self.addCleanup(shutil.rmtree, kit, ignore_errors=True)
        reloop_dir, felia_dir = os.path.join(kit, "reloop"), os.path.join(kit, "felia")
        os.makedirs(os.path.join(reloop_dir, data_migration.DATA_FOLDER))
        shutil.copy2(os.path.join(ff.RELOOP, "wrangler.toml"), reloop_dir)
        write_felia_folder(felia_dir)
        with open(os.path.join(reloop_dir, data_migration.DATA_FOLDER, data_migration.SCHEMA_FILE), "w", encoding="utf-8") as handle:
            json.dump({"version": data_migration.SCHEMA_VERSION}, handle)
        before = sorted(os.path.relpath(os.path.join(base, name), felia_dir) for base, _, names in os.walk(felia_dir) for name in names)

        result = subprocess.run([sys.executable, os.path.join(TOOLS_DIR, "reloop.py"), "start"], capture_output=True, text=True,
                                encoding="utf-8", errors="replace", timeout=300, env=tool_environment(kit, os.path.join(kit, "atento")))

        self.assertNotEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("data/schema.json", result.stderr, "ERROR: reloop.py start no dice qué archivo está en felia/ y en reloop/ "
                      "a la vez. CÓMO: revisá prepare_folders en tools/reloop.py y FolderMigrationError en tools/folder_migration.py.")
        self.assertIn("No moví nada", result.stderr)
        self.assertFalse(os.path.exists(os.path.join(reloop_dir, "server.log")), "ERROR: reloop.py start prendió wrangler sin "
                         "mudar los datos de felia/. CÓMO: prepare_folders va antes de lanzar wrangler.")
        after = sorted(os.path.relpath(os.path.join(base, name), felia_dir) for base, _, names in os.walk(felia_dir) for name in names)
        self.assertEqual(after, before)


OLD_PAGE_ROUTE = "/pagina-vieja"   # a page the first server serves as a file and the rebuilt one with the React app


def add_old_page(web_dir):
    """An old page (web/pagina-vieja.html) the server serves from its file, like the pages before they moved to the React app."""
    with open(os.path.join(web_dir, OLD_PAGE_ROUTE.strip("/") + ".html"), "w", encoding="utf-8") as page:
        page.write('<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Página vieja</title></head>'
                   '<body>La página vieja</body></html>')


def move_old_page_to_the_app(web_dir):
    """What a migration does: the old page goes away and its route joins web/public/app-routes.json."""
    os.remove(os.path.join(web_dir, OLD_PAGE_ROUTE.strip("/") + ".html"))
    routes_path = os.path.join(web_dir, "public", reloop_build.APP_ROUTES_FILE)
    with open(routes_path, encoding="utf-8") as handle:
        routes = json.load(handle)
    routes["routes"].append({"path": OLD_PAGE_ROUTE, "title": "Página vieja"})
    with open(routes_path, "w", encoding="utf-8") as handle:
        json.dump(routes, handle, ensure_ascii=False, indent=2)


@unittest.skipIf(wrangler_missing_reason(), wrangler_missing_reason() or "")
class ReloopLiveBuildTests(unittest.TestCase):
    """`reloop.py build` with Reloop on: wrangler takes a few seconds to load the new server, and meanwhile the old one
    keeps answering. A page the old server still points to cannot be removed before the new one is serving."""

    def setUp(self):
        self.workspace = tempfile.mkdtemp(prefix="reloop-integration-build-")
        self.addCleanup(shutil.rmtree, self.workspace, ignore_errors=True)
        self.server = ReloopServer(self.workspace)
        self.server.prepare(add_old_page)
        self.server.start()
        self.addCleanup(self.server.stop)

    def test_a_page_moved_to_the_app_never_answers_404_while_reloop_reloads(self):
        status, _, page = self.server.fetch_text(OLD_PAGE_ROUTE)
        self.assertEqual(status, 200, page[:300])
        self.assertIn("La página vieja", page)
        move_old_page_to_the_app(os.path.join(self.workspace, reloop_sandbox.SOURCES_FOLDER))

        seen, progress = [], []
        with concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
            build = pool.submit(reloop_sandbox.build_copy, self.workspace, self.server.port, progress.append)
            deadline = time.monotonic() + READY_TIMEOUT_SECONDS
            while time.monotonic() < deadline:
                status, _, page = self.server.fetch_text(OLD_PAGE_ROUTE)
                served_by_the_app = 'src="/reloop-app/reloop-app.js"' in page
                seen.append((status, served_by_the_app))
                if build.done() and served_by_the_app:
                    break
                time.sleep(0.05)
            result = build.result()

        self.assertIn(f"{reloop_build.CLIENT_FOLDER}/{OLD_PAGE_ROUTE.strip('/')}.html", result["removed"])
        self.assertTrue(any("Servidor nuevo andando" in line for line in progress), progress)
        self.assertEqual(seen[-1], (200, True), "ERROR: después del build la ruta no quedó servida por la app. "
                         "CÓMO: revisá app-routes.json y serveApp en reloop/web/src/server.")
        not_found = [status for status, _ in seen if status != 200]
        self.assertEqual(not_found, [], f"ERROR: {OLD_PAGE_ROUTE} respondió {sorted(set(not_found))} "
                         f"{len(not_found)} de {len(seen)} veces durante el build. POR QUÉ: el build borró la página "
                         "vieja mientras el servidor viejo todavía la servía (wrangler tarda en cargar el nuevo). "
                         "CÓMO: en reloop_build.sync_output, borrá lo que ya no está recién cuando el servidor nuevo atiende.")

    def test_a_server_that_cannot_load_fails_the_build_and_touches_nothing(self):
        """A server that compiles but breaks when it loads: `wrangler dev` would stop serving if it got it. The build
        has to try it first, say why it does not load, and leave what Reloop serves as it was."""
        web_dir = os.path.join(self.workspace, reloop_sandbox.SOURCES_FOLDER)
        move_old_page_to_the_app(web_dir)
        with open(os.path.join(web_dir, *reloop_build.SERVER_SOURCES.split("/"), "index.ts"), "a", encoding="utf-8") as server:
            server.write("\nthrow new Error(\"servidor roto a propósito al cargar\");\n")
        served = os.path.join(self.workspace, reloop_sandbox.OUTPUT_FOLDER)
        before = reloop_build.file_hashes(served)

        with self.assertRaises(reloop_build.ReloopBuildError) as raised:
            reloop_build.build_and_sync(web_dir, served, server_url=reloop_sandbox.local_url(self.server.port))

        self.assertIn("no arranca", str(raised.exception))
        self.assertIn("servidor roto a propósito al cargar", str(raised.exception), "ERROR: el build no dice por qué no "
                      "arranca el servidor nuevo. CÓMO: reloop_build.check_server_loads pasa el error de workerd.")
        self.assertEqual(reloop_build.file_hashes(served), before, "ERROR: el build copió un servidor que no arranca. POR "
                         "QUÉ: wrangler dev deja de atender y Reloop se corta. CÓMO: probá el servidor compilado antes de "
                         "copiarlo (reloop_build.compile_reloop).")
        status, _, page = self.server.fetch_text(OLD_PAGE_ROUTE)
        self.assertEqual(status, 200, "ERROR: con el servidor nuevo roto, la página vieja dejó de andar. POR QUÉ: el "
                         "build no tiene que borrar nada si Reloop no cargó el servidor nuevo. CÓMO: revisá "
                         "reloop_build.wait_for_server.")
        self.assertIn("La página vieja", page)


if __name__ == "__main__":
    unittest.main()
