"""How long the words the person protected take: the shortest a script can be without touching them."""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import preproduction  # noqa: E402

SECOND_PER_WORD = 1.0


def seconds(text, *quotes):
    script = {"ganchos": [{"dice": "Hola."}], "partes": [{"texto": text}], "cierre": ""}
    protections = [{"mode": "words", "part": "body", "quote": quote} for quote in quotes]
    return preproduction.protected_seconds(script, protections, SECOND_PER_WORD)


class ProtectedSecondsTests(unittest.TestCase):
    def test_a_phrase_counts_every_time_it_is_said(self):
        self.assertEqual(seconds("uno <em>dos</em> tres, uno dos tres", "uno dos tres"), 6,
                         "ERROR: una frase repetida cuenta una sola vez. CÓMO: contá cada lugar en protected_seconds.")

    def test_words_two_protections_share_count_once(self):
        for quotes in (("uno dos", "dos tres"), ("uno dos tres", "dos"), ("uno dos tres", "uno dos tres")):
            with self.subTest(quotes=quotes):
                self.assertEqual(seconds("uno dos tres cuatro", *quotes), 3,
                                 "ERROR: las palabras compartidas cuentan dos veces. CÓMO: uní los tramos que se pisan.")

    def test_a_longer_word_or_figure_is_not_the_protected_one(self):
        for quote, text, times in (("15", "150 y 15.000 y 2,15", 0), ("15", "15. Y <em>15</em>, o 15", 3), ("no", "nos mano", 0),
                                   ("no va", "una nova", 0), ("nova", "eso no va", 0), ("15", "<em>15</em>0", 0)):
            with self.subTest(quote=quote, text=text):
                self.assertEqual(seconds(text, quote), times * len(quote.split()),
                                 "ERROR: cuenta otra palabra o cifra. CÓMO: exigí palabras enteras en protected_seconds.")

    def test_protecting_a_direction_does_not_count_it_as_dialogue(self):
        spoken = "[mirá a cámara] Abrí la foto."
        self.assertEqual(seconds(spoken, spoken), 3,
                         "ERROR: se contó una indicación protegida como voz. CÓMO: revisá protected_seconds.")

    def test_a_quote_preserves_the_literal_words_within_its_context(self):
        self.assertEqual(seconds("Decí «[mirá a cámara]» en voz alta.", "mirá a cámara"), 3,
                         "ERROR: se descartó una selección literal de una cita. CÓMO: limpiá la frase antes de recortar.")

    def test_what_is_not_there_takes_no_time(self):
        self.assertEqual(seconds("uno dos", "cinco"), 0, "ERROR: cuenta palabras que el guion no dice. CÓMO: buscalas antes.")


if __name__ == "__main__":
    unittest.main()
