"""«Recursos para compartir» of a script: `check_script` stops what the server would refuse (saying the
same words) and warns about what a video that promises something is missing; `local_resource_files` finds the files
Claude names by path before anything is uploaded, and fails with a clear message when one does not exist."""
import os
import shutil
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import preproduction  # noqa: E402

LINES = ["Una línea que se dice de un tirón.", "Otra línea que se dice de un tirón."]
QUESTION = "¿Qué te pasó a vos con esto? Contame en los comentarios."
PNG_BYTES = bytes([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]) + b"IHDR de prueba"
PDF_BYTES = b"%PDF-1.4\n% de prueba\n%%EOF"


def script(**fields):
    """A simple script that passes the check, with `fields` replacing its parts."""
    base = {"titulo": "Prueba", "segundos": 30, "gancho": "Esto te cambia la forma de grabar.", "lineas": list(LINES),
            "intencion": "vender", "forma": "demo", "pedido": {"tipo": "ninguno"}, "cierre": ""}
    return {**base, **fields}


def checked(g):
    """What stops the save (errors) and what is worth a look in «Recursos para compartir» (warnings)."""
    full = preproduction.simple_to_full(g)
    return preproduction.check_script(g)[0], preproduction.recording_warnings(full, None)


class RecordingTests(unittest.TestCase):
    def test_spoken_script_does_not_require_preparation(self):
        _, warnings = checked(script())
        self.assertEqual(warnings, [], "ERROR: se exige preparar una toma. POR QUÉ: basta hablar a cámara. CÓMO: revisá recording_warnings.")

class ResourcesTests(unittest.TestCase):
    def test_what_the_server_would_refuse_stops_the_save_with_its_words(self):
        cases = [
            ("a text", "x", "«recursos» tiene que ser un objeto con archivos, mensaje y pregunta"),
            ("a message that is a number", {"mensaje": 4}, "«recursos.mensaje» tiene que ser un texto"),
            ("a question that is a list", {"pregunta": ["x"]}, "«recursos.pregunta» tiene que ser un texto"),
            ("files that are not a list", {"archivos": "guia.pdf"}, "«recursos.archivos» tiene que ser una lista de archivos"),
        ]
        for name, resources, message in cases:
            errors, _ = checked(script(recursos=resources))
            self.assertEqual(errors, [message], name)

    def test_a_video_that_promises_something_warns_when_it_has_no_files_message_or_question(self):
        _, warnings = checked(script(pedido={"tipo": "comenta", "palabra": "GUIA", "que": "la guía"}, cierre="Comentá GUIA."))
        text = " ".join(warnings)
        self.assertIn("«GUIA»", text)
        self.assertIn("recursos.archivos", text)
        self.assertIn("recursos.mensaje", text)
        self.assertIn("recursos.pregunta", text)

    def test_what_the_script_already_has_counts_when_it_is_saved_again_without_it(self):
        without_request = {key: value for key, value in script().items() if key != "pedido"}
        full = preproduction.simple_to_full(without_request)
        stored = {"pedido": {"tipo": "comenta", "palabra": "GUIA", "que": "la guía"},
                  "recursos": {"archivos": [{"id": "a" * 32}], "mensaje": "Acá está", "pregunta": ""}}
        warnings = preproduction.recording_warnings(full, stored)
        self.assertEqual(len(warnings), 1, warnings)
        self.assertIn("recursos.pregunta", warnings[0])

    def test_nothing_is_missing_when_it_has_all_three(self):
        promise = script(pedido={"tipo": "comenta", "palabra": "GUIA", "que": "la guía"}, cierre="Comentá GUIA.",
                         recursos={"archivos": [{"ruta": "guia.pdf"}], "mensaje": "Acá está", "pregunta": "¿Qué te pareció?"})
        _, warnings = checked(promise)
        self.assertFalse([warning for warning in warnings if "recursos" in warning], warnings)

    def test_a_video_that_promises_nothing_is_not_asked_for_resources(self):
        _, warnings = checked(script(pedido={"tipo": "guardar"}, cierre="Guardalo."))
        self.assertFalse([warning for warning in warnings if "recursos" in warning], warnings)


class LocalFilesTests(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.mkdtemp(prefix="recursos-")
        self.addCleanup(shutil.rmtree, self.folder, ignore_errors=True)

    def write(self, name, content):
        path = os.path.join(self.folder, name)
        with open(path, "wb") as file:
            file.write(content)
        return path

    def files(self, archivos):
        return preproduction.local_resource_files({"recursos": {"archivos": archivos}}, self.folder)

    def test_a_path_is_read_relative_to_the_guion_json_and_gets_the_server_s_id(self):
        self.write("guia.pdf", PDF_BYTES)
        found, errors = self.files(["guia.pdf"])
        self.assertEqual(errors, [])
        self.assertEqual([(file["nombre"], file["bytes"]) for file in found], [("guia.pdf", len(PDF_BYTES))])
        self.assertRegex(found[0]["id"], r"^[a-f0-9]{32}$")

    def test_the_same_content_twice_is_one_file(self):
        self.write("uno.png", PNG_BYTES)
        self.write("dos.png", PNG_BYTES)
        found, errors = self.files(["uno.png", {"ruta": "dos.png"}])
        self.assertEqual((len(found), errors), (1, []))

    def test_a_file_that_does_not_exist_fails_with_its_path_before_anything_is_uploaded(self):
        self.write("guia.pdf", PDF_BYTES)
        _, errors = self.files(["guia.pdf", "no-esta.pdf", {"ruta": "tampoco.png"}])
        self.assertEqual(len(errors), 2)
        self.assertIn("«no-esta.pdf»", errors[0])
        self.assertIn("no existe", errors[0])
        self.assertIn("recursos.archivos[2]", errors[0])
        self.assertIn("«tampoco.png»", errors[1])

    def test_what_cannot_be_shared_is_refused_with_what_can(self):
        self.write("pagina.html", b"<script>alert(1)</script>")
        self.write("falso.png", b"<script>alert(1)</script>")
        self.write("vacio.png", b"")
        os.mkdir(os.path.join(self.folder, "carpeta.png"))
        _, errors = self.files(["pagina.html", "falso.png", "vacio.png", "carpeta.png"])
        self.assertEqual(len(errors), 4)
        self.assertIn("imagen (PNG, JPG, WEBP o GIF) o un PDF", errors[0])
        self.assertIn("imagen (PNG, JPG, WEBP o GIF) o un PDF", errors[1])
        self.assertIn("está vacío", errors[2])
        self.assertIn("es una carpeta", errors[3])

    def test_a_file_over_the_limit_says_how_much_goes(self):
        path = self.write("enorme.png", PNG_BYTES + b"0" * preproduction.MAX_RESOURCE_FILE_BYTES)
        _, errors = self.files([path])
        self.assertIn("hasta 10 MB", errors[0])

    def test_more_files_than_a_script_can_list_stops_the_save(self):
        for number in range(preproduction.MAX_RESOURCE_FILES + 1):
            self.write(f"hoja-{number}.png", PNG_BYTES + str(number).encode())
        _, errors = self.files([f"hoja-{number}.png" for number in range(preproduction.MAX_RESOURCE_FILES + 1)])
        self.assertEqual(errors, ["«recursos.archivos» tiene 7 archivos y van hasta 6: dejá los que se mandan"])

    def test_a_file_the_script_already_has_goes_by_its_id_and_is_not_read(self):
        found, errors = self.files([{"id": "a" * 32, "nombre": "Guía.pdf"}, {"id": "no-es-un-id"}])
        self.assertEqual([file["id"] for file in found], ["a" * 32])
        self.assertEqual(len(errors), 1)
        self.assertIn("no es un id de archivo", errors[0])

    def test_an_entry_that_is_neither_a_path_nor_an_id_says_what_goes(self):
        _, errors = self.files([{"nombre": "sin ruta"}, 5])
        self.assertEqual(len(errors), 2)
        self.assertIn("una ruta", errors[0])
        self.assertIn("«ruta»", errors[0])


class SniffTests(unittest.TestCase):
    def test_the_type_comes_from_the_first_bytes(self):
        sniff = preproduction.sniff_file_type
        self.assertEqual(sniff(PNG_BYTES), "image/png")
        self.assertEqual(sniff(PDF_BYTES), "application/pdf")
        self.assertEqual(sniff(b"\xff\xd8\xff\xe0JFIF"), "image/jpeg")
        self.assertEqual(sniff(b"GIF89a\x01\x00"), "image/gif")
        self.assertEqual(sniff(b"RIFF\x04\x00\x00\x00WEBPVP8 "), "image/webp")
        self.assertIsNone(sniff(b"<!doctype html>"))
        self.assertIsNone(sniff(b""))


if __name__ == "__main__":
    unittest.main()
