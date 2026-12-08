"""`preproduction.py recording <id> archivo.json`: changes only «para_grabar» and «recursos» of a script that already exists.
`recording_edit` checks the file (what the server would refuse, said the same way); `save_recording` reads the script's
version first, uploads the files and sends only those two fields with that version, and says clearly what a 409 means."""
import contextlib
import http.server
import io
import json
import os
import shutil
import sys
import tempfile
import threading
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import preproduction  # noqa: E402

PDF_BYTES = b"%PDF-1.4\n% de prueba\n%%EOF"


class RecordingEditTests(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.mkdtemp(prefix="recording-")
        self.addCleanup(shutil.rmtree, self.folder, ignore_errors=True)

    def write_json(self, content):
        path = os.path.join(self.folder, "recording.json")
        with open(path, "w", encoding="utf-8") as file:
            json.dump(content, file)
        return path

    def test_it_takes_only_the_plan_and_the_resources_and_reads_the_files_next_to_the_json(self):
        with open(os.path.join(self.folder, "guia.pdf"), "wb") as file:
            file.write(PDF_BYTES)
        path = self.write_json({"para_grabar": {"gancho": 2, "porque": "Es directo"},
                                "recursos": {"archivos": ["guia.pdf"], "mensaje": "Acá va"}})
        edit, files, errors = preproduction.recording_edit(path)
        self.assertEqual(errors, [])
        self.assertEqual(set(edit), {"para_grabar", "recursos"})
        self.assertEqual([file["nombre"] for file in files], ["guia.pdf"])

    def test_one_of_the_two_is_enough(self):
        edit, _, errors = preproduction.recording_edit(self.write_json({"para_grabar": {"porque": "Solo esto"}}))
        self.assertEqual((errors, set(edit)), ([], {"para_grabar"}))

    def test_a_json_with_neither_says_what_goes_in_it(self):
        _, _, errors = preproduction.recording_edit(self.write_json({"titulo": "Otro"}))
        self.assertTrue(any("para_grabar" in error and "recursos" in error for error in errors), errors)

    def test_the_lines_are_not_touched_so_anything_else_is_refused_and_says_where_to_go(self):
        _, _, errors = preproduction.recording_edit(self.write_json({"para_grabar": {}, "partes": [{"texto": "x"}], "titulo": "Nuevo"}))
        self.assertEqual(len(errors), 1, errors)
        for part in ("partes", "titulo", "save"):
            self.assertIn(part, errors[0])

    def test_what_the_server_would_refuse_stops_it_with_the_same_words(self):
        _, _, errors = preproduction.recording_edit(self.write_json({"para_grabar": {"gancho": 4}}))
        self.assertEqual(errors, ["«para_grabar.gancho» dice «4», que no es un gancho; usá 1, 2 o 3 (el número con el que la página muestra los ganchos: G1, G2, G3)"])

    def test_a_file_that_is_not_there_says_which(self):
        _, _, errors = preproduction.recording_edit(self.write_json({"recursos": {"archivos": ["no-esta.pdf"]}}))
        self.assertTrue(any("no-esta.pdf" in error for error in errors), errors)

    def test_null_empties_each_one(self):
        edit, _, errors = preproduction.recording_edit(self.write_json({"para_grabar": None, "recursos": None}))
        self.assertEqual((errors, edit), ([], {"para_grabar": None, "recursos": None}))


class FakeReloop:
    """A real HTTP server (the tool talks to it as to Reloop) that holds one script and answers like the real one."""

    def __init__(self, script, conflict_on_save=False):
        self.script, self.conflict_on_save, self.requests = script, conflict_on_save, []
        owner = self

        class Handler(http.server.BaseHTTPRequestHandler):
            def log_message(self, *arguments):
                pass

            def answer(self, status, body):
                data = json.dumps(body).encode()
                self.send_response(status)
                self.send_header("content-type", "application/json")
                self.send_header("content-length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

            def do_GET(self):
                owner.requests.append(("GET", self.path, None))
                if self.path == "/api/me":
                    return self.answer(200, {"name": "Prueba"})
                if self.path == f"/api/preproduction/scripts/{owner.script['id']}":
                    return self.answer(200, owner.script)
                self.answer(404, {"error": "No existe"})

            def do_POST(self):
                body = json.loads(self.rfile.read(int(self.headers.get("content-length") or 0)) or b"null")
                owner.requests.append(("POST", self.path, body))
                if owner.conflict_on_save:
                    return self.answer(409, {"conflicto": True, "guion": owner.script})
                owner.script = {**owner.script, **{key: value for key, value in body.items() if key != "editado_base"}}
                self.answer(200, owner.script)

        self.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.url = f"http://127.0.0.1:{self.server.server_address[1]}"

    def stop(self):
        self.server.shutdown()
        self.server.server_close()


class SaveRecordingTests(unittest.TestCase):
    SCRIPT = {"id": "20261208-100000", "titulo": "Guion", "editado": 100.5, "partes": [{"texto": "Una línea"}]}

    def setUp(self):
        self.folder = tempfile.mkdtemp(prefix="recording-")
        self.addCleanup(shutil.rmtree, self.folder, ignore_errors=True)
        self.original_base = preproduction.reloop.BASE
        self.addCleanup(setattr, preproduction.reloop, "BASE", self.original_base)

    def reloop_with(self, **options):
        fake = FakeReloop(dict(self.SCRIPT), **options)
        self.addCleanup(fake.stop)
        preproduction.reloop.BASE = fake.url
        return fake

    def json_file(self, content):
        path = os.path.join(self.folder, "recording.json")
        with open(path, "w", encoding="utf-8") as file:
            json.dump(content, file)
        return path

    def test_it_sends_only_what_it_changes_with_the_version_it_read_first(self):
        fake = self.reloop_with()
        with contextlib.redirect_stdout(io.StringIO()):
            preproduction.save_recording(self.SCRIPT["id"], self.json_file({"para_grabar": {"gancho": 1, "porque": "Es directo"}}))
        posts = [body for method, _, body in fake.requests if method == "POST"]
        self.assertEqual(posts, [{"para_grabar": {"gancho": 1, "porque": "Es directo"}, "editado_base": 100.5}])
        self.assertEqual(fake.script["partes"], [{"texto": "Una línea"}])

    def test_a_script_that_is_not_there_says_so_and_sends_nothing(self):
        fake = self.reloop_with()
        with self.assertRaises(SystemExit) as stopped:
            preproduction.save_recording("20260101-000000", self.json_file({"para_grabar": {"porque": "x"}}))
        self.assertIn("20260101-000000", str(stopped.exception))
        self.assertIn("save", str(stopped.exception))
        self.assertEqual([method for method, _, _ in fake.requests if method == "POST"], [])

    def test_a_409_says_the_script_changed_and_what_to_do(self):
        self.reloop_with(conflict_on_save=True)
        with self.assertRaises(SystemExit) as stopped:
            preproduction.save_recording(self.SCRIPT["id"], self.json_file({"para_grabar": {"porque": "x"}}))
        message = str(stopped.exception)
        self.assertIn("cambió", message)
        self.assertIn("show", message)
        self.assertNotIn("conflicto", message)

    def test_a_wrong_file_stops_before_touching_reloop(self):
        fake = self.reloop_with()
        with self.assertRaises(SystemExit) as stopped:
            preproduction.save_recording(self.SCRIPT["id"], self.json_file({"para_grabar": {"gancho": 9}}))
        self.assertIn("gancho", str(stopped.exception))
        self.assertEqual(fake.requests, [])


if __name__ == "__main__":
    unittest.main()
