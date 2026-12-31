"""Every kind of request the app can send has its instructions for Claude."""
import json
import os
import re
import subprocess
import sys
import unittest

TOOLS_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, TOOLS_DIR)

import production_jobs  # noqa: E402

KINDS_FILE = os.path.join(TOOLS_DIR, "..", "reloop", "web", "src", "comun", "production", "constants", "jobs.ts")
OUTCOMES_FILE = os.path.join(TOOLS_DIR, "..", "reloop", "web", "src", "comun", "outcomes.ts")


class ProductionTasksTest(unittest.TestCase):
    def test_every_kind_has_instructions(self):
        with open(KINDS_FILE, encoding="utf-8") as source:
            names = re.search(r"taskNames = \{(.*?)\n\}", source.read(), re.S).group(1)
        kinds = set(re.findall(r"^\s*(\w+):", names, re.M))
        self.assertEqual(kinds, set(production_jobs.TASKS),
                         "ERROR: la app y Claude atento no conocen los mismos pedidos. POR QUÉ: un tipo sin instrucciones "
                         "corta el pedido al tomarlo. CÓMO: igualá taskNames (constants/jobs.ts) y TASKS (production_jobs.py).")


class SavedPiecesTest(unittest.TestCase):
    """The app only sends what the person asked: how to do it and what to read first is said here."""

    def test_the_instructions_name_commands_that_exist(self):
        for kind, commands in {"script": ["preproduction.py save", "preproduction.py show", "preproduction.py hook", "preproduction.py recording"],
                               "series": ["series.py save"],
                               **{kind: ["studio.py new", "studio.py show", "studio.py start", "studio.py version", "studio.py download",
                                         "studio.py backgrounds"] for kind in ("carousel", "storySlides")},
                               "stories": ["stories.py learnings", "stories.py list", "ideas.py list", "preproduction.py list",
                                           "preproduction.py show", "stories.py save"]}.items():
            for command in commands:
                with self.subTest(kind=kind, command=command):
                    self.assertIn(command, production_jobs.TASKS[kind],
                                  f"ERROR: el pedido de {kind} no manda a usar «{command}». POR QUÉ: Claude propone sin saber qué hay o no "
                                  "guarda la pieza. CÓMO: sumalo en TASKS (tools/production_jobs.py).")
                    tool, name = command.split()
                    answer = subprocess.run([sys.executable, os.path.join(TOOLS_DIR, tool), name, "--help"],
                                            capture_output=True, text=True, encoding="utf-8")
                    self.assertEqual(answer.returncode, 0,
                                     f"ERROR: «{command}» no existe ({answer.stderr[:200]}). POR QUÉ: Claude no puede cumplir el pedido. "
                                     f"CÓMO: corregí TASKS o sumá el subcomando en tools/{tool}.")

    REEL_GUIDE = ("POR QUÉ: la edición automática debe respetar el contexto y la decisión final del autor. "
                  "CÓMO: revisá TASKS y editorial_prompt en tools/production_jobs.py.")

    def test_reel_requests_delegate_routine_decisions_and_preserve_approval(self):
        for kind in ("script", "edit", "freeform"):
            with self.subTest(kind=kind):
                prompt = production_jobs.editorial_prompt(dict(kind=kind, projectId="idea:1", resources=[], request="Mi reel",
                                                               context={}, outputs=[], messages=[], attempt=1))
                for decision in ("duración", "estilo", "tres ganchos", "uno por versión", "¿Qué me falta descubrir?", "hablando a cámara", "un solo cambio de ángulo", "postproducción", "descripcion", "emojis", "hashtags", "planos de apoyo", "efectos", "carpeta", "clasificación"):
                    self.assertIn(decision, prompt, f"ERROR: falta delegar {decision} en {kind}. {self.REEL_GUIDE}")
                self.assertIn("No apruebes por la persona", prompt, f"ERROR: falta la revisión personal. {self.REEL_GUIDE}")
                self.assertNotIn("No escribas el guion hasta que elija", prompt, f"ERROR: se bloqueó el guion. {self.REEL_GUIDE}")
                self.assertIn("no publiques en redes", prompt, f"ERROR: falta bloquear la publicación. {self.REEL_GUIDE}")

    def test_series_builds_one_story_across_reels(self):
        prompt = production_jobs.editorial_prompt(dict(kind="series", projectId="project:1", resources=[], request="Mi serie",
                                                       context={}, outputs=[], messages=[], attempt=1))
        self.assertIn("hilo narrativo", prompt, f"ERROR: falta continuidad. {self.REEL_GUIDE}")
        self.assertIn("cada episodio se entiende solo", prompt, f"ERROR: falta autonomía por episodio. {self.REEL_GUIDE}")

    def test_writing_requests_use_the_brand_results_and_keep_one_audience_per_reel(self):
        for kind in ("script", "suggest", "series", "freeform"):
            with self.subTest(kind=kind):
                request = dict(kind=kind, projectId="idea:1", resources=[], request="Tema para esta semana",
                               context={"brief": {"audience": "Quien liquida sueldos"}}, outputs=[], messages=[], attempt=1)
                prompt = production_jobs.editorial_prompt(request)
                guidance, data = prompt.split("Datos del pedido en JSON\n")
                for criterion in ("preproduction.py learnings --profile", "alcance", "subnicho", "entre videos",
                                  "emoción", "creencia", "compartir", "comentar", "mecanismo"):
                    self.assertIn(criterion, guidance, f"ERROR: falta {criterion} en {kind}. {self.REEL_GUIDE}")
                self.assertEqual(json.loads(data)["context"], request["context"], self.REEL_GUIDE)

    def test_comparison_prompt_keeps_missing_material_pending(self):
        segment = {"start": 2.5, "end": 3.25, "choices": {"mix": "alternative"}}
        comparison = {"revision": 1, "segments": [segment]}
        job = dict(kind="compare", projectId="project:1", resources=["video:base", "video:alternative"],
                   request="Revisá la voz", context={"comparison": comparison}, outputs=[], messages=[], attempt=1)

        guidance, payload = production_jobs.editorial_prompt(job).split("Datos del pedido en JSON\n", 1)

        self.assertRegex(guidance, r"Si falta material[^.]+event question y outputs vacío",
                         "ERROR: Comparar no pide el material indispensable. POR QUÉ: se pierde el motivo de la espera. "
                         "CÓMO: revisá el evento question en la consigna de Comparar.")
        self.assertRegex(guidance, r"event complete solo si[^.]+video[^.]+verificado",
                         "ERROR: Comparar puede declarar completa una entrega sin video. POR QUÉ: el servidor la rechaza. "
                         "CÓMO: limitá complete a una entrega verificada.")
        self.assertEqual(json.loads(payload)["context"]["comparison"], comparison,
                         "ERROR: cambió la comparación fijada. POR QUÉ: el asistente necesita esa revisión y ese tramo. "
                         "CÓMO: conservá context.comparison en los datos del pedido.")

    def test_deliveries_identify_the_edited_script_for_later_measurements(self):
        job = dict(kind="edit", projectId="script:1", resources=["script:1"], request="Editá este reel",
                   context={}, outputs=[], messages=[], attempt=1)
        prompt = production_jobs.editorial_prompt(job)
        self.assertIn("--script-id", prompt, f"ERROR: la entrega pierde el guion de origen. {self.REEL_GUIDE}")

    def test_new_drafts_are_submitted_for_phrase_review(self):
        for kind in ("script", "freeform"):
            job = dict(kind=kind, projectId="idea:1", resources=[], request="Prepará un guion",
                       context={}, outputs=[], messages=[], attempt=1)
            with self.subTest(kind=kind):
                instructions = production_jobs.editorial_prompt(job).split("Datos del pedido en JSON")[0]
                self.assertIn('"estado": "en revisión"', instructions,
                              f"ERROR: la propuesta nueva se daría por aprobada. {self.REEL_GUIDE}")

    def test_script_requests_consult_help_only_when_command_usage_is_unclear(self):
        job = dict(kind="script", projectId="idea:1", resources=[], request="Prepará un guion",
                   context={}, outputs=[], messages=[], attempt=1)
        guidance = production_jobs.editorial_prompt(job).split("Datos del pedido en JSON")[0]
        self.assertNotIn("preproduction.py --help", guidance,
                         "ERROR: el encargo de guion pide la ayuda general. POR QUÉ: los subcomandos ya figuran. "
                         "CÓMO: en production_jobs.py, limitá la ayuda al subcomando cuando haga falta.")
        for instruction in ("preproduction.py <subcomando> --help", "solo si te falta",
                            "error de uso", "--check y --review"):
            self.assertIn(instruction, guidance,
                          f"ERROR: falta «{instruction}» en el encargo de guion. "
                          "POR QUÉ: Faro precisa resolver dudas de sintaxis y revisar antes de guardar. "
                          "CÓMO: conservá ambas instrucciones en production_jobs.py.")

    def test_a_script_preserves_its_origin_and_is_easy_to_record(self):
        for rule in ("idea_id", "episodio_id", "misma intención", "simple de grabar", "No inventes"):
            self.assertIn(rule, production_jobs.REEL_DEFAULTS + production_jobs.TASKS["script"], f"ERROR: falta {rule} en el guion. {self.REEL_GUIDE}")

    def test_a_studio_piece_is_redone_in_place(self):
        for kind in ("carousel", "storySlides"):
            for rule in ("Si en resources hay una pieza", "no una nueva", "nunca sus textos"):
                with self.subTest(kind=kind, rule=rule):
                    self.assertIn(rule, production_jobs.TASKS.get(kind, ""),
                                  f"ERROR: falta «{rule}» en {kind}. POR QUÉ: «Hacer de nuevo» corrige la pieza que se ve y una referencia "
                                  "ajena no se copia. CÓMO: revisá TASKS (tools/production_jobs.py).")

    def test_stories_wait_for_the_person_before_saving(self):
        task = production_jobs.TASKS["stories"]
        for rule in ("3 secuencias", "evento question", "solo las que la persona elija", "No inventes"):
            self.assertIn(rule, task, f"ERROR: falta «{rule}» en las historias. POR QUÉ: la persona elige qué se guarda y nada se inventa. "
                                      "CÓMO: revisá TASKS (tools/production_jobs.py).")


class LearnedTest(unittest.TestCase):
    GUIDE = ("POR QUÉ: la persona ya no completa el público ni las preferencias, lo informa Claude al terminar. "
             "CÓMO: revisá learned_from y ProductionRun.finish en tools/production_jobs.py.")

    def finish(self, answer):
        sent = []

        def http(_method, _url, body=None, **_options):
            sent.append(json.loads(body))
            return 200, json.dumps({"outputs": [], "state": "completed"})

        run = production_jobs.ProductionRun("http://127.0.0.1/api/production/jobs/a", http, lambda: None)
        run.lease = "x"
        run.finish(True, answer if isinstance(answer, str) else json.dumps(answer), False)
        report, = sent
        return report

    def test_the_answer_is_the_json_the_message_ends_with(self):
        """What Claude really writes: a RELOOP_LISTO line per piece, as it is asked, and sometimes a comment before the JSON."""
        answer = '{"event":"complete","message":"Quedó el carrusel","outputs":["piece:e1690b0e068"]}'
        line = "RELOOP_LISTO piece:e1690b0e068"
        for final in (f"{line}\n\n{answer}", f"{line}\n```json\n{answer}\n```", f"```json\n  {answer}\n```", f"{answer}\n\n{line}",
                      f"El carrusel ya estaba.\n\n- **Dibujos:** son propios.\n\n{line}\n\n{answer}",
                      f"{{así}} quedó\n{json.dumps(json.loads(answer), indent=1)}"):
            with self.subTest(final=final):
                report = self.finish(final)
                self.assertEqual((report["event"], report["message"], report["outputs"]),
                                 ("complete", "Quedó el carrusel", ["piece:e1690b0e068"]),
                                 "ERROR: un pedido bien hecho termina como fallado. POR QUÉ: Claude escribió algo más en el "
                                 "mismo mensaje que el JSON. CÓMO: revisá answer_of en tools/production_jobs.py.")

    def test_a_message_that_does_not_end_with_an_answer_fails(self):
        for final in ("Listo, quedó el carrusel.", '{"event":"complete"', '{"event":"complete","message":"Listo","outputs":[]}\nAunque falta una placa.', "[]", ""):
            with self.subTest(final=final):
                self.assertEqual(self.finish(final)["message"], production_jobs.BAD_REPLY,
                                 "ERROR: se da por buena una respuesta que no se entiende. POR QUÉ: la persona vería listo algo que "
                                 "no está. CÓMO: revisá answer_of en tools/production_jobs.py.")

    def test_what_claude_understood_reaches_reloop(self):
        learned = {"context": {"audience": "Docentes"}, "remember": ["No usar zooms"]}
        report = self.finish({"event": "complete", "message": "Listo", "outputs": [], **learned})
        self.assertEqual({key: report.get(key) for key in learned}, learned, f"ERROR: se perdió lo aprendido. {self.GUIDE}")

    def test_an_answer_with_nothing_new_sends_nothing(self):
        report = self.finish({"event": "complete", "message": "Listo", "outputs": []})
        self.assertNotIn("context", report, f"ERROR: se informó un contexto vacío. {self.GUIDE}")
        self.assertNotIn("remember", report, f"ERROR: se informó algo para recordar sin que lo pidieran. {self.GUIDE}")

    def test_a_malformed_lesson_fails_with_a_readable_reason(self):
        for learned in ({"context": "Docentes"}, {"context": {"persona": "Ana"}}, {"remember": "siempre"}, {"remember": [""]}):
            with self.subTest(learned=learned):
                report = self.finish({"event": "complete", "message": "Listo", "outputs": [], **learned})
                self.assertEqual((report["event"], report["message"]), ("fail", production_jobs.BAD_REPLY),
                                 f"ERROR: se mandó un dato que Reloop rechaza. {self.GUIDE}")


class ReadCaptureTest(unittest.TestCase):
    GUIDE = ("POR QUÉ: la persona sube la captura para no copiar los números a mano. "
             "CÓMO: revisá editorial_prompt, learned_from y TASKS en tools/production_jobs.py.")
    finish = LearnedTest.finish

    def test_the_numbers_reach_reloop(self):
        report = self.finish({"event": "complete", "message": "Listo", "outputs": [], "metrics": {"views": 1200, "averageSeconds": 7.5}})
        self.assertEqual(report.get("metrics"), {"views": 1200, "averageSeconds": 7.5}, f"ERROR: se perdieron los números. {self.GUIDE}")

    def test_where_the_numbers_come_from_and_why_one_is_missing_reach_reloop(self):
        metrics = {"platform": "instagram", "publishedAt": "2026-12-01", "comments": 0, "ctr": 2, "bases": {"ctr": "impressions"},
                   "unavailable": {"reach": "noAccess"}, "source": "export"}
        report = self.finish({"event": "complete", "message": "Listo", "outputs": [], "metrics": metrics})
        self.assertEqual(report.get("metrics"), metrics, f"ERROR: se perdió qué significa cada número. {self.GUIDE}")

    def test_capture_keeps_only_reported_factors_and_classified_comments(self):
        metrics = {"publishedTime": "00:00", "firstFrame": "Tabla de costos", "comments": 12,
                   "commentBreakdown": {"prompted": 7}, "replays": 0}
        report = self.finish({"event": "complete", "message": "Listo", "outputs": [], "metrics": metrics})
        self.assertEqual(report.get("metrics"), metrics, f"ERROR: la captura perdió datos o completó cifras. {self.GUIDE}")

    def test_numbers_that_are_not_numbers_fail_with_a_readable_reason(self):
        for metrics in ([1200], {"views": "1.200"}, {"views": True}, {"unavailable": {"reach": 1}}, {"bases": "views"},
                        {"publishedTime": "24:01"}, {"firstFrame": 1}, {"replays": -1},
                        {"comments": 5, "commentBreakdown": {"prompted": True}},
                        {"comments": 5, "commentBreakdown": {"unknown": 1}},
                        {"comments": 5, "commentBreakdown": {"prompted": 4, "spontaneous": 2}},
                        {"commentBreakdown": {"spontaneous": 3}}):
            with self.subTest(metrics=metrics):
                report = self.finish({"event": "complete", "message": "Listo", "outputs": [], "metrics": metrics})
                self.assertEqual((report["event"], report["message"]), ("fail", production_jobs.BAD_REPLY),
                                 f"ERROR: se mandó un dato que Reloop rechaza. {self.GUIDE}")

    def test_the_request_says_where_each_capture_is_and_which_numbers_exist(self):
        job = {"projectId": "video:0123456789", "resources": ["video:0123456789"], "request": "Leé", "context": {}, "outputs": [],
               "messages": [], "attempt": 1, "kind": "results", "captures": ["a" * 32]}
        prompt = production_jobs.editorial_prompt(job)
        self.assertIn("/api/outcomes/0123456789/captures/" + "a" * 32, prompt, f"ERROR: Claude no recibe la captura. {self.GUIDE}")
        with open(OUTCOMES_FILE, encoding="utf-8") as source:
            names = re.search(r"metrics = \{(.*?)\n\}", source.read(), re.S).group(1)
        for name in [*re.findall(r"^\s*(\w+):", names, re.M), "unavailable", "noAccess", "notApplicable", "smallSample", "bases",
                     "publishedAt", "platform", "source", "publishedTime", "firstFrame", "audience", "campaign",
                     "commentBreakdown", "spontaneous", "prompted"]:
            self.assertIn(name, prompt, f"ERROR: Claude no sabe que puede informar {name}. {self.GUIDE}")


if __name__ == "__main__":
    unittest.main()
