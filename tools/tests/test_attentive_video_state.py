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

    def test_unknown_video_is_rejected(self):
        status, body = self.ask_redo("0000000000")
        self.assertEqual(status, 404, body)


if __name__ == "__main__":
    unittest.main()
