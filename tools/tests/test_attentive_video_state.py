"""Integration tests of «Claude atento» per video, against a real Felia (wrangler + local R2), never the user's one.

The contract (`felia/web/public/_worker.js`, `watchRoute`): `GET /api/atento` answers `videos: {<vid>: {estado, pedido,
tomado, fin, motivo, nueva}}`, the single source the review (`/v/<id>`) and the library read. `estado` goes
pedido → trabajando → listo | no_pudo following what the watcher does (`/api/atento/escuchar` and
`/api/atento/progreso`). Here the watcher is simulated with those same calls, without launching Claude.

Run with the kit's Python: python -m unittest discover -s tools/tests
"""
import json
import os
import shutil
import sys
import tempfile
import unittest
import urllib.error
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from test_felia_integration import FeliaServer, wrangler_missing_reason  # noqa: E402


@unittest.skipIf(wrangler_missing_reason(), wrangler_missing_reason() or "")
class AttentiveVideoStateTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.workspace = tempfile.mkdtemp(prefix="felia-atento-videos-")
        cls.server = FeliaServer(cls.workspace)
        cls.server.prepare()
        cls.server.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.stop()
        shutil.rmtree(cls.workspace, ignore_errors=True)

    def setUp(self):
        self.switch(True)
        self.since = 0

    # ---- helpers: the page and the simulated watcher ----
    def switch(self, on):
        status, body = self.server.request("PUT", "/api/atento", {"prendido": on})
        self.assertEqual(status, 200, body)

    def new_video(self, title):
        status, body = self.server.request("POST", "/api/upload/start", {"title": title, "type": "video/mp4", "duration": 12})
        self.assertEqual(status, 200, body)
        return body["vid"]

    def attentive(self):
        status, body = self.server.request("GET", "/api/atento")
        self.assertEqual(status, 200, body)
        return body

    def video_state(self, vid):
        return (self.attentive().get("videos") or {}).get(vid)

    def ask_redo(self, vid):
        """What «Hacer de nuevo con Claude atento» does on the review."""
        return self.server.request("POST", "/api/atento/pedir", {"vid": vid})

    def watcher_listens(self):
        """GET /api/atento/escuchar like tools/watcher.py: returns the plain text answer and moves «desde» on."""
        status, _, text = self.server.fetch_text(f"/api/atento/escuchar?desde={self.since}&claude=listo")
        self.assertEqual(status, 200, text)
        first_line = text.split("\n", 1)[0].split()
        if first_line and first_line[0] == "cambios":
            self.since = int(first_line[1])
        return text

    def watcher_reports(self, progress):
        """POST /api/atento/progreso like tools/watcher.py (report_progress)."""
        request = urllib.request.Request(f"http://127.0.0.1:{self.server.port}/api/atento/progreso", method="POST",
                                         data=json.dumps(progress).encode(), headers={"content-type": "application/json"})
        with urllib.request.urlopen(request, timeout=30) as response:
            self.assertEqual(response.status, 200)

    def assert_state(self, vid, expected):
        entry = self.video_state(vid)
        self.assertIsNotNone(entry, f"ERROR: GET /api/atento no trae videos[{vid}]. POR QUÉ: la revisión y la biblioteca "
                                    "leen de ahí si Claude atento tiene ese video. CÓMO: revisá videoAttentiveStates en "
                                    "felia/web/public/_worker.js.")
        self.assertEqual(entry["estado"], expected,
                         f"ERROR: el video {vid} está «{entry['estado']}» y se esperaba «{expected}». POR QUÉ: la página "
                         "muestra ese estado. CÓMO: seguí el paso en watchRoute (_worker.js): pedir, escuchar o progreso.")
        return entry

    # ---- the flows ----
    def test_redo_goes_requested_taken_and_done_with_the_new_version(self):
        vid, new_version = self.new_video("Reel para corregir"), self.new_video("Reel corregido")

        status, body = self.ask_redo(vid)
        self.assertEqual(status, 200, body)
        self.assertEqual(body["videos"][vid]["estado"], "pedido", "ERROR: la respuesta de pedir no confirma el pedido. "
                         "POR QUÉ: la página muestra «Recibido» con eso. CÓMO: devolvé status(A) en /api/atento/pedir.")
        self.assertTrue(body["videos"][vid]["pedido"].endswith("Z"))
        self.assertEqual(body["videos"][vid].get("titulo"), "Reel para corregir", "ERROR: videos[vid] no trae el título. "
                         "POR QUÉ: el botón flotante de Claude atento dice «Claude está corrigiendo <título>» en todas las "
                         "páginas sin pedir cada video. CÓMO: guardá titulo en notifyWatch (setVideoStates, _worker.js).")
        _, meta = self.server.request("GET", f"/api/meta/{vid}")
        self.assertEqual(meta["status"], "hacer de nuevo")
        self.assert_state(vid, "pedido")

        changes = self.watcher_listens()
        self.assertTrue(changes.startswith("cambios "), changes)
        self.assertIn(f"(video {vid})", changes)
        self.assertTrue(self.assert_state(vid, "trabajando")["tomado"].endswith("Z"))

        self.watcher_reports({"que": "Hacer de nuevo «Reel para corregir»", "pasos": ["Leyendo los comentarios"], "videos": [vid]})
        attentive = self.attentive()
        self.assertEqual(attentive["videos"][vid]["estado"], "trabajando")
        self.assertEqual(attentive["progreso"]["videos"], [vid], "ERROR: progreso no dice de qué videos es el trabajo. "
                         "POR QUÉ: la revisión muestra los pasos solo en ese video. CÓMO: guardá b.videos en /api/atento/progreso.")

        self.watcher_reports({"que": "Hacer de nuevo «Reel para corregir»", "pasos": ["Subiendo el video a Felia"], "videos": [vid],
                              "fin": 1, "ok": True, "video": f"http://127.0.0.1:{self.server.port}/v/{new_version}"})
        done = self.assert_state(vid, "listo")
        self.assertEqual(done["nueva"], new_version)
        self.assertEqual(done.get("titulo"), "Reel para corregir", "ERROR: al terminar se perdió el título del video. "
                         "POR QUÉ: el flotante dice «Listo: Claude corrigió <título>». CÓMO: conservá titulo en /api/atento/progreso.")
        self.assertTrue(done["fin"].endswith("Z"))

    def test_when_claude_cannot_the_reason_reaches_the_page_and_it_can_be_asked_again(self):
        vid = self.new_video("Reel que falla")
        self.ask_redo(vid)
        self.watcher_listens()
        self.watcher_reports({"que": "Hacer de nuevo", "pasos": [], "videos": [vid], "fin": 1, "ok": False, "motivo": "Se terminó el plan de Claude"})
        failed = self.assert_state(vid, "no_pudo")
        self.assertEqual(failed["motivo"], "Se terminó el plan de Claude")

        status, body = self.ask_redo(vid)   # the status is still «hacer de nuevo»: pressing again must tell the watcher again
        self.assertEqual(status, 200, body)
        self.assert_state(vid, "pedido")
        self.assertIn(f"(video {vid})", self.watcher_listens())

    def test_a_video_claude_already_has_is_not_asked_twice(self):
        vid = self.new_video("Reel pedido dos veces")
        self.assertEqual(self.ask_redo(vid)[0], 200)
        status, body = self.ask_redo(vid)
        self.assertEqual(status, 409, body)
        self.assertIn("ya", body["error"])

    def test_with_the_switch_off_nothing_is_asked_and_pending_requests_are_dropped(self):
        vid = self.new_video("Reel con el switch apagado")
        self.ask_redo(vid)
        self.switch(False)
        self.assertIsNone(self.video_state(vid), "ERROR: con el switch apagado queda un pedido que nadie va a tomar. "
                          "POR QUÉ: la biblioteca diría «Pedido a Claude» para siempre. CÓMO: borrá los pedidos al apagar en watchRoute.")
        status, body = self.ask_redo(vid)
        self.assertEqual(status, 409, body)
        self.assertIn("apagado", body["error"])

    def test_the_status_menu_and_the_library_bulk_action_also_record_the_request(self):
        single, bulk = self.new_video("Reel desde el menú"), self.new_video("Reel desde la biblioteca")
        status, body = self.server.request("PATCH", f"/api/meta/{single}", {"status": "hacer de nuevo"})
        self.assertEqual(status, 200, body)
        status, body = self.server.request("POST", "/api/videos/bulk", {"vids": [bulk], "action": "status", "value": "hacer de nuevo"})
        self.assertEqual(status, 200, body)
        self.assert_state(single, "pedido")
        self.assert_state(bulk, "pedido")

    # ---- 29-11 · while Claude has a video (pedido or trabajando) its status cannot change, by any path ----
    def status_of(self, vid):
        status, meta = self.server.request("GET", f"/api/meta/{vid}")
        self.assertEqual(status, 200, meta)
        return meta.get("status")

    def assert_status_locked(self, vid, step):
        """Every path that changes a video's status answers 409 with a message for the person and changes nothing."""
        attempts = {
            "el menú de estado (PATCH /api/meta)": ("PATCH", f"/api/meta/{vid}", {"status": "aprobado"}),
            "el Estudio (PATCH /api/meta con hacer_de_nuevo)": ("PATCH", f"/api/meta/{vid}", {"status": "hacer_de_nuevo"}),
            "sin estado (PATCH /api/meta con status null)": ("PATCH", f"/api/meta/{vid}", {"status": None, "title": "Otro título"}),
            "la acción masiva (POST /api/videos/bulk)": ("POST", "/api/videos/bulk", {"vids": [vid], "action": "status", "value": "rechazado"}),
        }
        for path_name, (method, path, body) in attempts.items():
            status, answer = self.server.request(method, path, body)
            self.assertEqual(status, 409, f"ERROR: con el video «{step}» en Claude atento, {path_name} respondió {status} "
                             f"({answer}). POR QUÉ: si el estado cambia mientras Claude lo corrige, la persona pierde de vista "
                             "qué está pasando y Claude sube una versión sobre un pedido que ya no existe. CÓMO: rechazá con 409 "
                             "los cambios de status de un video con isClaudeBusyWith en felia/web/public/_worker.js.")
            self.assertIn("Claude está corrigiendo", answer["error"], f"ERROR: el 409 de {path_name} no le dice a la persona "
                          "por qué. POR QUÉ: la página muestra ese texto. CÓMO: usá el mensaje de bloqueo de _worker.js.")
        self.assertEqual(self.status_of(vid), "hacer de nuevo", "ERROR: un cambio rechazado igual tocó el estado. POR QUÉ: "
                         "el 409 tiene que ser todo o nada. CÓMO: chequeá el bloqueo antes de editMeta en _worker.js.")
        _, meta = self.server.request("GET", f"/api/meta/{vid}")
        self.assertNotEqual(meta["title"], "Otro título", "ERROR: el PATCH rechazado cambió el título igual. POR QUÉ: un "
                            "409 no aplica nada. CÓMO: rechazá antes de editMeta en /api/meta (_worker.js).")

    def test_the_status_of_a_video_claude_has_is_locked_until_it_finishes(self):
        vid = self.new_video("Reel con Claude")
        self.ask_redo(vid)
        self.assert_status_locked(vid, "pedido")
        self.watcher_listens()
        self.assert_state(vid, "trabajando")
        self.assert_status_locked(vid, "trabajando")

        status, body = self.server.request("PATCH", f"/api/meta/{vid}", {"title": "Reel con Claude (renombrado)"})
        self.assertEqual(status, 200, f"ERROR: con Claude trabajando no se pudo cambiar el título ({body}). POR QUÉ: el "
                         "bloqueo es solo del estado. CÓMO: bloqueá solo cuando el pedido trae status en /api/meta.")

        self.watcher_reports({"que": "Hacer de nuevo", "pasos": [], "videos": [vid], "fin": 1, "ok": True})
        self.assert_state(vid, "listo")
        status, body = self.server.request("PATCH", f"/api/meta/{vid}", {"status": "aprobado"})
        self.assertEqual(status, 200, f"ERROR: con Claude ya listo el estado sigue bloqueado ({body}). POR QUÉ: cuando "
                         "termina se puede cambiar de nuevo. CÓMO: isClaudeBusyWith es solo pedido o trabajando.")
        self.assertEqual(self.status_of(vid), "aprobado")

    def test_after_claude_could_not_the_status_can_change_again(self):
        vid = self.new_video("Reel que Claude no pudo")
        self.ask_redo(vid)
        self.watcher_listens()
        self.watcher_reports({"que": "Hacer de nuevo", "pasos": [], "videos": [vid], "fin": 1, "ok": False, "motivo": "Sin comentarios"})
        self.assert_state(vid, "no_pudo")
        status, body = self.server.request("POST", "/api/videos/bulk", {"vids": [vid], "action": "status", "value": "revisar"})
        self.assertEqual(status, 200, body)
        self.assertEqual(self.status_of(vid), "revisar")

    def test_a_bulk_change_with_one_video_claude_has_changes_none(self):
        busy, free = self.new_video("Reel ocupado"), self.new_video("Reel libre")
        self.ask_redo(busy)
        status, body = self.server.request("POST", "/api/videos/bulk", {"vids": [free, busy], "action": "status", "value": "aprobado"})
        self.assertEqual(status, 409, body)
        self.assertEqual(body.get("ocupados"), [busy], "ERROR: el 409 de la acción masiva no dice qué videos tiene Claude. "
                         "POR QUÉ: la biblioteca los nombra. CÓMO: devolvé ocupados: [vid] en /api/videos/bulk (_worker.js).")
        self.assertIn("Reel ocupado", body["error"])
        self.assertIsNone(self.status_of(free), "ERROR: la acción masiva rechazada cambió igual otro video. POR QUÉ: la "
                          "persona lee «no cambié ninguno». CÓMO: chequeá todos antes de editar en /api/videos/bulk.")
        status, body = self.server.request("POST", "/api/videos/bulk", {"vids": [free, busy], "action": "pin"})
        self.assertEqual(status, 200, "ERROR: fijar un video que Claude tiene quedó bloqueado. POR QUÉ: solo el estado se "
                         f"bloquea ({body}). CÓMO: el chequeo va solo con action status.")

    # ---- 29-11 · the floating «Claude atento» button: one shared script on every page, one single place ----
    def test_every_page_loads_the_floating_button_and_no_page_keeps_its_own_card(self):
        vid = self.new_video("Reel para el flotante")
        status, content_type, script = self.server.fetch_text("/claude-atento.js")
        self.assertEqual(status, 200, "ERROR: /claude-atento.js no se sirve. POR QUÉ: es el botón flotante de Claude atento "
                                      "de todas las páginas. CÓMO: registrá classicScript de src/attentive-dock.ts en felia/vite.config.ts.")
        self.assertIn("javascript", content_type)
        self.assertNotRegex(script, r"(?m)^\s*(import|export)\b")   # classic: the inline scripts use window.feliaAttentive
        self.assertIn("feliaAttentive", script)
        pages = {"/preproduction": None, "/scale": 'id="atento"', "/studio": None,
                 "/esta-pagina-no-existe": None}
        # the library (/) and the video page are the Solid app: its shared layout mounts the button (not /claude-atento.js, which would be a second one)
        for app_route in ("/", f"/v/{vid}"):
            _, _, app_page = self.server.fetch_text(app_route)
            self.assertIn('src="/felia-app/felia-app.js"', app_page)
            self.assertNotIn("/claude-atento.js", app_page, f"ERROR: {app_route} carga /claude-atento.js además de la app. "
                             "POR QUÉ: el layout de la app ya pone el botón flotante y saldrían dos. CÓMO: sacalo de felia-app.html.")
        _, _, bundle = self.server.fetch_text("/felia-app/felia-app.js")
        self.assertIn("felia-atento", bundle, "ERROR: la app no trae el botón flotante de Claude atento. CÓMO: revisá "
                                              "ClaudeAttentiveProvider en web/src/app/components/claude-attentive-dock.tsx.")
        for route, old_card in pages.items():
            with self.subTest(route=route):
                _, _, page = self.server.fetch_text(route)
                head = page.split("</head>", 1)[0]
                self.assertRegex(head, r'<script\s+src="/comun\.js"></script>\s*<script\s+src="/claude-atento\.js"></script>',
                                 f"ERROR: {route} no carga /claude-atento.js justo después de /comun.js. POR QUÉ: el botón "
                                 "flotante tiene que estar en todas las páginas y sus scripts inline leen window.feliaAttentive. "
                                 'CÓMO: sumá <script vite-ignore src="/claude-atento.js"></script> después de comun.js en felia/web/<página>.html.')
                if old_card:
                    self.assertNotIn(old_card, page, f"ERROR: {route} todavía tiene su propia tarjeta de Claude atento "
                                     f"({old_card}). POR QUÉ: el estado general y el switch van en un solo lugar, el botón "
                                     "flotante. CÓMO: sacá esa tarjeta de la página y leé window.feliaAttentive.")

    def test_unknown_video_is_rejected(self):
        status, body = self.ask_redo("0000000000")
        self.assertEqual(status, 404, body)


if __name__ == "__main__":
    unittest.main()
