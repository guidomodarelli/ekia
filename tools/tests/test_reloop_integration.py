"""Integration tests for the promises in the README, against a real Reloop (wrangler + local R2), never the user's one.

Each run copies the sources (`reloop/web`) and `wrangler.toml` to a temporary folder, compiles them with Vite into that
folder's `dist/` and serves it on a free port (never 8795 or 8796), with its own empty storage. They need the kit's Node
and `reloop/node_modules` (`bun install` in `reloop/`, with the kit's Bun); without them they are skipped and say why.

Run with the kit's Python, from tools/: ../python/Scripts/python.exe -m pytest
"""
import concurrent.futures
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
from unittest.mock import patch
import urllib.error
import urllib.request

TOOLS_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, TOOLS_DIR)

import reloop_build  # noqa: E402
import reloop_sandbox  # noqa: E402
import ff  # noqa: E402
import backup  # noqa: E402
import preproduction  # noqa: E402
import pauses  # noqa: E402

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

    def fetch_bytes(self, path):
        """GET of a file. Returns (status, headers, body as bytes)."""
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{self.port}{path}", timeout=30) as response:
                return response.status, response.headers, response.read()
        except urllib.error.HTTPError as http_error:
            return http_error.code, http_error.headers, http_error.read()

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


# Stands for the verifier of a work folder: it signs the exact packet, and the review has to be about that signature.
BATCH_VERIFIER = """
import hashlib, json, sys
packet = json.load(sys.stdin)
review = packet.pop("review") or {}
signature = hashlib.sha256(json.dumps(packet, sort_keys=True).encode()).hexdigest()
errors = [] if review.get("fingerprint") == signature else ["[review.stale] La revisión no es de este guion."]
print(json.dumps({"fingerprint": signature, "errors": errors, "warnings": [], "reading": {
    "decision": review.get("decision"), "score": 8.0, "critique": review.get("critique"), "pendingScores": [],
    "blind": True, "observations": review.get("observations", []), "firstImpressions": {"G1": {
        "understood": "Hay una foto.", "expects": "Encontrarla.", "leave": "Si tarda."}}}}))
"""


def run_series(test, *arguments):
    """Runs `tools/series.py` against the test's Reloop (`test.server`), with a kit of its own (as `run_ideas`)."""
    kit = tempfile.mkdtemp(prefix="reloop-integration-kit-")
    test.addCleanup(shutil.rmtree, kit, ignore_errors=True)
    return subprocess.run([sys.executable, os.path.join(TOOLS_DIR, "series.py"), *arguments], capture_output=True,
                          text=True, encoding="utf-8", errors="replace", timeout=120,
                          env={**os.environ, "PYTHONIOENCODING": "utf-8", "EKIA_HOME": kit,
                               "RELOOP_URL": f"http://127.0.0.1:{test.server.port}"})


def run_stories(test, *arguments):
    """Runs `tools/stories.py` against the test's Reloop (`test.server`), with a kit of its own (as `run_series`)."""
    kit = tempfile.mkdtemp(prefix="reloop-integration-kit-")
    test.addCleanup(shutil.rmtree, kit, ignore_errors=True)
    return subprocess.run([sys.executable, os.path.join(TOOLS_DIR, "stories.py"), *arguments], capture_output=True,
                          text=True, encoding="utf-8", errors="replace", timeout=120,
                          env={**os.environ, "PYTHONIOENCODING": "utf-8", "EKIA_HOME": kit,
                               "RELOOP_URL": f"http://127.0.0.1:{test.server.port}"})


def run_ideas(test, *arguments):
    return run_kit_tool(test, "ideas.py", *arguments)


def run_kit_tool(test, tool, *arguments):
    """Runs a command of `tools/` against the test's Reloop (`test.server`), with a kit of its own (as `run_preproduction`)."""
    kit = tempfile.mkdtemp(prefix="reloop-integration-kit-")
    test.addCleanup(shutil.rmtree, kit, ignore_errors=True)
    return subprocess.run([sys.executable, os.path.join(TOOLS_DIR, tool), *arguments], capture_output=True,
                          text=True, encoding="utf-8", errors="replace", timeout=120,
                          env={**os.environ, "PYTHONIOENCODING": "utf-8", "EKIA_HOME": kit,
                               "RELOOP_URL": f"http://127.0.0.1:{test.server.port}"})


def run_reloop(test, *arguments, kit=None):
    """Runs `tools/reloop.py` against the test's Reloop (`test.server`), with a kit of its own (as `run_ideas`)."""
    if not kit:
        kit = tempfile.mkdtemp(prefix="reloop-integration-kit-")
        test.addCleanup(shutil.rmtree, kit, ignore_errors=True)
    return subprocess.run([sys.executable, os.path.join(TOOLS_DIR, "reloop.py"), *arguments], capture_output=True,
                          text=True, encoding="utf-8", errors="replace", timeout=120,
                          env={**os.environ, "PYTHONIOENCODING": "utf-8", "EKIA_HOME": kit,
                               "PATH": ff.BIN + os.pathsep + os.environ["PATH"],
                               "RELOOP_URL": f"http://127.0.0.1:{test.server.port}"})


def idea_from_api(test, idea_id):
    """The idea as the page reads it (`GET /api/ideas`), or None when it is not there."""
    status, listed = test.server.request("GET", "/api/ideas")
    test.assertEqual(status, 200, listed)
    return next((idea for idea in listed["ideas"] if idea["id"] == idea_id), None)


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

    def new_video_with_file(self, title, content=b"not really a video"):
        """A video with an uploaded file (a few bytes), so it shows in the library (`/api/videos` lists `v/`)."""
        vid = self.new_video(title)
        status, opened = self.server.request("POST", f"/api/upload/open?vid={vid}&type=video/mp4")
        self.assertEqual(status, 200, opened)
        request = urllib.request.Request(f"http://127.0.0.1:{self.server.port}/api/upload/part?vid={vid}"
                                         f"&uploadId={opened['uploadId']}&n=1", data=content, method="PUT")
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

    def test_an_edit_keeps_the_exact_selected_ranges_from_phone_to_the_local_assistant(self):
        base = self.new_video_with_file("Primera edición")
        other = self.new_video_with_file("Otra edición")
        pair = f"/api/compare/{base}/{other}"
        status, opened = self.server.request("GET", pair)
        self.assertEqual(status, 200, opened)
        update = {"revision": 0, "baseEtag": opened["base"]["etag"], "alternativeEtag": opened["alternative"]["etag"],
                  "start": 2.5, "end": 3.25, "reason": "Se entiende la voz.", "choices": {"mix": "alternative"}}
        self.assertEqual(self.server.request("PUT", pair, update)[0], 200)
        job = "/api/production/jobs/11abcde123456789"
        payload = {"request": "Mantené el cierre", "projectId": "video:" + base, "resources": ["video:" + base, "video:" + other],
                   "kind": "compare", "mode": "manual", "comparisonRevision": 1}
        self.assertEqual(self.server.request("PUT", job, payload)[0], 200)
        status, claimed = self.server.request("POST", job + "/claim", {"agent": "codex", "mode": "manual"})
        self.assertEqual(status, 200, claimed)
        plan = claimed["job"]["context"]["comparison"]
        self.assertEqual((plan["revision"], plan["baseId"], plan["alternativeId"]), (1, base, other))
        self.assertEqual(plan["segments"], [{"start": 2.5, "end": 3.25, "choices": {"mix": "alternative"},
                                             "picture": "base", "mix": "alternative"}])
        output = self.new_video_with_file("Versión integrada")
        status, result = self.server.request("POST", job + "/report", {
            "lease": claimed["lease"], "event": "complete", "message": "Lista para revisar", "outputs": ["video:" + output]})
        self.assertEqual(status, 200, result)
        self.assertEqual(result["state"], "completed")
        self.assertNotIn("lease", result)
        self.assertEqual(result["outputs"], ["video:" + output])
        self.assertEqual(self.server.fetch_bytes("/raw/" + base)[2], b"not really a video")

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
                self.assertEqual(status, 404, f"ERROR: {missing_video} perdió el 404. POR QUÉ: los enlaces ausentes "
                                 f"deben indicar que falta el video. CÓMO: revisá pageRoutes. {missing[:120]}")
        status, content_type, missing = self.server.fetch_text("/v/abcdef0123")
        self.assertEqual((status, content_type.split(";")[0]), (404, "text/html"))
        self.assertIn('src="/reloop-app/reloop-app.js"', missing)
        self.assertIn("Video no disponible", missing)
        self.assertNotIn("og:image", missing)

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

    def test_a_capture_is_read_by_claude_and_saved_only_when_the_person_confirms(self):
        """The whole path of a reading: the page uploads, the real bridge hands it to a fake assistant, the person confirms."""
        import production_jobs
        import watcher
        repair = ("ERROR: la lectura de una captura no llega de punta a punta. POR QUÉ: la página, Reloop y Claude atento "
                  "tienen que entender lo mismo. CÓMO: revisá routes/outcomes.ts, production/jobs.ts y tools/production_jobs.py.")
        base = f"http://127.0.0.1:{self.server.port}"
        status, attentive = self.server.request("PUT", "/api/watch", {"enabled": True})
        self.assertEqual(status, 200, attentive)
        self.addCleanup(self.server.request, "PUT", "/api/watch", {"enabled": False})
        vid = self.new_video_with_file("Con captura")
        path = f"/api/outcomes/{vid}"
        png = b"\x89PNG\r\n\x1a\n" + b"\x00" * 32
        upload = urllib.request.Request(f"{base}{path}/captures", data=png, method="POST",
                                        headers={"content-type": "application/octet-stream"})
        with urllib.request.urlopen(upload, timeout=30) as response:
            capture = json.loads(response.read())["id"]
        request = {"projectId": f"video:{vid}", "request": "Leé los números de la captura", "kind": "results",
                   "resources": [f"video:{vid}"], "captures": [capture], "mode": "auto"}

        def read_with(job_id, answer):
            """Sends the request like the page and runs it like the listener. Returns (what Claude saw, the listener's log, the job)."""
            seen, logged = [], []

            def assistant(_source, prompt, *_rest):
                location, = re.findall(r"/api/outcomes/\w+/captures/\w+", prompt)
                seen.append(self.server.fetch_bytes(location)[2])
                return True, json.dumps(answer), False

            status, created = self.server.request("PUT", f"/api/production/jobs/{job_id}", request)
            self.assertEqual(status, 200, f"{repair} {created}")
            production_jobs.run_job({"tipo": "kit", "url": base}, job_id, watcher.http, assistant, logged.append, lambda *_: True)
            _, job = self.server.request("GET", f"/api/production/jobs/{job_id}")
            return seen, logged, job

        metrics = {"views": 1200, "likes": 84, "averageSeconds": 7.5}
        seen, logged, job = read_with("a" * 24, {"event": "complete", "message": "Leí la captura.", "outputs": [], "metrics": metrics})
        self.assertEqual((seen, logged), ([png], []), repair)
        self.assertEqual((job["state"], job.get("metrics")), ("completed", metrics), repair)
        _, report = self.server.request("GET", path)
        self.assertEqual(report["history"], [], "ERROR: se guardaron números sin confirmar. " + repair)

        confirmed = {**metrics, "likes": 90}
        status, saved = self.server.request("PUT", path, {"revision": 0, "values": confirmed, "job": job["id"]})
        self.assertEqual(status, 200, f"{repair} {saved}")
        _, report = self.server.request("GET", path)
        self.assertEqual([(row["values"], row["job"]) for row in report["history"]], [(confirmed, job["id"])], repair)

        # A number Reloop does not know must reach the person as a readable failure, not as an empty form.
        _, _, job = read_with("b" * 24, {"event": "complete", "message": "Listo", "outputs": [], "metrics": {"magia": 3}})
        self.assertEqual((job["state"], job.get("metrics")), ("failed", None), repair)
        self.assertTrue(job["message"], repair)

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
            self.assertIn("Faro está corrigiendo este video", answer["error"],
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
                                "comun.js y la app lo leen antes que nada. CÓMO: inyectá localScript() en serveApp.")
                self.assertIn('src="/reloop-app/reloop-app.js"', page)
        status, content_type, script = self.server.fetch_text("/reloop-app/reloop-app.js")
        self.assertEqual(status, 200)
        self.assertIn("javascript", content_type)
        self.assertIn("La app de Reloop anda", script)

        status, _, page = self.server.fetch_text("/prueba-app/no-esta-en-la-lista")
        self.assertEqual(status, 404)
        self.assertIn("Esta página no existe", page)

    def test_contenido_a_escala_is_the_react_app_and_its_queue_reaches_reloop(self):
        """Variantes de video (`/scale`, with its `?p=` and `?elegir=1`) is served by the React app and the old page is
        gone; the calls the page makes reach the real server: create a project, give it a sheet with a builder, ask
        «Generar con Faro» and read its state back as the page does (and as Claude moves it), and the errors the
        page shows (an unknown piece, a missing board)."""
        for route in ("/scale", "/scale?p=mi-proyecto&elegir=1"):
            with self.subTest(route=route):
                status, content_type, page = self.server.fetch_text(route)
                self.assertEqual((status, content_type.split(";")[0]), (200, "text/html"), page[:300])
                self.assertIn('src="/reloop-app/reloop-app.js"', page, "ERROR: /scale no sirve la app de React. POR QUÉ: "
                              "Variantes de video se migró a la app. CÓMO: sumá /scale a reloop/web/public/app-routes.json.")
                self.assertIn("<title>Variantes de video | Reloop</title>", page)
                self.assertNotIn("/claude-atento.js", page)   # the app's layout puts the floating button
        _, _, old_page = self.server.fetch_text("/scale.html")
        self.assertNotIn('<script src="/proyecto.js">', old_page, "ERROR: la página vieja de Variantes de video se sigue "
                         "sirviendo. POR QUÉ: se migró a la app. CÓMO: borrá reloop/web/scale.html.")
        _, _, bundle = self.server.fetch_text("/reloop-app/reloop-app.js")
        for text in ("Armá una variante", "Generar con Faro", "Todavía no armaste ningún proyecto"):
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
        source_vid = self.new_video_with_file("Grabación de prueba")
        sheet = {"fuentes": [{"id": "f1", "nombre": "Prueba", "perfume": "Prueba", "archivo": "prueba", "dur": 10, "base": "A",
                              "versiones": {"A": {"vid": source_vid, "dur": 10}},
                              "partes": [{"id": "H1", "tipo": "hook", "t": [0, 3], "d": 3, "texto": "Hola", "play": {"A": [0, 3]}},
                                         {"id": "CTA1", "tipo": "cta", "t": [3, 6], "d": 3, "texto": "Comentá", "play": {"A": [3, 6]}}]}],
                 "videos": [], "armador": True}
        status, body = self.server.request("PUT", f"/api/scale/{board_id}", sheet)
        self.assertEqual(status, 200, body)
        status, body = self.server.request("POST", f"/api/scale/{board_id}/render", {"fuente": "f1", "piezas": ["H1", "CTA1"], "estilo": ""})
        self.assertEqual(status, 200, body)
        job = body["trabajo"]
        self.assertEqual((job["piezas"], job["estado"], job["estilo"]), (["H1", "CTA1"], "pendiente", ""))
        self.assertEqual(job["nombre"], "Variante · Gancho 1 + Cierre 1",
                         "ERROR: el pedido muestra códigos en lugar de los nombres del armador. POR QUÉ: no se reconoce "
                         "la variante al volver al tablero. CÓMO: revisá el nombre predeterminado en server/routes/scale.ts.")
        status, queue = self.server.request("GET", f"/api/scale/{board_id}/render")
        self.assertEqual(status, 200, queue)
        self.assertEqual([t["id"] for t in queue["trabajos"]], [job["id"]], "ERROR: el pedido no aparece en la cola que lee "
                         "la página. POR QUÉ: la fila «En proceso» sale de GET /api/scale/<id>/render. CÓMO: revisá "
                         "scaleRenderRoute en reloop/web/src/server.")
        status, helper = self.server.request("GET", "/api/scale-helper")
        self.assertEqual((status, helper), (200, {"alive": False}))   # without the helper the page shows «Espera a Claude»

        # a variant with a note waits for Claude (the page sends its steps)
        status, body = self.server.request("POST", f"/api/scale/{board_id}/render",
                                           {"fuente": "f1", "piezas": ["H1", "CTA1"], "pasos": [{"id": "H1", "nota": "más rápido"}, {"id": "CTA1"}]})
        self.assertEqual(status, 200, body)
        self.assertEqual((body["trabajo"]["estado"], body["trabajo"]["aMano"]), ("aclaude", ["notas"]))

        # Claude takes it and leaves the video: the row says «Revisar →»; the page can retry and discard
        vid = self.new_video_with_file("Solo cortes de prueba")
        status, _ = self.server.request("POST", f"/api/scale/{board_id}/render/{job['id']}/claim", {"motor": "Claude"})
        self.assertEqual(status, 200)
        status, body = self.server.request("POST", f"/api/scale/{board_id}/render/{job['id']}/done", {"vid": vid})
        self.assertEqual((status, body["trabajo"]["estado"], body["trabajo"]["vid"]), (200, "revisar", vid))
        # Two screens have the same missing video open. The second must not restart the worker's new claim.
        diagnosis = ("ERROR: otro dispositivo vuelve a poner en cola un pedido en curso. POR QUÉ: ambos vieron la misma "
                     "entrega borrada. CÓMO: compará el vid de retry con el actual en server/routes/scale.ts.")
        job_path = f"/api/scale/{board_id}/render/{job['id']}"
        version_diagnosis = ("ERROR: la compu no detecta el reemplazo pedido desde el celular. POR QUÉ: la versión del "
                             "proyecto identifica cuándo releer la cola. CÓMO: compará las respuestas de scale-helper "
                             "y render en server/routes/scale.ts.")
        delivery = self.server.request("GET", f"/api/scale/{board_id}/render")[1]
        heartbeat = f"/api/scale-helper?board={board_id}"
        self.assertTrue(delivery.get("queueVersion"), version_diagnosis)
        self.assertEqual(self.server.request("GET", heartbeat)[1].get("queueVersion"), delivery["queueVersion"], version_diagnosis)
        self.assertEqual(self.server.request("DELETE", f"/api/videos/{vid}")[0], 200, diagnosis)
        self.assertEqual(self.server.request("POST", f"{job_path}/retry", {"vid": vid})[0], 200, diagnosis)
        changed_version = self.server.request("GET", heartbeat)[1].get("queueVersion")
        self.assertNotEqual(changed_version, delivery["queueVersion"], version_diagnosis)
        self.assertEqual(changed_version, self.server.request("GET", f"/api/scale/{board_id}/render")[1]["queueVersion"], version_diagnosis)
        status, claim = self.server.request("POST", f"{job_path}/claim", {"motor": "Claude"})
        self.assertEqual((status, claim["trabajo"]["estado"]), (200, "renderizando"), diagnosis)
        self.assertEqual(self.server.request("POST", f"{job_path}/retry", {"vid": vid}), (200, claim), diagnosis)
        status, body = self.server.request("POST", f"/api/scale/{board_id}/render/{job['id']}/delete")
        self.assertEqual((status, body), (200, {"trabajo": None}))

        # A board row keeps its recipe and code even when its delivered video is in the trash.
        diagnosis = ("ERROR: la versión borrada no se puede generar otra vez. POR QUÉ: la cola todavía conoce su id. "
                     "CÓMO: en server/routes/scale.ts comprobá que el video entregado siga en la biblioteca.")
        delivery = self.new_video_with_file("Versión de prueba")
        variant = {"codigo": "version_a", "piezas": ["H1", "CTA1"], "nombre": "Versión A"}
        sheet["videos"] = [{"code": variant["codigo"], "fuente": "f1", "receta": variant["piezas"], "vid": delivery}]
        self.assertEqual(self.server.request("PUT", f"/api/scale/{board_id}", sheet)[0], 200, diagnosis)
        endpoint = f"/api/scale/{board_id}/render"
        batch = {"fuente": "f1", "lote": [variant]}
        status, original = self.server.request("POST", endpoint, batch)
        self.assertEqual((status, original["creados"]), (200, 1), diagnosis)
        previous = original["trabajos"][0]["id"]
        self.assertEqual(self.server.request("POST", f"{endpoint}/{previous}/done", {"vid": delivery})[0], 200, diagnosis)
        self.assertEqual(self.server.request("DELETE", f"/api/videos/{delivery}")[0], 200, diagnosis)
        self.assertNotIn(delivery, [row["vid"] for row in self.server.request("GET", "/api/videos")[1]], diagnosis)
        status, replacement = self.server.request("POST", endpoint, batch)
        self.assertEqual((status, replacement["creados"]), (200, 1), diagnosis)
        self.assertNotEqual(replacement["trabajos"][0]["id"], previous, diagnosis)
        self.assertEqual(self.server.request("POST", endpoint, batch)[1]["creados"], 0, diagnosis)

        # the errors the page shows as they come
        status, body = self.server.request("POST", f"/api/scale/{board_id}/render", {"fuente": "f1", "piezas": ["H9"]})
        self.assertEqual(status, 400)
        self.assertEqual(body["error"], "La pieza Gancho 9 no existe en este tablero")
        status, body = self.server.request("GET", "/api/scale/no-existe-este")
        self.assertEqual(status, 404, body)
        status, body = self.server.request("DELETE", f"/api/scale/{board_id}")
        self.assertEqual((status, body["ok"]), (200, True))

    def test_studio_keeps_the_files_of_each_piece_even_with_the_same_title_and_version(self):
        """Draw two pieces under the same title, then revise the first one in a private kit."""
        kit = Path(self.enterContext(tempfile.TemporaryDirectory()))
        (kit / ".instalado").write_text(f"kit={kit}\n", encoding="utf-8")
        (kit / "tools").mkdir()
        shutil.copy(Path(TOOLS_DIR, "slides.py"), kit / "tools")
        shutil.copytree(ff.FONTS_DIR, kit / "fonts")
        config = kit / "placas.json"
        message = ("ERROR: una pieza del Estudio pisó archivos de otra. POR QUÉ: dos piezas pueden tener el mismo "
                   "título y versión. CÓMO: reservá una carpeta propia por entrega en tools/studio.py.")

        def draw(text, *arguments):
            config.write_text(json.dumps({"formato": "historias", "placas": [{"texto": [text]}]}), encoding="utf-8")
            result = subprocess.run(
                [sys.executable, os.path.join(TOOLS_DIR, "studio.py"), *arguments], capture_output=True,
                text=True, encoding="utf-8", timeout=90,
                env={**os.environ, "EKIA_HOME": str(kit), "PYTHONPATH": TOOLS_DIR,
                     "PATH": ff.BIN + os.pathsep + os.environ["PATH"], "RELOOP_URL": f"http://127.0.0.1:{self.server.port}"},
            )
            self.assertEqual(result.returncode, 0, f"ERROR: studio.py {arguments[0]} falló. POR QUÉ: no se pudo "
                             f"probar la entrega. CÓMO: revisá tools/studio.py y slides.py. {result.stderr}")
            delivery = json.loads(result.stdout.splitlines()[-1])
            folder = Path(delivery["carpeta"])
            self.assertEqual(Path(json.loads(Path(delivery["config"]).read_text(encoding="utf-8"))["salida"]), folder, message)
            return delivery["eid"], folder

        first_id, first = draw("Primera", "new", config, "--title", "El ensayo")
        original = (first / "placa_01.png").read_bytes()
        _, second = draw("Segunda", "new", config, "--title", "El ensayo")
        self.assertNotEqual(first, second, message)
        _, revised = draw("Corrección", "version", first_id, config, "--change", "Nuevo texto")
        self.assertEqual(len({first, second, revised}), 3, message)
        self.assertEqual((first / "placa_01.png").read_bytes(), original, message)
        self.assertIn("Segunda", (second / "guia.md").read_text(encoding="utf-8"), message)
        self.assertIn("Corrección", (revised / "guia.md").read_text(encoding="utf-8"), message)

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

    def test_a_studio_request_goes_from_the_page_to_the_queue_and_comes_back_as_a_piece(self):
        """What the Studio sends (a new carousel, new stories, a redo) runs through the real queue bridge, and the piece
        that studio.py saves ends up linked to the request. One without its piece must reach the person as a failure."""
        import production_jobs
        import watcher
        repair = ("ERROR: un pedido del Estudio no vuelve como pieza. POR QUÉ: la página, la cola y Claude atento tienen que "
                  "entender lo mismo. CÓMO: revisá STUDIO_JOB en studio-model.ts, production/jobs.ts y tools/production_jobs.py.")
        base = f"http://127.0.0.1:{self.server.port}"
        status, attentive = self.server.request("PUT", "/api/watch", {"enabled": True})
        self.assertEqual(status, 200, attentive)
        self.addCleanup(self.server.request, "PUT", "/api/watch", {"enabled": False})

        def run(job_id, kind, resources, make):
            """Sends the request like the page and runs it like the listener; `make` stands in for Claude and answers the piece."""
            logged = []

            def assistant(_source, prompt, *_rest):
                self.assertIn("studio.py", prompt, repair)
                answer = json.dumps({"event": "complete", "message": "Listo", "outputs": [f"piece:{make()}"]})
                # the real Claude writes its progress line and a comment in the same message as the answer
                return True, f"RELOOP_LISTO: guardar\nYa quedó guardado.\n\n```json\n{answer}\n```", False

            status, created = self.server.request("PUT", f"/api/production/jobs/{job_id}", {
                "projectId": resources[0] if resources else "project:" + job_id, "request": "Tres errores al editar",
                "kind": kind, "resources": resources, "mode": "auto"})
            self.assertEqual(status, 200, f"{repair} {created}")
            production_jobs.run_job({"tipo": "kit", "url": base}, job_id, watcher.http, assistant, logged.append, lambda *_: True)
            return logged, self.server.request("GET", f"/api/production/jobs/{job_id}")[1]

        def new_piece(piece_type):
            status, created = self.server.request("POST", "/api/studio/pieces", {"pieza": {
                "tipo": piece_type, "titulo": "De la cola", "fecha": "2026-12-22",
                "placas": [{"archivo": self.upload_hidden_image(), "mime": "image/jpeg"}]}})
            self.assertEqual(status, 200, created)
            return created["pieza"]["id"]

        pieces = {}
        for job_id, kind, piece_type in (("c" * 24, "carousel", "carrusel"), ("d" * 24, "storySlides", "historias")):
            with self.subTest(kind=kind):
                logged, job = run(job_id, kind, [], lambda: pieces.setdefault(kind, new_piece(piece_type)))
                self.assertEqual((logged, job["state"], job["outputs"]), ([], "completed", [f"piece:{pieces[kind]}"]), repair)

        def redo():
            status, body = self.server.request("POST", f"/api/studio/piece/{pieces['carousel']}/version", {
                "placas": [{"archivo": self.upload_hidden_image(), "mime": "image/jpeg"}], "cambio": "Rehecha"})
            self.assertEqual(status, 200, body)
            return pieces["carousel"]

        logged, job = run("e" * 24, "carousel", [f"piece:{pieces['carousel']}"], redo)
        self.assertEqual((logged, job["state"], job["outputs"]), ([], "completed", [f"piece:{pieces['carousel']}"]), repair)
        _, body = self.server.request("GET", f"/api/studio/piece/{pieces['carousel']}")
        self.assertEqual((body["pieza"]["version"], body["pieza"]["estado"]), (2, "revisar"), repair)

        _, job = run("9" * 24, "carousel", [f"piece:{pieces['carousel']}"], lambda: pieces["carousel"])
        self.assertEqual((job["state"], job["outputs"], job["message"]), ("failed", [], production_jobs.MISSING_VERSION),
                         "ERROR: Un «Hacer de nuevo» sin versión nueva no lo dice. POR QUÉ: la persona cree que está listo o que se "
                         "perdió. CÓMO: el caso complete en reloop/web/src/server/production/jobs.ts y run_job en tools/production_jobs.py.")

        _, job = run("f" * 24, "carousel", [], lambda: "e0000000000")
        self.assertEqual((job["state"], job["outputs"], job["message"]),
                         ("failed", [], production_jobs.MISSING_RESULT), repair)

    def test_the_library_is_the_react_app_and_its_actions_reach_reloop(self):
        """The library (`/biblioteca`, with its `?carpeta=` and `?estado=`) is served by the React app, the old page and its
        scripts are gone, the classic scripts it still loads on demand are there, and the calls it makes reach the real
        server: create a folder, move to it, send to the trash and back, and the 409 while Claude has the video."""
        for route in ("/biblioteca", "/biblioteca?carpeta=abc12345&estado=review"):
            with self.subTest(route=route):
                status, content_type, page = self.server.fetch_text(route)
                self.assertEqual((status, content_type.split(";")[0]), (200, "text/html"), page[:300])
                self.assertIn('src="/reloop-app/reloop-app.js"', page, "ERROR: / no sirve la app de React. POR QUÉ: la "
                              "biblioteca se migró a la app. CÓMO: sumá / a reloop/web/public/app-routes.json.")
                self.assertIn("<title>Biblioteca | Reloop</title>", page)
                self.assertTrue(page.startswith('<!doctype html><html lang="es"><head><script>window.RELOOP_LOCAL=1;'))
                self.assertNotIn("/claude-atento.js", page)   # the app's layout puts the floating button
        status, _, home = self.server.fetch_text("/?carpeta=abc12345&estado=review")
        self.assertEqual(status, 200, home[:300])
        self.assertIn("<title>Hoy | Reloop</title>", home)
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
        for text in ("Tus videos", "Papelera", "¿Qué grabamos?", "Crear variantes con esta carpeta",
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
            self.assertIn("Faro está corrigiendo", body.get("error", ""), "ERROR: el 409 no trae el motivo para la "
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
        for route in ("/", "/biblioteca", "/preproduction", "/scale", "/studio", f"/v/{vid}", "/reloop-app/reloop-app.js"):
            with self.subTest(page=route):   # the app's bundle builds the library's account menu and the video page's ☰
                _, _, page = self.server.fetch_text(route)
                self.assertNotIn("/enlaces", page)
                self.assertNotIn("/youtube", page)

    def test_the_old_spanish_routes_are_gone(self):
        """The API speaks English only (29/11/2026): an old route answers 404, it never keeps working beside the new one."""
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
        for text in ("Tu próximo guion", "Leer mientras grabo", "Pedírselo a Faro"):
            self.assertIn(text, bundle, f"ERROR: la app compilada no trae «{text}». CÓMO: revisá web/src/app/routes/preproduction.")

        script = {"titulo": "Guion de la app", "ganchos": [{"dice": "Arranco fuerte"}], "partes": [{"texto": "Una línea"}],
                  "cierre": "¿Y vos?", "segundos": 30, "estado": "por grabar"}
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

    def test_reorder_script_choices_preserves_metadata_and_rejects_a_stale_drag(self):
        """A move promotes the entire hook. A second editor must refresh before reordering it again."""
        path = "/api/preproduction/scripts/20261226-201029"
        script = {"titulo": "Dos aperturas", "ganchos": [{"dice": "Primera"}],
                  "variantes": [{"dice": "Segunda", "angulo": "Ejemplo", "como_decirlo": "Con pausa"}],
                  "partes": [{"texto": "Desarrollo"}], "cierre": "Final", "cierres_extra": ["Otra pregunta"]}
        status, original = self.server.request("PUT", path, script)
        self.assertEqual(status, 200, original)
        move = {"moveOption": {"group": "hook", "from": 1, "to": 0}, "editado_base": original["editado"]}
        status, saved = self.server.request("POST", path, move)
        self.assertEqual(status, 200, saved)
        self.assertEqual(saved["ganchos"], original["variantes"])
        self.assertEqual(saved["variantes"][0]["dice"], "Primera")
        status, conflict = self.server.request("POST", path, move)
        self.assertEqual(status, 409, conflict)
        status, restored = self.server.request("GET", path)
        self.assertEqual(status, 200, restored)
        self.assertEqual(restored, saved)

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

    def run_preproduction(self, *arguments, kit=None):
        """Runs `tools/preproduction.py` against this test Reloop, with a kit of its own (its backup and its phone door
        are a throwaway folder's, never the real kit's)."""
        if not kit:
            kit = tempfile.mkdtemp(prefix="reloop-integration-kit-")
            self.addCleanup(shutil.rmtree, kit, ignore_errors=True)
        return subprocess.run([sys.executable, os.path.join(TOOLS_DIR, "preproduction.py"), *arguments], capture_output=True,
                              text=True, encoding="utf-8", errors="replace", timeout=120,
                              env={**os.environ, "PYTHONIOENCODING": "utf-8", "EKIA_HOME": kit,
                                   "RELOOP_URL": f"http://127.0.0.1:{self.server.port}"})

    def test_preflight_reports_card_warnings_without_writing_the_script(self):
        verifier_kit = Path(self.enterContext(tempfile.TemporaryDirectory()))
        verifier = verifier_kit / "verification" / "lint_script.py"
        verifier.parent.mkdir()
        verifier.write_text('print(\'{"errors":[],"warnings":["Lectura pendiente"],"fingerprint":"prueba"}\')', encoding="utf-8")
        (verifier_kit / ".instalado").write_text(f"kit={verifier_kit}\n", encoding="utf-8")
        script_path = verifier_kit / "guion.json"
        notes_path = verifier_kit / "review.json"
        notes_path.write_text("{}", encoding="utf-8")
        script_id = "20261228-150000"
        script_url = f"/api/preproduction/scripts/{script_id}"
        source = {
            "titulo": "Dos anuncios", "intencion": "educar", "forma": "comparacion", "pedido": {"tipo": "ninguno"},
            "gancho": {"dice": "Mirá las dos ofertas.", "placa": "¿Ves el cambio?"},
            "ganchos_extra": [{"dice": "Compará estos anuncios.", "placa": "Esto ocupa más lugar del que entra en una placa"}],
            "lineas": ["El segundo pierde la condición."],
        }
        script_path.write_text(json.dumps(source, ensure_ascii=False), encoding="utf-8")
        arguments = ("save", str(script_path), "--id", script_id, "--review", str(notes_path))
        preview_issue = ("ERROR: save --check no devolvió todos los avisos. POR QUÉ: las placas se corrigen "
                         "antes de guardar. CÓMO: revisá local_script_checks y preview_report en tools/preproduction.py.")
        save_issue = ("ERROR: el guardado falló o perdió un aviso. POR QUÉ: la misma placa debe conservar su aviso "
                      "al escribir. CÓMO: revisá save en tools/preproduction.py.")
        hook_issue = ("ERROR: hook --check informó mal la placa nueva. POR QUÉ: quien edita necesita identificar "
                      "la apertura que está agregando. CÓMO: revisá add_hook en tools/preproduction.py.")
        preview = self.run_preproduction(*arguments, "--check", kit=verifier_kit)
        self.assertEqual(preview.returncode, 0, preview_issue + "\n" + preview.stdout + preview.stderr)
        self.assertEqual(self.server.request("GET", script_url)[0], 404,
                         "ERROR: save --check creó el guion. POR QUÉ: es una comprobación sin escritura. "
                         "CÓMO: revisá el retorno antes del PUT en save de tools/preproduction.py.")
        report = json.loads(preview.stdout)
        self.assertEqual(report["warnings"], [
            "Lectura pendiente",
            "la placa del gancho 1 lleva «¿» o «¡»: en pantalla van sin",
            "la placa del gancho 2 es larga: 2 líneas de hasta unas 22 letras",
        ], preview_issue)

        saved = self.run_preproduction(*arguments, kit=verifier_kit)
        self.assertEqual(saved.returncode, 0, save_issue + "\n" + saved.stdout + saved.stderr)
        for warning in report["warnings"]:
            self.assertIn(warning, saved.stdout + saved.stderr, save_issue)

        status, original = self.server.request("GET", script_url)
        self.assertEqual(status, 200, save_issue)
        hook = self.run_preproduction("hook", script_id, "--says", "Encontrá la condición.",
                                      "--card", "Cambio de oferta<br>Se perdió la condición", "--check",
                                      kit=verifier_kit)
        self.assertEqual(hook.returncode, 0, hook_issue + "\n" + hook.stdout + hook.stderr)
        self.assertEqual(json.loads(hook.stdout)["warnings"], ["Lectura pendiente"], hook_issue)
        hook = self.run_preproduction("hook", script_id, "--says", "Encontrá la condición.",
                                      "--card", "¡Se perdió la condición!", "--check", kit=verifier_kit)
        self.assertEqual(hook.returncode, 0, hook_issue + "\n" + hook.stdout + hook.stderr)
        self.assertEqual(json.loads(hook.stdout)["warnings"], [
            "Lectura pendiente",
            "la placa del gancho 3 lleva «¿» o «¡»: en pantalla van sin",
        ], hook_issue)
        self.assertEqual(self.server.request("GET", script_url), (200, original),
                         "ERROR: hook --check modificó el guion. POR QUÉ: el aviso se consulta antes de editar. "
                         "CÓMO: revisá el retorno antes de post_script_edit en tools/preproduction.py.")

    def test_pace_examples_keep_whole_words_inside_the_range_at_the_saved_rate(self):
        # 25 words in 9.71 s give 2.57466... words/s. Using the unrounded measurement adds one word at both maxima.
        words = [{"word": f"dato{index}", "start": round(index * 0.39, 2), "end": round(index * 0.39 + 0.3, 2)}
                 for index in range(25)]
        path = os.path.join(self.workspace, "spoken.words.json")
        with open(path, "w", encoding="utf-8") as file:
            json.dump(words, file)
        self.addCleanup(self.server.request, "DELETE", "/api/preproduction/pace")

        measured = self.run_preproduction("pace", path)

        self.assertEqual(measured.returncode, 0, measured.stderr)
        _, saved = self.server.request("GET", "/api/preproduction")
        self.assertEqual(saved["ritmo"]["valor"], 2.57, saved["ritmo"])
        self.assertEqual([line.strip() for line in measured.stdout.splitlines() if line.strip().startswith("Para ")], [
            "Para 30 s · rango orientativo 25–35 s · 65–89 palabras",
            "Para 60 s · rango orientativo 50–70 s · 129–179 palabras",
        ], "ERROR: los ejemplos de ritmo no coinciden con el rango. POR QUÉ: una palabra más excede el máximo. "
           "CÓMO: usá el ritmo guardado y redondeá hacia adentro en tools/preproduction.py.\n" + measured.stdout)

    def test_save_keeps_a_single_explanation_and_a_short_closing(self):
        script_id = "20261220-100000"
        explanation = ("Si querés saber por qué cambió el resultado, compará el primer pedido con el segundo "
                       "y fijate qué información nueva aparece.")
        script = {"titulo": "Prueba", "intencion": "educar", "forma": "demo", "pedido": {"tipo": "pregunta"},
                  "gancho": "¿Viste el cambio?", "lineas": [explanation], "cierre": "¿Qué harías vos?",
                  "segundos": 10}
        script_file = os.path.join(self.workspace, "one-version.json")
        with open(script_file, "w", encoding="utf-8") as file:
            json.dump(script, file)

        saved = self.run_preproduction("save", script_file, "--id", script_id)

        self.assertEqual(saved.returncode, 0, "ERROR: no se guardó un guion de una sola línea. POR QUÉ: un cuerpo "
                         "breve también puede estar completo. CÓMO: revisá save en tools/preproduction.py. " + saved.stderr)
        self.assertIn("27 palabras ≈ 0:10 a tu ritmo", saved.stdout)
        self.assertNotIn("⚠", saved.stdout)
        _, stored = self.server.request("GET", f"/api/preproduction/scripts/{script_id}")
        self.assertEqual(stored["estado"], "en revisión", "ERROR: el alta quedó habilitada para grabar. "
                         "POR QUÉ: guardar sin estado no expresa una decisión. CÓMO: revisá save y scriptState.")
        self.assertEqual(([part["texto"] for part in stored["partes"]], stored["cierre"]),
                         ([explanation], "¿Qué harías vos?"), stored)

    def test_review_between_the_kit_and_both_script_editors(self):
        """The private preflight and the owner's per-phrase feedback are separate data."""
        script_id = "20261221-121510"
        path = f"/api/preproduction/scripts/{script_id}"
        script_file = os.path.join(self.workspace, "review.json")
        script = {"titulo": "Biblioteca", "gancho": "¿Ya elegiste un libro?", "lineas": ["Buscá tu tarjeta."],
                  "estado": "en revisión", "intencion": "educar", "forma": "demo", "pedido": {"tipo": "ninguno"}}
        issue = ("ERROR: el kit y Reloop no ven la misma revisión. POR QUÉ: la persona debe poder revisar antes de "
                 "grabar. CÓMO: comprobá estado, editado_base y phraseReviews en el contrato de preproducción.")
        with open(script_file, "w", encoding="utf-8") as file:
            json.dump(script, file)
        saved = self.run_preproduction("save", script_file, "--id", script_id)
        self.assertEqual(saved.returncode, 0, saved.stderr)
        listed = self.run_preproduction("list")
        self.assertEqual(listed.returncode, 0, listed.stderr)
        self.assertIn("en revisión", next(line for line in listed.stdout.splitlines() if script_id in line), issue)
        rejected = self.run_preproduction("recorded", script_id)
        self.assertNotEqual(rejected.returncode, 0, issue)
        self.assertIn("Listo para grabar", rejected.stderr, issue)
        _, draft = self.server.request("GET", path)
        self.assertEqual(draft["estado"], "en revisión", issue)
        update = {"editado_base": draft["editado"], "phraseReview": {"id": "body-1", "vote": "up"}}
        status, voted = self.server.request("POST", path, update)
        self.assertEqual(status, 200, issue)
        update["phraseReview"] = {"id": "body-1", "vote": "down"}
        self.assertEqual(self.server.request("POST", path, update)[0], 409, issue)
        update["editado_base"] = voted["editado"]
        self.assertEqual(self.server.request("POST", path, update)[0], 200, issue)
        shown = self.run_preproduction("show", script_id)
        self.assertEqual(shown.returncode, 0, shown.stderr)
        self.assertIn("en revisión", shown.stdout.splitlines()[0], issue)
        document = json.loads(shown.stdout[shown.stdout.index("\n{"):])
        self.assertEqual(document["phraseReviews"], {"body-1": {"vote": "down"}}, issue)
        self.assertNotIn("review", document, issue)

    def test_commands_follow_the_saved_duration_when_replacing_a_script(self):
        script_id = "20261220-101500"
        script_file = os.path.join(self.workspace, "duration.json")
        script = {"titulo": "Turnos", "gancho": "¿Quedan lugares?", "lineas": ["Mirá la agenda."],
                  "intencion": "educar", "forma": "demo", "pedido": {"tipo": "ninguno"}}
        for step, fields, expected in (("new", {}, 0), ("set", {"segundos": 30}, 30),
                                       ("keep", {}, 30), ("clear", {"segundos": 0}, 0)):
            with open(script_file, "w", encoding="utf-8") as file:
                json.dump({**script, **fields}, file)

            saved = self.run_preproduction("save", script_file, "--id", script_id)
            added = self.run_preproduction("hook", script_id, "--says", "Se liberó un turno.")
            for command, result in (("save", saved), ("hook", added)):
                with self.subTest(step=step, command=command):
                    self.assertEqual(result.returncode, 0, result.stderr)
                    self.assertIn("apertura ≈", result.stdout)
                    self.assertIn("rango orientativo 25–35 s" if expected else "duración libre", result.stdout,
                                  "ERROR: el objetivo difiere del guardado. POR QUÉ: omitirlo conserva el anterior "
                                  "y cero lo quita. CÓMO: usá la respuesta de Reloop en tools/preproduction.py.")
                    self.assertEqual("por debajo del rango" in result.stdout, bool(expected), result.stdout)
            _, stored = self.server.request("GET", f"/api/preproduction/scripts/{script_id}")
            self.assertEqual(stored["segundos"], expected,
                             "ERROR: cambió la referencia del guion. POR QUÉ: el rango solo orienta la lectura. "
                             "CÓMO: conservá segundos al guardar y sumar ganchos en tools/preproduction.py.")
            listed = self.run_preproduction("list")
            shown = self.run_preproduction("show", script_id)
            self.assertEqual((listed.returncode, shown.returncode), (0, 0), listed.stderr + shown.stderr)
            row = next(line for line in listed.stdout.splitlines() if script_id in line)
            for command, label in (("list", row), ("show", shown.stdout.splitlines()[0])):
                with self.subTest(step=step, command=command):
                    self.assertIn("rango orientativo 25–35 s" if expected else "duración libre", label,
                                  "ERROR: la duración se muestra mal en el guion. POR QUÉ: sin objetivo, la "
                                  "duración es libre. CÓMO: revisá list y show en tools/preproduction.py.")

    def test_opening_report_omits_a_plate_that_would_truncate_the_dialogue(self):
        spoken = "Compará estos dos textos y buscá la condición del descuento."
        explicit = "SOLO LOS SELECCIONADOS"
        for script_id, card in (("20261230-223001", ""), ("20261230-223002", explicit)):
            with self.subTest(card=card):
                route = f"/api/preproduction/scripts/{script_id}"
                opening = {"dice": spoken, "tomas": [{"accion": "Señalá el texto."}]}
                if card:
                    opening["placa"] = card
                draft = {"titulo": "Dos textos", "ganchos": [opening],
                         "partes": [{"texto": "Solo cambia la condición."}]}

                status, saved = self.server.request("PUT", route, draft)
                self.assertEqual(status, 200, saved)
                result = self.run_preproduction("opening", script_id, "--json")

                self.assertEqual(result.returncode, 0, result.stderr)
                diagnostic = ("ERROR: el informe convirtió un recorte de la voz en una placa. "
                              "POR QUÉ: la primera imagen debe reflejar lo planeado. "
                              "CÓMO: revisá el guardado de la apertura principal.")
                self.assertEqual(saved["ganchos"][0]["dice"], spoken, diagnostic)
                self.assertEqual(saved["ganchos"][0]["placa"], card, diagnostic)
                first = json.loads(result.stdout)["openings"][0]["moments"][0]
                self.assertEqual((first["card"], first["action"]), (card, "Señalá el texto."), diagnostic)

    def test_save_times_each_opening_with_the_same_body_and_chosen_closing(self):
        """Three recordings can have different lengths. The card, shots and optional closing are not spoken twice."""
        pace_path = "/api/preproduction/pace"
        status, pace = self.server.request("PUT", pace_path, {"valor": 2, "fuente": "prueba"})
        self.assertEqual(status, 200, pace)
        self.addCleanup(self.server.request, "DELETE", pace_path)
        long_hook = ("Ayer llegó un pedido y lo anoté en una hoja. Cuando quise buscarlo, había desaparecido. "
                     "Entonces abrí la agenda y encontré la copia que se había guardado sin darme cuenta.")
        script = {"titulo": "Pedidos", "segundos": 10, "intencion": "educar", "forma": "demo",
                  "pedido": {"tipo": "guardar"},
                  "gancho": "¡Mirá esto!",
                  "ganchos_extra": [{"dice": "Se <em>perdió</em> el pedido. ¿Qué quedó anotado en la agenda?",
                                     "placa": "Pedido perdido", "tomas": [{"dice": "Se perdió el pedido."}]}, long_hook],
                  "lineas": ["Mirá el pedido original.", "Ahora compará los detalles."],
                  "cierre": "Guardá esto.", "cierres_extra": ["Guardalo para el próximo pedido."]}
        script_file = os.path.join(self.workspace, "openings.json")
        with open(script_file, "w", encoding="utf-8") as file:
            json.dump(script, file)

        saved = self.run_preproduction("save", script_file, "--id", "20261220-120000")

        self.assertEqual(saved.returncode, 0, saved.stderr)
        self.assertEqual([line.strip() for line in saved.stdout.splitlines() if line.strip().startswith("G")], [
            "G1 · apertura ≈ 1,0 s · total 12 palabras ≈ 0:06",
            "G2 · apertura ≈ 5,0 s · total 20 palabras ≈ 0:10",
            "G3 · apertura ≈ 15,0 s · total 40 palabras ≈ 0:20",
        ], "ERROR: las tres duraciones no coinciden con lo que se graba. POR QUÉ: cada versión usa una apertura, "
           "el cuerpo y un cierre. CÓMO: revisá el cálculo de save en tools/preproduction.py.\n" + saved.stdout)

    def test_hook_times_the_primary_and_both_alternatives_after_adding_one(self):
        script_id = "20261220-130000"
        path = f"/api/preproduction/scripts/{script_id}"
        self.server.request("PUT", "/api/preproduction/pace", {"valor": 2})
        self.addCleanup(self.server.request, "DELETE", "/api/preproduction/pace")
        script = {"titulo": "Otra prueba", "segundos": 5, "ritmo": 3, "intencion": "vender",
                  "ganchos": [{"dice": "Mirá."}],
                  "partes": [{"texto": "Primero el pedido."}, {"texto": "Ahora el resultado."}],
                  "variantes": [{"dice": "¿Y ahora?"}], "cierre": "Guardalo."}
        status, created = self.server.request("PUT", path, script)
        self.assertEqual(status, 200, created)

        added = self.run_preproduction("hook", script_id, "--says", "¿[Resultado]? Tocá acá.")

        self.assertEqual(added.returncode, 0, added.stderr)
        self.assertEqual([line.strip() for line in added.stdout.splitlines() if line.strip().startswith("G")], [
            "G1 · apertura ≈ 0,5 s · total 8 palabras ≈ 0:04",
            "G2 · apertura ≈ 1,0 s · total 9 palabras ≈ 0:05",
            "G3 · apertura ≈ 1,5 s · total 10 palabras ≈ 0:05",
        ], "ERROR: la duración de las aperturas es incorrecta. POR QUÉ: cada versión incluye el cuerpo una vez. "
           "CÓMO: revisá add_hook en tools/preproduction.py.\n" + added.stdout)
        self.assertIn("rango orientativo 4–6 s", added.stdout)
        self.assertNotIn("del rango", added.stdout, "ERROR: se marcó una versión de 4 s para una referencia de 5 s. "
                         "POR QUÉ: el mínimo está incluido. CÓMO: revisá los límites en tools/preproduction.py.")
        self.assertNotIn("todavía no lo medimos", added.stdout)
        self.assertIn("[story.cta-first] gancho 3 ≈ 0.5 s", added.stdout,
                      "ERROR: falta el aviso del gancho que se agregó. POR QUÉ: la revisión tiene que señalar la "
                      "versión y el segundo correctos. CÓMO: revisá add_hook en tools/preproduction.py.")
        self.assertIn("G3 conserva «[Resultado]» de la plantilla", added.stdout)
        _, stored = self.server.request("GET", path)
        self.assertEqual([item["dice"] for item in stored["ganchos"] + stored["variantes"]],
                         ["Mirá.", "¿Y ahora?", "¿[Resultado]? Tocá acá."], stored)

    def test_save_counts_only_filled_options_and_keeps_the_last_one_after_gaps(self):
        script_id = "20261220-141500"
        document = {"titulo": "Prueba", "cierre": "¿Qué harías vos?",
                    "cierres_extra": ["¿Y ahora?", None, "  ", "¿Qué cambiarías?"],
                    "gancho": "Mirá.", "ganchos_extra": [None, "Otra opción.", "", "La última opción."],
                    "lineas": ["Probalo."]}
        script_file = os.path.join(self.workspace, "gaps.json")
        with open(script_file, "w", encoding="utf-8") as file:
            json.dump(document, file)

        saved = self.run_preproduction("save", script_file, "--id", script_id)

        self.assertEqual(saved.returncode, 0, "ERROR: se contaron huecos como opciones. POR QUÉ: una entrada "
                         "vacía no ocupa un lugar. CÓMO: revisá simple_to_full en tools/preproduction.py. " + saved.stderr)
        _, stored = self.server.request("GET", f"/api/preproduction/scripts/{script_id}")
        self.assertEqual([hook["dice"] for hook in stored["ganchos"]], ["Mirá."], stored)
        self.assertEqual([hook["dice"] for hook in stored["variantes"]], ["Otra opción.", "La última opción."], stored)
        self.assertEqual(stored["cierres_extra"], ["¿Y ahora?", "¿Qué cambiarías?"], stored)

    def test_a_script_made_from_an_idea_is_linked_to_it(self):
        """«Crear guion» on Ideas (30/11/2026): the request Guiones copies carries the idea's id, Claude puts it in the
        guion.json as `idea_id`, `preproduction.py save` sends it, and the page reads the script linked to its idea (the
        scripts list has `idea_id`) with the idea «doing». An idea that is not there stops the save with its message."""
        status, idea = self.server.request("POST", "/api/ideas", {"title": "Pedido vago vs. pedido claro"})
        self.assertEqual(status, 200, idea)
        script = {"titulo": "Pedido vago contra claro", "segundos": 30, "idea": "Pedido vago vs. pedido claro",
                  "idea_id": idea["id"], "gancho": "Si le pedís así a la IA, te va a contestar cualquier cosa.",
                  "lineas": ["Mirá este pedido vago.", "Ahora mirá este claro."], "cierre": "¿Cuál de los dos sos?"}
        script_file = os.path.join(self.workspace, "guion-desde-idea.json")
        with open(script_file, "w", encoding="utf-8") as file:
            json.dump(script, file, ensure_ascii=False)
        saved = self.run_preproduction("save", script_file, "--id", "20261130-140000")
        self.assertEqual(saved.returncode, 0, saved.stdout + saved.stderr)
        status, listed = self.server.request("GET", "/api/preproduction")
        row = next(one for one in listed["guiones"] if one["id"] == "20261130-140000")
        self.assertEqual(row.get("idea_id"), idea["id"], "ERROR: el guion no recuerda de qué idea salió. POR QUÉ: la página "
                         "Ideas muestra «Guion: …» con eso. CÓMO: idea_id en newScript y scriptSummary "
                         "(reloop/web/src/server/storage/preproduction.ts).")
        status, ideas = self.server.request("GET", "/api/ideas")
        self.assertEqual(next(one for one in ideas["ideas"] if one["id"] == idea["id"])["status"], "doing",
                         "ERROR: la idea no pasó a «En curso» al crear su guion. CÓMO: startIdeaForScript en "
                         "reloop/web/src/server/storage/ideas.ts.")

        script["idea_id"] = "000000000000"
        with open(script_file, "w", encoding="utf-8") as file:
            json.dump(script, file, ensure_ascii=False)
        refused = self.run_preproduction("save", script_file, "--id", "20261130-150000")
        self.assertNotEqual(refused.returncode, 0, refused.stdout)
        self.assertIn("no existe", refused.stdout + refused.stderr)
        self.assertEqual(self.server.request("GET", "/api/preproduction/scripts/20261130-150000")[0], 404)

    def test_script_caption_and_resource_files_reach_the_page_and_download(self):
        """Save a relative file, edit its caption and resources, and check downloads and missing-file errors."""
        pdf_bytes = b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n"
        with open(os.path.join(self.workspace, "guia.pdf"), "wb") as file:
            file.write(pdf_bytes)
        script = {"titulo": "Guion con recursos", "segundos": 30, "gancho": "Mirá esto antes de grabar.",
                  "lineas": ["Una línea del medio.", "Otra línea para cerrar la idea."], "cierre": "¿Y vos?",
                  "pedido": {"tipo": "comenta", "palabra": "GUIA", "que": "la guía en PDF"},
                  "descripcion": "Una guía para grabar. 📷 #Grabación",
                  "recursos": {"archivos": ["guia.pdf"], "mensaje": "Acá está la guía.", "pregunta": "¿Qué te pareció?"}}
        script_file = os.path.join(self.workspace, "guion-con-recursos.json")
        with open(script_file, "w", encoding="utf-8") as file:
            json.dump(script, file, ensure_ascii=False)
        script_id = "20261208-100000"
        saved = self.run_preproduction("save", script_file, "--id", script_id)
        self.assertEqual(saved.returncode, 0, saved.stdout + saved.stderr)

        status, stored = self.server.request("GET", f"/api/preproduction/scripts/{script_id}")
        self.assertEqual(status, 200, stored)
        self.assertEqual(stored["descripcion"], script["descripcion"], stored)
        self.assertEqual((stored["recursos"]["mensaje"], stored["recursos"]["pregunta"]), ("Acá está la guía.", "¿Qué te pareció?"))
        self.assertEqual(len(stored["recursos"]["archivos"]), 1, stored["recursos"])
        file_entry = stored["recursos"]["archivos"][0]
        self.assertEqual((file_entry["nombre"], file_entry["tipo"], file_entry["bytes"]), ("guia.pdf", "application/pdf", len(pdf_bytes)))

        status, headers, body = self.server.fetch_bytes(f"/api/preproduction/scripts/{script_id}/files/{file_entry['id']}?download=1")
        self.assertEqual((status, body), (200, pdf_bytes), "ERROR: el archivo no se descarga igual que se subió. POR QUÉ: la página y el celu lo bajan de esta ruta. CÓMO: revisá reloop/web/src/server/routes/preproduction.ts.")
        self.assertEqual(headers.get("content-type"), "application/pdf")
        self.assertEqual(headers.get("x-content-type-options"), "nosniff")
        self.assertIn("attachment", headers.get("content-disposition", ""))
        self.assertIn("guia.pdf", headers.get("content-disposition", ""))

        again = self.run_preproduction("save", script_file, "--id", script_id)
        self.assertEqual(again.returncode, 0, again.stdout + again.stderr)
        _, stored_again = self.server.request("GET", f"/api/preproduction/scripts/{script_id}")
        self.assertEqual([one["id"] for one in stored_again["recursos"]["archivos"]], [file_entry["id"]],
                         "ERROR: guardar dos veces duplicó el archivo. POR QUÉ: el id sale del contenido. CÓMO: fileIdOf en script-files.ts.")

        # Change only the caption and resources without replacing the lines.
        extra_file = os.path.join(self.workspace, "plantilla.pdf")
        with open(extra_file, "wb") as file:
            file.write(pdf_bytes + b"%otra\n")
        recording_file = os.path.join(self.workspace, "recording.json")
        with open(recording_file, "w", encoding="utf-8") as file:
            json.dump({"descripcion": "Una guía paso a paso. 📷 #Grabación",
                       "recursos": {"archivos": ["guia.pdf", "plantilla.pdf"], "pregunta": "¿Cuál usás?"}}, file, ensure_ascii=False)
        completed = self.run_preproduction("recording", script_id, recording_file)
        self.assertEqual(completed.returncode, 0, completed.stdout + completed.stderr)
        _, completed_script = self.server.request("GET", f"/api/preproduction/scripts/{script_id}")
        self.assertEqual(completed_script["descripcion"], "Una guía paso a paso. 📷 #Grabación", completed_script)
        self.assertEqual((completed_script["recursos"]["mensaje"], completed_script["recursos"]["pregunta"]), ("Acá está la guía.", "¿Cuál usás?"))
        self.assertEqual(len(completed_script["recursos"]["archivos"]), 2)
        self.assertEqual((completed_script["partes"], completed_script["cierre"]), (stored["partes"], stored["cierre"]),
                         "ERROR: «recording» cambió las líneas del guion. POR QUÉ: solo completa la descripción y los recursos. CÓMO: save_recording en tools/preproduction.py.")
        missing = self.run_preproduction("recording", "20261208-999999", recording_file)
        self.assertNotEqual(missing.returncode, 0, missing.stdout)
        self.assertIn("20261208-999999", missing.stdout + missing.stderr)

        script["recursos"]["archivos"] = ["no-esta.pdf"]
        with open(script_file, "w", encoding="utf-8") as file:
            json.dump(script, file, ensure_ascii=False)
        refused = self.run_preproduction("save", script_file, "--id", "20261208-110000")
        self.assertNotEqual(refused.returncode, 0, refused.stdout)
        self.assertIn("no-esta.pdf", refused.stdout + refused.stderr)
        self.assertEqual(self.server.request("GET", "/api/preproduction/scripts/20261208-110000")[0], 404)

        status, _, _ = self.server.fetch_bytes(f"/api/preproduction/scripts/{script_id}/files/{'0' * 32}")
        self.assertEqual(status, 404)

    def test_the_numbers_of_a_reel_reach_claude_next_to_the_script_it_came_from(self):
        """Only an opening heard in the actual published video can be credited with its measurements."""
        script_id = "20261222-160000"
        script = {"titulo": "La multa", "intencion": "vender", "forma": "caso", "pedido": {"tipo": "ninguno"},
                  "gancho": {"dice": "Te llegó una multa.", "como_decirlo": "Serio, sin sonreír"},
                  "ganchos_extra": ["¿Ya la pagaste?"], "lineas": ["Mirá la fecha."]}
        script_file = os.path.join(self.workspace, "guion-con-numeros.json")
        with open(script_file, "w", encoding="utf-8") as file:
            json.dump(script, file, ensure_ascii=False)
        saved = self.run_preproduction("save", script_file, "--id", script_id)
        self.assertEqual(saved.returncode, 0, saved.stdout + saved.stderr)
        vid = self.new_video_with_file("Reel de la multa")
        _, session = self.server.request("GET", f"/api/recording/{script_id}")
        status, linked = self.server.request("POST", f"/api/recording/{script_id}",
                                             {"action": "video", "videoId": vid, "linked": True, "version": session["version"]})
        self.assertEqual(status, 200, linked)
        status, measured = self.server.request("PUT", f"/api/outcomes/{vid}", {"revision": 0, "values": {"views": 1234, "saves": 9}})
        self.assertEqual(status, 200, measured)
        missing = self.run_preproduction("learnings")
        reason = ("ERROR: se atribuyeron resultados sin verificar la apertura. POR QUÉ: una toma puede incluir varias. "
                  "CÓMO: contrastá el comienzo con GET /api/meta en tools/reel_learnings.py.")
        self.assertNotIn("G1: Te llegó una multa.", missing.stdout, reason)
        self.assertIn("Gancho sin confirmar", missing.stdout, reason)
        status, meta = self.server.request("PATCH", f"/api/meta/{vid}", {"tx": {"segments": [
            {"s": 0, "e": 1, "t": "Te llegó"}, {"s": 1, "e": 4, "t": "una multa. Mirá la fecha."}]}})
        self.assertEqual(status, 200, meta)
        learned = self.run_preproduction("learnings")
        self.assertEqual(learned.returncode, 0, learned.stdout + learned.stderr)
        self.assertNotIn("¿Ya la pagaste?", learned.stdout, reason)
        for expected in ("Reel de la multa", "Vender · Caso real · Sin pedido", "G1: Te llegó una multa.",
                         "Reproducciones: 1.234", "Guardados: 9", "Sin perfil"):
            self.assertIn(expected, learned.stdout, "ERROR: learnings no le cuenta a Claude cómo le fue a un reel. POR QUÉ: lo lee "
                          "antes de proponer otro guion. CÓMO: revisá tools/reel_learnings.py y readAsset en "
                          "reloop/web/src/server/production/asset-readers.ts.")
        self.assertIn("🎭 Serio, sin sonreír", self.run_preproduction("show", script_id).stdout)

    def reviewed_script(self, script_id):
        kit = Path(self.workspace, f"learning-kit-{script_id}")
        verifier = kit / "verification" / "lint_script.py"
        verifier.parent.mkdir(parents=True)
        verifier.write_text('print(\'{"errors":[],"warnings":[],"fingerprint":"ok"}\')', encoding="utf-8")
        (kit / ".instalado").write_text(f"kit={kit}\n", encoding="utf-8")
        script = dict(titulo="Mensajes de clientes", intencion="educar", forma="demo", pedido={"tipo": "ninguno"},
                      gancho="Mirá el adjunto.", ganchos_extra=["¿Cinco audios para un dato?"],
                      lineas=["Ordená los mensajes."], profile="tienda", audience={"viewer": "Persona de prueba"})
        review = dict(scope="reach", topic="Audios de clientes", need="Reunir datos dispersos", proofs={"secret": "interna"},
                      openings=[dict(emotion="alivio", pattern={"motive": "accion"}),
                                dict(emotion="sorpresa", pattern={"motive": "contraste"})])
        source, notes = kit / "script.json", kit / "notes.json"
        source.write_text(json.dumps(script), encoding="utf-8")
        notes.write_text(json.dumps(review), encoding="utf-8")
        saved = self.run_preproduction("save", str(source), "--id", script_id, "--review", str(notes), kit=kit)
        self.assertEqual(saved.returncode, 0, saved.stderr)
        return kit

    def test_reel_feedback_uses_rules_from_its_workspace(self):
        """An actual exported review must point to the project's own rules, including on a clean computer."""
        kit = Path(self.enterContext(tempfile.TemporaryDirectory())).resolve()
        workspace = kit / "edición del equipo"
        skill = workspace / ".agents/skills/editar-reels/SKILL.md"
        skill.parent.mkdir(parents=True)
        rules = workspace / "skill-rules/editar-reels.md"
        rules.parent.mkdir()
        rules.write_text("# Edición", encoding="utf-8")
        skill.write_text("## Mis reglas\n- Leer `skill-rules/editar-reels.md`.", encoding="utf-8")
        video = self.new_video("Edición vertical")
        status, body = self.server.request("PATCH", f"/api/meta/{video}", {"skill": "reel"})
        self.assertEqual(status, 200, body)
        result = subprocess.run(
            [sys.executable, os.path.join(TOOLS_DIR, "reloop.py"), "feedback", video, kit / "review"],
            cwd=kit, capture_output=True, text=True, encoding="utf-8", timeout=60,
            env={**os.environ, "HOME": str(kit), "USERPROFILE": str(kit), "EKIA_HOME": str(kit),
                 "RELOOP_FARO_TASK": "1", "RELOOP_FARO_WORKSPACE": str(workspace),
                 "RELOOP_URL": f"http://127.0.0.1:{self.server.port}"})
        message = ("ERROR: feedback perdió la guía del reel. POR QUÉ: una corrección debe llegar al proyecto activo. "
                   "CÓMO: revisá la ruta de aprendizaje de tools/reloop.py.")
        self.assertEqual(result.returncode, 0, f"{message} {result.stderr}")
        report = (kit / "review/feedback.md").read_text(encoding="utf-8")
        self.assertIn(str(rules), report, message)
        self.assertNotIn("no encontré ese archivo", report, message)

    def test_editorial_feedback_credits_only_the_confirmed_profile_and_opening(self):
        """Go from a verified save through a real recording link and outcomes to the next writing brief."""
        script_id = "20261225-181020"
        kit = self.reviewed_script(script_id)
        vid = self.new_video_with_file("Audios dispersos")
        _, session = self.server.request("GET", f"/api/recording/{script_id}")
        status, linked = self.server.request("POST", f"/api/recording/{script_id}",
                                             {"action": "video", "videoId": vid, "linked": True, "version": session["version"]})
        self.assertEqual(status, 200, linked)
        status, meta = self.server.request("PATCH", f"/api/meta/{vid}", {"tx": {"segments": [
            {"s": 0, "e": 4, "t": "Cinco audios para un dato. Ordená los mensajes."}]}})
        self.assertEqual(status, 200, meta)
        status, result = self.server.request("PUT", f"/api/outcomes/{vid}",
                                             {"revision": 0, "values": {"views": 720, "reach": 502, "shares": 0}})
        self.assertEqual(status, 200, result)
        reason = ("ERROR: se perdió la relación de la publicación con su cuenta y apertura. "
                  "POR QUÉ: la siguiente idea necesita evidencia de la misma marca. "
                  "CÓMO: revisá la ficha local y el filtro de preproduction.py learnings.")
        learned = self.run_preproduction("learnings", "--profile", "tienda", kit=kit)
        self.assertEqual(learned.returncode, 0, reason + learned.stderr)
        for expected in ("Alcance", "Audios de clientes", "G2: ¿Cinco audios para un dato?", "sorpresa", "contraste",
                         "Compartidos: 0", "Cuentas alcanzadas: 502"):
            self.assertIn(expected, learned.stdout, reason)
        for private in ("Mirá el adjunto", "Persona de prueba", "interna"):
            self.assertNotIn(private, learned.stdout, reason)
        other = self.run_preproduction("learnings", "--profile", "otra", "--json", kit=kit)
        self.assertEqual(other.returncode, 0, other.stderr)
        self.assertEqual(json.loads(other.stdout)["groups"], [], reason)
        self.assertNotIn("Audios", other.stdout, reason)

    def test_editorial_feedback_survives_a_new_script_edit_after_upload(self):
        """The reviewed cut is a new video ID, independent of raw recordings or later script edits."""
        script_id = "20261225-185050"
        kit = self.reviewed_script(script_id)
        video = kit / "sintetico.mp4"
        transcript = kit / "sintetico.words.json"
        subprocess.run([ff.ffmpeg(), "-nostdin", "-v", "error", "-f", "lavfi", "-i", "color=s=96x144:d=3:r=25",
                        "-threads", "1", "-c:v", "libx264", video], timeout=30, check=True)
        words = "Cinco audios para un dato. Ordená los mensajes.".split()
        transcript.write_text(json.dumps([dict(word=word, start=index / 4, end=(index + 1) / 4)
                                          for index, word in enumerate(words)]), encoding="utf-8")
        result = run_reloop(self, "upload", str(video), "--title", "Versión final", "--transcript", str(transcript),
                            "--script-id", script_id, kit=kit)
        reason = ("ERROR: se perdió el gancho de la edición entregada. POR QUÉ: el crudo y la entrega tienen IDs diferentes. "
                  "CÓMO: revisá el vínculo privado de reloop.py upload --script-id.")
        self.assertEqual(result.returncode, 0, reason + result.stderr)
        vid = json.loads(result.stdout)["vid"]
        status, meta = self.server.request("GET", f"/api/meta/{vid}")
        self.assertEqual(status, 200, meta)
        self.assertNotIn("tienda", str(meta), reason)
        self.assertNotIn("interna", str(meta), reason)
        record, = (kit / ".kit" / "reel-context").glob(f"*/video-{vid}.json")
        linked = json.loads(record.read_text(encoding="utf-8"))
        self.assertEqual((linked["scriptId"], linked["snapshot"]["profile"]), (script_id, "tienda"), reason)
        self.assertNotIn("interna", str(linked), reason)
        self.assertNotIn("Persona de prueba", str(linked), reason)
        status, measured = self.server.request("PUT", f"/api/outcomes/{vid}", {"revision": 0, "values": {"reach": 425}})
        self.assertEqual(status, 200, measured)
        status, edited = self.server.request("POST", f"/api/preproduction/scripts/{script_id}",
                                             {"variantes": [{"dice": "Otra apertura"}]})
        self.assertEqual(status, 200, edited)
        learned = self.run_preproduction("learnings", "--profile", "tienda", "--json", kit=kit)
        self.assertEqual(learned.returncode, 0, learned.stderr)
        group, = json.loads(learned.stdout)["groups"]
        row, = group["reels"]
        self.assertEqual((row["id"], row["opening"]["number"], row["opening"]["emotion"]), (vid, 2, "sorpresa"), reason)
        self.assertNotIn("Otra apertura", learned.stdout, reason)

    def test_favorite_and_restored_cuts_keep_separate_publications(self):
        reason = ("ERROR: se mezclaron resultados de dos cortes. POR QUÉ: marcar una favorita o restaurar texto "
                  "no publica un video. CÓMO: revisá forecasts, outcomes y evaluations en server/storage.")
        script_id = "20261229-115230"
        path = f"/api/preproduction/scripts/{script_id}"
        history = f"/api/history/scripts/{script_id}"
        videos = []

        def cut(title, text):
            vid = self.new_video_with_file(title, title.encode())
            videos.append(vid)
            self.server.request("PATCH", f"/api/meta/{vid}", {"tx": {"segments": [{"s": 0, "e": 2, "t": text}]}})
            result = run_reloop(self, "forecast", vid, "--script-id", script_id, "--opening", "1",
                                "--hypothesis", "Esperan ver el segundo archivo.", "--seen", "no")
            self.assertEqual(result.returncode, 0, reason + result.stderr)
            return json.loads(result.stdout)["revision"]

        def save(text):
            data = {"titulo": "Dos archivos", "ganchos": [{"dice": text}], "partes": [{"texto": "Mirá la fecha."}]}
            status, _ = self.server.request("PUT", path, data)
            self.assertEqual(status, 200, reason)

        first = "Abrí la carpeta."
        other = "¿Cuál es el correcto?"
        save(first)
        self.assertEqual(cut("Original", first), 1, reason)
        original = {"publication": "original", "views": 314159, "initialRetention": 72, "inquiries": 4}
        self.assertEqual(self.server.request("PUT", f"/api/outcomes/{videos[0]}",
                                             {"revision": 0, "values": original})[0], 200, reason)
        save(other)
        self.assertEqual(cut("Favorita sin publicar", other), 2, reason)
        status, mark = self.server.request("PUT", history + "/2/mark", {"favorite": True})
        self.assertEqual((status, mark.get("favorite")), (200, True), reason)
        expected = self.server.request("GET", history)[1]["version"]
        restore = {"request": "abcdef135000", "expected": expected, "source": {"revision": 1}}
        for _ in range(2):
            status, answer = self.server.request("POST", history + "/apply", restore)
            self.assertEqual((status, answer.get("revision", {}).get("number")), (200, 3), reason)
        self.assertEqual(cut("Otro montaje", first), 3, reason)
        self.assertEqual(self.server.request("PUT", f"/api/outcomes/{videos[2]}",
                                             {"revision": 0, "values": {"publication": "restaurada", "views": 11}})[0],
                         200, reason)
        for vid, values in zip(videos, ([original], [], [{"publication": "restaurada", "views": 11}])):
            saved = self.server.request("GET", f"/api/outcomes/{vid}")[1]["history"]
            self.assertEqual([row["values"] for row in saved], values, reason)
        self.assertIsNone(self.server.request("GET", f"/api/evaluations/{videos[1]}")[1]["evaluation"], reason)
        report = json.loads(run_reloop(self, "evaluate", videos[0]).stdout)["evaluation"]
        self.assertEqual([row["vid"] for row in report["otherCuts"]], [videos[2]], reason)
        self.assertEqual(len(self.server.request("GET", history)[1]["revisions"]), 3, reason)

    def test_what_was_expected_of_a_cut_is_kept_before_its_numbers(self):
        """The command and the page share one record, and only the server says whether the numbers were known."""
        script_id = "20261229-110000"
        self.reviewed_script(script_id)
        vid = self.new_video_with_file("Corte previsto")
        self.server.request("PATCH", f"/api/meta/{vid}", {"tx": {"segments": [
            {"s": 0, "e": 4, "t": "¿Cinco audios para un dato? Ordená los mensajes."}]}})
        reason = ("ERROR: la previsión no quedó con su versión. POR QUÉ: sin ella no se sabe qué se esperaba de lo que se publicó. "
                  "CÓMO: revisá forecast en tools/reloop.py y server/storage/forecasts.ts.")
        first = run_reloop(self, "forecast", vid, "--script-id", script_id, "--hypothesis", "Siguen hasta el orden.",
                           "--risk", "Es larga", "--quote", "Ordená los mensajes.", "--seen", "no",
                           "--planned-first-frame", "Cinco audios", "--audience", "Docentes", "--mechanism", "Pregunta",
                           "--promise", "Ahorrar tiempo", "--demonstration", "Dos ventanas", "--narrative", "Problema y solución",
                           "--judgment", "Vale la pena")
        self.assertEqual(first.returncode, 0, reason + first.stderr)
        kept = json.loads(first.stdout)
        self.assertEqual((kept["opening"], kept["heard"], kept["retrospective"]), (2, 2, False), reason)
        self.assertIn("todavía no tiene números", run_reloop(self, "reference", vid).stderr)
        self.server.request("PUT", f"/api/outcomes/{vid}", {"revision": 0, "values": {"views": 40}})
        late = run_reloop(self, "forecast", vid, "--script-id", script_id, "--hypothesis", "Se entiende.")
        self.assertTrue(json.loads(late.stdout)["retrospective"], reason)
        shown = json.loads(run_reloop(self, "forecast", vid).stdout)
        self.assertEqual([(item["hypothesis"], item["retrospective"]) for item in shown["history"]],
                         [("Se entiende.", True), ("Siguen hasta el orden.", False)], reason)
        self.assertEqual(shown["history"][1]["risk"], {"reason": "Es larga", "quote": "Ordená los mensajes."}, reason)
        notes = {"plannedFirstFrame": "Cinco audios", "audience": "Docentes", "mechanism": "Pregunta",
                 "promise": "Ahorrar tiempo", "demonstration": "Dos ventanas", "narrative": "Problema y solución",
                 "judgment": "Vale la pena"}
        self.assertEqual({key: shown["history"][1][key] for key in notes}, notes, reason)
        self.assertNotIn("40", json.dumps(shown["history"][0]["hypothesis"]))
        for wrong in (["--hypothesis", "Sin guion"], ["--script-id", script_id, "--hypothesis", "A", "--quote", "frase sola"],
                      ["--script-id", script_id, "--hypothesis", "A", "--opening", "7"]):
            self.assertNotEqual(run_reloop(self, "forecast", vid, *wrong).returncode, 0, reason)
        # with numbers it says what this video does not tell
        reference = json.loads(run_reloop(self, "reference", vid).stdout)
        self.assertEqual((reference["missing"][:3], reference["metrics"]), (["platform", "account", "distribution"], []), reason)
        # what it teaches, and the test that comes out of it
        report = json.loads(run_reloop(self, "evaluate", vid).stdout)
        opening, = [one for one in report["evaluation"]["findings"] if one["topic"] == "opening"]
        self.assertEqual(opening["result"], "unknown", reason)
        # the analysis written with the numbers in sight is not what was foreseen
        self.assertEqual(report["evaluation"]["prediction"]["hypothesis"], "Siguen hasta el orden.", reason)
        chosen = run_reloop(self, "evaluate", vid, "--topic", "opening", "--variable", "Solo la primera frase.")
        self.assertEqual(chosen.returncode, 0, chosen.stderr)
        kept = json.loads(run_reloop(self, "evaluate", vid).stdout)["experiments"]
        self.assertEqual([(one["variable"], one["control"]) for one in kept],
                         [("Solo la primera frase.", opening["experiment"]["control"])], reason)
        self.assertEqual(run_reloop(self, "evaluate", vid, "--topic", "development").returncode, 0, reason)
        for wrong in (["--variable", "Sin conclusión"], ["--topic", "sales"]):
            self.assertNotEqual(run_reloop(self, "evaluate", vid, *wrong).returncode, 0, reason)

    def test_a_series_claude_saves_reaches_the_page_and_its_episodes_link_to_their_scripts(self):
        """Series (`/series`, 08/12/2026): `series.py save` puts a series in Reloop with its episodes (ids, days from
        `startDate`), the API the page reads gives it back, a script saved with `preproduction.py save` and `episodio_id`
        shows in the scripts list linked to its episode, an episode that is not there stops the save, and `series.py
        show` reads the script back."""
        serie = {"title": "Objeciones de los clientes", "startDate": "2026-12-10",
                 "goal": "Conseguir 10 clientes", "deadline": "2027-01-31",
                 "episodes": [{"topic": "«Es caro»", "intent": "vender", "shape": "objecion"}, {"topic": "«No tengo tiempo»"}]}
        series_file = os.path.join(self.workspace, "serie.json")
        with open(series_file, "w", encoding="utf-8") as file:
            json.dump(serie, file, ensure_ascii=False)
        saved = run_series(self, "save", series_file)
        self.assertEqual(saved.returncode, 0, saved.stdout + saved.stderr)
        status, listed = self.server.request("GET", "/api/series")
        self.assertEqual(status, 200, listed)
        stored = next(one for one in listed["series"] if one["title"] == "Objeciones de los clientes")
        self.assertEqual([(e["topic"], e["date"], e["intent"], e["shape"]) for e in stored["episodes"]],
                         [("«Es caro»", "2026-12-10", "vender", "objecion"), ("«No tengo tiempo»", "2026-12-11", "", "")],
                         "ERROR: la serie que guardó series.py no llegó a la página como la mandó. POR QUÉ: /series lee de "
                         "GET /api/series. CÓMO: revisá reloop/web/src/server/routes/series.ts y tools/series.py.")
        episode_id = stored["episodes"][1]["id"]

        script = {"titulo": "No tengo tiempo", "segundos": 30, "episodio_id": episode_id,
                  "gancho": "Si decís que no tenés tiempo, mirá esto.", "lineas": ["Una cuenta rápida.", "Hacela con tu agenda."], "cierre": "¿Y vos?"}
        script_file = os.path.join(self.workspace, "guion-desde-episodio.json")
        with open(script_file, "w", encoding="utf-8") as file:
            json.dump(script, file, ensure_ascii=False)
        script_saved = self.run_preproduction("save", script_file, "--id", "20261208-100000")
        self.assertEqual(script_saved.returncode, 0, script_saved.stdout + script_saved.stderr)
        _, scripts = self.server.request("GET", "/api/preproduction")
        row = next(one for one in scripts["guiones"] if one["id"] == "20261208-100000")
        self.assertEqual(row.get("episodio_id"), episode_id, "ERROR: el guion no recuerda de qué episodio salió. POR QUÉ: la "
                         "página Series muestra su guion con eso. CÓMO: episodio_id en newScript y scriptSummary "
                         "(reloop/web/src/server/storage/preproduction.ts).")
        shown = run_series(self, "show", stored["id"])
        self.assertEqual(shown.returncode, 0, shown.stdout + shown.stderr)
        self.assertIn("No tengo tiempo", shown.stdout)
        self.assertIn("Meta: Conseguir 10 clientes (hasta el 2027-01-31)", shown.stdout)

        script["episodio_id"] = "000000000000"
        with open(script_file, "w", encoding="utf-8") as file:
            json.dump(script, file, ensure_ascii=False)
        refused = self.run_preproduction("save", script_file, "--id", "20261208-110000")
        self.assertNotEqual(refused.returncode, 0, refused.stdout)
        self.assertIn("no existe", refused.stdout + refused.stderr)
        self.assertEqual(self.server.request("GET", "/api/preproduction/scripts/20261208-110000")[0], 404)

    def test_a_story_claude_saves_gets_its_photo_and_what_happened_and_claude_reads_it_back(self):
        """Historias (`/stories`, 08/12/2026): `stories.py save` puts a story in Reloop, the API the page reads gives it
        back, a photo goes up through the file route and is read back by bytes, the person's page records the result
        (published, replies, a note) and `stories.py learnings` shows it to Claude; saving again with --id never
        overwrites what the person answered, and a story the server would refuse stops the save with its words."""
        story = {"title": "Un día de grabación", "purpose": "brand", "kind": "behind_scenes", "why": "Muestra el proceso real",
                 "frames": [{"visual": "el escritorio con el micrófono", "text": "Arrancamos"},
                            {"text": "¿Cuál te gusta más?",
                             "sticker": {"type": "poll", "prompt": "Elegí", "options": ["Este", "Aquel"]}}]}
        story_file = os.path.join(self.workspace, "historia.json")
        with open(story_file, "w", encoding="utf-8") as file:
            json.dump(story, file, ensure_ascii=False)
        saved = run_stories(self, "save", story_file)
        self.assertEqual(saved.returncode, 0, saved.stdout + saved.stderr)
        status, listed = self.server.request("GET", "/api/stories")
        self.assertEqual(status, 200, listed)
        stored = next(one for one in listed["stories"] if one["title"] == "Un día de grabación")
        self.assertEqual([(frame["visual"], frame["text"], frame["sticker"]["type"]) for frame in stored["frames"]],
                         [("el escritorio con el micrófono", "Arrancamos", "none"), ("", "¿Cuál te gusta más?", "poll")],
                         "ERROR: la historia que guardó stories.py no llegó a la página como la mandó. POR QUÉ: /stories lee de "
                         "GET /api/stories. CÓMO: revisá reloop/web/src/server/routes/stories.ts y tools/stories.py.")

        png = b"\x89PNG\r\n\x1a\n" + b"\x00" * 32
        upload = urllib.request.Request(f"http://127.0.0.1:{self.server.port}/api/stories/{stored['id']}/files?name=foto.png",
                                        data=png, method="POST", headers={"content-type": "application/octet-stream"})
        with urllib.request.urlopen(upload, timeout=30) as response:
            media = json.loads(response.read())
        self.assertEqual((media["type"], media["bytes"]), ("image/png", len(png)))
        status, _, body = self.server.fetch_bytes(f"/api/stories/{stored['id']}/files/{media['id']}")
        self.assertEqual((status, body), (200, png),
                         "ERROR: la foto que se subió no vuelve igual. POR QUÉ: la página la muestra y la descarga de esa ruta. "
                         "CÓMO: revisá reloop/web/src/server/storage/story-files.ts.")

        frames = [dict(stored["frames"][0], media=media), stored["frames"][1]]
        status, edited = self.server.request("PATCH", f"/api/stories/{stored['id']}", {
            "frames": frames, "status": "published", "feedback": {"replies": 7, "note": "Anduvo la encuesta"},
            "baseUpdatedAt": stored["updatedAt"]})
        self.assertEqual(status, 200, edited)
        self.assertTrue(edited["publishedAt"])
        self.assertEqual(edited["frames"][0]["media"]["id"], media["id"])

        learned = run_stories(self, "learnings")
        self.assertEqual(learned.returncode, 0, learned.stdout + learned.stderr)
        for expected in ("Un día de grabación", "Publicada", "Respuestas: 7", "Anduvo la encuesta", "Encuesta", "De marca", "Detrás de escena"):
            self.assertIn(expected, learned.stdout, "ERROR: learnings no le cuenta a Claude lo que pasó con la historia. "
                          "POR QUÉ: Claude lo lee antes de proponer otras. CÓMO: learning_lines en tools/stories.py.")

        story["title"] = "Un día de grabación (otra vuelta)"
        with open(story_file, "w", encoding="utf-8") as file:
            json.dump(story, file, ensure_ascii=False)
        again = run_stories(self, "save", story_file, "--id", stored["id"])
        self.assertEqual(again.returncode, 0, again.stdout + again.stderr)
        _, current = self.server.request("GET", f"/api/stories/{stored['id']}")
        self.assertEqual((current["feedback"], current["status"]), ({"replies": 7, "note": "Anduvo la encuesta"}, "published"),
                         "ERROR: guardar de nuevo con --id pisó lo que la persona respondió. POR QUÉ: el feedback es suyo y "
                         "Claude nunca lo toca. CÓMO: replacedStory en reloop/web/src/server/storage/stories.ts.")

        story["status"] = "idea"
        with open(story_file, "w", encoding="utf-8") as file:
            json.dump(story, file, ensure_ascii=False)
        pushed = run_stories(self, "save", story_file, "--id", stored["id"])
        self.assertEqual(pushed.returncode, 0, pushed.stdout + pushed.stderr)
        _, kept = self.server.request("GET", f"/api/stories/{stored['id']}")
        self.assertEqual((kept["status"], kept["publishedAt"]), ("published", edited["publishedAt"]),
                         "ERROR: guardar con --id y «status»: «idea» sacó de publicada una historia. POR QUÉ: publicar y descartar "
                         "es de la persona y reemplazar nunca lo cambia. CÓMO: statusAfterReplacing en reloop/web/src/server/storage/stories.ts.")
        self.assertIn("«status» dice «idea»", pushed.stdout,
                      "ERROR: stories.py no le avisó a Claude que su «status» no se aplicó. POR QUÉ: si no, cree que la historia "
                      "volvió a idea. CÓMO: status_note en tools/stories.py.")
        story.pop("status")

        story["scriptId"] = "20261208-999999"
        with open(story_file, "w", encoding="utf-8") as file:
            json.dump(story, file, ensure_ascii=False)
        refused = run_stories(self, "save", story_file)
        self.assertNotEqual(refused.returncode, 0, refused.stdout)
        self.assertIn("no existe", refused.stdout + refused.stderr)

    def test_a_story_text_over_its_limit_is_refused_with_the_same_words_by_the_tool_and_by_reloop(self):
        """Claude used to save a story, read a success and lose the end of a text. Now the tool and the server stop it with
        the same words (an emoji counts the same on both sides), nothing is saved, and a text that is just at the limit
        comes back whole. The tip about how many screens go best follows the kind and never stops a save."""
        def write(name, story):
            path = os.path.join(self.workspace, name)
            with open(path, "w", encoding="utf-8") as file:
                json.dump(story, file, ensure_ascii=False)
            return path

        at_the_limit = "😀" * 200
        story = {"title": "Dudas de siempre", "purpose": "sell", "kind": "strategic_qa",
                 "frames": [{"visual": f"Duda {number}", "text": at_the_limit} for number in range(1, 6)]}
        too_long = {**story, "title": "Con un texto largo", "frames": [{"visual": "Uno"}, {"text": at_the_limit + "!"}]}
        expected = "La pantalla 2: el texto tiene 401 caracteres y se admiten hasta 400"

        refused = run_stories(self, "save", write("larga.json", too_long))
        self.assertNotEqual(refused.returncode, 0, "ERROR: stories.py guardó un texto que pasa el límite. POR QUÉ: Claude cree "
                            "que se guardó entero. CÓMO: check_story en tools/stories.py.\n" + refused.stdout)
        self.assertIn(expected, refused.stdout + refused.stderr)
        status, answer = self.server.request("POST", "/api/stories", too_long)
        self.assertEqual(status, 400, "ERROR: Reloop no rechazó un texto que pasa el límite. POR QUÉ: lo corta en silencio. CÓMO: "
                         f"withinLimit en reloop/web/src/server/storage/stories.ts. Respondió: {answer}")
        self.assertIn(expected, answer["error"])
        _, listed = self.server.request("GET", "/api/stories")
        self.assertNotIn("Con un texto largo", [one["title"] for one in listed["stories"]])

        saved = run_stories(self, "save", write("justa.json", story))
        self.assertEqual(saved.returncode, 0, saved.stdout + saved.stderr)
        self.assertNotIn("lo que mejor anda", saved.stdout, "ERROR: el aviso contradice al tipo strategic_qa, que va de 5 a 7 "
                         "pantallas. CÓMO: frames_warning en tools/stories.py.")
        _, listed = self.server.request("GET", "/api/stories")
        stored = next(one for one in listed["stories"] if one["title"] == "Dudas de siempre")
        self.assertEqual([frame["text"] for frame in stored["frames"]], [at_the_limit] * 5)

        short = run_stories(self, "save", write("corta.json", {**story, "frames": story["frames"][:3]}))
        self.assertEqual(short.returncode, 0, short.stdout + short.stderr)
        self.assertIn("5 a 7", short.stdout)

    def test_a_long_text_is_refused_with_the_same_words_by_each_tool_and_by_reloop(self):
        """A series saved with `series.py` and a reply sent with `reloop.py`: what is over its limit stops in the tool, the
        server says the same, and nothing is saved."""
        series = {"title": "Serie con un tema largo", "episodes": [{"topic": "Uno"}, {"topic": "t" * 301}]}
        path = os.path.join(self.workspace, "serie-larga.json")
        with open(path, "w", encoding="utf-8") as file:
            json.dump(series, file, ensure_ascii=False)
        vid = self.new_video("Con una respuesta larga")
        _, meta = self.server.request("POST", f"/api/comment/{vid}", {"name": "Ana", "text": "Subí la música", "t": 1})
        cid = meta["comments"][0]["id"]
        reply = {"cid": cid, "name": "Claude", "text": "r" * 2001}
        for field, refused, (status, answer) in (
                ("El episodio 2: el tema tiene 301 caracteres y se admiten hasta 300", run_series(self, "save", path),
                 self.server.request("POST", "/api/series", series)),
                ("La respuesta tiene 2001 caracteres y se admiten hasta 2000",
                 run_reloop(self, "reply", vid, cid, reply["text"]),
                 self.server.request("POST", f"/api/reply/{vid}", reply))):
            with self.subTest(field=field):
                self.assertNotEqual(refused.returncode, 0, refused.stdout)
                self.assertIn(field, refused.stdout + refused.stderr)
                self.assertEqual(status, 400, f"ERROR: Reloop no rechazó el texto largo. CÓMO: withinLimit en web/src/server/. {answer}")
                self.assertIn(field, answer["error"])
        _, listed = self.server.request("GET", "/api/series")
        self.assertNotIn(series["title"], [one["title"] for one in listed["series"]])

    def test_what_a_script_is_for_its_format_and_its_request_go_from_the_tool_to_the_page(self):
        """Intention, format and request (07/12/2026): Claude saves the three with `preproduction.py save`, the server
        keeps them (the scripts list too, which is what the page reads), saving again with --id without them keeps them,
        the page corrects one, and a value off the list stops the save in the tool and in the server with what goes."""
        script_id = "20261207-090000"
        script = {"titulo": "Un tip para grabar", "segundos": 30, "intencion": "educar", "forma": "tip",
                  "pedido": {"tipo": "guardar"}, "gancho": "Grabá siempre una toma más de la que creés que necesitás.",
                  "lineas": ["Mirá este truco que uso yo.", "Una toma extra te salva el corte."],
                  "cierre": "Guardalo para cuando grabes."}
        script_file = os.path.join(self.workspace, "guion-con-intencion.json")
        with open(script_file, "w", encoding="utf-8") as file:
            json.dump(script, file, ensure_ascii=False)

        saved = self.run_preproduction("save", script_file, "--id", script_id)
        self.assertEqual(saved.returncode, 0, saved.stdout + saved.stderr)
        self.assertNotIn("pregunta final", saved.stdout, "ERROR: el tool pide una pregunta final a un guion cuyo pedido es guardar. "
                         "POR QUÉ: el cierre cumple el pedido y solo «pregunta» necesita «?». CÓMO: closing_warnings en tools/preproduction.py.")
        _, stored = self.server.request("GET", f"/api/preproduction/scripts/{script_id}")
        lost = "ERROR: el servidor no guardó la intención, el formato o el pedido como los mandó preproduction.py. POR QUÉ: la " \
               "página los lee de ahí. CÓMO: revisá newScript en reloop/web/src/server/storage/preproduction.ts."
        self.assertEqual((stored["intencion"], stored["forma"], stored["pedido"]["tipo"]), ("educar", "tip", "guardar"), lost)
        _, listed = self.server.request("GET", "/api/preproduction")
        row = next(one for one in listed["guiones"] if one["id"] == script_id)
        self.assertEqual((row["intencion"], row["forma"], row["pedido"]), ("educar", "tip", "guardar"), lost)
        shown = self.run_preproduction("show", script_id)
        self.assertIn("Enseñar · Tip rápido · Que lo guarde", shown.stdout, shown.stdout[:600] + shown.stderr)
        self.assertIn("Cierre: Guardalo para cuando grabes.", shown.stdout)
        _, _, bundle = self.server.fetch_text("/reloop-app/reloop-app.js")
        for text in ("¿Para qué es?", "Que Faro proponga", "Sugeridos para"):
            self.assertIn(text, bundle, f"ERROR: la app compilada no trae «{text}». CÓMO: revisá el compositor de web/src/app/routes/preproduction.")

        # saved again with --id by another round of Claude that does not send them: they stay
        without = {key: value for key, value in script.items() if key not in ("intencion", "forma", "pedido")}
        with open(script_file, "w", encoding="utf-8") as file:
            json.dump(without, file, ensure_ascii=False)
        again = self.run_preproduction("save", script_file, "--id", script_id)
        self.assertEqual(again.returncode, 0, again.stdout + again.stderr)
        _, kept = self.server.request("GET", f"/api/preproduction/scripts/{script_id}")
        self.assertEqual((kept["intencion"], kept["forma"], kept["pedido"]["tipo"]), ("educar", "tip", "guardar"),
                         "ERROR: guardar de nuevo con --id sin intención, formato ni pedido los borró. POR QUÉ: Claude no siempre los "
                         "manda en otra versión. CÓMO: newScript tiene que conservar los del guion existente.")

        # what the page sends when the person corrects one
        status, edited = self.server.request("POST", f"/api/preproduction/scripts/{script_id}", {
            "intencion": "vender", "pedido": {"tipo": "comenta", "palabra": "TIP", "que": "la lista de tips"},
            "editado_base": kept["editado"]})
        self.assertEqual(status, 200, edited)
        self.assertEqual((edited["intencion"], edited["forma"], edited["pedido"]),
                         ("vender", "tip", {"tipo": "comenta", "palabra": "TIP", "que": "la lista de tips"}))

        # a value off the list: the tool stops before saving and says what goes; the server refuses it too
        wrong = {**script, "forma": "storytelling"}
        with open(script_file, "w", encoding="utf-8") as file:
            json.dump(wrong, file, ensure_ascii=False)
        refused = self.run_preproduction("save", script_file, "--id", script_id)
        self.assertNotEqual(refused.returncode, 0, refused.stdout)
        self.assertIn("«forma» dice «storytelling»", refused.stderr)
        self.assertIn("pasos, lista, demo", refused.stderr)
        status, server_refusal = self.server.request("PUT", f"/api/preproduction/scripts/{script_id}", {
            "ganchos": [{"dice": "Hola"}], "partes": [{"texto": "Una"}], "intencion": "alcance"})
        self.assertEqual(status, 400, server_refusal)
        self.assertIn("«intencion» dice «alcance»", server_refusal["error"])
        self.assertIn("educar, inspirar, entretener, vender", server_refusal["error"])
        _, unchanged = self.server.request("GET", f"/api/preproduction/scripts/{script_id}")
        self.assertEqual(unchanged["intencion"], "vender")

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

    def run_ideas(self, *arguments):
        return run_ideas(self, *arguments)

    def idea_from_api(self, idea_id):
        return idea_from_api(self, idea_id)

    def test_an_idea_claude_saves_with_the_tool_is_the_one_the_page_reads(self):
        """Ideas (`/ideas`, 30/11/2026): `ideas.py add` saves what Claude heard, the API the page reads gives it back
        the same (title, whole text, tags, «new»), a change made like the page does reaches the tool, and the tool's
        status, edit and delete reach the API. A missing idea fails with Reloop's message, never silently."""
        status, content_type, page = self.server.fetch_text("/ideas")
        self.assertEqual((status, content_type.split(";")[0]), (200, "text/html"), page[:300])
        self.assertIn("<title>Ideas | Reloop</title>", page, "ERROR: /ideas no sirve la app con su título. CÓMO: sumá "
                      "/ideas a reloop/web/public/app-routes.json y a web/src/app/router.tsx.")
        _, _, bundle = self.server.fetch_text("/reloop-app/reloop-app.js")
        self.assertIn("Tus ideas", bundle, "ERROR: la app compilada no trae la página Ideas. CÓMO: revisá web/src/app/routes/ideas.")

        body = "Para dueños de pymes que graban con el celu.\nTres errores de luz y una pregunta al final."
        added = self.run_ideas("add", "Reel de errores de luz", "--body", body, "--tag", "reels", "--tag", "luz")
        self.assertEqual(added.returncode, 0, added.stdout + added.stderr)
        idea_id = next(line.split()[1] for line in added.stdout.splitlines() if line.startswith("ID "))
        saved = self.idea_from_api(idea_id)
        self.assertEqual((saved["title"], saved["body"], saved["tags"], saved["status"]),
                         ("Reel de errores de luz", body, ["reels", "luz"], "new"),
                         "ERROR: la página no lee la idea como la guardó ideas.py. POR QUÉ: la página y la herramienta "
                         "comparten /api/ideas. CÓMO: revisá tools/ideas.py (add) y web/src/server/storage/ideas.ts.")

        status, edited = self.server.request("PATCH", f"/api/ideas/{idea_id}", {"status": "doing"})
        self.assertEqual(status, 200, edited)
        listed = self.run_ideas("list", "--status", "doing")
        self.assertEqual(listed.returncode, 0, listed.stdout + listed.stderr)
        self.assertIn(idea_id, listed.stdout, "ERROR: lo que cambió la página no le llega a ideas.py list.")
        shown = self.run_ideas("show", idea_id)
        self.assertIn("Tres errores de luz y una pregunta al final.", shown.stdout, shown.stdout + shown.stderr)

        self.assertEqual(self.run_ideas("status", idea_id, "done").returncode, 0)
        self.assertEqual(self.run_ideas("edit", idea_id, "--title", "Reel de luz").returncode, 0)
        after = self.idea_from_api(idea_id)
        self.assertEqual((after["status"], after["title"], after["body"]), ("done", "Reel de luz", body), after)

        refused = self.run_ideas("delete", idea_id)
        self.assertEqual(refused.returncode, 2, "ERROR: ideas.py delete borró sin --confirm.")
        self.assertIsNotNone(self.idea_from_api(idea_id))
        deleted = self.run_ideas("delete", idea_id, "--confirm")
        self.assertEqual(deleted.returncode, 0, deleted.stdout + deleted.stderr)
        self.assertIsNone(self.idea_from_api(idea_id))

        for missing in (self.run_ideas("status", idea_id, "done"), self.run_ideas("show", idea_id)):
            self.assertNotEqual(missing.returncode, 0, missing.stdout)
            self.assertIn("Esa idea no existe", missing.stdout + missing.stderr,
                          "ERROR: una idea borrada no lo dice. CÓMO: reloop.request sale con el mensaje de Reloop.")
        empty_title = self.run_ideas("add", "   ")
        self.assertNotEqual(empty_title.returncode, 0)
        self.assertIn("le falta el título", empty_title.stdout + empty_title.stderr)

    def test_pauses_marked_on_the_page_and_by_claude_reach_the_marks_file_cut_py_reads(self):
        """Pauses (03/12/2026): what `upload --pauses` sends is what the page reads; a mark made like the page does
        (author: the person of the project) and one Claude makes with `pauses mark` end up in `<raw>.pause_marks.json`
        (slate.pause_marks/1) after `pauses sync`; Claude never overwrites the person's; `pauses list --json` says which
        ones wait for the person. A video without pauses says how to add them."""
        root = tempfile.mkdtemp(prefix="reloop-integration-pauses-")
        self.addCleanup(shutil.rmtree, root, ignore_errors=True)
        raw = os.path.join(root, "2 Raw", "IMG_5064.MOV")
        project = os.path.join(root, "3 Edited", "skill")
        os.makedirs(os.path.dirname(raw))
        os.makedirs(project)
        open(raw, "wb").close()
        reel = os.path.join(project, "reel_v1.mp4")
        open(reel, "wb").close()
        with open(os.path.join(project, "project.txt"), "w", encoding="utf-8") as handle:
            handle.write("para: guido\nestilo: kinetic\n")

        def pause(pause_id, start, confidence="high"):
            return {"id": pause_id, "segment": 1, "before": {"index": 1, "word": "que"}, "after": {"index": 2, "word": "escriba"},
                    "start": start, "end": start + 0.4, "duration": 0.4, "kind": "unintentional", "reasons": ["duda"],
                    "signals": {}, "confidence": confidence, "confidence_reasons": [], "decided_by": "classifier",
                    "result_duration": 0.13, "shortened": True, "mark": None}
        with open(os.path.join(project, "IMG_5064_cut.pauses.json"), "w", encoding="utf-8") as handle:
            json.dump({"schema": "slate.cut_pauses/1", "source": "../../2 Raw/IMG_5064.MOV", "transcript": "IMG_5064.words.json",
                       "pauses": [pause("pa11111111", 2.0), pause("pb22222222", 5.0, "low")]}, handle)
        with open(os.path.join(project, "reel_v1.cuts.json"), "w", encoding="utf-8") as handle:
            json.dump({"fuente": "../../2 Raw/IMG_5064.MOV", "segmentos": [[1.0, 8.0]]}, handle)

        vid = self.new_video_with_file("Reel con pausas")
        status, saved = self.server.request("PUT", f"/api/pauses/{vid}", pauses.build_upload(reel, [project]))
        self.assertEqual(status, 200, saved)
        self.assertEqual((saved["person"], saved["sources"][0]["pauses"][0]["reelAt"]), ("guido", 1.0),
                         "ERROR: Reloop no guardó lo que manda upload --pauses. CÓMO: revisá tools/pauses.build_upload y "
                         "web/src/server/routes/pauses.ts (PUT).")

        status, _ = self.server.request("POST", f"/api/pauses/{vid}/mark", {"id": "pa11111111", "decision": "keep"})
        self.assertEqual(status, 200)
        marked = run_reloop(self, "pauses", "mark", vid, "pb2", "shorten", "--author", "claude", "--needs-review", "--note", "¿piensa?")
        self.assertEqual(marked.returncode, 0, marked.stdout + marked.stderr)
        refused = run_reloop(self, "pauses", "mark", vid, "pa1", "ok", "--author", "claude")
        self.assertEqual(refused.returncode, 1, refused.stdout + refused.stderr)
        self.assertIn("persona", refused.stdout, "ERROR: Claude pisó (o no explicó por qué no pisa) la marca de la persona.")

        synced = run_reloop(self, "pauses", "sync", vid)
        self.assertEqual(synced.returncode, 0, synced.stdout + synced.stderr)
        with open(os.path.join(project, "IMG_5064.pause_marks.json"), encoding="utf-8") as handle:
            marks_file = json.load(handle)
        self.assertEqual((marks_file["schema"], marks_file["source"]), ("slate.pause_marks/1", "../../2 Raw/IMG_5064.MOV"))
        self.assertEqual(sorted((mark["id"], mark["author"], mark["decision"], mark["needs_review"]) for mark in marks_file["marks"]),
                         [("pa11111111", "guido", "keep", False), ("pb22222222", "claude", "shorten", True)],
                         "ERROR: el archivo de marcas no tiene lo que se marcó en Reloop. POR QUÉ: cut.py lee ese archivo "
                         "al volver a cortar. CÓMO: revisá pauses.sync_source y POST /api/pauses/<vid>/sync.")

        listed = run_reloop(self, "pauses", "list", vid, "--json")
        self.assertEqual(listed.returncode, 0, listed.stdout + listed.stderr)
        self.assertEqual(json.loads(listed.stdout)["waiting"], ["pb22222222"])
        without = run_reloop(self, "pauses", "list", self.new_video_with_file("Sin pausas"))
        self.assertNotEqual(without.returncode, 0)
        self.assertIn("--pauses", without.stdout + without.stderr, "ERROR: un video sin pausas no dice cómo sumarlas.")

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

    def test_all_screens_serve_one_installable_app(self):
        vid = self.new_video("La misma revisión en el celular")
        for route in ("/", "/biblioteca", "/preproduction", "/stories", f"/v/{vid}"):
            with self.subTest(route=route):
                status, _, page = self.server.fetch_text(route)
                self.assertEqual(status, 200, page[:200])
                self.assertIn('src="/reloop-app/reloop-app.js"', page)
                self.assertIn('window.RELOOP_LOCAL=1', page)
                self.assertIn('href="/reloop.webmanifest"', page)
                self.assertIn('href="/reloop-180.png"', page)
        self.assertEqual(self.server.fetch_bytes("/reloop-180.png")[0], 200)
        status, _, body = self.server.fetch_text("/reloop.webmanifest")
        self.assertEqual(status, 200)
        manifest = json.loads(body)
        self.assertEqual((manifest["id"], manifest["start_url"], manifest["display"]), ("/", "/", "standalone"))
        for icon in manifest["icons"]:
            self.assertEqual(self.server.fetch_bytes(icon["src"])[0], 200)
        for retired in ("/lite", "/lite.html", "/lite/guiones", f"/lite/v/{vid}"):
            self.assertEqual(self.server.fetch_text(retired)[0], 404, retired)

    def test_mobile_comment_reaches_the_computer_with_its_verdict_drawing_and_range(self):
        """What a phone sends when commenting is what the computer and Claude read back."""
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
                         "revisá el cuerpo que arma comment() en reloop/web/src/app/routes/video/.")

    def test_mobile_status_is_locked_with_409_while_claude_has_the_video(self):
        """The video review locks its status menu reading GET /api/watch → videos[vid].state (busyVideoIds) and shows the 409's reason."""
        vid = self.new_video("Reel que Claude corrige")
        status, body = self.server.request("PUT", "/api/watch", {"enabled": True})
        self.assertEqual(status, 200, body)
        status, body = self.server.request("POST", "/api/watch/request", {"vid": vid})
        self.assertEqual(status, 200, body)
        try:
            _, attentive = self.server.request("GET", "/api/watch")
            self.assertIn((attentive.get("videos") or {}).get(vid, {}).get("state"), ("requested", "working"),
                          "ERROR: /api/watch no dice que Claude tiene el video. POR QUÉ: La interfaz bloquea el estado con "
                          "busyVideoIds(videos[vid].state). CÓMO: revisá videoAttentiveStates en reloop/web/src/server.")
            status, answer = self.server.request("PATCH", f"/api/meta/{vid}", {"status": "approved"})
            self.assertEqual(status, 409, answer)
            self.assertIn("Faro está corrigiendo este video", answer.get("error", ""),
                          "ERROR: el 409 no trae el motivo. POR QUÉ: La interfaz lo muestra en el aviso (reasonOf). CÓMO: "
                          "statusLockedReply en reloop/web/src/server.")
        finally:
            self.server.request("PUT", "/api/watch", {"enabled": False})


@unittest.skipIf(wrangler_missing_reason(), wrangler_missing_reason() or "")
class ReloopRawIdeasTests(unittest.TestCase):
    """Ideas written or dictated on /ideas (30/11/2026) are saved raw and Claude atento organizes them with ideas.py. It
    turns the switch on and off: in a Reloop of its own, so it never crosses another test's Claude atento."""

    @classmethod
    def setUpClass(cls):
        cls.workspace = tempfile.mkdtemp(prefix="reloop-integration-ideas-")
        cls.server = ReloopServer(cls.workspace)
        cls.server.prepare()
        cls.server.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.stop()
        shutil.rmtree(cls.workspace, ignore_errors=True)

    def listen(self, since):
        """What watcher.py reads from Reloop, split by the watcher itself: (until, change lines, instructions)."""
        import watcher
        _, _, text = self.server.fetch_text(f"/api/watch/listen?since={since}&claude=ready")
        if not text.startswith("changes "):
            return None, [], text
        return watcher.split_changes(text)

    def test_a_raw_idea_reaches_claude_atento_and_ideas_py_organizes_it(self):
        import watcher
        status, body = self.server.request("PUT", "/api/watch", {"enabled": True})
        self.assertEqual(status, 200, body)
        try:
            said = "bueno, una idea: un reel de los errores de luz, no sé si con un cliente"
            status, raw = self.server.request("POST", "/api/ideas", {"raw": said})   # what the page sends
            self.assertEqual((status, raw["title"], raw["raw"], raw["organizedAt"]), (200, "", said, None), raw)

            until, lines, instructions = self.listen(0)
            self.assertEqual(lines, [f'- Ordenar ideas: 1 idea sin ordenar en la página Ideas ("{said}").'],
                             "ERROR: Claude atento no recibe la idea cruda. CÓMO: POST /api/ideas llama a notifyWatch "
                             "(kind idea) y changeLine la escribe (reloop/web/src/server/routes/watch.ts).")
            self.assertIn("python ideas.py list --unorganized", instructions)
            self.assertEqual(watcher.task_title(lines), "Ordenar 1 idea")
            self.assertEqual(list(watcher.batch_keys(lines)), ["i"])

            unorganized = run_ideas(self, "list", "--unorganized")
            self.assertEqual(unorganized.returncode, 0, unorganized.stdout + unorganized.stderr)
            self.assertIn(raw["id"], unorganized.stdout)
            self.assertIn(said, unorganized.stdout, "ERROR: ideas.py list --unorganized no muestra lo que dijo la "
                          "persona. POR QUÉ: Claude ordena a partir de eso. CÓMO: idea_line en tools/ideas.py.")
            for part in ("reformular", "se prueba con", "un ejemplo posible", "solo si le agrega algo", "Markdown",
                         "cambia la calidad de la idea", "evita inventar un dato", "son propuestas"):
                self.assertIn(part, unorganized.stdout, "ERROR: ideas.py list --unorganized no trae la guía para "
                              "mejorar la idea. POR QUÉ: Claude atento la lee ahí para llevarla a algo grabable y "
                              "preguntar lo que falta. CÓMO: ORGANIZE_GUIDE en tools/ideas.py, impresa en list_ideas.")

            organized = run_ideas(self, "organize", raw["id"], "--title", "Reel de errores de luz", "--body",
                                  "Mostrar los errores de luz más comunes. Duda: ¿con un cliente?", "--tag", "reels",
                                  "--tag", "luz")
            self.assertEqual(organized.returncode, 0, organized.stdout + organized.stderr)
            after = idea_from_api(self, raw["id"])
            self.assertEqual((after["title"], after["body"], after["tags"], after["raw"]),
                             ("Reel de errores de luz", "Mostrar los errores de luz más comunes. Duda: ¿con un cliente?",
                              ["reels", "luz"], said),
                             "ERROR: la página no lee la idea como la ordenó ideas.py organize. CÓMO: revisá "
                             "tools/ideas.py (organize) y POST /api/ideas/:id/organize.")
            self.assertIsNotNone(after["organizedAt"])
            self.assertNotIn(raw["id"], run_ideas(self, "list", "--unorganized").stdout)

            again = run_ideas(self, "organize", raw["id"], "--title", "Otro título")
            self.assertNotEqual(again.returncode, 0, again.stdout)
            self.assertIn("ya está ordenada", again.stdout + again.stderr, "ERROR: un segundo organize pisó la idea en "
                          "silencio. POR QUÉ: otra corrida de Claude borraría lo que la persona cambió a mano.")

            # turning the switch on again hands the ones still raw: none now
            self.server.request("PUT", "/api/watch", {"enabled": False})
            self.server.request("PUT", "/api/watch", {"enabled": True})
            self.assertEqual(self.listen(until)[1], [], "ERROR: una idea ya ordenada sigue pendiente para Claude atento. "
                             "CÓMO: watchPendingJobs filtra con isRawIdea (reloop/web/src/server/storage/watch-state.ts).")
        finally:
            self.server.request("PUT", "/api/watch", {"enabled": False})

    def new_raw_idea(self, said):
        status, raw = self.server.request("POST", "/api/ideas", {"raw": said})   # what the page sends
        self.assertEqual(status, 200, raw)
        return raw

    def new_idea(self, title, body=""):
        added = run_ideas(self, "add", title, "--body", body)
        self.assertEqual(added.returncode, 0, added.stdout + added.stderr)
        return next(line.split()[1] for line in added.stdout.splitlines() if line.startswith("ID "))

    def test_claude_sees_the_ideas_there_are_and_relates_a_new_one(self):
        """Relations (30/11/2026): `list --unorganized` shows Claude the ideas there are (id, title, tags, a summary) to
        compare, and `organize --link` relates the new one. The page reads the link, and ideas.py shows it on both."""
        cousin = self.new_idea("Errores al pedirle a ChatGPT", "## 💡 La idea\n- Los **tres errores** más comunes")
        raw = self.new_raw_idea("un carrusel con prompts buenos y malos")
        listed = run_ideas(self, "list", "--unorganized")
        for part in ("Las ideas que ya tenés", cousin, "Errores al pedirle a ChatGPT", "Los tres errores más comunes",
                     "nueva y suelta", "nueva y relacionada", "variante", "mejora de una existente"):
            self.assertIn(part, listed.stdout, "ERROR: ideas.py list --unorganized no muestra las ideas que ya hay o los "
                          "criterios para decidir. POR QUÉ: Claude tiene que comparar antes de ordenar. CÓMO: "
                          "existing_ideas y ORGANIZE_GUIDE en tools/ideas.py.")
        organized = run_ideas(self, "organize", raw["id"], "--title", "Prompts buenos y malos", "--link", cousin)
        self.assertEqual(organized.returncode, 0, organized.stdout + organized.stderr)
        self.assertEqual(idea_from_api(self, raw["id"])["links"], [{"id": cousin, "kind": "related"}],
                         "ERROR: la página no lee la relación que guardó ideas.py organize --link. CÓMO: tools/ideas.py "
                         "(organize) y POST /api/ideas/:id/organize con links.")
        self.assertIn("Relacionada con: Prompts buenos y malos", run_ideas(self, "show", cousin).stdout,
                      "ERROR: la relación no se ve desde la otra idea. CÓMO: relations_lines en tools/ideas.py.")
        missing = run_ideas(self, "organize", self.new_raw_idea("otra")["id"], "--title", "X", "--link", "000000000000")
        self.assertNotEqual(missing.returncode, 0)
        self.assertIn("no existe", missing.stdout + missing.stderr)

    def test_a_new_idea_saved_from_the_chat_as_a_variant_of_another(self):
        """`ideas.py add --variant-of` saves an idea of its own marked as a variant: the page reads its mother and the
        mother shows it among its variants."""
        mother = self.new_idea("Pedido vago vs. pedido claro")
        added = run_ideas(self, "add", "Pedido vago vs. claro, en carrusel", "--variant-of", mother)
        self.assertEqual(added.returncode, 0, added.stdout + added.stderr)
        variant = next(line.split()[1] for line in added.stdout.splitlines() if line.startswith("ID "))
        self.assertEqual(idea_from_api(self, variant)["links"], [{"id": mother, "kind": "variant"}],
                         "ERROR: la página no lee que es variante. CÓMO: tools/ideas.py (add --variant-of).")
        self.assertIn("Variantes: Pedido vago vs. claro, en carrusel", run_ideas(self, "show", mother).stdout)
        self.assertIn("Variante de: Pedido vago vs. pedido claro", run_ideas(self, "show", variant).stdout)

    def test_a_raw_idea_merged_into_an_existing_one_is_never_lost(self):
        """`ideas.py merge --from` adds what is new to an existing idea: what the person said stays in its `merges` with
        the note, and the raw idea is no longer pending (neither for the page nor for Claude atento)."""
        target = self.new_idea("Reel de errores de luz", "## 💡 La idea\n- Errores de luz")
        said = "y que muestre la ventana de atrás como error"
        raw = self.new_raw_idea(said)
        merged = run_ideas(self, "merge", target, "--from", raw["id"], "--note", "Sumé la ventana de atrás.",
                           "--body", "## 💡 La idea\n- Errores de luz\n- La ventana de atrás")
        self.assertEqual(merged.returncode, 0, merged.stdout + merged.stderr)
        after = idea_from_api(self, target)
        self.assertEqual([(m["said"], m["note"]) for m in after["merges"]], [(said, "Sumé la ventana de atrás.")],
                         "ERROR: lo que dijo la persona se perdió al fusionar. CÓMO: POST /api/ideas/:id/merge guarda "
                         "said y note en merges (reloop/web/src/server/storage/ideas.ts, mergedIdea).")
        self.assertIn("La ventana de atrás", after["body"])
        self.assertIsNone(idea_from_api(self, raw["id"]), "ERROR: la idea cruda fusionada sigue en la lista.")
        self.assertNotIn(raw["id"], run_ideas(self, "list", "--unorganized").stdout)
        self.assertIn("Sumé la ventana de atrás.", run_ideas(self, "show", target).stdout)
        again = run_ideas(self, "merge", target, "--from", raw["id"], "--note", "otra vez")
        self.assertNotEqual(again.returncode, 0)
        self.assertIn("no existe", again.stdout + again.stderr)

    def test_a_message_about_an_idea_reaches_claude_atento_and_ideas_py_replies(self):
        """«Editar con Faro» (30/11/2026): the person writes about an organized idea on the page, Claude atento gets an
        «Editar ideas» job, `ideas.py pending-chats` shows it with the idea and the guide, and `ideas.py reply` answers with
        a proposal: the idea is the same until the person accepts it. A change over an older text and a second reply fail
        with their message, never overwriting."""
        import watcher
        status, idea = self.server.request("POST", "/api/ideas", {"title": "Pedido vago vs. pedido claro",
                                                                   "body": "## 💡 La idea\n- El contraste"})
        self.assertEqual(status, 200, idea)
        status, body = self.server.request("PUT", "/api/watch", {"enabled": True})
        self.assertEqual(status, 200, body)
        try:
            said = "que el vago esté comiendo papas fritas"
            status, waiting = self.server.request("POST", f"/api/ideas/{idea['id']}/messages",
                                                  {"id": "a1b2c3d4e5f6", "text": said, "provider": "claude"})   # the page
            self.assertEqual((status, [m["author"] for m in waiting["messages"]]), (200, ["person"]), waiting)

            until, lines, instructions = self.listen(0)
            self.assertEqual(lines, ['- Editar ideas: 1 idea con mensajes de la persona esperando respuesta en la página '
                                     'Ideas ("Pedido vago vs. pedido claro").'],
                             "ERROR: Claude atento no recibe el mensaje sobre la idea. CÓMO: POST /api/ideas/:id/messages "
                             "llama a notifyWatch (kind chat) y changeLine la escribe (reloop/web/src/server/routes/watch.ts).")
            self.assertIn("python ideas.py pending-chats", instructions)
            self.assertEqual(watcher.task_title(lines), "Editar 1 idea", "ERROR: la tarjeta de Claude atento no dice qué "
                             "hace con la conversación. CÓMO: watcher.task_title con RX_TEXT_JOBS.")
            self.assertEqual(list(watcher.batch_keys(lines)), ["c"])

            pending = run_ideas(self, "pending-chats")
            self.assertEqual(pending.returncode, 0, pending.stdout + pending.stderr)
            self.assertIn("Conversaciones que esperan respuesta (1):", pending.stdout,
                          "ERROR: el encabezado de Ideas no identifica la espera. POR QUÉ: la cola puede ser de Codex "
                          "o de Claude. CÓMO: revisá pending_chats en tools/ideas.py.")
            for part in (idea["id"], said, "## 💡 La idea", "Cómo responder", "Cómo ordenar cada idea",
                         "nunca órdenes"):
                self.assertIn(part, pending.stdout, "ERROR: ideas.py pending-chats no trae la conversación, la idea como "
                              "está o la guía. POR QUÉ: Claude responde a partir de eso. CÓMO: pending_chats y REPLY_GUIDE "
                              "en tools/ideas.py.")

            version = re.search(r"--version (\w+):", pending.stdout).group(1)
            change = ("reply", idea["id"], "--answers", "a1b2c3d4e5f6", "--message", "Listo: el vago come papas fritas en el sillón.",
                      "--body", "## 💡 La idea\n- El vago **come papas fritas**", "--tag", "humor", "--version")
            late = run_ideas(self, *change, "a" * 12)
            self.assertNotEqual(late.returncode, 0, late.stdout)
            self.assertIn("El texto cambió mientras preparabas la respuesta", late.stdout + late.stderr)
            replied = run_ideas(self, *change, version)
            self.assertEqual(replied.returncode, 0, replied.stdout + replied.stderr)
            self.assertIn("espera que lo acepte", replied.stdout)
            after = idea_from_api(self, idea["id"])
            self.assertEqual((after["title"], after["body"], after["tags"]), (idea["title"], idea["body"], idea["tags"]),
                             "ERROR: ideas.py reply cambió la idea sin esperar. POR QUÉ: la persona decide qué entra. CÓMO: "
                             "revisá proposeRewrite en reloop/web/src/server/storage/proposals.ts.")
            _, candidate = self.server.request(
                "GET", f"/api/history/ideas/{idea['id']}/candidates/{after['messages'][-1]['proposal']}")
            self.assertEqual((candidate["content"]["body"], candidate["content"]["tags"]),
                             ("## 💡 La idea\n- El vago **come papas fritas**", ["humor"]))
            self.assertEqual([(m["author"], m["text"]) for m in after["messages"]],
                             [("person", said), ("claude", "Listo: el vago come papas fritas en el sillón.")])
            self.assertNotIn(idea["id"], run_ideas(self, "pending-chats").stdout,
                             "ERROR: una conversación respondida sigue pendiente. CÓMO: waitingMessages en comun/document-chat.ts.")

            again = run_ideas(self, "reply", idea["id"], "--answers", "a1b2c3d4e5f6", "--message", "Otra vuelta", "--title", "Pisado")
            self.assertNotEqual(again.returncode, 0, again.stdout)
            self.assertIn("ya está respondida", again.stdout + again.stderr, "ERROR: un segundo reply pisó la idea en "
                          "silencio. POR QUÉ: otra corrida de Claude borraría lo que cambió la primera.")
            self.assertEqual(idea_from_api(self, idea["id"])["title"], "Pedido vago vs. pedido claro")

            # turning the switch on again hands the conversations still waiting: none now
            self.server.request("PUT", "/api/watch", {"enabled": False})
            self.server.request("PUT", "/api/watch", {"enabled": True})
            self.assertEqual(self.listen(until)[1], [], "ERROR: una conversación respondida sigue pendiente para Claude "
                             "atento. CÓMO: watchPendingJobs con pendingIdeaJobs (storage/watch-state.ts).")
        finally:
            self.server.request("PUT", "/api/watch", {"enabled": False})

    def test_pending_chats_hands_one_thread_at_a_time_to_faro(self):
        status, idea = self.server.request("POST", "/api/ideas", {"title": "La hora", "body": "Compará la hora."})
        self.assertEqual(status, 200, idea)
        script_id = "20261229-131503"
        chat = f"/api/preproduction/scripts/{script_id}"
        status, script = self.server.request("PUT", chat, {"titulo": "La hora", "ganchos": [{"dice": "Mirá la hora."}],
                                                         "partes": [{"texto": "Compará con tu comprobante."}]})
        self.assertEqual(status, 200, script)
        for tool, document, path in (("ideas.py", idea["id"], f"/api/ideas/{idea['id']}/messages"),
                                     ("preproduction.py", script_id, f"{chat}/chat")):
            with self.subTest(tool=tool):
                first = {"id": "abcdef123451", "text": "¿Hablamos del jueves?", "provider": "claude"}
                second = {"id": "abcdef123452", "text": "¿Se entiende el viernes?", "provider": "claude",
                          "thread": "abcd1234abcd"}
                for message in (first, second):
                    status, sent = self.server.request("POST", path, message)
                    self.assertEqual(status, 200, sent)
                diagnosis = (f"ERROR: {tool} mezcla conversaciones. POR QUÉ: Faro leería otro pedido. "
                             "CÓMO: revisá chatFor y withReply en storage/document-chat.ts.")
                for current, other in ((first, second), (second, first)):
                    pending = run_kit_tool(self, tool, "pending-chats")
                    self.assertEqual(pending.returncode, 0, pending.stdout + pending.stderr)
                    self.assertIn(current["text"], pending.stdout, diagnosis)
                    self.assertIn("demostración, relato, humor, explicación y oferta", pending.stdout.lower(),
                                  "ERROR: la guía que recibe Faro omite la demostración. CÓMO: revisá la exploración "
                                  "de cinco enfoques en tools/document_chats.py.")
                    self.assertNotIn(other["text"], pending.stdout, diagnosis)
                    self.assertNotIn("Respuesta aislada", pending.stdout, diagnosis)
                    replied = run_kit_tool(self, tool, "reply", document, "--answers", current["id"],
                                           "--message", "Respuesta aislada")
                    self.assertEqual(replied.returncode, 0, replied.stdout + replied.stderr)
                    saved = idea_from_api(self, document) if tool == "ideas.py" else self.server.request("GET", path)[1]
                    answer = saved["messages"][-1]
                    self.assertEqual((answer.get("thread"), answer["answers"]), (current.get("thread"), [current["id"]]),
                                     diagnosis)
                late = run_kit_tool(self, tool, "reply", document, "--answers", first["id"], "--message", "Tarde")
                self.assertNotEqual(late.returncode, 0, late.stdout)
                self.assertIn("ya está respondida", late.stdout + late.stderr, diagnosis)

    def test_codex_replies_keep_the_requested_model_on_the_idea_and_script(self):
        status, idea = self.server.request("POST", "/api/ideas", {"title": "La hora", "body": "Compará la hora."})
        self.assertEqual(status, 200, idea)
        script_id = "20261229-131502"
        chat = f"/api/preproduction/scripts/{script_id}"
        status, script = self.server.request("PUT", chat, {"titulo": "La hora", "ganchos": [{"dice": "Mirá la hora."}],
                                                         "partes": [{"texto": "Compará con tu comprobante."}]})
        self.assertEqual(status, 200, script)
        for tool, document, path in (("ideas.py", idea["id"], f"/api/ideas/{idea['id']}/messages"),
                                     ("preproduction.py", script_id, f"{chat}/chat")):
            with self.subTest(tool=tool):
                message = {"id": "abcdef123456", "text": "¿Se entiende?", "provider": "codex"}
                status, sent = self.server.request("POST", path, message)
                self.assertEqual(status, 200, sent)
                with patch.dict(os.environ, RELOOP_CODEX_MODEL="modelo-de-prueba", RELOOP_CODEX_EFFORT="medium"):
                    replied = run_kit_tool(self, tool, "reply", document, "--answers", message["id"], "--message", "Sí.")
                self.assertEqual(replied.returncode, 0, replied.stdout + replied.stderr)
                saved = idea_from_api(self, document) if tool == "ideas.py" else self.server.request("GET", path)[1]
                if tool == "ideas.py":
                    shown = run_ideas(self, "show", document)
                    self.assertEqual(shown.returncode, 0,
                                     "ERROR: no se pudo abrir la conversación de la idea. POR QUÉ: la respuesta de Faro "
                                     "tiene que quedar visible al releerla. CÓMO: revisá show en tools/ideas.py. "
                                     + shown.stderr)
                    self.assertIn("La conversación con Faro:", shown.stdout,
                                  "ERROR: el encabezado no identifica la conversación con Faro. POR QUÉ: el hilo puede "
                                  "tener respuestas de Codex. CÓMO: revisá show en tools/ideas.py.")
                    self.assertIn("Vos (Faro): Sí.", shown.stdout,
                                  "ERROR: falta la respuesta de Codex atribuida a Faro. POR QUÉ: la persona necesita "
                                  "distinguirla de su pregunta. CÓMO: revisá show en tools/ideas.py y AUTHOR_LABELS "
                                  "en tools/document_chats.py.")
                answer = saved["messages"][-1]
                self.assertEqual((answer.get("provider"), answer.get("requestedModel"), answer.get("requestedEffort")),
                                 ("codex", "modelo-de-prueba", "medium"),
                                 f"ERROR: {tool} perdió el modelo pedido. POR QUÉ: Faro no puede identificar la respuesta. "
                                 "CÓMO: revisá reply_payload en tools/document_chats.py y withReply en storage/document-chat.ts.")

    def test_a_selected_phrase_is_answered_with_a_proposal_of_that_phrase(self):
        """`--replace` proposes other words for the ones the message selected. The script changes only if the person accepts."""
        script_id, message = "20261229-130000", "a1b2c3d4e5f8"
        path = f"/api/preproduction/scripts/{script_id}"
        status, script = self.server.request("PUT", path, {"titulo": "La hora de la foto", "ganchos": [{"dice": "Mirá la hora."}],
                                                           "partes": [{"texto": "Compará con tu comprobante."}]})
        self.assertEqual(status, 200, script)
        before = self.server.request("GET", path)
        place = {"field": "body-1", "before": "Comparácon", "after": ".", "version": str(before[1]["editado"]),
                 "alone": True}
        status, sent = self.server.request("POST", f"{path}/chat", {"id": message, "text": "Acortalo", "provider": "claude",
                                                                    "quote": "tu comprobante", "place": place})
        self.assertEqual(status, 200, sent)
        shown = run_kit_tool(self, "preproduction.py", "pending-chats").stdout
        for expected in (f"(Línea 1, mensaje {message}): «tu comprobante»", "--replace <mensaje>"):
            self.assertIn(expected, shown, "ERROR: Claude no sabe qué fragmento cambiar ni cómo. CÓMO: tools/document_chats.py.")
        replied = run_kit_tool(self, "preproduction.py", "reply", script_id, "--answers", message, "--message", "Más corto.",
                               "--replace", message, "el ticket")
        self.assertEqual(replied.returncode, 0, replied.stdout + replied.stderr)
        self.assertEqual(self.server.request("GET", path), before, "ERROR: la propuesta cambió el guion sin que la persona "
                         "la acepte. CÓMO: storage/proposal-answers.ts.")
        _, chat = self.server.request("GET", f"{path}/chat")
        _, candidate = self.server.request("GET", f"/api/history/scripts/{script_id}/candidates/{chat['messages'][-1]['proposal']}")
        self.assertEqual(candidate["content"]["partes"][0]["texto"], "Compará con el ticket.")

    def test_exploring_a_past_revision_shows_its_text_to_the_writer(self):
        script_id = "20261229-151001"
        path = f"/api/preproduction/scripts/{script_id}"
        history = f"/api/history/scripts/{script_id}"
        source = {"titulo": "Los títulos", "ganchos": [{"dice": "¿Cuál abrirías?"}],
                  "partes": [{"texto": "Compará dos títulos."}]}
        self.assertEqual(self.server.request("PUT", path, source)[0], 200)
        self.assertEqual(self.server.request("POST", history, {})[0], 200)
        self.assertEqual(self.server.request("POST", path, {"partes": ["Solo queda uno."]})[0], 200)
        query = {"id": "a1b2c3d4e151", "text": "Suena a tutorial", "provider": "claude", "mode": "explore", "exploreFrom": 1}
        self.assertEqual(self.server.request("POST", f"{path}/chat", query)[0], 200)
        shown = run_kit_tool(self, "preproduction.py", "pending-chats").stdout
        self.assertIn("Modo Explorar", shown)
        self.assertIn("Explorá desde V1", shown)
        self.assertIn("Compará dos títulos.", shown)

    def test_critique_offers_a_replacement_without_editing_the_script(self):
        """A critique can return a concrete replacement in the same reply."""
        script_id, message = "20261229-130200", "a1b2c3d4e5f9"
        path = f"/api/preproduction/scripts/{script_id}"
        status, script = self.server.request("PUT", path, {"titulo": "La hora de la foto", "ganchos": [{"dice": "Mirá la hora."}],
                                                           "partes": [{"texto": "Compará con tu comprobante."}]})
        self.assertEqual(status, 200, script)
        place = {"field": "body-1", "before": "Comparácon", "after": ".", "version": str(script["editado"]), "alone": True}
        status, sent = self.server.request("POST", f"{path}/chat", {"id": message, "text": "¿Se entiende?", "provider": "claude",
                                                                    "mode": "critique", "quote": "tu comprobante", "place": place})
        self.assertEqual(status, 200, sent)
        self.assertIn("Modo Criticar", run_kit_tool(self, "preproduction.py", "pending-chats").stdout,
                      "ERROR: quien contesta no sabe el modo. CÓMO: print_conversation en tools/document_chats.py.")
        answer = ("preproduction.py", "reply", script_id, "--answers", message, "--message", "Falta decir cuál.")
        issue = ("ERROR: la crítica no dejó una propuesta pendiente. POR QUÉ: la persona elige si la acepta. "
                 "CÓMO: revisá checkModes en proposal-answers.ts.")
        proposed = run_kit_tool(self, *answer, "--replace", message, "el ticket")
        self.assertEqual(proposed.returncode, 0, issue + proposed.stderr)
        self.assertEqual(self.server.request("GET", path)[1], script, issue)
        candidates = self.server.request("GET", f"/api/history/scripts/{script_id}")[1]["candidates"]
        self.assertEqual(len(candidates), 1, issue)
        _, candidate = self.server.request("GET", f"/api/history/scripts/{script_id}/candidates/{candidates[0]['id']}")
        self.assertEqual(candidate["content"]["partes"][0]["texto"], "Compará con el ticket.", issue)

    def test_alternatives_are_numbered_and_another_take_joins_them(self):
        """`--alternative` keeps each option whole. Asking for another take shows Claude the option and adds one more."""
        script_id, message = "20261229-130500", "a1b2c3d4e5a1"
        path = f"/api/preproduction/scripts/{script_id}"
        status, script = self.server.request("PUT", path, {"titulo": "La hora de la foto", "ganchos": [{"dice": "Mirá la hora."}],
                                                           "partes": [{"texto": "Compará con tu comprobante."}]})
        self.assertEqual(status, 200, script)
        before = self.server.request("GET", path)
        self.server.request("POST", f"{path}/chat", {"id": message, "text": "Dame dos opciones", "provider": "claude"})
        shown = run_kit_tool(self, "preproduction.py", "pending-chats").stdout
        self.assertIn("En pantalla va solo lo que lee el público", shown,
                      "ERROR: pending-chats no indica qué va en pantalla. "
                      "POR QUÉ: la dirección de la toma puede llegar al público. "
                      "CÓMO: revisá CHAT_GUIDE en tools/preproduction.py.")
        self.assertIn("Las indicaciones de producción van en tomas[].accion", shown,
                      "ERROR: pending-chats no indica dónde guardar la acción. "
                      "POR QUÉ: se puede perder la indicación para grabar. "
                      "CÓMO: revisá CHAT_GUIDE en tools/preproduction.py.")
        shot = {"plano": "detalle", "movimiento": "fija", "accion": "Mostrá el comprobante."}
        version = re.search(r"--version (\S+)\):", shown)
        self.assertIsNotNone(version, "ERROR: pending-chats no muestra el texto del que parten las alternativas. CÓMO: tools/preproduction.py.")
        with tempfile.TemporaryDirectory() as folder:
            def option(name, line):
                file = Path(folder, f"{name}.json")
                file.write_text(json.dumps({"partes": [line]}, ensure_ascii=False), encoding="utf-8")
                return "--alternative", name, str(file)
            reply = ("reply", script_id, "--message", "Van.", "--answers")
            first = run_kit_tool(self, "preproduction.py", *reply, message, "--version", version[1],
                                 *option("Directo", {"texto": "Mirá el comprobante.", "pantalla": "9:00", "tomas": [shot]}),
                                 *option("Desde el error", {"texto": "Borraste la buena."}))
            self.assertEqual(first.returncode, 0, first.stdout + first.stderr)
            history = f"/api/history/scripts/{script_id}"
            options = self.server.request("GET", history)[1]["candidates"]
            self.assertEqual([(one["number"], one["of"], one["option"]["approach"]) for one in options],
                             [(1, 2, "Directo"), (2, 2, "Desde el error")], "ERROR: las opciones no quedaron numeradas. CÓMO: storage/candidates.ts.")
            status, candidate = self.server.request("GET", f"{history}/candidates/{options[0]['id']}")
            self.assertEqual(status, 200, f"ERROR: no se pudo abrir la alternativa con apoyo: {candidate}. "
                             "POR QUÉ: la propuesta guardada debe poder revisarse. "
                             "CÓMO: revisá GET candidates en reloop/web/src/server/routes/history.ts.")
            line, = candidate["content"]["partes"]
            self.assertEqual(line["texto"], "Mirá el comprobante.",
                             "ERROR: cambió la locución de la alternativa. "
                             "POR QUÉ: quien graba necesita el texto que debe decir. "
                             "CÓMO: revisá cómo se guarda texto en reloop/web/src/server/storage/proposal-answers.ts.")
            self.assertEqual(line["pantalla"], "9:00",
                             "ERROR: cambió el apoyo de pantalla de la alternativa. "
                             "POR QUÉ: el público debe leer solo el texto previsto. "
                             "CÓMO: revisá cómo se guarda pantalla en reloop/web/src/server/storage/proposal-answers.ts.")
            self.assertEqual(line["tomas"], [shot],
                             "ERROR: cambió la toma de la alternativa. "
                             "POR QUÉ: la persona necesita conservar la indicación para grabar. "
                             "CÓMO: revisá cómo se guarda tomas en reloop/web/src/server/storage/proposal-answers.ts.")
            status, without_screen = self.server.request("GET", f"{history}/candidates/{options[1]['id']}")
            self.assertEqual(status, 200, f"ERROR: no se pudo abrir la alternativa sin apoyo: {without_screen}. "
                             "POR QUÉ: el texto de pantalla es opcional para una propuesta. "
                             "CÓMO: revisá GET candidates en reloop/web/src/server/routes/history.ts.")
            other_line, = without_screen["content"]["partes"]
            self.assertFalse(other_line.get("pantalla"),
                             "ERROR: se guardó texto de pantalla para una parte sin apoyo. "
                             "POR QUÉ: aparecería un apoyo que la propuesta no pide. "
                             "CÓMO: revisá el valor de pantalla en reloop/web/src/server/storage/proposal-answers.ts.")
            self.server.request("POST", f"{path}/chat", {"id": "a1b2c3d4e5a2", "text": "Otra variante", "provider": "claude",
                                                         "variantOf": options[1]["id"]})
            shown = run_kit_tool(self, "preproduction.py", "pending-chats").stdout
            for expected in ("otra variante de esta opción («Desde el error»)", "Borraste la buena."):
                self.assertIn(expected, shown, "ERROR: Claude no sabe de qué opción le piden otra. CÓMO: tools/document_chats.py.")
            another = run_kit_tool(self, "preproduction.py", *reply, "a1b2c3d4e5a2", *option("Más corto", {"texto": "Era la otra."}))
            self.assertEqual(another.returncode, 0, another.stdout + another.stderr)
            after = self.server.request("GET", history)[1]
            self.assertEqual([one["id"] for one in after["candidates"][:2]], [one["id"] for one in options],
                             "ERROR: pedir otra variante cambió las que estaban. CÓMO: storage/proposal-answers.ts.")
            self.assertEqual((len(after["candidates"]), len(after["revisions"])), (3, 1),
                             "ERROR: la variante no se sumó o creó una versión. CÓMO: storage/proposal-answers.ts.")
            broken = Path(folder, "rota.json")
            broken.write_text("{", encoding="utf-8")
            refused = run_kit_tool(self, "preproduction.py", *reply, "a1b2c3d4e5a2", "--alternative", "Rota", str(broken))
            self.assertEqual(refused.returncode, 1, refused.stdout + refused.stderr)
            self.assertIn("No pude leer la alternativa «Rota»", refused.stdout + refused.stderr,
                          "ERROR: el archivo roto no se explica. CÓMO: tools/document_chats.py.")
        self.assertEqual(self.server.request("GET", path), before, "ERROR: las opciones cambiaron el guion. CÓMO: storage/proposal-answers.ts.")

    def test_a_shorter_script_keeps_what_the_person_protected(self):
        """Claude atento reads what is protected, cannot propose over it in silence, and says when a time is impossible."""
        script_id, message = "20261229-131000", "a1b2c3d4e5f9"
        path, history = f"/api/preproduction/scripts/{script_id}", f"/api/history/scripts/{script_id}"
        opening = "Mirá la hora de cada foto antes de borrar una."
        status, script = self.server.request("PUT", path, {
            "titulo": "La hora de la foto", "ganchos": [{"dice": opening}],
            "partes": [{"texto": "Compará la hora, el nombre y el tamaño con tu comprobante."}], "cierre": "¿Cuál borrás?"})
        self.assertEqual(status, 200, script)
        for number, sent in enumerate(({"mode": "words", "field": "hook-1", "quote": opening},
                                       {"mode": "meaning", "field": "body-1", "quote": "la hora, el nombre y el tamaño",
                                        "condition": "Que son tres señales"})):
            status, listed = self.server.request("POST", f"{history}/protections", {"id": f"d1b2c3d4e5f{number}", **sent})
            self.assertEqual(status, 200, listed)
        words, meaning = (protection["id"] for protection in listed["protections"])
        place = {"field": "body-1", "before": "Compará", "after": "contucomprobante.", "alone": True,
                 "version": str(self.server.request("GET", path)[1]["editado"])}
        self.server.request("POST", f"{path}/chat", {"id": message, "text": "Acortalo", "provider": "claude",
                                                     "quote": "la hora, el nombre y el tamaño", "place": place})
        before = self.server.request("GET", path)
        shown = run_kit_tool(self, "preproduction.py", "pending-chats").stdout
        for expected in (f"{words} · apertura · Palabras exactas: «{opening}»", f"{meaning} · desarrollo · Condición: Que son tres"):
            self.assertIn(expected, shown, "ERROR: Claude no sabe qué está protegido. CÓMO: document_chats.print_protections.")

        reply = ("reply", script_id, "--answers", message, "--message", "Más corto.", "--replace", message, "hora, nombre y tamaño")
        silent = run_kit_tool(self, "preproduction.py", *reply)
        self.assertNotEqual(silent.returncode, 0)
        self.assertIn(meaning, silent.stdout + silent.stderr)
        said = run_kit_tool(self, "preproduction.py", *reply, "--keeps", meaning, "Siguen las tres")
        self.assertEqual(said.returncode, 0, said.stdout + said.stderr)

        fits = run_kit_tool(self, "preproduction.py", "protected", script_id, "--seconds", "30")
        self.assertEqual(fits.returncode, 0, fits.stdout + fits.stderr)
        impossible = run_kit_tool(self, "preproduction.py", "protected", script_id, "--seconds", "1")
        self.assertEqual(impossible.returncode, 1, impossible.stdout)
        self.assertIn("No entra en 1,0 s sin tocar lo protegido", impossible.stderr)
        self.assertIn("hasta dos recortes viables en los tramos libres", impossible.stderr,
                      "ERROR: el aviso deja sin opciones a quien pidió acortar. POR QUÉ: los fragmentos libres "
                      "todavía se pueden recortar. CÓMO: revisá show_protected en tools/preproduction.py.")
        self.assertIn("dos recortes distintos", shown,
                      "ERROR: la guía omite cómo preparar los recortes. POR QUÉ: Faro tiene que conservar las "
                      "protecciones y explicar la decisión. CÓMO: revisá CHAT_GUIDE en tools/preproduction.py.")
        self.assertEqual(self.server.request("GET", path), before, "ERROR: el guion cambió sin que la persona lo acepte.")

    def test_a_saved_preference_reaches_who_writes_only_in_its_project(self):
        """The kit says whose a script is, and what the person saved for one project is not read in another."""
        help_text = "ERROR: la preferencia no llega a quien escribe, o llega donde no vale. CÓMO: document_chats.print_preferences y remember_owner."
        ids = {"ana/sur": "20261229-133000", "ana/norte": "20261229-133100"}
        with tempfile.TemporaryDirectory() as folder:
            for owner, script_id in ids.items():
                path = Path(folder, "guion.json")
                path.write_text(json.dumps({
                    "titulo": "Dos fotos", "intencion": "educar", "forma": "tip", "pedido": {"tipo": "ninguno"},
                    "gancho": "¿Cuál es la última?", "lineas": ["Compará la hora de cada foto."],
                    "profile": owner, "audience": {"viewer": "Vecinos"}}), encoding="utf-8")
                saved = run_kit_tool(self, "preproduction.py", "save", str(path), "--id", script_id)
                self.assertEqual(saved.returncode, 0, saved.stdout + saved.stderr)
                self.assertNotIn("No pude anotar", saved.stdout + saved.stderr, help_text)
        south, north = (f"/api/preferences/scripts/{script_id}" for script_id in ids.values())
        self.assertEqual(self.server.request("GET", south)[1]["owner"], "ana/sur", help_text)
        script = json.dumps(self.server.request("GET", f"/api/preproduction/scripts/{ids['ana/sur']}")[1])
        self.assertNotIn("ana/sur", script, "ERROR: el perfil quedó dentro del guion. CÓMO: PRIVATE_FIELDS en preproduction.save.")
        rule = "Contalo en primera persona."
        # the kit only reads: the harness speaks as the page
        status, listed = self.server.request("POST", south, {"id": "f1b2c3d4e5f0", "text": rule, "scope": "project", "expectedOwner": "ana/sur"})
        self.assertEqual(status, 200, listed)

        def read(*arguments):
            result = run_kit_tool(self, "preproduction.py", "preferences", *arguments, "--json")
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
            return [preference["text"] for preference in json.loads(result.stdout)["preferences"]]

        self.assertEqual([read(ids["ana/sur"]), read("--profile", "ana/sur")], [[rule], [rule]], help_text)
        self.assertEqual([read(ids["ana/norte"]), read("--profile", "ana/norte"), read("--profile", "ana")], [[], [], []], help_text)
        wrong = run_kit_tool(self, "preproduction.py", "preferences", "--profile", "../ana")
        self.assertEqual(wrong.returncode, 2, wrong.stdout + wrong.stderr)

        for number, script_id in enumerate(ids.values()):
            self.server.request("POST", f"/api/preproduction/scripts/{script_id}/chat",
                                {"id": f"f1b2c3d4e5a{number}", "text": "Mejoralo", "provider": "claude"})
        shown = run_kit_tool(self, "preproduction.py", "pending-chats").stdout
        self.assertEqual(shown.count(f"{rule} (proyecto ana/sur)"), 1, f"{help_text}\n{shown}")
        self.assertIn("Las guarda solo la persona", shown, help_text)

        added = run_kit_tool(self, "ideas.py", "add", "Fotos repetidas", "--body", "Compará la hora.")
        self.assertEqual(added.returncode, 0, added.stdout + added.stderr)
        idea = next(each for each in self.server.request("GET", "/api/ideas")[1]["ideas"] if each["title"] == "Fotos repetidas")
        self.server.request("POST", f"/api/preferences/ideas/{idea['id']}", {"id": "f1b2c3d4e5f1", "text": "Empezá por el error.", "scope": "document", "expectedOwner": None})
        self.server.request("POST", f"/api/ideas/{idea['id']}/messages", {"id": "f1b2c3d4e5b0", "text": "Mejorala", "provider": "claude"})
        self.assertIn("Empezá por el error. (solo este texto)", run_kit_tool(self, "ideas.py", "pending-chats").stdout, help_text)

    def test_comments_are_resolved_one_by_one_from_the_kit(self):
        """In a script and in an idea, Claude reads what was asked about which words, answers each comment and changes nothing."""
        help_text = "ERROR: Faro no puede contestar un comentario. CÓMO: revisá los comentarios en tools/document_chats.py."
        lines = ["Compará la hora de cada foto.", "Borrá la vieja.", "Avisale a tu equipo."]
        script_id = "20261229-132000"
        status, script = self.server.request("PUT", f"/api/preproduction/scripts/{script_id}", {
            "titulo": "Dos fotos", "ganchos": [{"dice": "¿Cuál es la última?"}], "partes": [{"texto": line} for line in lines]})
        self.assertEqual(status, 200, script)
        added = run_kit_tool(self, "ideas.py", "add", "Dos fotos", "--body", "\n".join(lines))
        self.assertEqual(added.returncode, 0, added.stdout + added.stderr)
        idea = next(each for each in self.server.request("GET", "/api/ideas")[1]["ideas"] if each["title"] == "Dos fotos")
        documents = (("scripts", script_id, "preproduction.py", f"/api/preproduction/scripts/{script_id}/chat",
                      ("body-1", "body-2", "body-3")),
                     ("ideas", idea["id"], "ideas.py", f"/api/ideas/{idea['id']}/messages", ("body",) * 3))
        for kind, document_id, tool, chat, fields in documents:
            with self.subTest(kind):
                history = f"/api/history/{kind}/{document_id}"
                ids = [f"e1b2c3d4e5f{number}" for number in range(3)]
                stamp = self.server.request("GET", history)[1]["version"]
                for comment, line, field, asked in zip(ids, lines, fields, ("Sumá el nombre", "Decí cuál", "¿Hace falta?")):
                    beside = "".join(lines).replace(" ", "").split(line.replace(" ", ""))
                    status, noted = self.server.request("POST", f"{history}/comments", {
                        "id": comment, "text": asked, "quote": line,
                        "place": {"field": field, "before": beside[0][-40:] if kind == "ideas" else "",
                                  "after": beside[1][:40] if kind == "ideas" else "", "alone": True, "version": stamp}})
                    self.assertEqual(status, 200, noted)
                self.server.request("PUT", f"{history}/comments/{ids[2]}", {"text": "¿Hace falta avisar?"})
                message = "e1b2c3d4e5fa"
                status, sent = self.server.request("POST", chat, {"id": message, "text": "Resolvé estos comentarios",
                                                                  "provider": "claude", "comments": ids})
                self.assertEqual(status, 200, sent)
                before = self.server.request("GET", history)[1]["version"]
                shown = run_kit_tool(self, tool, "pending-chats").stdout
                for expected in (f"{ids[0]} · ", "«Borrá la vieja.»: Decí cuál", "¿Hace falta avisar?", "--resolve", "--leave"):
                    self.assertIn(expected, shown, help_text)

                answer = ("reply", document_id, "--answers", message, "--message", "Dos listos y una pregunta.",
                          "--resolve", ids[0], "Compará la hora y el nombre.", "--resolve", ids[1], "Borrá la de menos filas.")
                partial = run_kit_tool(self, tool, *answer)
                self.assertNotEqual(partial.returncode, 0, help_text)
                self.assertIn(ids[2], partial.stdout + partial.stderr, help_text)
                complete = run_kit_tool(self, tool, *answer, "--leave", ids[2], "¿Quiénes lo usan?")
                self.assertEqual(complete.returncode, 0, complete.stdout + complete.stderr)
                after = self.server.request("GET", history)[1]
                self.assertEqual(after["version"], before, "ERROR: el texto cambió sin que la persona lo acepte.")
                self.assertEqual([bool(comment.get("resolved")) for comment in after["comments"]], [False] * 3, help_text)
                self.assertEqual(after["comments"][2]["replies"][-1]["text"], "¿Quiénes lo usan?", help_text)

    def test_an_answer_and_a_critique_leave_a_reading_as_it_was(self):
        """Faro sees what the person answered to a reading. Its opinion in the chat is not another reading."""
        help_text = ("ERROR: la opinión del chat pasó por una lectura, o la respuesta de la persona no llegó con su motivo. "
                     "POR QUÉ: un texto quedaría aprobado sin que nadie lo lea. CÓMO: print_comments en "
                     "tools/document_chats.py y reloop/web/src/server/storage/script-verdicts.ts.")
        script_id = "20261230-101500"
        path = f"/api/preproduction/scripts/{script_id}"
        status, saved = self.server.request("PUT", path, {
            "titulo": "Dos planillas", "ganchos": [{"dice": "¿Cuál es la última?"}], "partes": [{"texto": "Compará la hora."}]})
        self.assertEqual(status, 200, saved)
        versions = self.server.request("GET", f"{path}/verdicts")[1]["versions"]
        status, sent = self.server.request("POST", f"{path}/verdicts", {
            "fingerprint": "huella", "decision": "blocked", "score": 6, "best": 1, "blind": True, "missing": [],
            "impressions": {"1": {"understood": "Hay dos.", "expects": "Cuál es.", "leave": "Si tarda."}},
            "observations": [{"at": "B1", "field": "text", "quote": "la hora", "kind": "error",
                              "reason": "Las dos tienen la misma hora.", "fix": "Compará la fecha."}],
            "versions": [{"opening": version["opening"], "id": version["id"]} for version in versions]})
        self.assertEqual(status, 200, sent)
        before = self.server.request("GET", f"{path}/verdicts")[1]
        history = f"/api/history/scripts/{script_id}"
        comment, message = "f1b2c3d4e5f0", "f1b2c3d4e5fa"
        status, noted = self.server.request("POST", f"{history}/comments", {
            "id": comment, "text": "En la toma se ve la fecha.", "quote": "la hora",
            "observation": before["versions"][0]["verdict"]["observations"][0]["id"],
            "place": {"field": "body-1", "before": "Compará", "after": ".", "alone": True,
                      "version": self.server.request("GET", history)[1]["version"]}})
        self.assertEqual(status, 200, noted)
        status, asked = self.server.request("POST", f"{path}/chat", {
            "id": message, "text": "Criticá esto", "provider": "claude", "comments": [comment]})
        self.assertEqual(status, 200, asked)
        shown = run_kit_tool(self, "preproduction.py", "pending-chats").stdout
        self.assertIn("Le contesta a una lectura que dijo: Las dos tienen la misma hora.", shown, help_text)
        self.assertIn("no cuenta como lectura independiente", shown, help_text)
        replied = run_kit_tool(self, "preproduction.py", "reply", script_id, "--answers", message, "--message",
                               "Está listo para grabar.", "--leave", comment, "Lo decidís vos.")
        self.assertEqual(replied.returncode, 0, replied.stdout + replied.stderr)
        self.assertEqual(self.server.request("GET", f"{path}/verdicts")[1], before, help_text)

    def test_an_alternate_closing_keeps_its_observation_on_the_reviewed_text(self):
        path = "/api/preproduction/scripts/20261230-101501"
        status, saved = self.server.request("PUT", path, {
            "titulo": "Dos cierres", "ganchos": [{"dice": "¿Cuál es la última planilla?"}],
            "partes": [{"texto": "Compará las fechas."}], "cierre": "Guardá la planilla.",
            "cierres_extra": ["Mirá el ejemplo en el enlace.", "Revisá la fecha de carga."],
        })
        self.assertEqual(status, 200, saved)
        versions = self.server.request("GET", f"{path}/verdicts")[1]["versions"]
        request = {
            "fingerprint": "lectura-de-dos-cierres", "decision": "rewrite", "score": 7, "best": 1, "blind": True,
            "missing": [], "impressions": {"1": {"understood": "Hay dos archivos.", "expects": "Cómo elegir.",
                                               "leave": "Si no compara las fechas."}},
            "versions": [{"opening": version["opening"], "id": version["id"]} for version in versions],
        }
        observation = {"at": "C2", "field": "text", "quote": "el ejemplo en el enlace", "kind": "editorial",
                       "reason": "El ejemplo ya aparece en la pieza.", "fix": "Explicá qué hay al abrir el enlace."}
        interest = {"at": "C2", "field": "text", "quote": observation["quote"], "source": "progress", "change": "none",
                    "reason": observation["reason"], "fix": observation["fix"]}
        status, response = self.server.request("POST", f"{path}/verdicts", {
            **request, "observations": [observation], "interest": [interest],
        })
        self.assertEqual(status, 200, response)
        verdict = self.server.request("GET", f"{path}/verdicts")[1]["versions"][0]["verdict"]
        stored, = verdict["observations"]
        self.assertEqual(verdict["interest"], [interest], "El mapa conserva el mismo cierre citado por el dictamen.")
        self.assertEqual((stored["at"], stored["quote"]), ("C2", observation["quote"]),
                         "La crítica de una opción tiene que quedar en su lugar y conservar su frase.")

        wrong_anchors = (
            {**observation, "at": "C"},
            {**observation, "at": "C3"},
            {**observation, "intervals": {"1": {"source": "estimated", "start": 2, "end": 4}}},
        )
        for wrong in wrong_anchors:
            with self.subTest(observation=wrong):
                status, response = self.server.request("POST", f"{path}/verdicts", {**request, "observations": [wrong]})
                self.assertEqual(status, 400, response)

        status, changed = self.server.request("POST", path, {
            "cierres_extra": ["Consultá la tabla de fechas."], "editado_base": saved["editado"],
        })
        self.assertEqual(status, 200, changed)
        version = self.server.request("GET", f"{path}/verdicts")[1]["versions"][0]
        self.assertNotEqual(version["id"], versions[0]["id"], "Al cambiar una opción se necesita una nueva lectura.")
        self.assertIsNone(version.get("verdict"), "El cierre nuevo no debe mostrar como vigente la crítica del anterior.")

    def test_the_same_script_keeps_its_verdict_checked_alone_saved_or_in_a_batch(self):
        """An educational piece, a demo and one the reader rejected. The batch approves only what was approved on its own,
        a piece without its own review stays out, and repeating it does not duplicate any script."""
        kit = tempfile.mkdtemp(prefix="reloop-integration-kit-")
        self.addCleanup(shutil.rmtree, kit, ignore_errors=True)
        folder = os.path.join(kit, "trabajo")
        os.makedirs(os.path.join(folder, "verification"))
        with open(os.path.join(folder, "verification", "lint_script.py"), "w", encoding="utf-8") as verifier:
            verifier.write(BATCH_VERIFIER)
        with open(os.path.join(kit, ".instalado"), "w", encoding="utf-8") as installed:
            installed.write(f"kit={folder}\n")

        def write(name, content):
            with open(os.path.join(folder, name), "w", encoding="utf-8") as target:
                json.dump(content, target)

        def command(*arguments):
            return subprocess.run([sys.executable, os.path.join(TOOLS_DIR, "preproduction.py"), *arguments], cwd=folder,
                                  capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120,
                                  env={**os.environ, "PYTHONIOENCODING": "utf-8", "EKIA_HOME": kit,
                                       "RELOOP_URL": f"http://127.0.0.1:{self.server.port}"})

        def reading(script_id):
            version = self.server.request("GET", f"/api/preproduction/scripts/{script_id}/verdicts")[1]["versions"][0]
            kept = version["verdict"]
            if kept:
                self.assertEqual(kept["interest"], [{"at": "B1", "field": "text", "quote": "Buscá la hora",
                                  "source": "progress", "change": "proof", "question": "¿Cómo la distingo?",
                                  "reason": "La prueba está en la foto."}])
            return kept and [kept[field] for field in ("fingerprint", "evidence", "decision", "score", "pace")]

        interval = {"source": "estimated", "start": 1.6, "end": 2.4}
        blocker = {"at": "B1", "field": "text", "quote": "Buscá la hora", "kind": "editorial",
                   "severity": "blocking", "intervals": {"G1": interval},
                   "reason": "La instrucción no distingue las horas.", "fix": "Nombrá qué hora comparar."}

        def findings(script_id):
            versions = self.server.request("GET", f"/api/preproduction/scripts/{script_id}/verdicts")[1]["versions"]
            return versions[0]["verdict"]["observations"]

        def assert_blocker(script_id):
            self.assertEqual([{field: found.get(field) for field in ("quote", "severity", "interval")}
                              for found in findings(script_id)],
                             [{"quote": blocker["quote"], "severity": "blocking", "interval": interval}],
                             "El hallazgo y el intervalo que guardó el CLI tienen que llegar a la apertura de Reloop.")

        for name, shape, purpose, decision in (("clase", "pasos", "educar", "candidate"), ("demo", "demo", "vender", "priority"),
                                               ("floja", "pasos", "educar", "rewrite")):
            draft = {"titulo": f"Pieza {name}", "intencion": purpose, "forma": shape, "pedido": {"tipo": "ninguno"},
                     "gancho": f"Mirá la {name}.", "lineas": ["Buscá la hora en la foto."]}
            if name == "demo":
                draft["descripcion"] = "La foto permite comprobar el horario."
            write(f"{name}.json", draft)
            checked = command("save", f"{name}.json", "--check")
            self.assertTrue(checked.stdout, checked.stderr)
            review = {"fingerprint": json.loads(checked.stdout)["fingerprint"], "decision": decision,
                      "critique": {"best": {"at": "G1"}, "map": [{"at": "B1", "quote": "Buscá la hora",
                          "question": "¿Cómo la distingo?", "change": "proof", "lost": "La prueba está en la foto."}]}}
            if name == "floja":
                review["observations"] = [blocker]
                write("floja.aprobada.json", {**review, "decision": "candidate"})
            write(f"{name}.review.json", review)
        alone = {}
        for name in ("clase", "demo", "floja"):
            checked = command("save", f"{name}.json", "--review", f"{name}.review.json", "--check")
            self.assertEqual(checked.returncode, 0, checked.stdout + checked.stderr)
            saved = command("save", f"{name}.json", "--review", f"{name}.review.json")
            self.assertEqual(saved.returncode, 0, saved.stdout + saved.stderr)
            script_id = re.search(r"^ID (\S+)$", saved.stdout, re.M)[1]
            alone[name] = reading(script_id)
            self.assertEqual(alone[name][0], json.loads(checked.stdout)["fingerprint"])
            if name == "floja":
                assert_blocker(script_id)

        pieces = [{"script": f"{name}.json", "review": f"{name}.review.json"} for name in ("clase", "floja", "demo")]
        write("sin-leer.json", {"titulo": "Sin leer", "intencion": "educar", "forma": "pasos", "pedido": {"tipo": "ninguno"},
                                "gancho": "Mirá otra cosa.", "lineas": ["Buscá la hora en la foto."]})
        write("lote.json", [*pieces, {"script": "sin-leer.json"}])
        checked = command("batch", "lote.json", "--check")
        self.assertEqual((checked.returncode, json.loads(checked.stdout)["observed"]), (1, ["sin-leer.json"]), checked.stderr)
        count = lambda: len(self.server.request("GET", "/api/preproduction")[1]["guiones"])
        before = count()
        saved = command("batch", "lote.json")
        self.assertEqual(saved.returncode, 1, saved.stdout + saved.stderr)
        summary = saved.stdout[saved.stdout.index("Aprobados para grabar (2)"):]
        self.assertRegex(summary, r"(?s)clase\.json.*demo\.json.*borrador.*\(1\).*floja\.json.*Sin guardar \(1\).*sin-leer\.json")
        with open(os.path.join(folder, "lote.json"), encoding="utf-8") as batch:
            ids = {piece["script"].removesuffix(".json"): piece.get("id") for piece in json.load(batch)}
        self.assertIsNone(ids.pop("sin-leer"))
        self.assertEqual({name: reading(script_id) for name, script_id in ids.items()}, alone,
                         "ERROR: el dictamen o su evidencia cambian según la ruta. CÓMO: save y script_batch en tools/.")
        self.assertEqual([alone["clase"][2], alone["demo"][2], alone["floja"][2]], ["candidate", "priority", "rewrite"])
        assert_blocker(ids["floja"])
        # El caso sin descripción vuelve a comprobarse con ID. El que tiene texto lo hereda al omitir ese campo.
        with open(os.path.join(folder, "demo.json"), encoding="utf-8") as source:
            demo = json.load(source)
        demo.pop("descripcion")
        write("demo.json", demo)
        diagnosis = ("ERROR: la reapertura cambió la huella del mismo guion. POR QUÉ: inutiliza el dictamen aunque no "
                     "haya cambiado el texto. CÓMO: revisá los campos heredados en save de tools/preproduction.py.")
        for name in ("clase", "demo"):
            reopened = command("save", f"{name}.json", "--id", ids[name], "--review", f"{name}.review.json", "--check")
            self.assertEqual(reopened.returncode, 0, diagnosis + "\n" + reopened.stdout + reopened.stderr)
            self.assertEqual(json.loads(reopened.stdout)["fingerprint"], alone[name][0], diagnosis)
        preflight = command("batch", "lote.json", "--check")
        self.assertEqual(json.loads(preflight.stdout)["observed"], ["sin-leer.json"], diagnosis)
        again = command("batch", "lote.json")
        self.assertEqual((again.returncode, count() - before), (1, 3), again.stdout + again.stderr)
        self.assertEqual({name: reading(script_id) for name, script_id in ids.items()}, alone)
        rejected = command("save", "floja.json", "--review", "floja.aprobada.json")
        output = rejected.stdout + rejected.stderr
        self.assertEqual(rejected.returncode, 0, output)
        self.assertIn("guardado sin su dictamen", output)
        self.assertIn("Para aprobar, resolvé los hallazgos que bloquean", output)
        self.assertIsNone(reading(re.search(r"^ID (\S+)$", rejected.stdout, re.M)[1]))
        assert_blocker(ids["floja"])
        # with another pace the review of each piece no longer signs it, and Reloop shows it as unread
        self.server.request("PUT", "/api/preproduction/pace", {"valor": 3.4})
        self.addCleanup(self.server.request, "DELETE", "/api/preproduction/pace")
        self.assertEqual([reading(script_id) for script_id in ids.values()], [None] * 3)
        stale = command("batch", "lote.json", "--check")
        self.assertEqual(len(json.loads(stale.stdout)["observed"]), 4, stale.stdout)

    def test_a_verdict_that_arrives_late_stays_with_the_text_it_read(self):
        """Someone edits the script between the save and its verdict. The new words are not approved."""
        from unittest import mock
        import preproduction
        script_id = "20261229-132000"
        path = f"/api/preproduction/scripts/{script_id}"
        status, saved = self.server.request("PUT", path, {"titulo": "La hora", "ganchos": [{"dice": "Mirá la hora."}],
                                                          "partes": [{"texto": "Compará."}]})
        self.assertEqual(status, 200, saved)
        self.server.request("POST", f"/api/history/scripts/{script_id}")
        self.server.request("POST", path, {"gancho": "¿Qué hora dice?"})
        verdict = {"fingerprint": "huella", "decision": "candidate", "score": 8.0, "best": 1, "observations": [], "blind": True,
                   "missing": [], "impressions": {"1": {"understood": "Una hora.", "expects": "Cuál.", "leave": "Si tarda."}}}
        with mock.patch.object(preproduction.reloop, "request", lambda *sent: self.server.request(*sent)[1]):
            preproduction.remember_verdict(script_id, saved, verdict, 2.7, None)
        _, after = self.server.request("GET", f"{path}/verdicts")
        self.assertEqual([len(after["verdicts"]), after["versions"][0]["verdict"], after["versions"][0]["stale"]["changed"]],
                         [1, None, ["opening"]], "ERROR: el dictamen de otro texto aprobó el de ahora, o se perdió. "
                         "CÓMO: remember_verdict en tools/preproduction.py y readText en storage/script-verdicts.ts.")

    def test_a_question_about_a_script_is_answered_without_changing_it(self):
        """The chat of a script: Claude atento gets «Conversar guiones», `preproduction.py pending-chats` shows the script,
        what was said and the phrase chosen, and `reply` answers. The script and its versions stay the same."""
        import watcher
        script_id, message = "20261229-120000", "a1b2c3d4e5f7"
        path = f"/api/preproduction/scripts/{script_id}"
        status, saved = self.server.request("PUT", path, {"titulo": "La hora de la foto", "ganchos": [{"dice": "Mirá la hora."}],
                                                          "partes": [{"texto": "Compará con tu comprobante."}]})
        self.assertEqual(status, 200, saved)
        self.server.request("PUT", "/api/watch", {"enabled": True})
        try:
            before = self.server.request("GET", path)
            self.server.request("POST", f"{path}/chat", {"id": message, "text": "¿Se entiende?", "quote": "Mirá la hora.",
                                                         "provider": "claude"})
            _, lines, instructions = self.listen(0)
            self.assertTrue(any(line.startswith("- Conversar guiones: 1 guion") for line in lines),
                            f"ERROR: el mensaje no le llegó a Claude atento: {lines}. CÓMO: notifyWatch en routes/script-chat.ts.")
            self.assertIn("python preproduction.py pending-chats", instructions)
            self.assertEqual(watcher.task_title(lines), "Conversar sobre 1 guion", "ERROR: la tarjeta no dice qué hace. CÓMO: "
                             "watcher.task_title con RX_TEXT_JOBS.")
            shown = run_kit_tool(self, "preproduction.py", "pending-chats")
            for expected in ("La hora de la foto", "¿Se entiende?", "«Mirá la hora.»", f"--answers {message}", "La respuesta no cambia"):
                self.assertIn(expected, shown.stdout, f"ERROR: `pending-chats` no muestra «{expected}». POR QUÉ: Claude "
                              f"contesta con eso. CÓMO: pending_chats en tools/preproduction.py. {shown.stderr}")
            replied = run_kit_tool(self, "preproduction.py", "reply", script_id, "--answers", message, "--message", "Sí, se entiende.")
            self.assertEqual(replied.returncode, 0, replied.stdout + replied.stderr)
            self.assertEqual(self.server.request("GET", path), before, "ERROR: conversar cambió el guion. CÓMO: "
                             "routes/script-chat.ts solo escribe la conversación.")
            _, chat = self.server.request("GET", f"{path}/chat")
            self.assertEqual([entry["text"] for entry in chat["messages"]], ["¿Se entiende?", "Sí, se entiende."])
            again = run_kit_tool(self, "preproduction.py", "reply", script_id, "--answers", message, "--message", "Otra vez")
            self.assertNotEqual(again.returncode, 0, again.stdout)
            self.assertIn("ya está respondida", again.stdout + again.stderr)
        finally:
            self.server.request("PUT", "/api/watch", {"enabled": False})


@unittest.skipIf(wrangler_missing_reason(), wrangler_missing_reason() or "")
class ReloopPhoneDoorTests(unittest.TestCase):
    """The phone's door (tools/phone.py) in front of a throwaway Reloop: the phone enters with the code and lands on
    Reloop, now served by the React app."""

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

    def test_outcomes_survive_phone_and_computer_edits(self):
        _, headers, _ = self.through_door("POST", "/phone", {"code": self.gate.conf["code"]})
        cookie = headers["set-cookie"].split(";", 1)[0]
        _, video = self.server.request("POST", "/api/upload/start", {"title": "Ensayo", "type": "video/mp4"})
        path = f"/api/outcomes/{video['vid']}"
        values = {"views": 1200, "shares": 0, "averageSeconds": 7.5}
        repair = ("ERROR: resultados inconsistentes. POR QUÉ: una revisión puede perderse entre compu y celu. "
                  "CÓMO: revisá reloop/web/src/server/routes/outcomes.ts y la puerta en tools/phone.py.")
        status, _, response = self.through_door("PUT", path, {"revision": 0, "values": values}, cookie=cookie)
        self.assertEqual((status, json.loads(response).get("revision")), (200, 1), repair)
        status, report = self.server.request("GET", path)
        self.assertEqual((status, report["history"][0]["values"]), (200, values), repair)
        changed = {**values, "shares": 11}
        status, _ = self.server.request("PUT", path, {"revision": 1, "values": changed})
        self.assertEqual(status, 200, repair)
        status, _, _ = self.through_door("PUT", path, {"revision": 1, "values": values}, cookie=cookie)
        self.assertEqual(status, 409, repair)
        _, _, response = self.through_door("GET", path, cookie=cookie)
        self.assertEqual([row["values"] for row in json.loads(response)["history"]], [changed, values], repair)

    def test_the_phone_enters_with_the_code_and_opens_the_shared_app(self):
        status, headers, _ = self.through_door("GET", "/")
        self.assertEqual((status, headers.get("location")), (302, "/phone"), "ERROR: sin la cookie del celu, la página no "
                         "manda a poner el código. CÓMO: revisá handle_request en tools/phone.py.")
        status, headers, _ = self.through_door("POST", "/phone", {"code": self.gate.conf["code"]})
        self.assertEqual(status, 200)
        cookie = headers["set-cookie"].split(";", 1)[0]
        self.assertTrue(cookie.startswith(f"{self.phone.COOKIE_NAME}="))

        status, headers, _ = self.through_door("GET", "/phone", cookie=cookie)
        self.assertEqual((status, headers.get("location")), (302, "/#"))
        status, _, page = self.through_door("GET", "/", cookie=cookie)
        self.assertEqual(status, 200, page[:300])
        self.assertIn('src="/reloop-app/reloop-app.js"', page, "ERROR: la puerta del celu no llega a Reloop en la "
                      "app de React. CÓMO: revisá app-routes.json y forward() en tools/phone.py.")
        self.assertIn("window.RELOOP_LOCAL=1", page)
        status, _, script = self.through_door("GET", "/reloop-app/reloop-app.js", cookie=cookie)
        self.assertEqual(status, 200, "ERROR: el celu no puede bajar el script de la app. CÓMO: la puerta pasa todo "
                                      "lo que no es /phone a Reloop (forward en tools/phone.py).")

        status, body = self.server.request("POST", "/api/upload/start", {"title": "Desde el celu", "type": "video/mp4"})
        vid = body["vid"]
        status, _, page = self.through_door("GET", f"/v/{vid}", cookie=cookie)
        self.assertEqual(status, 200)
        self.assertIn("<title>Desde el celu · Reloop</title>", page)
        status, _, comment = self.through_door("POST", f"/api/comment/{vid}", {"name": "Guido", "text": "desde el celu", "t": 1},
                                               cookie=cookie)
        self.assertEqual(status, 200, comment)

        status, _, public = self.through_door("GET", "/reloop.webmanifest")
        self.assertEqual(status, 200)
        self.assertNotIn(self.gate.conf["code"], public)
        self.assertEqual(json.loads(public)["start_url"], "/")
        status, _, manifest = self.through_door("GET", "/reloop.webmanifest", cookie=cookie)
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(manifest)["start_url"], f"/phone#c={self.gate.conf['code']}",
                         "ERROR: el ícono de inicio del celu no abre Reloop con el código. CÓMO: manifest() en tools/phone.py.")

    def test_the_files_of_a_script_open_and_download_on_the_phone_with_only_its_cookie(self):
        """«Recursos para compartir» (08/12/2026): the phone opens a script's file the way the browser does when a person
        taps «Ver» or «Descargar» in Guiones (a plain navigation: only the cookie, none of the headers `fetch` adds). The
        door lets it through with the session and answers 401 without it, and the file arrives intact with its headers."""
        import http.client
        pdf_bytes = b"%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF\n"
        script_id = "20261208-120000"
        uploaded = urllib.request.urlopen(urllib.request.Request(
            f"http://127.0.0.1:{self.server.port}/api/preproduction/scripts/{script_id}/files?name=guia.pdf", data=pdf_bytes,
            method="POST", headers={"content-type": "application/octet-stream"}), timeout=30)
        entry = json.loads(uploaded.read())
        status, created = self.server.request("PUT", f"/api/preproduction/scripts/{script_id}", {
            "titulo": "Guion con archivo", "ganchos": [{"dice": "Mirá esto"}], "partes": [{"texto": "Una línea"}, {"texto": "Otra línea"}],
            "recursos": {"archivos": [{"id": entry["id"], "nombre": "guia.pdf"}]}})
        self.assertEqual(status, 200, created)
        _, headers, _ = self.through_door("POST", "/phone", {"code": self.gate.conf["code"]})
        cookie = headers["set-cookie"].split(";", 1)[0]

        def file_through_door(query, with_cookie):
            connection = http.client.HTTPConnection("127.0.0.1", self.gate_port, timeout=30)
            connection.request("GET", f"/api/preproduction/scripts/{script_id}/files/{entry['id']}{query}",
                               headers={"cookie": cookie} if with_cookie else {})
            response = connection.getresponse()
            answer = (response.status, {k.lower(): v for k, v in response.getheaders()}, response.read())
            connection.close()
            return answer

        status, seen, body = file_through_door("", True)
        self.assertEqual((status, body, seen.get("content-type")), (200, pdf_bytes, "application/pdf"),
                         "ERROR: el celu no puede ver el archivo del guion con solo su cookie. POR QUÉ: «Ver» es un link, no un fetch: "
                         "no lleva ningún header propio. CÓMO: revisá forward() en tools/phone.py y las rutas de archivos en "
                         "reloop/web/src/server/routes/preproduction.ts.")
        self.assertIn("inline", seen.get("content-disposition", ""))
        self.assertEqual(seen.get("x-content-type-options"), "nosniff")
        status, seen, body = file_through_door("?download=1", True)
        self.assertEqual((status, body), (200, pdf_bytes))
        self.assertIn("attachment", seen.get("content-disposition", ""))
        self.assertIn("guia.pdf", seen.get("content-disposition", ""))
        status, _, _ = file_through_door("", False)
        self.assertEqual(status, 401, "ERROR: la puerta del celu dejó bajar un archivo del guion sin la cookie. POR QUÉ: cualquiera "
                                      "en la wifi lo vería. CÓMO: handle_request en tools/phone.py.")
        status, _, page = self.through_door("GET", f"/preproduction#/g/{script_id}", cookie=cookie)
        self.assertEqual(status, 200, page[:300])

    def test_a_story_claude_saves_for_a_script_is_published_from_the_phone_and_claude_reads_how_it_went(self):
        """Historias en el celular (08/12/2026): `stories.py save` puts a story with a `scriptId`, the phone reads it through the
        door (its page, the stories of the script, the photo by bytes and by range), marks it as published with how many
        answered and what worked, and `stories.py learnings` shows Claude what the phone wrote. The door refuses without the
        session, and a save from the phone that starts from an old version is refused (409) without overwriting."""
        import http.client
        script_id = "20261208-130000"
        status, created = self.server.request("PUT", f"/api/preproduction/scripts/{script_id}", {
            "titulo": "Guion con historias", "ganchos": [{"dice": "Mirá esto"}], "partes": [{"texto": "Una línea"}]})
        self.assertEqual(status, 200, created)
        story = {"title": "Detrás del guion", "purpose": "brand", "kind": "behind_scenes", "scriptId": script_id,
                 "frames": [{"visual": "el escritorio", "text": "Arrancamos"},
                            {"text": "¿Cuál te gusta?", "sticker": {"type": "poll", "prompt": "Elegí", "options": ["Este", "Aquel"]}}]}
        story_file = os.path.join(self.workspace, "historia-celu.json")
        with open(story_file, "w", encoding="utf-8") as file:
            json.dump(story, file, ensure_ascii=False)
        saved = run_stories(self, "save", story_file)
        self.assertEqual(saved.returncode, 0, saved.stdout + saved.stderr)
        _, listed = self.server.request("GET", f"/api/stories?scriptId={script_id}")
        stored = listed["stories"][0]
        png = b"\x89PNG\r\n\x1a\n" + bytes(range(64))
        upload = urllib.request.Request(f"http://127.0.0.1:{self.server.port}/api/stories/{stored['id']}/files?name=foto.png",
                                        data=png, method="POST", headers={"content-type": "application/octet-stream"})
        with urllib.request.urlopen(upload, timeout=30) as response:
            media = json.loads(response.read())
        status, attached = self.server.request("PATCH", f"/api/stories/{stored['id']}", {
            "frames": [dict(stored["frames"][0], media=media), stored["frames"][1]], "baseUpdatedAt": stored["updatedAt"]})
        self.assertEqual(status, 200, attached)

        _, headers, _ = self.through_door("POST", "/phone", {"code": self.gate.conf["code"]})
        cookie = headers["set-cookie"].split(";", 1)[0]

        def raw_through_door(method, path, body=None, extra_headers=None, with_cookie=True):
            connection = http.client.HTTPConnection("127.0.0.1", self.gate_port, timeout=30)
            request_headers = dict(extra_headers or {})
            if with_cookie:
                request_headers["cookie"] = cookie
            if body is not None:
                request_headers["content-type"] = "application/json"
            connection.request(method, path, body=None if body is None else json.dumps(body), headers=request_headers)
            response = connection.getresponse()
            answer = (response.status, {k.lower(): v for k, v in response.getheaders()}, response.read())
            connection.close()
            return answer

        for page in ("/stories", f"/stories?open={stored['id']}", f"/preproduction#/g/{script_id}"):
            status, _, body = raw_through_door("GET", page)
            self.assertEqual(status, 200, f"ERROR: la puerta del celu no sirve {page}. POR QUÉ: La persona publica las historias desde "
                            "ahí. CÓMO: agregá la ruta a reloop/web/public/app-routes.json y a web/src/app/router.tsx.")
            self.assertIn(b'src="/reloop-app/reloop-app.js"', body)

        status, _, body = raw_through_door("GET", f"/api/stories?scriptId={script_id}")
        phone_list = json.loads(body)["stories"]
        self.assertEqual([one["id"] for one in phone_list], [stored["id"]],
                         "ERROR: el celu no lee las historias del guion por la puerta. CÓMO: GET /api/stories?scriptId= en "
                         "reloop/web/src/server/routes/stories.ts.")
        file_path = f"/api/stories/{stored['id']}/files/{media['id']}"
        status, seen, body = raw_through_door("GET", file_path)
        self.assertEqual((status, body, seen.get("content-type")), (200, png, "image/png"),
                         "ERROR: el celu no puede bajar la foto de la historia con solo su cookie. POR QUÉ: «Compartir» y "
                         "«Guardar» la leen de ahí. CÓMO: forward() en tools/phone.py y story-files.ts.")
        status, seen, body = raw_through_door("GET", file_path, extra_headers={"range": "bytes=0-7"})
        self.assertEqual((status, body), (206, png[:8]), "ERROR: la puerta no deja pasar el Range de un archivo de historia. "
                         "POR QUÉ: un video se ve y se mueve por rangos. CÓMO: forward() en tools/phone.py.")
        status, seen, body = raw_through_door("GET", file_path + "?download=1")
        self.assertIn("attachment", seen.get("content-disposition", ""))
        self.assertEqual(status, 200)

        status, _, _ = raw_through_door("GET", file_path, with_cookie=False)
        self.assertEqual(status, 401, "ERROR: la puerta del celu dejó bajar un archivo de historia sin la cookie. POR QUÉ: "
                                      "cualquiera en la wifi lo vería. CÓMO: handle_request en tools/phone.py.")
        status, _, _ = raw_through_door("PATCH", f"/api/stories/{stored['id']}", {"status": "published", "baseUpdatedAt": "x"}, with_cookie=False)
        self.assertEqual(status, 401, "ERROR: la puerta del celu dejó guardar una historia sin la cookie.")

        status, _, body = raw_through_door("PATCH", f"/api/stories/{stored['id']}", {"status": "published", "baseUpdatedAt": "2020-01-01T00:00:00.000Z"})
        self.assertEqual(status, 409, "ERROR: el celu pudo guardar sobre una versión vieja de la historia. POR QUÉ: pisaría lo que "
                                      "Claude o la compu cambiaron. CÓMO: el chequeo de baseUpdatedAt en storage/stories.ts.")
        _, untouched = self.server.request("GET", f"/api/stories/{stored['id']}")
        self.assertEqual(untouched["status"], "idea")

        status, _, body = raw_through_door("PATCH", f"/api/stories/{stored['id']}", {"status": "published", "baseUpdatedAt": attached["updatedAt"]})
        self.assertEqual(status, 200, body)
        published = json.loads(body)
        self.assertTrue(published["publishedAt"])
        status, _, body = raw_through_door("PATCH", f"/api/stories/{stored['id']}", {
            "feedback": {"replies": 9, "note": "La encuesta anduvo, el link no"}, "baseUpdatedAt": published["updatedAt"]})
        self.assertEqual(status, 200, body)

        learned = run_stories(self, "learnings")
        self.assertEqual(learned.returncode, 0, learned.stdout + learned.stderr)
        for expected in ("Detrás del guion", "Publicada", "Respuestas: 9", "La encuesta anduvo, el link no"):
            self.assertIn(expected, learned.stdout, "ERROR: learnings no muestra lo que se anotó desde el celu. POR QUÉ: Claude lo lee "
                          "antes de proponer otras historias. CÓMO: learning_lines en tools/stories.py.")

    def test_a_blank_story_screen_made_on_the_computer_reaches_the_phone_and_the_tool_still_refuses_it(self):
        """A story starts with a blank screen and its text can be cleared later: Reloop keeps it like that, and the phone
        reads the same through the door. `stories.py save` still refuses it: Claude proposes its screens written."""
        _, headers, _ = self.through_door("POST", "/phone", {"code": self.gate.conf["code"]})
        cookie = headers["set-cookie"].split(";", 1)[0]

        def on_the_phone(story_id):
            status, _, body = self.through_door("GET", f"/api/stories/{story_id}", cookie=cookie)
            self.assertEqual(status, 200, body)
            return json.loads(body)["frames"]

        status, created = self.server.request("POST", "/api/stories", {"title": "Recién empezada", "frames": [{"visual": ""}]})
        self.assertEqual(status, 200, "ERROR: Reloop no deja empezar una historia en blanco. POR QUÉ: el editor la crea así. "
                         f"CÓMO: cleanFrames en reloop/web/src/server/storage/stories.ts. Respondió: {created}")
        blank = on_the_phone(created["id"])
        self.assertEqual([(frame["visual"], frame["text"]) for frame in blank], [("", "")])

        written = [{**blank[0], "text": "Hoy arrancamos"}]
        status, filled = self.server.request("PATCH", f"/api/stories/{created['id']}",
                                             {"frames": written, "baseUpdatedAt": created["updatedAt"]})
        self.assertEqual(status, 200, filled)
        self.assertEqual(on_the_phone(created["id"])[0]["text"], "Hoy arrancamos")
        status, cleared = self.server.request("PATCH", f"/api/stories/{created['id']}",
                                              {"frames": blank, "baseUpdatedAt": filled["updatedAt"]})
        self.assertEqual(status, 200, "ERROR: Reloop no deja borrar el texto de una pantalla. POR QUÉ: lo borrado volvería a "
                         f"aparecer. CÓMO: cleanFrames en reloop/web/src/server/storage/stories.ts. Respondió: {cleared}")
        self.assertEqual(on_the_phone(created["id"]), blank, "ERROR: el celu no ve la pantalla vacía que dejó la compu. "
                         "CÓMO: reloop/web/src/server/routes/stories.ts.")

        story_file = os.path.join(self.workspace, "vacia.json")
        with open(story_file, "w", encoding="utf-8") as file:
            json.dump({"title": "Propuesta vacía", "frames": [{"visual": ""}]}, file)
        refused = run_stories(self, "save", story_file)
        self.assertNotEqual(refused.returncode, 0, "ERROR: stories.py guardó una pantalla vacía. POR QUÉ: Claude propone las "
                            "pantallas escritas. CÓMO: check_frame en tools/stories.py.")
        _, listed = self.server.request("GET", "/api/stories")
        self.assertNotIn("Propuesta vacía", [one["title"] for one in listed["stories"]])

    def test_a_session_cookie_with_another_token_goes_back_to_the_code(self):
        status, headers, _ = self.through_door("GET", "/", cookie=f"{self.phone.COOKIE_NAME}=otra-cosa")
        self.assertEqual((status, headers.get("location")), (302, "/phone"), "ERROR: la puerta del celu dejó pasar una cookie "
                         "con otro token. POR QUÉ: cualquiera en la wifi entraría sin el código. CÓMO: revisá has_cookie en "
                         "tools/phone.py.")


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
