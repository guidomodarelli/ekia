"""How to say each phrase («como_decirlo», 22/12/2026): a short acting note (tone, volume, face) next to the hook, each
line, each extra hook and the closing. Reloop hides it until the person asks for it."""
import contextlib
import io
import os
import sys
import unittest
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import preproduction  # noqa: E402

NOTE = "Bajá la voz y mirá a cámara"


def script(**fields):
    return {"titulo": "Prueba", "segundos": 30, "intencion": "educar", "forma": "pasos", "pedido": {"tipo": "pregunta"},
            "gancho": "Esto te cambia la forma de grabar.", "lineas": ["Una línea de prueba.", "Otra línea de prueba."],
            "cierre": "¿Qué te pasó a vos con esto? Contame en los comentarios.", **fields}


class DeliveryNoteTests(unittest.TestCase):
    def test_each_phrase_carries_its_note_with_or_without_shots(self):
        full = preproduction.simple_to_full(script(
            gancho={"dice": "Esto te cambia la forma de grabar.", "como_decirlo": NOTE, "tomas": [{"plano": "medio"}]},
            ganchos_extra=[{"dice": "Nadie te cuenta esto.", "como_decirlo": NOTE}],
            lineas=[{"texto": "Una línea de prueba.", "como_decirlo": NOTE}, "Otra línea de prueba."],
            cierre={"texto": "¿Qué te pasó a vos? Contame en los comentarios.", "como_decirlo": NOTE}))
        self.assertEqual([full["ganchos"][0]["como_decirlo"], full["variantes"][0]["como_decirlo"],
                          full["partes"][0]["como_decirlo"], full["cierre_como_decirlo"]], [NOTE] * 4)
        self.assertNotIn("como_decirlo", full["partes"][1])
        self.assertEqual(full["ganchos"][0]["tomas"], [{"plano": "medio"}])
        self.assertEqual(preproduction.check_script(full)[0], [])

    def test_a_note_that_is_not_a_text_says_where_it_is(self):
        errors, _ = preproduction.check_script(script(lineas=[{"texto": "Una línea de prueba.", "como_decirlo": ["serio"]}]))
        self.assertEqual(errors, ["la línea 1: «como_decirlo» tiene que ser un texto"])

    def test_show_prints_the_note_under_its_phrase(self):
        full = preproduction.simple_to_full(script(lineas=[{"texto": "Una línea de prueba.", "como_decirlo": NOTE}]))
        saved = {**full, "estado": "por grabar", "estilo": {"nombre": "Tu estilo"}, "elegido": 0}
        output = io.StringIO()
        with mock.patch.object(preproduction.reloop, "ensure_running"), \
                mock.patch.object(preproduction.reloop, "request", return_value=saved), contextlib.redirect_stdout(output):
            preproduction.show("20261222-120000")
        self.assertIn(f"      🎭 {NOTE}", output.getvalue().splitlines())


if __name__ == "__main__":
    unittest.main()
