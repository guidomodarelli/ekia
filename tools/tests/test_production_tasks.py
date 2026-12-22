"""Every kind of request the app can send has its instructions for Claude."""
import json
import os
import re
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
        run.finish(True, json.dumps(answer), False)
        report, = sent
        return report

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

    def test_numbers_that_are_not_numbers_fail_with_a_readable_reason(self):
        for metrics in ([1200], {"views": "1.200"}, {"views": True}):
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
        for name in re.findall(r"^\s*(\w+):", names, re.M):
            self.assertIn(name, prompt, f"ERROR: Claude no sabe que puede informar {name}. {self.GUIDE}")


if __name__ == "__main__":
    unittest.main()
