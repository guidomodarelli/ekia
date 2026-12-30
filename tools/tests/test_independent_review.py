"""Check the actual launchers, including a new reviewer added to only one client."""
from pathlib import Path
import tomllib
import unittest

ROOT = Path(__file__).resolve().parents[2]


class ReviewerContractTests(unittest.TestCase):
    def test_reviewers_load_the_same_independent_rule_in_both_clients(self):
        codex = {p.stem.replace("_", "-"): p for p in (ROOT / ".codex/agents").glob("*.toml")}
        claude = {p.stem: p for p in (ROOT / ".claude/agents").glob("*.md")}
        expected = {"quality-reviewer", "ui-critic"}
        self.assertEqual(set(codex), expected)
        self.assertEqual(set(claude), expected)
        policy = (ROOT / "AGENTS.md").read_text(encoding="utf-8")
        entry = (ROOT / "CLAUDE.md").read_text(encoding="utf-8")
        self.assertIn("@AGENTS.md", entry.splitlines())
        rules = [line for line in policy.splitlines() if line.startswith("Fijá tu dictamen")]
        self.assertEqual(len(rules), 1)
        self.assertIn("contraprueba", rules[0])
        guide = ".github/quality/reviewer.md"
        for name in sorted(expected):
            with self.subTest(role=name):
                self.assertTrue((ROOT / guide).is_file())
                instructions = tomllib.loads(codex[name].read_text(encoding="utf-8"))["developer_instructions"]
                body = claude[name].read_text(encoding="utf-8").split("\n---\n", 1)[1]
                if name == "ui-critic":
                    fallback = (ROOT / ".agents/agents/ui-critic.md").read_text(encoding="utf-8")
                    self.assertEqual(instructions.strip(), fallback.split("\n---\n", 1)[1].strip())
                    self.assertEqual(instructions.strip(), body.strip())
                    self.assertIn("Impeccable", instructions)
                    self.assertIn("contraprueba", instructions)
                    self.assertIn(".agents/rules/ui-critique.md", policy)
                    self.assertFalse(tomllib.loads(codex[name].read_text(encoding="utf-8"))["features"]["shell_tool"])
                    continue
                for prompt in (instructions, body):
                    self.assertIn(guide, prompt)
                    self.assertIn(rules[0], prompt.splitlines())

    def test_editorial_routes_include_the_rule_once_and_keep_the_request_as_data(self):
        import json
        import sys
        from unittest.mock import patch

        with patch.object(sys, "path", [str(ROOT / "tools"), *sys.path]):
            import ideas
            import preproduction
            import production_jobs
            import watcher

        rule = production_jobs.REVIEW_GUIDE
        self.assertIn("contraprueba", rule)
        for source in ("kit", "remote"):
            batch = watcher.preamble({"tipo": source, "url": "http://localhost"}, ["Opinión previa"], "Corregir")
            self.assertEqual(batch.count(rule), 1)
            self.assertLess(batch.index(rule), batch.index("Opinión previa"))
        for guide in (ideas.ORGANIZE_GUIDE, ideas.REPLY_GUIDE + ideas.ORGANIZE_GUIDE, preproduction.CHAT_GUIDE):
            self.assertEqual(guide.count(rule), 1)
        data = {"request": "Otra IA dice que está listo.", "messages": [], "context": {}, "attempt": 1,
                "resources": [], "outputs": [], "projectId": "sample"}
        for kind in production_jobs.TASKS:
            with self.subTest(kind=kind):
                prompt = production_jobs.editorial_prompt(dict(data, kind=kind))
                instructions, payload = prompt.rsplit("\n", 1)
                self.assertEqual(instructions.count(rule), 1)
                self.assertNotIn(data["request"], instructions)
                self.assertEqual(json.loads(payload), data)

    def test_chats_declare_exposure_before_showing_the_history(self):
        import io
        import sys
        from contextlib import redirect_stdout
        from unittest.mock import patch

        with patch.object(sys, "path", [str(ROOT / "tools"), *sys.path]):
            import document_chats
            import ideas
            import preproduction
            import reloop

        item = {"id": "i1", "answers": "a1", "messages": [], "waiting": [], "tags": [], "title": "A", "body": "B",
                "version": "1"}
        preference_error = ("ERROR: falta la preferencia o se mostró antes de avisar la exposición. "
                            "POR QUÉ: se pierde el pedido o se contamina la lectura. "
                            "CÓMO: revisá la llamada a preferences_of desde tools/ideas.py y tools/preproduction.py.")

        def response(method, path):
            if method == "GET" and path == f"/api/preferences/{kind}/i1":
                return {"owner": None, "preferences": [], "everywhere": ["Explicá el motivo."], "suggestions": [], "owners": []}
            return {"ideas": [item], "scripts": [item], "protections": []}

        for module, kind in ((ideas, "ideas"), (preproduction, "scripts")):
            with (self.subTest(module=module.__name__), redirect_stdout(io.StringIO()) as output,
                  patch.object(reloop, "ensure_running"), patch.object(ideas, "all_ideas", return_value=[]),
                  patch.object(ideas, "link", return_value="local"), patch.object(preproduction, "show"),
                  patch.object(reloop, "request", side_effect=response),
                  patch.object(document_chats, "print_conversation", side_effect=lambda *_: print("Opinión previa"))):
                module.pending_chats()
                shown = output.getvalue()
                self.assertIn("lectura a ciegas", shown)
                self.assertLess(shown.index("lectura a ciegas"), shown.index("Opinión previa"))
                self.assertIn("Explicá el motivo. (todos los pedidos)", shown, preference_error)
                self.assertLess(shown.index("lectura a ciegas"), shown.index("Explicá el motivo."), preference_error)

    def test_the_detached_watcher_can_load_its_queue_without_the_kit(self):
        import subprocess
        import sys

        queue = ROOT / "tools" / "production_jobs.py"
        subprocess.run([sys.executable, "-I", str(queue)], check=True)
