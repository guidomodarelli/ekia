"""The commands of reloop.py, scale.py and studio.py that send a text a person or Claude wrote: one over its limit stops the
command before anything is drawn, uploaded or changed (tests/tool-texts-parity.test.ts compares limits and words with the
server's). They talk to a small server of their own, never to a Reloop."""
import http.server
import json
import os
import sys
import tempfile
import threading
import unittest
from unittest import mock

TOOLS_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, TOOLS_DIR)
import reloop, scale, studio

EID, VID = "e0123456789", "0123456789"


class TooLongTextsTests(unittest.TestCase):
    def setUp(self):
        self.requests = []
        for module, name in ((reloop, "request"), (reloop, "ensure_running")):
            patcher = mock.patch.object(module, name, side_effect=self.record(name))
            patcher.start()
            self.addCleanup(patcher.stop)

    def record(self, name):
        def answer(*args, **_):
            self.requests.append((name, *args))
            return []
        return answer

    def refused(self, run, message):
        with self.assertRaises(SystemExit) as stopped:
            run()
        self.assertEqual(str(stopped.exception), f"✗ {message}: acortá el texto")
        changes = [sent for sent in self.requests if sent[0] == "request" and sent[1] != "GET"]
        self.assertEqual(changes, [], "ERROR: se mandó algo antes de rechazar el texto. POR QUÉ: queda a medias. CÓMO: medilo al principio.")

    def config(self, **fields):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        path = os.path.join(folder.name, "config.json")
        with open(path, "w", encoding="utf-8") as file:
            json.dump({"formato": "carrusel", "placas": [{"texto": "Uno"}], **fields}, file)
        return path

    def test_a_reply_a_folder_and_a_variant(self):
        self.refused(lambda: reloop.answer_comment(VID, "c1", "r" * 2001), "La respuesta tiene 2001 caracteres y se admiten hasta 2000")
        self.refused(lambda: reloop.folder_id("f" * 61), "El nombre de la carpeta tiene 61 caracteres y se admiten hasta 60")
        self.refused(lambda: scale.request_combination("tablero", ["H1"], "v" * 121),
                     "El nombre de la variante tiene 121 caracteres y se admiten hasta 120")

    def test_a_video_title_stops_before_checking_or_uploading_the_video(self):
        with tempfile.NamedTemporaryFile(suffix=".mp4") as video, mock.patch("reel_upload.verify_upload") as verify:
            self.refused(lambda: reloop.upload(video.name, "t" * 201, None, None, 30, None, None),
                         "El título tiene 201 caracteres y se admiten hasta 200")
        verify.assert_not_called()

    def test_a_skill_name_stops_before_touching_the_list(self):
        with mock.patch.object(reloop, "save_my_skills") as save:
            self.refused(lambda: reloop.skills_cmd(["add", "mi-skill", "n" * 61]),
                         "El nombre de la skill tiene 61 caracteres y se admiten hasta 60")
        save.assert_not_called()

    def test_a_studio_piece_stops_before_drawing(self):
        long_copy, long_sticker = self.config(copy="c" * 2201), self.config(placas=[{}, {"sticker": "s" * 61}])
        fine = self.config()
        arguments = mock.Mock(config=fine, title="t" * 201, topic="", subtype="", eid=EID, change="c" * 201, resolve="all", what="w" * 121)
        with mock.patch.object(studio, "_draw") as draw:
            self.refused(lambda: studio.new_piece(arguments), "El título tiene 201 caracteres y se admiten hasta 200")
            self.refused(lambda: studio.version(arguments), "El cambio tiene 201 caracteres y se admiten hasta 200")
            self.refused(lambda: studio.start_work(arguments), "Lo que se está haciendo tiene 121 caracteres y se admiten hasta 120")
            arguments.title, arguments.change = "Una pieza", "Más corta"
            for run in (studio.new_piece, studio.version):
                arguments.config = long_copy
                self.refused(lambda: run(arguments), "El texto del post tiene 2201 caracteres y se admiten hasta 2200")
                arguments.config = long_sticker
                self.refused(lambda: run(arguments), "La placa 2: lo que va a mano tiene 61 caracteres y se admiten hasta 60")
        draw.assert_not_called()


class PauseMarkCommandTests(unittest.TestCase):
    def test_a_long_note_or_author_is_refused_before_marking(self):
        methods = []

        class Pauses(http.server.BaseHTTPRequestHandler):
            def do_GET(self):
                methods.append("GET")
                body = json.dumps({"sources": [{"marksFile": "/x/a.pause_marks.json", "pauses": [
                    {"id": "p8e9e40e389", "start": 0.0, "end": 1.0}], "marks": []}]}).encode()
                self.send_response(200)
                self.end_headers()
                self.wfile.write(body)

            def do_POST(self):
                methods.append("POST")
                self.send_response(500)
                self.end_headers()

            def log_message(self, *_):
                pass

        server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Pauses)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        base = f"http://127.0.0.1:{server.server_address[1]}"
        item = {"id": "p8e9e40e389", "marksFile": "/x/a.pause_marks.json"}
        import pauses
        for extra, message in (
                (["--author", "claude", "--note", "n" * 1001], "La nota de la pausa p8e9e40e389 tiene 1001 caracteres y se admiten hasta 1000"),
                (["--author", "a" * 61], "El nombre de quien marca la pausa p8e9e40e389 tiene 61 caracteres y se admiten hasta 60")):
            with self.subTest(message=message), mock.patch.object(reloop, "BASE", base), \
                    mock.patch.object(reloop, "ensure_running"), mock.patch.object(pauses, "items_of", return_value=[item]), \
                    mock.patch.object(pauses, "print_utf8"), self.assertRaises(SystemExit) as stopped:
                reloop.main(["pauses", "mark", VID, "p8e9", "keep", *extra])
            self.assertEqual(str(stopped.exception), f"✗ {message}: acortá el texto")
        self.assertNotIn("POST", methods)


if __name__ == "__main__":
    unittest.main()
