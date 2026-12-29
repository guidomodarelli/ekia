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
    return {
        "titulo": "Prueba",
        "segundos": 30,
        "gancho": hooks[0],
        "ganchos_extra": list(hooks[1:]),
        "lineas": ["Una línea que se dice de un tirón.", "Otra línea que se dice de un tirón."],
        "cierre": "¿Qué te pasó a vos con esto? Contame en los comentarios.",
    }


def opening_warnings(g):
    _, warnings = preproduction.check_script(g)
    return [warning for warning in warnings if "arranca" in warning]


class HookOpeningTests(unittest.TestCase):
    def test_idea_draft_reaches_the_server(self):
        source = {"idea_id": "123456789abc", "idea_draft": "abc123456789"}
        full = preproduction.simple_to_full(dict(script("Principal"), **source))
        self.assertEqual({key: full.get(key) for key in source}, source)

    def test_extra_hooks_follow_the_main_one_in_recording_order(self):
        self.assertEqual(opening_warnings(script("Opción elegida.", "Opción distinta.")), [
            "los ganchos 1 y 2 arrancan igual («opción»): que cada uno empiece de otra forma"
        ])

    def test_unfilled_template_slots_identify_the_recording_without_blocking_it(self):
        errors, warnings = preproduction.check_script(script(
            "Hoy te cuento (inserta tu tema).",
            "No esperaba este cambio. Mirá el [resultado].",
            "Probá estos [N] pasos."
        ))
        self.assertEqual(errors, [], errors)
        self.assertEqual([warning.split(".")[0] for warning in warnings if "plantilla" in warning],
                         ["G1 conserva «(inserta tu tema)» de la plantilla",
                          "G2 conserva «[resultado]» de la plantilla",
                          "G3 conserva «[N]» de la plantilla"],
                         "ERROR: se omitió un hueco de plantilla o se señaló otro gancho. POR QUÉ: el texto se lee "
                         "al grabar. CÓMO: revisá opening_warnings en tools/preproduction.py.")

    def test_parentheses_highlights_quotes_and_normal_brackets_are_not_templates(self):
        errors, warnings = preproduction.check_script(script(
            "Atiende (incluso de noche). Mirá el <em>resultado</em>. El sistema (inserta la tarjeta) sigue activo.",
            "Esta cita [2] dice «[resultado]». Copiá la frase “(inserta acción)”.",
            "Probá con la columna [N] de la planilla."
        ))
        self.assertEqual(errors, [], errors)
        self.assertEqual([warning for warning in warnings if "plantilla" in warning], [], warnings)

    def test_explicit_insert_instructions_mark_the_unfinished_version(self):
        for marker in ("(inserta acción)", "(inserta habilidad)", "(inserta tu nicho)",
                       "(inserta edad)", "(inserta logro)", "(insertá una cantidad de tiempo)"):
            with self.subTest(marker=marker):
                errors, warnings = preproduction.check_script(script("Mirá esto.", f"Probá {marker}."))
                self.assertEqual(errors, [], errors)
                self.assertIn(f"G2 conserva «{marker}» de la plantilla", " ".join(warnings),
                              "ERROR: pasó una indicación de completar. POR QUÉ: no es parte del diálogo. "
                              "CÓMO: revisá HOOK_TEMPLATE_SLOT en tools/preproduction.py.")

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


class ScriptFormatTests(unittest.TestCase):
    def test_the_selected_hook_keeps_and_validates_its_angle(self):
        data = script({"dice": "Mostrá el resultado.", "angulo": "Perfil"})
        selected = preproduction.simple_to_full(data)
        self.assertEqual(selected["ganchos"][0].get("angulo"), "Perfil")
        selected["ganchos"][0]["angulo"] = "a" * (preproduction.MAX_ANGLE_LENGTH + 1)
        self.assertTrue(preproduction.script_text_errors(selected))

    def test_one_main_hook_and_two_extras_without_candidate_metadata(self):
        full = preproduction.simple_to_full(script("Principal", "Otra", "Última"))
        self.assertEqual([hook["dice"] for hook in preproduction.recording_hooks(full)], ["Principal", "Otra", "Última"])
        self.assertEqual(full["ganchos"], [{"dice": "Principal", "placa": ""}])

    def test_an_input_without_the_main_hook_and_lines_requires_the_current_format(self):
        errors, _ = preproduction.check_script({"ganchos": [{"dice": "Un candidato"}], "partes": [{"texto": "Una frase"}]})
        self.assertTrue(any("gancho" in error and "lineas" in error for error in errors), errors)

    def test_alternative_fields_must_be_lists_instead_of_iterating_over_characters(self):
        for field in ("ganchos_extra", "cierres_extra"):
            for value in (1, "Sí", {"dice": "Seguí mirando"}):
                with self.subTest(field=field, value=value):
                    errors, _ = preproduction.check_script({**script("Principal"), field: value})
                    self.assertTrue(any(field in error and "lista" in error for error in errors), errors)

    def test_a_malformed_line_cannot_be_saved_as_python_text_or_silently_lost(self):
        for field, value in (("gancho", {"texto": "Ojo"}), ("lineas", [["Mirá"]]), ("cierre", ["¿Y vos?"]),
                             ("ganchos_extra", [{"texto": "Otra"}]), ("ganchos_extra", [["Otra"]]),
                             ("cierres_extra", [{"texto": "¿Qué harías vos?"}])):
            with self.subTest(field=field, value=value):
                errors, _ = preproduction.check_script({**script("Principal"), field: value})
                self.assertTrue(any(field in error for error in errors), errors)

    def test_only_current_author_fields_reach_the_normalized_document(self):
        document = {**script("Principal"), "para_grabar": {"gancho": 2}, "elegido": 1, "reviewTerms": ["dato"]}
        self.assertEqual(preproduction.simple_to_full(document), preproduction.simple_to_full(script("Principal")))


if __name__ == "__main__":
    unittest.main()
