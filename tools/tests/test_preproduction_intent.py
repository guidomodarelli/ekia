"""Intention, format and request of a script (Guido, 07/12/2026): three separate decisions, each in its own field.
`check_script` stops a value off the list before saving (saying which go), warns about a field that is missing, and
judges the closing by the request: only a question needs «?», «ninguno» needs no closing at all."""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import preproduction  # noqa: E402

LINES = ["Una línea que se dice de un tirón.", "Otra línea que se dice de un tirón."]
QUESTION = "¿Qué te pasó a vos con esto? Contame en los comentarios."


def script(**fields):
    """A simple script that passes the check, with `fields` replacing its parts."""
    base = {"titulo": "Prueba", "segundos": 30, "gancho": "Esto te cambia la forma de grabar.", "lineas": list(LINES),
            "intencion": "educar", "forma": "pasos", "pedido": {"tipo": "pregunta"}, "cierre": QUESTION}
    return {**base, **fields}


def checked(g):
    return preproduction.check_script(preproduction.simple_to_full(g))


def about_closing(warnings):
    return [w for w in warnings if "cierre" in w or "pregunta final" in w or "frase final" in w or "palabra" in w]


class ListsTests(unittest.TestCase):
    def test_a_complete_script_has_nothing_to_fix(self):
        self.assertEqual(checked(script()), ([], []))

    def test_a_single_body_line_is_enough_but_an_empty_body_is_not(self):
        self.assertEqual(checked(script(lineas=["Dale contexto antes de pedirle la respuesta."])), ([], []),
                         "ERROR: no admite una sola línea. POR QUÉ: un paso puede resolver el tema. "
                         "CÓMO: revisá la validación de partes en tools/preproduction.py.")
        errors, _ = checked(script(lineas=[" ", {"texto": "<em></em>"}]))
        self.assertTrue(any("partes" in error for error in errors), errors)

    def test_a_long_spoken_line_is_not_automatically_split(self):
        explanation = ("Si querés saber por qué cambió el resultado, compará el primer pedido con el segundo "
                       "y fijate qué información nueva aparece.")
        self.assertEqual(checked(script(lineas=[explanation, "Eso hizo la diferencia."])), ([], []),
                         "ERROR: se exige acortar una explicación. POR QUÉ: una idea puede requerir una frase larga. "
                         "CÓMO: revisá los avisos del cuerpo en tools/preproduction.py.")

    def test_every_value_of_every_list_is_accepted(self):
        for field, values in (("intencion", preproduction.INTENTS), ("forma", preproduction.SHAPES)):
            for value in values:
                fits = {"lineas": [], "cierre": ""} if value == preproduction.SHORT_TEXT_SHAPE else {}   # only what is read on screen
                self.assertEqual(checked(script(**{field: value, **fits}))[0], [], f"{field}={value}")
        for value in preproduction.REQUEST_TYPES:
            closing = "Comentá GUIA y te la mando." if value != "pregunta" else QUESTION
            errors, _ = checked(script(pedido={"tipo": value, "palabra": "GUIA", "que": "la guía"}, cierre=closing))
            self.assertEqual(errors, [], f"pedido.tipo={value}")

    def test_a_value_off_the_list_stops_the_save_and_says_which_go(self):
        cases = [({"intencion": "alcance"}, "«intencion» dice «alcance»", "educar, inspirar, entretener, vender"),
                 ({"forma": "storytelling"}, "«forma» dice «storytelling»", "pasos, lista, demo"),
                 ({"pedido": {"tipo": "comentar"}}, "«pedido.tipo» dice «comentar»", "pregunta, guardar, compartir")]
        for change, start, values in cases:
            errors, _ = checked(script(**change))
            self.assertEqual(len(errors), 1, errors)
            self.assertIn(start, errors[0])
            self.assertIn(values, errors[0])

    def test_a_pedido_that_is_not_an_object_stops_the_save(self):
        errors, _ = checked(script(pedido="guardar"))
        self.assertIn("«pedido» tiene que ser un objeto", errors[0])

    def test_a_missing_field_is_a_warning_and_never_blocks(self):
        for field in ("intencion", "forma"):
            g = script()
            del g[field]
            errors, warnings = checked(g)
            self.assertEqual(errors, [])
            self.assertTrue(any(f"«{field}»" in w for w in warnings), warnings)
        g = script()
        del g["pedido"]
        errors, warnings = checked(g)
        self.assertEqual(errors, [])
        self.assertTrue(any("«pedido.tipo»" in w for w in warnings), warnings)


class AnInvalidRequestTypeIsReportedNotCrashedTests(unittest.TestCase):
    """The error of a `pedido.tipo` off the list (or not even text) is the message of «No lo guardé…», never a traceback:
    with a type that is not valid there is no closing to judge, and every step of the check has to take any value."""

    def test_a_type_off_the_list_or_not_text_gives_its_error_with_or_without_a_closing(self):
        for tipo in ("comentar", 5, ["guardar"], {"a": 1}, True):
            for closing in ("", "Comentá GUIA y te la mando."):
                with self.subTest(tipo=tipo, closing=closing):
                    errors, warnings = checked(script(pedido={"tipo": tipo}, cierre=closing))
                    self.assertEqual(len(errors), 1, errors)
                    self.assertIn("«pedido.tipo» dice", errors[0])
                    self.assertIn("pregunta, guardar, compartir", errors[0])
                    self.assertEqual(about_closing(warnings), [], warnings)

    def test_the_summary_line_takes_any_value(self):
        self.assertEqual(preproduction.intent_summary({"intencion": ["x"], "forma": 3, "pedido": {"tipo": {}}}),
                         "sin intención, formato ni pedido")

    def test_the_name_of_the_last_line_takes_any_value(self):
        for tipo in (5, ["guardar"], {"a": 1}, "comentar", None):
            self.assertEqual(preproduction.closing_name(tipo), "pregunta final", tipo)


class ClosingFollowsTheRequestTests(unittest.TestCase):
    def test_a_question_needs_its_question_mark(self):
        _, warnings = checked(script(cierre="Contame en los comentarios qué te pasó a vos con esto."))
        self.assertTrue(any("«?»" in w for w in warnings), warnings)

    def test_a_question_can_be_short_or_span_several_sentences(self):
        for closing in ("¿Y vos?", "¿Qué harías vos?",
                        "Imaginate que mañana te llega un pedido parecido y tenés que resolverlo antes del mediodía. "
                        "¿Qué cambiarías en la forma de trabajar que usás hasta hoy?"):
            with self.subTest(closing=closing):
                self.assertEqual(checked(script(cierre=closing)), ([], []),
                                 "ERROR: una pregunta válida se marcó por su extensión. POR QUÉ: el cierre depende "
                                 "del pedido. CÓMO: revisá closing_warnings en tools/preproduction.py.")

    def test_no_request_asks_for_nothing_at_the_end(self):
        for closing in ("", "Eso es todo."):
            _, warnings = checked(script(pedido={"tipo": "ninguno"}, cierre=closing))
            self.assertEqual(about_closing(warnings), [], closing)

    def test_the_other_requests_need_a_closing_but_not_a_question(self):
        _, warnings = checked(script(pedido={"tipo": "guardar"}, cierre="Guardalo para cuando grabes."))
        self.assertEqual(about_closing(warnings), [])
        _, warnings = checked(script(pedido={"tipo": "guardar"}, cierre=""))
        self.assertEqual(len(about_closing(warnings)), 1, warnings)
        self.assertNotIn("pregunta final", about_closing(warnings)[0])

    def test_comment_a_keyword_needs_it_and_says_it_in_the_closing(self):
        pedido = {"tipo": "comenta", "palabra": "GUIA", "que": "la guía en PDF"}
        _, warnings = checked(script(pedido=pedido, cierre="Comentá guia y te la mando."))
        self.assertEqual(about_closing(warnings), [])
        _, warnings = checked(script(pedido=pedido, cierre="Comentá y te la mando."))
        self.assertTrue(any("GUIA" in w for w in warnings), warnings)
        _, warnings = checked(script(pedido={"tipo": "comenta", "que": "la guía"}, cierre="Comentá y te la mando."))
        self.assertTrue(any("«pedido.palabra»" in w for w in warnings), warnings)

    def test_the_extra_options_need_a_question_mark_only_for_a_question(self):
        _, warnings = checked(script(cierres_extra=["Otra cosa sin signo"]))
        self.assertTrue(any("«?»" in w for w in warnings), warnings)
        _, warnings = checked(script(pedido={"tipo": "guardar"}, cierre="Guardalo.", cierres_extra=["Guardalo ya"]))
        self.assertEqual(warnings, [])

    def test_without_a_request_it_is_judged_as_before_a_question(self):
        g = script(cierre="Contame en los comentarios qué te pasó a vos con esto.")
        del g["pedido"]
        _, warnings = checked(g)
        self.assertTrue(any("«?»" in w for w in warnings), warnings)


class ShowAndListTests(unittest.TestCase):
    def test_the_name_of_the_last_line_follows_the_request(self):
        self.assertEqual(preproduction.closing_name("pregunta"), "pregunta final")
        self.assertEqual(preproduction.closing_name("ninguno"), "frase final")
        self.assertEqual(preproduction.closing_name("guardar"), "cierre")
        self.assertEqual(preproduction.closing_name(""), "pregunta final")

    def test_the_summary_line_says_intention_format_and_request(self):
        line = preproduction.intent_summary({"intencion": "vender", "forma": "que_hago", "pedido": {"tipo": "mensaje"}})
        self.assertEqual(line, "Vender · Qué hago · Que escriba por privado")
        self.assertEqual(preproduction.intent_summary({}), "sin intención, formato ni pedido")


if __name__ == "__main__":
    unittest.main()
