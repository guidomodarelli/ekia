"""Historias (`tools/stories.py`): what Claude saves and reads of the stories on the page. The tool stops a wrong value
before asking Reloop (saying which screen and which values go) with the same words the server uses, never sends what the
person answered, and a wrong file is an error message, never a traceback. What Claude reads before proposing
(`learnings`) says what the person published or discarded and what she learned."""
import json
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import stories  # noqa: E402


def story(**fields):
    """A story that passes the check, with `fields` replacing its parts."""
    base = {"title": "Un día de grabación",
            "frames": [{"visual": "El escritorio", "text": "Hoy grabo"}, {"text": "¿Y vos?"}, {"visual": "La pantalla"}]}
    return {**base, **fields}


def frame_with(**fields):
    return story(frames=[{"visual": "Uno"}, {"visual": "Dos", **fields}])


def sticker_with(**sticker):
    return frame_with(sticker=sticker)


class CheckTests(unittest.TestCase):
    def test_a_complete_story_has_nothing_to_fix(self):
        self.assertEqual(stories.check_story(story()), [])
        full = story(purpose="sell", status="ready", why="Lleva un pedido", scriptId="20261208-120000",
                     frames=[{"id": "aaaaaaaaaaaa", "visual": "Algo", "text": "Texto\ncon líneas",
                              "sticker": {"type": "poll", "prompt": "¿Cuál?", "options": ["a", "b", "c", "d"]},
                              "media": {"id": "b" * 32, "name": "foto.png"}}])
        self.assertEqual(stories.check_story(full), [])

    def test_every_value_of_the_lists_is_accepted(self):
        for field, values in (("purpose", stories.PURPOSES), ("status", stories.STATUSES)):
            for value in values:
                self.assertEqual(stories.check_story(story(**{field: value})), [], f"{field}={value}")
        for kind in ("question", "reply", "link"):
            self.assertEqual(stories.check_story(sticker_with(type=kind, prompt="Algo")), [], kind)
        self.assertEqual(stories.check_story(sticker_with(type="none")), [])

    def test_every_kind_is_accepted_in_its_own_group_and_only_there(self):
        for key, (purpose, label, hint, only_if_it_happened) in stories.KINDS.items():
            self.assertEqual(stories.check_story(story(purpose=purpose, kind=key)), [], key)
            other = next(name for name in stories.PURPOSES if name != purpose)
            self.assertIn("que no es un valor válido", stories.check_story(story(purpose=other, kind=key))[0], key)
        self.assertEqual(stories.check_story(story(purpose="brand", kind="")), [])
        self.assertEqual(stories.check_story(story(purpose="brand", kind=None)), [])

    def test_a_kind_without_a_group_says_to_choose_the_group_first(self):
        self.assertEqual(stories.check_story(story(kind="method")),
                         ["«kind» dice «method», pero la historia no tiene «purpose»: el tipo es de un grupo, elegí primero uno (brand, show, sell)"])

    def test_a_kind_of_another_group_lists_the_ones_that_go(self):
        self.assertEqual(stories.check_story(story(purpose="brand", kind="testimonial")),
                         ["«kind» dice «testimonial», que no es un valor válido; usá uno de estos: behind_scenes, daily_life, personal_story, opinion"])

    def test_a_wrong_value_says_where_and_which_go(self):
        cases = [
            (story(title=""), "«title» es obligatorio"),
            (story(title="   "), "«title» es obligatorio"),
            (story(purpose="vender"), "«purpose» dice «vender», que no es un valor válido; usá uno de estos: brand, show, sell"),
            (story(status="hecha"), "«status» dice «hecha», que no es un valor válido; usá uno de estos: idea, ready, published, discarded"),
            (story(why=["x"]), "«why» tiene que ser un texto"),
            (story(scriptId="mi-guion"), "«scriptId» dice «mi-guion», que no es un id de guion"),
            (story(frames="una"), "«frames» tiene que ser una lista de pantallas"),
            (story(frames=[]), "La historia necesita al menos una pantalla"),
            (story(frames=[{"visual": f"P{n}"} for n in range(11)]), "se admiten hasta 10 pantallas"),
            (story(frames=[{"visual": "a"}, "b"]), "La pantalla 2 tiene que ser un objeto"),
            (frame_with(visual=5), "La pantalla 2: «visual» tiene que ser un texto"),
            (frame_with(text=["x"]), "La pantalla 2: «text» tiene que ser un texto"),
            (story(frames=[{"visual": "a"}, {"visual": " ", "text": ""}]), "La pantalla 2 está vacía"),
            (frame_with(sticker="poll"), "La pantalla 2: «sticker» tiene que ser un objeto con «type»"),
            (sticker_with(type="emoji"), "La pantalla 2: «sticker.type» dice «emoji», que no es un valor válido; usá uno de estos: none, poll, question, reply, link"),
            (sticker_with(type="question"), "La pantalla 2: el sticker «question» necesita «prompt»"),
            (sticker_with(type="poll", prompt="¿?", options=["a"]), "La pantalla 2: el sticker «poll» lleva de 2 a 4 opciones y tiene 1"),
            (sticker_with(type="poll", prompt="¿?", options=list("abcde")), "el sticker «poll» lleva de 2 a 4 opciones y tiene 5"),
            (sticker_with(type="poll", prompt="¿?", options=["a", 5]), "«sticker.options» tiene que ser una lista de textos"),
            (sticker_with(type="link", prompt="Mirá", options=["a", "b"]), "solo el sticker «poll» lleva opciones"),
            (sticker_with(type="none", prompt="algo"), "el sticker «none» no lleva «prompt»"),
            (frame_with(id="no-es-un-id"), "La pantalla 2: «id» dice «no-es-un-id», que no es un id de pantalla"),
            (story(frames=[{"id": "aaaaaaaaaaaa", "visual": "a"}, {"id": "aaaaaaaaaaaa", "visual": "b"}]), "Las pantallas 1 y 2 tienen el mismo id"),
            (frame_with(media="foto.png"), "La pantalla 2: «media» tiene que ser un objeto con el «id» del archivo subido, o null"),
            (frame_with(media={"id": "corto"}), "La pantalla 2: «media.id» dice «corto», que no es un id de archivo"),
        ]
        for data, message in cases:
            with self.subTest(message=message):
                errors = stories.check_story(data)
                self.assertEqual(len(errors), 1, errors)
                self.assertIn(message, errors[0])

    def test_a_text_over_its_limit_says_where_how_long_it_is_and_how_much_goes(self):
        cases = [
            (story(title="x" * 161), "El título tiene 161 caracteres y se admiten hasta 160"),
            (story(why="y" * 700), "El porqué tiene 700 caracteres y se admiten hasta 600"),
            (frame_with(visual="v" * 301), "La pantalla 2: lo que se ve tiene 301 caracteres y se admiten hasta 300"),
            (frame_with(text="t" * 412), "La pantalla 2: el texto tiene 412 caracteres y se admiten hasta 400"),
            (sticker_with(type="link", prompt="p" * 121), "La pantalla 2: el texto del sticker tiene 121 caracteres y se admiten hasta 120"),
            (sticker_with(type="poll", prompt="¿?", options=["a", "o" * 41]),
             "La pantalla 2: la opción 2 del sticker tiene 41 caracteres y se admiten hasta 40"),
        ]
        for data, message in cases:
            with self.subTest(message=message):
                errors = stories.check_story(data)
                self.assertEqual(len(errors), 1, errors)
                self.assertIn(message, errors[0])

    def test_the_clean_text_is_measured_and_an_emoji_counts_as_two(self):
        self.assertEqual(stories.check_story(story(title="  " + "x   " * 80, why="y" * 600 + " \n\n ")), [])
        self.assertEqual(stories.check_story(story(title="😀" * 80)), [])
        self.assertIn("tiene 162 caracteres", stories.check_story(story(title="😀" * 81))[0])

    def test_anything_that_is_not_the_right_type_is_an_error_and_never_a_crash(self):
        for value in (5, ["x"], {"a": 1}, True, 2.5):
            for field in ("visual", "text", "sticker", "id", "media"):
                if field == "sticker" and isinstance(value, dict):
                    continue   # an object without a type is a screen with no sticker
                with self.subTest(field=field, value=value):
                    self.assertTrue(stories.check_story(frame_with(**{field: value})), f"{field}={value!r} pasó la revisión")
            for field in ("title", "purpose", "status", "why", "scriptId", "frames"):
                with self.subTest(field=field, value=value):
                    self.assertTrue(stories.check_story(story(**{field: value})), f"{field}={value!r} pasó la revisión")
        for body in (None, [], "una historia", 5):
            self.assertEqual(stories.check_story(body), [stories.NOT_AN_OBJECT])

    def test_a_missing_optional_field_is_never_an_error(self):
        self.assertEqual(stories.check_story(story(purpose=None, status=None, why=None, scriptId=None)), [])
        self.assertEqual(stories.check_story(story(purpose="", status="", why="", scriptId="")), [])
        self.assertEqual(stories.check_story(frame_with(sticker=None, media=None, id=None, text=None)), [])
        self.assertEqual(stories.check_story(frame_with(id="")), [])

    def test_a_screen_with_only_a_sticker_a_text_or_a_file_is_not_empty(self):
        for frame in ({"sticker": {"type": "link", "prompt": "Mirá"}}, {"text": "Solo texto"}, {"media": {"id": "c" * 32}}):
            self.assertEqual(stories.check_story(story(frames=[frame])), [], frame)

    def test_every_problem_of_a_story_is_listed_together(self):
        errors = stories.check_story(story(purpose="x", frames=[{"visual": "a", "sticker": {"type": "poll"}}, "b"]))
        self.assertEqual(len(errors), 3, errors)


class WarningTests(unittest.TestCase):
    def test_three_to_five_screens_need_no_warning_and_any_other_count_gets_a_tip_not_an_error(self):
        for count in (3, 4, 5):
            self.assertIsNone(stories.frames_warning({"frames": [{}] * count}))
        for count in (1, 2, 6, 10):
            warning = stories.frames_warning({"frames": [{}] * count})
            self.assertIn(f"tiene {count} pantallas", warning)
            self.assertIn("3 a 5", warning)
        self.assertEqual(stories.check_story(story(frames=[{"visual": f"P{n}"} for n in range(10)])), [])

    def test_the_questions_and_answers_go_best_with_five_to_seven(self):
        for count in (5, 6, 7):
            self.assertIsNone(stories.frames_warning({"kind": "strategic_qa", "frames": [{}] * count}))
        for count in (3, 4, 8):
            warning = stories.frames_warning({"kind": "strategic_qa", "frames": [{}] * count})
            self.assertIn(f"tiene {count} pantallas", warning)
            self.assertIn("5 a 7", warning)
            self.assertIn("Preguntas y respuestas", warning)
        self.assertIn("3 a 5", stories.frames_warning({"kind": "method", "frames": [{}] * 6}))


class HelpTests(unittest.TestCase):
    def test_the_help_says_every_limit_that_a_long_text_is_refused_and_how_many_screens_go_best(self):
        text = " ".join(stories.build_parser().format_help().split())
        for limit in (f"hasta {stories.MAX_TITLE_LENGTH} caracteres", f"hasta {stories.MAX_WHY_LENGTH} caracteres",
                      f"hasta {stories.MAX_VISUAL_LENGTH}", f"hasta {stories.MAX_TEXT_LENGTH}",
                      f"hasta {stories.MAX_PROMPT_LENGTH}", f"hasta {stories.MAX_OPTION_LENGTH}"):
            self.assertIn(limit, text)
        self.assertIn("no se guarda nada", text)
        self.assertIn("3 a 5 pantallas, y 5 a 7 si es strategic_qa (Preguntas y respuestas)", text)


class StatusNoteTests(unittest.TestCase):
    def test_a_status_that_reloop_did_not_apply_is_told_with_the_one_it_kept(self):
        note = stories.status_note({"status": "idea"}, {"status": "published"})
        self.assertIn("«status» dice «idea»", note)
        self.assertIn("sigue publicada", note)
        self.assertIn("persona", note)

    def test_no_note_when_the_status_was_applied_or_was_not_sent(self):
        self.assertIsNone(stories.status_note({"status": "ready"}, {"status": "ready"}))
        self.assertIsNone(stories.status_note({}, {"status": "published"}))
        self.assertIsNone(stories.status_note({"status": None}, {"status": "published"}))


class SendingTests(unittest.TestCase):
    def test_what_is_sent_is_the_story_as_it_came(self):
        data = story(why="x")
        self.assertEqual(stories.body_to_send(data, replacing=False), data)

    def test_the_feedback_and_the_fields_of_reloop_are_never_sent(self):
        data = story(id="aaaaaaaaaaaa", createdAt="x", updatedAt="y", publishedAt="z", deletedAt="w",
                     feedback={"replies": 5, "note": "la encuesta anduvo"})
        sent = stories.body_to_send(data, replacing=False)
        for field in ("id", "createdAt", "updatedAt", "publishedAt", "deletedAt", "feedback"):
            self.assertNotIn(field, sent)

    def test_replacing_with_the_version_that_was_read_sends_it_as_the_base(self):
        sent = stories.body_to_send(story(updatedAt="2026-12-08T10:00:00.000Z"), replacing=True)
        self.assertEqual(sent["baseUpdatedAt"], "2026-12-08T10:00:00.000Z")
        self.assertNotIn("updatedAt", sent)

    def test_a_new_story_sends_no_base_and_an_explicit_base_is_kept(self):
        self.assertNotIn("baseUpdatedAt", stories.body_to_send(story(updatedAt="2026-12-08T10:00:00.000Z"), replacing=False))
        sent = stories.body_to_send(story(baseUpdatedAt="2026-01-01T00:00:00.000Z", updatedAt="x"), replacing=True)
        self.assertEqual(sent["baseUpdatedAt"], "2026-01-01T00:00:00.000Z")


class FileTests(unittest.TestCase):
    def write(self, text):
        folder = tempfile.mkdtemp(prefix="stories-test-")
        self.addCleanup(lambda: __import__("shutil").rmtree(folder, ignore_errors=True))
        path = os.path.join(folder, "historia.json")
        with open(path, "w", encoding="utf-8") as file:
            file.write(text)
        return path

    def failure_of(self, path, **options):
        with self.assertRaises(SystemExit) as stopped:
            stories.save(path, **options)
        return str(stopped.exception)

    def test_a_missing_file_a_broken_json_and_a_json_that_is_not_an_object_say_so(self):
        self.assertIn("No encuentro", self.failure_of("/no/hay/historia.json"))
        self.assertIn("no es un JSON válido", self.failure_of(self.write("{no es json")))
        self.assertIn("objeto JSON", self.failure_of(self.write('["una historia"]')))

    def test_a_wrong_value_stops_the_save_with_every_error_and_before_asking_reloop(self):
        text = json.dumps(story(purpose="vender", frames=[{"visual": "a", "sticker": {"type": "emoji"}}, {"visual": " "}]))
        message = self.failure_of(self.write(text))
        self.assertIn("✗ No la guardé", message)
        self.assertIn("«purpose» dice «vender»", message)
        self.assertIn("«sticker.type» dice «emoji»", message)
        self.assertIn("La pantalla 2 está vacía", message)

    def test_a_long_text_stops_the_save_before_asking_reloop(self):
        message = self.failure_of(self.write(json.dumps(frame_with(text="t" * 401))))
        self.assertIn("✗ No la guardé", message)
        self.assertIn("La pantalla 2: el texto tiene 401 caracteres y se admiten hasta 400", message)

    def test_an_id_that_is_not_one_stops_the_save(self):
        self.assertIn("id de la historia", self.failure_of(self.write(json.dumps(story())), story_id="no-es-un-id"))


def stored_story(**fields):
    base = {
        "id": "aaaaaaaaaaaa", "title": "Un día de grabación", "purpose": "brand", "kind": "behind_scenes", "status": "published", "why": "Cercanía",
        "scriptId": "", "createdAt": "2026-12-01T10:00:00.000Z", "updatedAt": "2026-12-05T10:00:00.000Z",
        "publishedAt": "2026-12-04T09:00:00.000Z", "feedback": {"replies": 12, "note": "La encuesta anduvo, el link no"},
        "frames": [
            {"id": "111111111111", "visual": "El escritorio", "text": "Hoy grabo\nuna cosa", "media": None,
             "sticker": {"type": "none", "prompt": "", "options": []}},
            {"id": "222222222222", "visual": "", "text": "", "media": {"id": "b" * 32, "name": "foto.png", "type": "image/png", "bytes": 5},
             "sticker": {"type": "poll", "prompt": "¿Cuál?", "options": ["Este", "Aquel"]}},
        ],
    }
    return {**base, **fields}


class DisplayTests(unittest.TestCase):
    def test_a_story_line_says_state_purpose_screens_script_and_title(self):
        line = stories.story_line(stored_story(scriptId="20261208-120000"), [{"id": "20261208-120000", "titulo": "Mi guion"}])
        for expected in ("aaaaaaaaaaaa", "Publicada", "De marca", "Detrás de escena", "2 pantallas", "guion 20261208-120000 «Mi guion»", "Un día de grabación"):
            self.assertIn(expected, line)

    def test_a_story_without_a_script_or_with_a_script_that_is_gone_says_so(self):
        self.assertIn("sin guion", stories.story_line(stored_story(), []))
        self.assertIn("(ya no existe)", stories.story_line(stored_story(scriptId="20261208-120000"), []))

    def test_the_kinds_that_must_have_happened_say_so_when_they_are_listed(self):
        text = stories.kinds_help()
        self.assertIn("Detrás de escena", text)
        self.assertRegex(text, r"personal_story[^\n]*solo si pasó de verdad")
        self.assertNotRegex(text, r"behind_scenes[^\n]*solo si pasó de verdad")

    def test_a_screen_says_what_is_seen_the_text_the_sticker_and_the_file(self):
        text = "\n".join(stories.frame_lines(1, stored_story()["frames"][0]))
        self.assertIn("El escritorio", text)
        self.assertIn("Hoy grabo", text)
        text = "\n".join(stories.frame_lines(2, stored_story()["frames"][1]))
        self.assertIn("Encuesta: ¿Cuál? [Este / Aquel]", text)
        self.assertIn("Archivo: foto.png (image/png)", text)


class LearningsTests(unittest.TestCase):
    def test_a_published_story_says_when_how_it_was_built_the_replies_and_what_she_learned(self):
        text = "\n".join(stories.learning_lines(stored_story()))
        for expected in ("«Un día de grabación»", "Publicada el 2026-12-04", "De marca", "Detrás de escena", "2 pantallas", "stickers: Encuesta",
                         "Respuestas: 12", "Por qué se pensó: Cercanía", "Lo que aprendió: La encuesta anduvo, el link no",
                         "Arrancaba con: Hoy grabo"):
            self.assertIn(expected, text)

    def test_a_discarded_story_says_why_not_and_a_story_with_no_data_says_so(self):
        discarded = stored_story(status="discarded", publishedAt="", feedback={"replies": None, "note": "No me gustó cómo quedó"})
        text = "\n".join(stories.learning_lines(discarded))
        self.assertIn("Descartada el 2026-12-05", text)
        self.assertIn("Respuestas: no dijo cuántas", text)
        self.assertIn("Por qué no: No me gustó cómo quedó", text)
        bare = "\n".join(stories.learning_lines(stored_story(feedback={"replies": None, "note": ""}, why="")))
        self.assertNotIn("Lo que aprendió", bare)
        self.assertNotIn("Por qué se pensó", bare)

    def test_the_newest_come_first_by_the_day_they_were_published_or_last_changed(self):
        old = stored_story(id="aaaaaaaaaaaa", publishedAt="2026-12-01T09:00:00.000Z")
        new = stored_story(id="bbbbbbbbbbbb", publishedAt="2026-12-06T09:00:00.000Z")
        discarded = stored_story(id="cccccccccccc", status="discarded", publishedAt="", updatedAt="2026-12-03T09:00:00.000Z")
        self.assertEqual([each["id"] for each in stories.newest_first([old, discarded, new])],
                         ["bbbbbbbbbbbb", "cccccccccccc", "aaaaaaaaaaaa"])


if __name__ == "__main__":
    unittest.main()
