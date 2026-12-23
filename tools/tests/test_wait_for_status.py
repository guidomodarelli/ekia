"""`reloop.py wait`: what a chat that listens to Reloop's buttons is told."""
import contextlib
import io
import json
import os
import sys
import unittest
from unittest import mock

TOOLS_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, TOOLS_DIR)

import reloop  # noqa: E402

REDO_PIECE = {"id": "e1111111111", "estado": "hacer_de_nuevo", "tipo": "carrusel", "titulo": "Cinco errores"}
APPROVED_PIECE = {"id": "e2222222222", "estado": "aprobado", "tipo": "historias", "titulo": "Mi semana"}


class WaitForStatusTest(unittest.TestCase):
    def test_a_piece_to_redo_is_left_to_the_queue(self):
        answers = {"/api/videos": [], "/api/studio/pieces": {"piezas": [REDO_PIECE, APPROVED_PIECE]}}
        printed = io.StringIO()
        # Reloop is the edge: only its answers are given
        with mock.patch.object(reloop, "ensure_running"), \
                mock.patch.object(reloop, "request", side_effect=lambda _method, path: answers[path]), \
                contextlib.redirect_stdout(printed):
            reloop.wait_for_status({"redo", "approved"}, from_now=False, interval=0)
        self.assertEqual(json.loads(printed.getvalue())["piece"], APPROVED_PIECE["id"],
                         "ERROR: el chat que escucha también rehace la pieza. POR QUÉ: «Hacer de nuevo» ya la mandó a la cola y saldrían dos "
                         "versiones. CÓMO: revisá los estados del Estudio en wait_for_status (tools/reloop.py).")


if __name__ == "__main__":
    unittest.main()
