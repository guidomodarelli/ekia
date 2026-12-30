"""What each mode of the chat asks of whoever answers. The server refuses the rest (reloop/tests/server/chat-modes.test.ts)."""
import contextlib
import io
import re
import unittest
from pathlib import Path
from unittest.mock import patch

import document_chats
import ideas
import preproduction
import reloop
from tests.diagnostics import diagnostic

ROOT = Path(__file__).resolve().parents[2]
HOW = "Revisá MODE_GUIDES y print_conversation en tools/document_chats.py."


def shown(kind, *messages):
    with contextlib.redirect_stdout(io.StringIO()) as output:
        document_chats.print_conversation([{"author": "person", "at": "2026-12-29T10:00:00.000Z", "text": "Mirá esto", **message}
                                           for message in messages],
                                          [message["id"] for message in messages if not message.get("cancelled")], kind, "sample")
    return output.getvalue()


class ChatModesTests(unittest.TestCase):
    def test_the_same_question_is_handed_with_a_different_task_in_each_mode(self):
        texts = {mode: shown("scripts", {"id": "m1", **({"mode": mode} if mode else {})}) for mode in document_chats.MODE_GUIDES}
        self.assertEqual(len(set(texts.values())), 6, diagnostic("Dos modos piden lo mismo", "La persona eligió uno distinto", HOW))
        for mode, expected in ((None, "--clarify"), ("talk", "Solo conversá"), ("critique", "opinión informal"),
                               ("review", "otro agente"), ("edit", "una sola propuesta"), ("explore", "--alternative")):
            self.assertIn(expected, texts[mode], diagnostic(f"El modo {mode} no dice qué hacer", "Quien contesta trabaja con eso", HOW))

    def test_proposals_follow_the_diagnosis_and_respect_the_requested_scope(self):
        for kind, option in (("scripts", "--alternative"), ("ideas", "--body")):
            for mode in ("critique", "review"):
                text = shown(kind, {"id": "m1", "mode": mode})
                issue = diagnostic(f"Falta la propuesta de {mode}", "La persona tendría que pedirla de nuevo", HOW)
                for expected in ("una sola propuesta", "sin aplicarla", option):
                    self.assertIn(expected, text, issue)
                if mode == "review":
                    self.assertLess(text.index("otro agente"), text.index("una sola propuesta"), issue)
                    self.assertIn("pendiente", text, issue)

    def test_only_what_waits_says_its_mode(self):
        text = shown("scripts", {"id": "m1", "mode": "edit", "cancelled": True}, {"id": "m2", "mode": "talk"})
        self.assertNotIn("Modo Editar", text, diagnostic("Un mensaje cancelado pide un cambio", "La persona se arrepintió", HOW))
        self.assertIn("Modo Conversar", text, diagnostic("Falta el modo del mensaje que espera", "Podría traer un cambio de más", HOW))

    def test_an_idea_has_no_verdict_to_save(self):
        self.assertNotIn("--review", shown("ideas", {"id": "m1", "mode": "review"}),
                         diagnostic("En una idea se pide guardar un dictamen", "Solo los guiones lo tienen", HOW))
        self.assertIn("save", shown("scripts", {"id": "m1", "mode": "review"}),
                      diagnostic("No dice dónde queda el dictamen", "Una opinión en el chat no lo reemplaza", HOW))

    def test_the_modes_are_the_ones_of_the_page(self):
        source = (ROOT / "reloop/web/src/comun/chat-modes.ts").read_text(encoding="utf-8")
        page = dict(re.findall(r'^  (\w+): \{ label: "(\w+)"', source, re.M))
        self.assertEqual({mode: label for mode, (label, _guide) in document_chats.MODE_GUIDES.items() if mode}, page,
                         diagnostic("La página y las herramientas tienen modos distintos", "Quien contesta no sabría qué hacer", HOW))

    def test_asking_what_was_meant_goes_alone_in_both_tools(self):
        sent = []
        answer = {"title": "Una idea", "messages": [{}]}
        with (patch.object(reloop, "ensure_running"), contextlib.redirect_stdout(io.StringIO()),
              patch.object(reloop, "request", side_effect=lambda *request: sent.append(request) or answer)):
            ideas.main(["reply", "i1", "--answers", "m1", "--message", "¿Qué parte?", "--clarify"])
            preproduction.reply("20261229-120000", "m1", "¿Qué parte?", clarify=True)
            preproduction.reply("20261229-120000", "m1", "Se entiende.")
        self.assertEqual([request[2] for request in sent],
                         [{"answers": "m1", "message": "¿Qué parte?", "clarify": True}] * 2 + [{"answers": "m1", "message": "Se entiende."}],
                         diagnostic("La pregunta no llega como tal", "El chat la muestra distinta", "Revisá --clarify."))


if __name__ == "__main__":
    unittest.main()
