"""Series (`tools/series.py`): what Claude saves and reads of the series on the page. The tool stops a wrong value before
asking Reloop (saying which episode and which values go) with the same words the server uses, and a wrong file is an
error message, never a traceback."""
import json
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import series  # noqa: E402


def serie(**fields):
    """A series that passes the check, with `fields` replacing its parts."""
    base = {"title": "Objeciones de los clientes", "episodes": [{"topic": "«Es caro»"}, {"topic": "«No tengo tiempo»"}]}
    return {**base, **fields}


def episode_with(**fields):
    return serie(episodes=[{"topic": "Uno"}, {"topic": "Dos", **fields}])


class CheckTests(unittest.TestCase):
    def test_a_complete_series_has_nothing_to_fix(self):
        self.assertEqual(series.check_series(serie()), [])
        full = serie(description="Una por día", startDate="2026-12-10",
                     episodes=[{"id": "aaaaaaaaaaaa", "topic": "Uno", "date": "2026-12-10", "intent": "vender", "shape": "objecion"}])
        self.assertEqual(series.check_series(full), [])

    def test_every_value_of_the_lists_is_accepted(self):
        for field, values in (("intent", series.INTENTS), ("shape", series.SHAPES)):
            for value in values:
                self.assertEqual(series.check_series(episode_with(**{field: value})), [], f"{field}={value}")

    def test_a_wrong_value_says_where_and_which_go(self):
        cases = [
            (serie(title=""), "«title» es obligatorio"),
            (serie(title="   "), "«title» es obligatorio"),
            (serie(episodes="uno"), "«episodes» tiene que ser una lista"),
            (serie(episodes=[]), "La serie necesita al menos un episodio"),
            (serie(episodes=[{"topic": "a"}, "b"]), "El episodio 2 tiene que ser un objeto"),
            (serie(episodes=[{"topic": "a"}, {"topic": "  "}]), "El episodio 2: «topic» es obligatorio"),
            (episode_with(date="2026-02-30"), "El episodio 2: «date» dice «2026-02-30», que no es una fecha válida; usá AAAA-MM-DD"),
            (episode_with(date="mañana"), "El episodio 2: «date» dice «mañana», que no es una fecha válida; usá AAAA-MM-DD"),
            (episode_with(intent="alcance"), "El episodio 2: «intent» dice «alcance», que no es un valor válido; usá uno de estos: educar, inspirar, entretener, vender"),
            (episode_with(shape="storytelling"), "El episodio 2: «shape» dice «storytelling», que no es un valor válido; usá uno de estos: pasos, lista, demo"),
            (serie(startDate="2026-13-01"), "«startDate» dice «2026-13-01», que no es una fecha válida; usá AAAA-MM-DD"),
            (episode_with(id="no-es-un-id"), "El episodio 2: «id» dice «no-es-un-id», que no es un id de episodio"),
            (serie(episodes=[{"id": "aaaaaaaaaaaa", "topic": "a"}, {"id": "aaaaaaaaaaaa", "topic": "b"}]), "Los episodios 1 y 2 tienen el mismo id"),
            (serie(episodes=[{"topic": f"Tema {n}"} for n in range(101)]), "se admiten hasta 100 episodios"),
        ]
        for data, message in cases:
            with self.subTest(message=message):
                errors = series.check_series(data)
                self.assertEqual(len(errors), 1, errors)
                self.assertIn(message, errors[0])

    def test_a_text_over_its_limit_says_which_how_long_it_is_and_how_much_goes(self):
        cases = [
            (serie(title="x" * 180), "El título tiene 180 caracteres y se admiten hasta 160: acortá el texto"),
            (serie(description="d" * 2001), "La descripción tiene 2001 caracteres y se admiten hasta 2000: acortá el texto"),
            (episode_with(topic="😀" * 151), "El episodio 2: el tema tiene 302 caracteres y se admiten hasta 300: acortá el texto"),
        ]
        for data, message in cases:
            with self.subTest(message=message):
                self.assertEqual(series.check_series(data), [message])
        self.assertEqual(series.check_series(serie(title="  " + "x   " * 80, description="d" * 2000 + "\n\n")), [])

    def test_anything_that_is_not_the_right_type_is_an_error_and_never_a_crash(self):
        for value in (5, ["educar"], {"a": 1}, True, 2.5):
            for field in ("intent", "shape", "date", "id", "topic"):
                with self.subTest(field=field, value=value):
                    errors = series.check_series(episode_with(**{field: value}))
                    self.assertTrue(errors, f"{field}={value!r} pasó la revisión")
        for body in (None, [], "una serie", 5):
            self.assertEqual(len(series.check_series(body)), 1, body)
            self.assertIn("objeto JSON", series.check_series(body)[0])
        for title in (5, ["x"], {"a": 1}):
            self.assertEqual(len(series.check_series(serie(title=title))), 1)

    def test_a_missing_optional_field_is_never_an_error(self):
        self.assertEqual(series.check_series(serie(description=None, startDate=None)), [])
        self.assertEqual(series.check_series(episode_with(date=None, intent=None, shape=None, id=None)), [])
        self.assertEqual(series.check_series(episode_with(date="", intent="", shape="", id="")), [])


class SendingTests(unittest.TestCase):
    def test_what_is_sent_is_the_series_as_it_came(self):
        data = serie(description="x")
        self.assertEqual(series.body_to_send(data, replacing=False), data)

    def test_replacing_with_the_version_that_was_read_sends_it_as_the_base(self):
        data = serie(updatedAt="2026-12-08T10:00:00.000Z", createdAt="2026-12-08T09:00:00.000Z", id="aaaaaaaaaaaa")
        sent = series.body_to_send(data, replacing=True)
        self.assertEqual(sent["baseUpdatedAt"], "2026-12-08T10:00:00.000Z")
        for field in ("updatedAt", "createdAt", "id"):
            self.assertNotIn(field, sent)

    def test_a_new_series_ignores_those_fields_and_sends_no_base(self):
        data = serie(updatedAt="2026-12-08T10:00:00.000Z")
        sent = series.body_to_send(data, replacing=False)
        self.assertNotIn("baseUpdatedAt", sent)
        self.assertNotIn("updatedAt", sent)

    def test_an_explicit_base_is_not_replaced(self):
        sent = series.body_to_send(serie(baseUpdatedAt="2026-01-01T00:00:00.000Z", updatedAt="x"), replacing=True)
        self.assertEqual(sent["baseUpdatedAt"], "2026-01-01T00:00:00.000Z")


class FileTests(unittest.TestCase):
    def write(self, text):
        folder = tempfile.mkdtemp(prefix="series-test-")
        self.addCleanup(lambda: __import__("shutil").rmtree(folder, ignore_errors=True))
        path = os.path.join(folder, "serie.json")
        with open(path, "w", encoding="utf-8") as file:
            file.write(text)
        return path

    def failure_of(self, path, **options):
        with self.assertRaises(SystemExit) as stopped:
            series.save(path, **options)
        return str(stopped.exception)

    def test_a_missing_file_a_broken_json_and_a_json_that_is_not_an_object_say_so(self):
        self.assertIn("No encuentro", self.failure_of("/no/hay/serie.json"))
        self.assertIn("no es un JSON válido", self.failure_of(self.write("{no es json")))
        self.assertIn("objeto JSON", self.failure_of(self.write('["una serie"]')))

    def test_a_wrong_value_stops_the_save_with_every_error_and_before_asking_reloop(self):
        text = json.dumps(serie(episodes=[{"topic": "a", "intent": "alcance"}, {"topic": "", "date": "ayer"}]))
        message = self.failure_of(self.write(text))
        self.assertIn("✗ No lo guardé", message)
        self.assertIn("«intent» dice «alcance»", message)
        self.assertIn("«topic» es obligatorio", message)
        self.assertIn("«date» dice «ayer»", message)

    def test_an_id_that_is_not_one_stops_the_save(self):
        self.assertIn("id de la serie", self.failure_of(self.write(json.dumps(serie())), series_id="no-es-un-id"))


class DisplayTests(unittest.TestCase):
    EPISODE = {"id": "bbbbbbbbbbbb", "topic": "«Es caro»", "date": "2026-12-10", "intent": "vender", "shape": "objecion"}

    def test_an_episode_line_says_day_decisions_topic_and_its_script(self):
        line = series.episode_line(1, self.EPISODE, [{"id": "20261210-100000", "estado": "por grabar"}])
        self.assertIn("2026-12-10", line)
        self.assertIn("Vender · Responder una objeción", line)
        self.assertIn("«Es caro»", line)
        self.assertIn("guion 20261210-100000 (por grabar)", line)

    def test_an_episode_with_nothing_chosen_and_no_script_says_so(self):
        line = series.episode_line(2, {"id": "cccccccccccc", "topic": "Otro", "date": "", "intent": "", "shape": ""}, [])
        self.assertIn("sin fecha", line)
        self.assertIn("sin intención ni formato", line)
        self.assertIn("sin guion", line)

    def test_the_goal_is_shown_with_its_deadline(self):
        self.assertEqual(series.goal_line({"goal": "Conseguir 10 clientes", "deadline": "2027-01-31"}),
                         "Meta: Conseguir 10 clientes (hasta el 2027-01-31)")
        self.assertEqual(series.goal_line({"goal": "Conseguir 10 clientes", "deadline": ""}), "Meta: Conseguir 10 clientes")
        self.assertEqual(series.goal_line({}), "")

    def test_the_summary_counts_the_episodes_with_a_script(self):
        listed = {"id": "aaaaaaaaaaaa", "title": "Objeciones", "episodes": [self.EPISODE, {**self.EPISODE, "id": "dddddddddddd"}]}
        line = series.series_line(listed, [{"episodio_id": "bbbbbbbbbbbb"}])
        self.assertIn("aaaaaaaaaaaa", line)
        self.assertIn("Objeciones", line)
        self.assertIn("1 de 2 episodios con guion", line)


if __name__ == "__main__":
    unittest.main()
