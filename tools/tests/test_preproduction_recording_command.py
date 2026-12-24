"""`preproduction.py recording <id> archivo.json`: changes only the caption, legacy plan and resources of a script that already exists.
`recording_edit` checks the file (what the server would refuse, said the same way); `save_recording` reads the script's
version first, uploads the files and sends only those two fields with that version, and says clearly what a 409 means."""
import contextlib
import http.server
import io
import json
import os
import shutil
import socket
import subprocess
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

    def test_caption_only(self):
        caption = {"descripcion": "¿Se te llena el día? ⏱️\n\n#Agenda"}
        reason = "ERROR: edición de descripción inválida. POR QUÉ: no debe tocar el guion. CÓMO: revisá recording_edit."
        self.assertEqual(preproduction.recording_edit(self.write_json(caption)), (caption, [], []), reason)
        for invalid in [42, "a" * (preproduction.MAX_POST_DESCRIPTION_LENGTH + 1)]:
            self.assertTrue(preproduction.recording_edit(self.write_json({"descripcion": invalid}))[2], reason)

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

    def test_a_text_over_its_limit_is_an_error_that_says_which_and_how_long_it_is(self):
        _, _, errors = preproduction.recording_edit(self.write_json(
            {"para_grabar": {"porque": "p" * 420, "orden": ["Uno", "o" * 201]}, "recursos": {"mensaje": "m" * 1001}}))
        self.assertEqual(errors, [
            "Para grabar, el porqué del gancho tiene 420 caracteres y se admiten hasta 400: acortá el texto",
            "Para grabar, el paso 2 tiene 201 caracteres y se admiten hasta 200: acortá el texto",
            "El mensaje para mandar con los archivos tiene 1001 caracteres y se admiten hasta 1000: acortá el texto"])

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

    pace_failure = None

    def __init__(self, script, conflict_on_save=False, read_failure=None, pace=None):
        # `read_failure`: what the read of the script does instead of answering it: a status (500) or "cut" (the
        # connection closes with no answer)
        self.script, self.conflict_on_save, self.read_failure, self.requests = script, conflict_on_save, read_failure, []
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
                if self.path == "/api/preproduction":
                    if owner.pace_failure:
                        return self.answer(owner.pace_failure, {"error": "No se pudo consultar el ritmo"})
                    return self.answer(200, {"ritmo": pace, "guiones": []})
                if self.path == f"/api/preproduction/scripts/{owner.script['id']}":
                    if owner.read_failure == "cut":
                        self.connection.shutdown(socket.SHUT_RDWR)
                        return
                    if owner.read_failure:
                        return self.answer(owner.read_failure, {"error": "R2 no respondió"})
                    return self.answer(200, owner.script)
                self.answer(404, {"error": "No existe"})

            def do_PUT(self):
                body = json.loads(self.rfile.read(int(self.headers.get("content-length") or 0)) or b"null")
                owner.requests.append(("PUT", self.path, body))
                self.answer(200, {**body, "titulo": body.get("titulo", "")})

            def do_POST(self):
                raw = self.rfile.read(int(self.headers.get("content-length") or 0))
                if self.path.split("?")[0].endswith("/files"):
                    owner.requests.append(("POST", self.path, None))
                    return self.answer(200, {"id": "a" * 32, "nombre": "guia.pdf", "tipo": "application/pdf", "bytes": len(raw)})
                body = json.loads(raw or b"null")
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


class ScriptDurationTests(unittest.TestCase):
    def timing_output(self, seconds, pace, totals):
        """Each recording has a known word count, including the same one-word body."""
        hooks = [{"dice": "dato " * (count - 1)} for count in totals]
        script = {"segundos": seconds, "ganchos": hooks[:1], "variantes": hooks[1:], "partes": [{"texto": "Probalo."}]}
        with contextlib.redirect_stdout(io.StringIO()) as output:
            preproduction.print_script_times(script, pace, "prueba", "Guion guardado")
        return output.getvalue()

    def test_both_ends_are_inclusive_and_the_margin_rounds_half_up_with_a_cap(self):
        cases = ((15, 12, 18), (30, 25, 35), (45, 37, 53), (60, 50, 70), (90, 80, 100))
        for seconds, minimum, maximum in cases:
            with self.subTest(seconds=seconds):
                output = self.timing_output(seconds, 2, [2 * minimum, 2 * seconds, 2 * maximum])
                self.assertNotIn("⚠", output, "ERROR: se marcó una versión dentro del rango. POR QUÉ: ambos "
                                 "extremos se incluyen. CÓMO: revisá la comparación en tools/preproduction.py.")
                self.assertIn(f"rango orientativo {minimum}–{maximum} s", output,
                              "ERROR: se mostró otro intervalo. POR QUÉ: el margen es un sexto redondeado, hasta "
                              "10 s por lado. CÓMO: revisá la referencia en tools/preproduction.py.")

    def test_notices_measure_from_the_nearest_end_not_from_the_reference(self):
        output = self.timing_output(60, 2, [98, 120, 142])
        self.assertEqual([line.strip() for line in output.splitlines() if "⚠" in line], [
            "⚠️  G1 queda 1 s por debajo del rango. Probalo en voz alta.",
            "⚠️  G3 queda 1 s por encima del rango. Probalo en voz alta.",
        ], "ERROR: el desvío se midió desde 60 s. POR QUÉ: 49 y 71 quedan a 1 s del rango. "
           "CÓMO: compará cada versión con el extremo más cercano en tools/preproduction.py.")

    def test_fractional_differences_are_compared_before_rounding_the_display(self):
        output = self.timing_output(60, 2.67, [133, 160, 187])
        self.assertIn("133 palabras <0:50", output, "ERROR: 49,81 s se ven como 50 s. POR QUÉ: el tiempo "
                      "contradice el aviso. CÓMO: distinguí valores fuera del rango en tools/preproduction.py.")
        self.assertIn("187 palabras >1:10", output)
        self.assertIn("G1 queda 0,2 s por debajo del rango", output)
        self.assertIn("G3 queda <0,1 s por encima del rango", output)
        self.assertEqual(output.count("⚠"), 2, output)


class SaveRecordingTests(unittest.TestCase):
    SCRIPT = {"id": "20261208-100000", "titulo": "Guion", "editado": 100.5, "partes": [{"texto": "Una línea"}]}

    def setUp(self):
        self.folder = tempfile.mkdtemp(prefix="recording-")
        self.addCleanup(shutil.rmtree, self.folder, ignore_errors=True)
        # These in-process calls must use the same isolated installation as run_command.
        self.addCleanup(setattr, preproduction.ff, "KIT_DIR", preproduction.ff.KIT_DIR)
        preproduction.ff.KIT_DIR = self.folder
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

    def run_command(self, server, *arguments):
        """Exercise the CLI with isolated settings, backups and storage, including on failed saves."""
        return subprocess.run([sys.executable, preproduction.__file__, *arguments], capture_output=True,
                              text=True, encoding="utf-8", timeout=30,
                              env={**os.environ, "EKIA_HOME": self.folder, "RELOOP_URL": server.url})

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

    # a read that fails is not «the script does not exist»: it says what failed and sends nothing (not even the files)
    READ_FAILURES = (
        (500, "Reloop respondió 500", "R2 no respondió"),
        ("cut", "Se cortó la conexión con Reloop", "prendido"),
    )

    def written(self, fake):
        return [(method, path) for method, path, _ in fake.requests if method in ("POST", "PUT")]

    def test_a_read_that_fails_is_not_taken_for_a_script_that_is_not_there_in_recording(self):
        for failure, said, detail in self.READ_FAILURES:
            with self.subTest(failure=failure):
                fake = self.reloop_with(read_failure=failure)
                with open(os.path.join(self.folder, "guia.pdf"), "wb") as file:
                    file.write(PDF_BYTES)
                with self.assertRaises(SystemExit) as stopped:
                    preproduction.save_recording(self.SCRIPT["id"], self.json_file({"recursos": {"archivos": ["guia.pdf"]}}))
                message = str(stopped.exception)
                self.assertIn(said, message, "ERROR: «recording» no mostró por qué falló la lectura. POR QUÉ: la persona no sabe si Reloop falló o el guion no existe. CÓMO: stored_script (tools/preproduction.py) solo devuelve None con un 404 y deja salir cualquier otro error.")
                self.assertNotIn("No hay un guion", message, "ERROR: una lectura que falló se tomó por «el guion no existe». POR QUÉ: tapa el error real y sugiere crear el guion. CÓMO: stored_script solo devuelve None con un 404.")
                self.assertEqual(self.written(fake), [], "ERROR: se subió o guardó algo tras una lectura fallida. POR QUÉ: sin saber el guion no hay versión base. CÓMO: parar en stored_script antes de upload_resource_files.")

    def test_a_read_that_fails_stops_save_with_an_id_before_uploading_or_saving(self):
        for failure, said, detail in self.READ_FAILURES:
            with self.subTest(failure=failure):
                fake = self.reloop_with(read_failure=failure)
                with open(os.path.join(self.folder, "guia.pdf"), "wb") as file:
                    file.write(PDF_BYTES)
                path = self.json_file({"titulo": "Guion", "gancho": "Un gancho", "lineas": ["Una línea", "Otra línea"],
                                       "cierre": "¿Y vos?", "segundos": 30, "recursos": {"archivos": ["guia.pdf"]}})
                with self.assertRaises(SystemExit) as stopped:
                    preproduction.save(path, gid=self.SCRIPT["id"])
                self.assertIn(said, str(stopped.exception), "ERROR: «save --id» siguió con un guion que no pudo leer. POR QUÉ: lo trata como nuevo y puede pisar el existente. CÓMO: stored_script deja salir todo error que no sea un 404.")
                self.assertEqual(self.written(fake), [], "ERROR: «save --id» subió o guardó tras una lectura fallida. POR QUÉ: pisaría un guion que existe. CÓMO: parar en stored_script antes de subir.")

    def test_saving_again_without_the_shape_is_checked_with_the_one_already_saved(self):
        why = ("ERROR: «save --id» no revisó el guion con la forma guardada. POR QUÉ: el servidor conserva la «forma» que no se manda, "
               "y el comando tiene que aceptar y rechazar lo mismo. CÓMO: en save (tools/preproduction.py) completá la forma con la de "
               "stored_script antes de local_script_checks.")
        one_phrase = {"titulo": "Una frase", "gancho": "Tu precio no es caro.", "lineas": [], "descripcion": "El desarrollo."}
        cases = ((one_phrase, "texto_corto", None), ({**one_phrase, "lineas": ["Dos.", "Tres."]}, "texto_corto", "3 frases en pantalla"),
                 (one_phrase, "tip", "faltan las partes"), ({**one_phrase, "forma": ""}, "texto_corto", "faltan las partes"))
        for script, saved_shape, refused in cases:
            with self.subTest(saved_shape=saved_shape, refused=refused, sent=script.get("forma")):
                fake = self.reloop_with()
                fake.script["forma"] = saved_shape
                message = ""
                with contextlib.redirect_stdout(io.StringIO()):
                    try:
                        preproduction.save(self.json_file(script), gid=self.SCRIPT["id"])
                    except SystemExit as stopped:
                        message = str(stopped)
                if refused:
                    self.assertIn(refused, message, why)
                    self.assertEqual(self.written(fake), [], why)
                else:
                    self.assertEqual((message, self.written(fake)), ("", [("PUT", f"/api/preproduction/scripts/{self.SCRIPT['id']}")]), why)

    def test_a_404_on_save_with_an_id_is_a_new_script_and_it_is_saved(self):
        fake = self.reloop_with()
        path = self.json_file({"titulo": "Guion", "gancho": "Un gancho", "lineas": ["Una línea", "Otra línea"], "cierre": "¿Y vos?", "segundos": 30})
        with contextlib.redirect_stdout(io.StringIO()):
            preproduction.save(path, gid="20260101-000000")
        self.assertEqual(self.written(fake), [("PUT", "/api/preproduction/scripts/20260101-000000")])

    def test_opening_and_total_round_exact_halves_up_at_the_saved_pace(self):
        server = self.reloop_with(pace={"valor": 2.24, "fuente": "prueba"})
        path = self.json_file({"titulo": "Mensajes", "segundos": 15,
                               "gancho": "Llegó un mensaje y se borró. Encontré una copia antes de perder el pedido.",
                               "lineas": ["Busqué en la papelera y restauré la conversación para poder confirmar la hora exacta."],
                               "intencion": "educar", "forma": "demo", "pedido": {"tipo": "ninguno"},
                               "para_grabar": {"porque": "Muestra el problema."}})
        saved = self.run_command(server, "save", path)

        self.assertEqual(saved.returncode, 0, saved.stderr)
        self.assertIn("28 palabras ≈ 0:13", saved.stdout)
        self.assertIn("G1 · apertura ≈ 6,3 s", saved.stdout,
                      "ERROR: se redondeó mal la apertura. POR QUÉ: 14 palabras a 2,24 por segundo dan 6,25 s. "
                      "CÓMO: usá el ritmo en centésimas en print_script_times de tools/preproduction.py.")

    def test_only_versions_outside_the_inclusive_range_get_advice(self):
        server = self.reloop_with(pace={"valor": 2, "fuente": "prueba"})
        path = self.json_file({"titulo": "Prueba", "segundos": 10, "gancho": "¿Dónde quedó anotado?",
                               "ganchos_extra": ["Se perdió el pedido. ¿Alguien sabe dónde lo habían anotado ayer?", "Cuidado."],
                               "lineas": ["Mirá cómo cambia el pedido original.", "Fijate si hay algo que quieras cambiar."],
                               "intencion": "educar", "forma": "demo", "pedido": {"tipo": "ninguno"},
                               "para_grabar": {"porque": "Abre con una pregunta."}})
        saved = self.run_command(server, "save", path)

        self.assertEqual(saved.returncode, 0, saved.stderr)
        notices = [line.strip() for line in saved.stdout.splitlines() if "⚠" in line]
        self.assertEqual(notices, ["⚠️  G3 queda 1 s por debajo del rango. Probalo en voz alta."],
                         "ERROR: el aviso de duración no señala solo G3. POR QUÉ: G1 y G2 duran 8 y 12 s, justo "
                         "en los extremos. CÓMO: revisá el cálculo por versión en tools/preproduction.py.")

    def test_save_reviews_each_version_at_the_measured_pace_and_keeps_audience_local(self):
        server = self.reloop_with(pace={"valor": 2})
        path = self.json_file({"titulo": "Agenda", "gancho": "¡Mirá esto!", "ganchos_extra": ["Otro inicio. Cambio claro."],
                               "lineas": ["Un <em>CRM</em> organiza las consultas.", "Mirá cómo funciona."],
                               "audience": {"jargon": {"CRM": "agenda de clientes"}}, "profile": "demo"})
        saved = self.run_command(server, "save", path)

        self.assertEqual(saved.returncode, 0, saved.stderr)
        self.assertIn("[story.jargon] gancho 1 ≈ 1.5 s, gancho 2 ≈ 2.5 s", saved.stdout,
                      "ERROR: la primera sigla aparece en un segundo equivocado. POR QUÉ: cada apertura cambia cuándo "
                      "se pronuncia. CÓMO: usá el ritmo medido también en la revisión de tools/preproduction.py.")
        sent = next(body for method, _, body in server.requests if method == "PUT")
        self.assertEqual(sent["ritmo"], 2, sent)
        self.assertFalse({"audience", "profile"}.intersection(sent),
                         "ERROR: llegó información privada a Reloop. POR QUÉ: solo se usa en el control local. "
                         "CÓMO: quitá profile y audience antes del PUT de tools/preproduction.py.")
        self.assertEqual(sent.get("reviewTerms"), [
            {"blockId": "body-1", "offset": 1, "length": 1, "opening": 1},
            {"blockId": "body-1", "offset": 1, "length": 1, "opening": 2},
        ], "ERROR: faltan las posiciones del término. POR QUÉ: el aviso depende de cada apertura. "
           "CÓMO: revisá recording_term_positions en tools/preproduction.py.")
        privacy = ("ERROR: el envío contiene datos privados. POR QUÉ: el vocabulario pertenece al perfil local. "
                   "CÓMO: revisá qué campos se mandan en tools/preproduction.py save.")
        self.assertNotIn("agenda de clientes", json.dumps(sent), privacy)
        self.assertNotIn("demo", json.dumps(sent), privacy)

    def test_invalid_audience_stops_before_requesting_the_pace(self):
        server = self.reloop_with()
        path = self.json_file({"titulo": "Agenda", "gancho": "Mirá.", "lineas": ["Esto.", "Y esto."],
                               "audience": {"jargon": {"CRM": 42}}})
        refused = self.run_command(server, "save", path)
        self.assertNotEqual(refused.returncode, 0, refused.stdout)
        self.assertIn("audience.jargon", refused.stderr)
        self.assertEqual(server.requests, [], "ERROR: se consultó Reloop con un guion inválido. POR QUÉ: la revisión "
                         "local debe frenar antes de leer el ritmo. CÓMO: revisá save en tools/preproduction.py.")

    def test_hook_requires_spoken_text_before_contacting_reloop(self):
        server = self.reloop_with()
        server.script["ganchos"] = [{"dice": "Primero."}]
        refused = self.run_command(server, "hook", self.SCRIPT["id"], "--says", "<em> </em>", "--card", "Solo una placa")
        self.assertNotEqual(refused.returncode, 0, refused.stdout)
        self.assertIn("--says", refused.stderr)
        self.assertEqual(server.requests, [], "ERROR: se quiso guardar un gancho vacío. POR QUÉ: la placa no se "
                         "pronuncia. CÓMO: validá --says en tools/preproduction.py antes de consultar Reloop.")

    def test_hook_does_not_overwrite_a_version_changed_while_reading_the_pace(self):
        server = self.reloop_with(conflict_on_save=True)
        server.script["ganchos"] = [{"dice": "Primero."}]
        refused = self.run_command(server, "hook", self.SCRIPT["id"], "--says", "Otra forma de empezar.")

        edit = next(body for method, _, body in server.requests if method == "POST")
        self.assertEqual(edit.get("editado_base"), self.SCRIPT["editado"],
                         "ERROR: se agregó el gancho sin la versión de origen. POR QUÉ: se perderían las variantes "
                         "editadas en la página. CÓMO: enviá editado_base en add_hook de tools/preproduction.py.")
        self.assertNotEqual(refused.returncode, 0, refused.stdout)
        self.assertIn("cambió", refused.stderr)
        self.assertIn("show", refused.stderr)
        self.assertNotIn("conflicto", refused.stderr)

    def test_save_stops_before_any_request_if_a_selected_option_would_be_discarded(self):
        server = self.reloop_with()
        simple = {"titulo": "Turnos", "gancho": "¿Cuándo hay lugar?", "lineas": ["Mirá esta agenda."],
                  "cierre": "¿Qué harías vos?"}
        legacy = {"titulo": "Turnos", "ganchos": [{"dice": "¿Cuándo hay lugar?"}], "partes": [{"texto": "Mirá."}]}
        choices = [{"dice": "Uno."}, {"dice": "Dos."}, {"dice": "Tres."}]
        for field, document in (
            ("ganchos_extra", {**simple, "ganchos_extra": choices}),
            ("cierres_extra", {**simple, "cierres_extra": ["¿Y vos?", "¿Qué pensás?", "¿Cómo lo resolvés?"]}),
            ("ganchos", {**legacy, "ganchos": [*choices, {"dice": "Cuatro."}], "elegido": 3}),
            ("variantes", {**legacy, "variantes": choices}),
        ):
            with self.subTest(field=field):
                refused = self.run_command(server, "save", self.json_file(document))
                self.assertNotEqual(refused.returncode, 0, refused.stdout)
                self.assertRegex(refused.stderr, f"{field}.*[Ee]legí")
        self.assertEqual(server.requests, [], "ERROR: se envió un guion con opciones de más. POR QUÉ: Reloop las "
                         "rechaza al guardar. CÓMO: validá la cantidad antes de consultar el ritmo en tools/preproduction.py.")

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
