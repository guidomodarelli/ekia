"""The script check warns when two of the 3 hooks of a script start the same way: they go to Trial Reels to learn which
opening hooks more, and two alike teach nothing (Guido, 30/11/2026: «hay dos ganchos que empiezan siempre de la misma
forma»). Earlier scripts are not compared on purpose: an opening that worked may be used again."""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import preproduction  # noqa: E402


def script(*hooks):
    """A simple script with these hooks (the first one is `gancho`, the others `ganchos_extra`)."""
    return preproduction.simple_to_full({
        "titulo": "Prueba",
        "segundos": 30,
        "gancho": hooks[0],
        "ganchos_extra": list(hooks[1:]),
        "lineas": ["Una línea que se dice de un tirón.", "Otra línea que se dice de un tirón."],
        "cierre": "¿Qué te pasó a vos con esto? Contame en los comentarios.",
    })


def opening_warnings(g):
    _, warnings = preproduction.check_script(g)
    return [warning for warning in warnings if "arranca" in warning]


class HookOpeningTests(unittest.TestCase):
    def test_two_hooks_of_the_script_starting_the_same_way_are_flagged(self):
        g = script("Antes le pedía todo a la IA sin contexto, y capaz que vos también.",
                   "Antes trataba a la IA como si supiera todo de mi trabajo.",
                   "Tu IA no sabe lo que está en tu WhatsApp ni en tu cabeza.")
        warnings = opening_warnings(g)
        self.assertEqual(len(warnings), 1, warnings)
        self.assertIn("ganchos 1 y 2", warnings[0])
        self.assertIn("«antes»", warnings[0])

    def test_a_question_opening_is_compared_without_its_sign(self):
        g = script("¿Sabías que tu IA no lee tus mails?",
                   "Sabías que la IA más cara no arregla nada.",
                   "Le di a la IA una sola carpeta y cambió todo.")
        self.assertIn("ganchos 1 y 2", opening_warnings(g)[0])

    def test_hooks_that_start_differently_pass(self):
        g = script("Le di a la IA una sola carpeta y dejé de corregir durante horas.",
                   "Tu IA no sabe lo que está en tu WhatsApp ni en tu cabeza.",
                   "Si sos abogado, esto te ahorra una tarde por semana.")
        self.assertEqual(opening_warnings(g), [])

    def test_a_shared_article_is_not_the_same_opening(self):
        g = script("La misma IA puede trabajar como un experto o como un desastre.",
                   "La diferencia no es la IA: es cómo la preparás.")
        self.assertEqual(opening_warnings(g), [])


if __name__ == "__main__":
    unittest.main()
