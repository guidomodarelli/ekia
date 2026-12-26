"""What the published reels teach (`preproduction.py learnings`): their intention, format, hook, request and numbers, and how
many times each one beat the median of the account. Without measurements it says so, with few it warns that comparing means
nothing yet, and it never makes an order up."""
import contextlib
import io
import os
import sys
import unittest
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import reel_learnings  # noqa: E402


def video(vid, views=None, **fields):
    result = {"result": {"revision": 1, "savedAt": f"2026-12-{int(vid):02d}T10:00:00.000Z", "values": {"views": views, "saves": 3}}}
    return {"key": f"video:{vid}", "kind": "video", "title": f"Reel {vid}", "parents": [], **(result if views is not None else {}), **fields}


def script_asset(script_id, *vids):
    return {"key": f"script:{script_id}", "kind": "script", "title": "Guion", "parents": [], "takes": [f"video:{vid}" for vid in vids]}


SCRIPT = {"id": "20261222-100000", "titulo": "La multa", "intencion": "vender", "forma": "caso", "pedido": {"tipo": "mensaje"},
          "ganchos": [{"dice": "Te llegó una <em>multa</em>."}], "elegido": 0, "variantes": [{"dice": "¿Ya la pagaste?"}]}


def printed(assets, scripts=(), unavailable=()):
    by_id = {script["id"]: script for script in scripts}

    def request(method, path):
        if path == "/api/production/catalog":
            return {"assets": assets, "unavailable": list(unavailable)}
        return by_id[path.rsplit("/", 1)[1]]
    output = io.StringIO()
    with mock.patch.object(reel_learnings.reloop, "ensure_running"), \
            mock.patch.object(reel_learnings.reloop, "request", side_effect=request), contextlib.redirect_stdout(output):
        reel_learnings.show_learnings()
    return output.getvalue()


class ReelLearningsTests(unittest.TestCase):
    def test_without_measurements_it_says_so_and_ranks_nothing(self):
        text = printed([video("1"), script_asset(SCRIPT["id"], "1")], [SCRIPT])
        self.assertIn("Todavía no hay reels con resultados cargados", text)
        self.assertNotIn("Reel 1", text)

    def test_a_measured_reel_tells_how_it_was_made_and_how_far_from_the_median_it_got(self):
        assets = [video("1", 100), video("2", 200), video("3", 300), video("4", 400), video("5", 900), script_asset(SCRIPT["id"], "5")]
        text = printed(assets, [SCRIPT])
        self.assertIn("Mediana de la cuenta: 300 reproducciones (5 reels medidos)", text)
        self.assertLess(text.index("Reel 5"), text.index("Reel 4"))
        block = text[text.index("Reel 5"):text.index("Reel 4")]
        for expected in ("3 veces la mediana", "Vender · Caso real · Que escriba por privado", "G1: Te llegó una multa.",
                         "G2: ¿Ya la pagaste?", "Reproducciones: 900", "Guardados: 3"):
            self.assertIn(expected, block)
        self.assertIn("0,3 veces la mediana", text[text.index("Reel 1"):])
        self.assertIn("sin guion vinculado", text[text.index("Reel 4"):text.index("Reel 3")])

    def test_with_fewer_than_five_it_warns_and_keeps_the_order_of_the_measurements(self):
        text = printed([video("1", 900), video("2", 100)])
        self.assertIn("Con 2 reels medidos la comparación todavía no dice nada", text)
        self.assertNotIn("veces la mediana", text)
        self.assertLess(text.index("Reel 2"), text.index("Reel 1"))

    def test_the_script_is_found_through_another_version_of_the_same_reel(self):
        text = printed([video("1", 100, code="MULTA"), video("2", code="MULTA"), script_asset(SCRIPT["id"], "2")], [SCRIPT])
        self.assertIn("G1: Te llegó una multa.", text)

    def test_a_reel_without_views_is_listed_apart_from_the_median(self):
        without_views = video("9", 1)
        without_views["result"]["values"] = {"saves": 7}
        text = printed([*(video(str(n), 100) for n in range(1, 6)), without_views])
        self.assertIn("(5 reels medidos)", text)
        self.assertIn("sin reproducciones cargadas", text[text.index("Reel 9"):])

    def test_an_incomplete_catalog_is_said_not_hidden(self):
        text = printed([video("1", 100)], unavailable=["video"])
        self.assertIn("no pudo leer todo", text)


if __name__ == "__main__":
    unittest.main()
