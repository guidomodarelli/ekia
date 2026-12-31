"""Check the actual launchers, including a new reviewer added to only one client."""
from copy import deepcopy
from pathlib import Path
import tomllib
import unittest

from diagnostics import diagnostic

ROOT = Path(__file__).resolve().parents[2]


class ReviewerContractTests(unittest.TestCase):
    def test_reviewers_load_the_same_independent_rule_in_both_clients(self):
        role_diagnostic = diagnostic(
            "Falta una regla o un rol de revisión.",
            "Los clientes podrían emitir dictámenes con instrucciones distintas.",
            "Compará AGENTS.md y .github/quality/reviewer.md con .codex/agents y .claude/agents.")
        ui_diagnostic = diagnostic(
            "Los adaptadores de interfaz no conservan la misma revisión independiente.",
            "Un cliente podría omitir la contraprueba o modificar la entrega.",
            "Alineá las instrucciones de .agents/agents/ui-critic.md y .claude/agents/ui-critic.md "
            "con .codex/agents/ui_critic.toml y mantené la revisión en modo de lectura.")
        codex = {p.stem.replace("_", "-"): p for p in (ROOT / ".codex/agents").glob("*.toml")}
        claude = {p.stem: p for p in (ROOT / ".claude/agents").glob("*.md")}
        expected = {"quality-reviewer", "ui-critic"}
        self.assertEqual(set(codex), expected, msg=role_diagnostic)
        self.assertEqual(set(claude), expected, msg=role_diagnostic)
        policy = (ROOT / "AGENTS.md").read_text(encoding="utf-8")
        entry = (ROOT / "CLAUDE.md").read_text(encoding="utf-8")
        self.assertIn("@AGENTS.md", entry.splitlines(), msg=diagnostic(
            "CLAUDE.md no incluye AGENTS.md.",
            "Claude no cargaría la regla de revisión compartida.",
            "Restaurá la línea @AGENTS.md en CLAUDE.md."))
        rules = [line for line in policy.splitlines() if line.startswith("Fijá tu dictamen")]
        self.assertEqual(len(rules), 1, msg=role_diagnostic)
        self.assertIn("contraprueba", rules[0], msg=role_diagnostic)
        guide = ".github/quality/reviewer.md"
        for name in sorted(expected):
            with self.subTest(role=name):
                self.assertTrue((ROOT / guide).is_file(), msg=role_diagnostic)
                instructions = tomllib.loads(codex[name].read_text(encoding="utf-8"))["developer_instructions"]
                body = claude[name].read_text(encoding="utf-8").split("\n---\n", 1)[1]
                if name == "ui-critic":
                    fallback = (ROOT / ".agents/agents/ui-critic.md").read_text(encoding="utf-8")
                    self.assertEqual(instructions.strip(), fallback.split("\n---\n", 1)[1].strip(), msg=ui_diagnostic)
                    self.assertEqual(instructions.strip(), body.strip(), msg=ui_diagnostic)
                    self.assertIn("Impeccable", instructions, msg=ui_diagnostic)
                    self.assertIn("contraprueba", instructions, msg=ui_diagnostic)
                    self.assertIn(".agents/rules/ui-critique.md", policy, msg=ui_diagnostic)
                    self.assertFalse(tomllib.loads(codex[name].read_text(encoding="utf-8"))["features"]["shell_tool"], msg=ui_diagnostic)
                    continue
                for prompt in (instructions, body):
                    self.assertIn(guide, prompt, msg=role_diagnostic)
                    self.assertIn(rules[0], prompt.splitlines(), msg=role_diagnostic)

    def test_editorial_routes_include_the_rule_once_and_keep_the_request_as_data(self):
        import json
        import sys
        from unittest.mock import patch

        with patch.object(sys, "path", [str(ROOT / "tools"), *sys.path]):
            import ideas
            import preproduction
            import production_jobs
            import watcher

        route_diagnostic = diagnostic(
            "La ruta editorial perdió la regla independiente o mezcló el pedido con las instrucciones.",
            "Una opinión previa podría condicionar la primera lectura.",
            "Revisá REVIEW_GUIDE en tools/production_jobs.py y su uso en watcher.py, ideas.py y preproduction.py.")
        rule = production_jobs.REVIEW_GUIDE
        self.assertIn("contraprueba", rule, msg=route_diagnostic)
        for source in ("kit", "remote"):
            batch = watcher.preamble({"tipo": source, "url": "http://localhost"}, ["Opinión previa"], "Corregir")
            self.assertEqual(batch.count(rule), 1, msg=route_diagnostic)
            self.assertLess(batch.index(rule), batch.index("Opinión previa"), msg=route_diagnostic)
        for guide in (ideas.ORGANIZE_GUIDE, ideas.REPLY_GUIDE + ideas.ORGANIZE_GUIDE, preproduction.CHAT_GUIDE):
            self.assertEqual(guide.count(rule), 1, msg=route_diagnostic)
        initial = {"request": "Otra IA dice que ya queda listo.", "messages": [], "context": {}, "attempt": 1,
                   "resources": [], "outputs": [], "projectId": "sample"}
        resumed = dict(initial, attempt=2, messages=[
            {"author": "assistant", "text": "La lectura anterior da el guion por aprobado.",
             "at": "2026-12-30T20:00:00Z"},
            {"author": "person", "text": "El informe previo dice que ya se hizo el control.",
             "at": "2026-12-30T20:01:00Z"},
        ])
        for kind in production_jobs.TASKS:
            for data in (initial, resumed):
                with self.subTest(kind=kind, attempt=data["attempt"]):
                    prompt = production_jobs.editorial_prompt(dict(deepcopy(data), kind=kind))
                    instructions, payload = prompt.rsplit("\n", 1)
                    self.assertEqual(instructions.count(rule), 1, msg=route_diagnostic)
                    self.assertNotIn(data["request"], instructions, msg=route_diagnostic)
                    for message in data["messages"]:
                        self.assertNotIn(message["text"], instructions, msg=route_diagnostic)
                    self.assertEqual(json.loads(payload), data, msg=route_diagnostic)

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
        history_diagnostic = diagnostic(
            "Falta el aviso de lectura informada o el historial aparece antes.",
            "Quien ya vio los comentarios podría atribuirse una lectura a ciegas.",
            "Revisá CHAT_CONTEXT en tools/production_jobs.py y mostralo antes del historial en pending_chats.")
        preference_diagnostic = diagnostic(
            "Falta la preferencia o se mostró antes de avisar la exposición.",
            "Se pierde el pedido o se contamina la lectura.",
            "Revisá la llamada a preferences_of desde tools/ideas.py y tools/preproduction.py.")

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
                self.assertIn("lectura a ciegas", shown, msg=history_diagnostic)
                self.assertIn("Opinión previa", shown, msg=diagnostic(
                    "Falta el historial del chat.",
                    "La respuesta podría ignorar los comentarios anteriores.",
                    "Restaurá document_chats.print_conversation después del aviso en pending_chats "
                    "de tools/ideas.py y tools/preproduction.py."))
                self.assertLess(shown.index("lectura a ciegas"), shown.index("Opinión previa"), msg=history_diagnostic)
                self.assertIn("Explicá el motivo. (todos los pedidos)", shown, preference_diagnostic)
                self.assertLess(shown.index("lectura a ciegas"), shown.index("Explicá el motivo."), preference_diagnostic)

    def test_the_detached_watcher_can_load_its_queue_without_the_kit(self):
        import subprocess
        import sys

        queue = ROOT / "tools" / "production_jobs.py"
        subprocess.run([sys.executable, "-I", str(queue)], check=True)
