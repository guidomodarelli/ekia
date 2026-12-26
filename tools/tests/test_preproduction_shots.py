"""The camera shots of a script («tomas»): each line, the hook, each extra hook and the final question can say how to
record them (framing, angle, camera movement, posture, gesture, transition, place and action). Claude writes them in the
simple script; `check_script` stops a value that is not on the list before saving, with what to write instead, and
`show` prints them under each line (Guido, 30/11/2026)."""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import preproduction  # noqa: E402

LINES = ["Una línea que se dice de un tirón.", "Otra línea que se dice de un tirón."]
CLOSING = "¿Qué te pasó a vos con esto? Contame en los comentarios."


def simple_script(**fields):
    """A simple script that passes the check, with `fields` replacing its parts."""
    return {"titulo": "Prueba", "segundos": 30, "gancho": "Esto te cambia la forma de grabar.", "lineas": list(LINES),
            "cierre": CLOSING, **fields}


def errors_of(script):
    errors, _ = preproduction.check_script(script)
    return errors


class ShotsInTheSimpleScriptTests(unittest.TestCase):
    def test_screen_support_stays_with_its_own_spoken_line(self):
        document = simple_script(lineas=[{"texto": "Buscá por fecha.", "pantalla": "La lupa en el calendario"}, "Listo."])
        full = preproduction.simple_to_full(document)
        self.assertEqual([part["pantalla"] for part in full["partes"]], ["La lupa en el calendario", ""])

    def test_plain_texts_carry_no_shots(self):
        full = preproduction.simple_to_full(simple_script(ganchos_extra=["Nadie te cuenta esto de grabar."]))
        self.assertEqual(full["ganchos"][0]["dice"], "Esto te cambia la forma de grabar.")
        self.assertEqual([part["texto"] for part in full["partes"]], LINES)
        self.assertEqual(full["cierre"], CLOSING)
        self.assertNotIn("tomas", full["ganchos"][0])
        self.assertNotIn("tomas", full["partes"][0])
        self.assertNotIn("tomas", full["variantes"][0])
        self.assertNotIn("cierre_tomas", full)
        self.assertEqual(preproduction.local_script_checks(full)[0], [])

    def test_each_part_takes_its_shots_in_the_object_form(self):
        walk_in = {"dice": "Esto te cambia", "plano": "medio", "movimiento": "camina_hacia_camara"}
        zoom = {"plano": "medio", "movimiento": "acercamiento"}
        seated = {"plano": "medio", "angulo": "frontal", "movimiento": "fija", "postura": "sentado", "lugar": "sillón"}
        close_up = {"plano": "primer_plano", "angulo": "tres_cuartos", "movimiento": "en_mano"}
        full = preproduction.simple_to_full(simple_script(
            gancho={"dice": "Esto te cambia la forma de grabar.", "tomas": [walk_in, zoom]},
            ganchos_extra=[{"dice": "Nadie te cuenta esto de grabar.", "tomas": [close_up]}, "Un gancho sin tomas."],
            lineas=[{"texto": LINES[0], "tomas": [seated]}, LINES[1]],
            cierre={"texto": CLOSING, "tomas": [close_up]},
        ))
        self.assertEqual(full["ganchos"][0]["dice"], "Esto te cambia la forma de grabar.")
        self.assertEqual(full["ganchos"][0]["tomas"], [walk_in, zoom])
        self.assertEqual(full["variantes"][0], {"dice": "Nadie te cuenta esto de grabar.", "placa": "", "angulo": "",
                                                "tomas": [close_up]})
        self.assertEqual(full["variantes"][1]["dice"], "Un gancho sin tomas.")
        self.assertNotIn("tomas", full["variantes"][1])
        self.assertEqual([part["texto"] for part in full["partes"]], LINES)
        self.assertEqual(full["partes"][0]["tomas"], [seated])
        self.assertNotIn("tomas", full["partes"][1])
        self.assertEqual((full["cierre"], full["cierre_tomas"]), (CLOSING, [close_up]))
        self.assertEqual(errors_of(simple_script(gancho={"dice": "Esto te cambia la forma de grabar.", "tomas": [walk_in]})), [])

    def test_every_value_of_the_lists_passes(self):
        shots = [{field: value} for field, values in preproduction.SHOT_VALUES.items() for value in values]
        lines = [{"texto": f"Línea número {index} que se dice de un tirón.", "tomas": shots[index:index + 6]}
                 for index in range(0, len(shots), 6)]
        self.assertEqual(errors_of(simple_script(lineas=lines)), [])


class ShotCheckTests(unittest.TestCase):
    def test_too_many_shots_call_for_grouping_actions_in_the_same_opening_or_closing(self):
        shots = [{"plano": "medio"}] * 7
        errors = errors_of(simple_script(gancho={"dice": "¿Hay lugar?", "tomas": shots},
                                         ganchos_extra=[{"dice": "Mirá la fecha.", "tomas": shots}],
                                         cierre={"texto": CLOSING, "tomas": shots}))
        self.assertEqual(errors, [
            f"{place} tiene 7 tomas. Agrupá las acciones en hasta 6 tomas y conservá el texto completo"
            for place in ("el gancho", "el gancho extra 2", "el cierre")
        ], "ERROR: el límite de tomas modifica el guion. POR QUÉ: las acciones se pueden agrupar en la misma "
           "apertura o cierre. CÓMO: revisá shot_errors en tools/preproduction.py.")

    def test_a_value_off_the_list_stops_the_save_and_says_what_to_write(self):
        errors = errors_of(simple_script(lineas=[LINES[0], {"texto": LINES[1], "tomas": [
            {"plano": "medio"}, {"plano": "medio", "movimiento": "zoom"}]}]))
        self.assertEqual(len(errors), 1, errors)
        self.assertIn("la línea 2, toma 2", errors[0])
        self.assertIn("«movimiento»", errors[0])
        self.assertIn("«zoom»", errors[0])
        self.assertIn("fija, acercamiento, alejamiento, camina_hacia_camara", errors[0])

    def test_the_hook_the_extra_hooks_and_the_closing_say_where_the_error_is(self):
        bad = {"angulo": "de_costado"}
        cases = {
            "el gancho, toma 1": simple_script(gancho={"dice": "Esto te cambia la forma de grabar.", "tomas": [bad]}),
            "el gancho extra 2, toma 1": simple_script(ganchos_extra=[{"dice": "Nadie te cuenta esto.", "tomas": [bad]}]),
            "el cierre, toma 1": simple_script(cierre={"texto": CLOSING, "tomas": [bad]}),
        }
        for where, script in cases.items():
            with self.subTest(where=where):
                errors = errors_of(script)
                self.assertEqual(len(errors), 1, errors)
                self.assertIn(where, errors[0])
                self.assertIn("«de_costado»", errors[0])

    def test_an_unknown_field_is_an_error_that_lists_the_fields(self):
        errors = errors_of(simple_script(lineas=[{"texto": LINES[0], "tomas": [{"movimeinto": "fija"}]}, LINES[1]]))
        self.assertEqual(len(errors), 1, errors)
        self.assertIn("«movimeinto»", errors[0])
        self.assertIn("dice, plano, angulo, movimiento, postura, gesto, transicion, lugar, accion", errors[0])

    def test_shots_must_be_a_list_of_objects_of_up_to_six(self):
        line = LINES[0]
        cases = {
            "una lista": [{"texto": line, "tomas": {"plano": "medio"}}, LINES[1]],
            "un objeto": [{"texto": line, "tomas": ["medio"]}, LINES[1]],
            "hasta 6": [{"texto": line, "tomas": [{"plano": "medio"}] * 7}, LINES[1]],
            "un texto": [{"texto": line, "tomas": [{"lugar": 3}]}, LINES[1]],
        }
        for expected, lines in cases.items():
            with self.subTest(expected=expected):
                errors = errors_of(simple_script(lineas=lines))
                self.assertEqual(len(errors), 1, errors)
                self.assertIn("la línea 1", errors[0])
                self.assertIn(expected, errors[0])


class ShowShotsTests(unittest.TestCase):
    def test_a_shot_reads_as_framing_angle_movement_and_place_then_what_is_said(self):
        self.assertEqual(
            preproduction.shot_line({"dice": "Esto te cambia", "plano": "medio", "angulo": "frontal", "movimiento": "fija",
                                     "lugar": "sillón"}),
            "[medio · frontal · fija · sillón] «Esto te cambia»")
        self.assertEqual(
            preproduction.shot_line({"plano": "primer_plano", "angulo": "tres_cuartos", "movimiento": "en_mano",
                                     "postura": "de_pie", "gesto": "levanta_mano", "transicion": "mano_al_lente",
                                     "accion": "tira el expediente sobre la mesa"}),
            "[primer plano · tres cuartos · en mano] de pie · levanta mano · tira el expediente sobre la mesa · "
            "pase: mano al lente")
        self.assertEqual(preproduction.shot_line({}), "[sin indicaciones]")


if __name__ == "__main__":
    unittest.main()
