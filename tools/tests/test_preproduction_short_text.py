"""A short text reel (`texto_corto`) in tools/preproduction.py: one or two phrases on screen, no voice, and the development in
the post's description. What does not fit is an error before asking Reloop; a missing description is a warning."""
import contextlib
import io
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import preproduction  # noqa: E402


def short(**fields):
    return {"titulo": "Dos frases", "intencion": "educar", "forma": "texto_corto", "pedido": {"tipo": "guardar"},
            "gancho": "Tu precio no es caro.", "lineas": ["Falta un ejemplo."], "descripcion": "El desarrollo.", **fields}


class ShortTextTests(unittest.TestCase):
    def test_two_phrases_with_their_description_have_nothing_to_fix(self):
        self.assertEqual(preproduction.check_script(short()), ([], []))

    def test_one_phrase_is_enough(self):
        self.assertEqual(preproduction.check_script(short(lineas=[]))[0], [])

    def test_without_a_description_it_warns_where_the_development_goes(self):
        errors, warnings = preproduction.check_script(short(descripcion=""))
        self.assertEqual(errors, [])
        self.assertTrue(any("falta «descripcion»" in warning for warning in warnings), warnings)

    def test_what_does_not_fit_on_screen_is_an_error(self):
        self.assertIn("3 frases en pantalla", preproduction.check_script(short(lineas=["Dos.", "Tres."]))[0][0])
        self.assertIn("en leerse", preproduction.check_script(short(gancho="palabra " * 40))[0][0])

    def test_the_time_shown_is_what_takes_to_read_it(self):
        script = preproduction.simple_to_full(short())
        printed = io.StringIO()
        with contextlib.redirect_stdout(printed):
            preproduction.print_script_times(script, 2.7, "", "✔ Guion guardado")
        self.assertIn("se lee en 6 s", printed.getvalue())
        self.assertNotIn("a tu ritmo", printed.getvalue())


if __name__ == "__main__":
    unittest.main()
