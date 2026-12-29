"""Measure what the editor sees, using real local review records and a catalog boundary."""
import io
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from console_ui import Console  # noqa: E402
from diagnostics import diagnostic  # noqa: E402
from editorial.reel_context import context_path, publication_context, save_context  # noqa: E402
from preproduction import intent_summary, recording_hooks  # noqa: E402
import reel_learnings  # noqa: E402

OPENING_ISSUE = (
    "El informe atribuyó un gancho sin respaldo.",
    "Se aprende de alternativas que no salieron.",
    "Revisá la asociación y el inicio de la transcripción en tools/reel_learnings.py.",
)
COMPARISON_ISSUE = (
    "La comparación mezcló grupos o interpretó números ausentes.",
    "Induce a repetir la apertura equivocada.",
    "Revisá los grupos, la cantidad de piezas y la métrica de tools/reel_learnings.py.",
)
ENDPOINT = "http://localhost:7100"
SCRIPT = {"id": "20261222-100000", "titulo": "La multa", "intencion": "vender", "forma": "caso", "pedido": {"tipo": "mensaje"},
          "ganchos": [{"dice": "Te llegó una <em>multa</em>."}], "variantes": [{"dice": "¿Ya la pagaste?"}]}
TRANSCRIPT = "Te llegó una multa. Mirá la fecha."


def video(vid, views=None, **fields):
    result = {"result": {"revision": 1, "savedAt": f"2026-12-{int(vid):02d}T10:00:00.000Z", "values": {"views": views, "saves": 3}}}
    return {"key": f"video:{vid}", "kind": "video", "title": f"Reel {vid}", "parents": [],
            "stage": "published", "publication": {"published": True}, **(result if views is not None else {}), **fields}


def script_asset(script_id, *vids):
    return {"key": f"script:{script_id}", "kind": "script", "title": "Guion", "parents": [], "takes": [f"video:{vid}" for vid in vids]}


def report_for(assets, scripts=(), unavailable=(), text=TRANSCRIPT, workspace="", profile=None):
    by_id = {script["id"]: script for script in scripts}

    def read(path):
        if path.startswith("/api/meta/"):
            return {"tx": {"status": "done", "text": text}}
        return by_id[path.rsplit("/", 1)[1]]
    return reel_learnings.build_report({"assets": assets, "unavailable": unavailable}, read, workspace, ENDPOINT, profile)


def printed(*args, **kwargs):
    output = io.StringIO()
    reel_learnings.print_report(report_for(*args, **kwargs), Console(output))
    return output.getvalue()


def reviewed_group(folder, *, profile="estudio", scope="focused", subniche="Descargos de fotomultas", start=1):
    """Independent scripts whose reach and qualified response rates favor different openings."""
    assets, scripts = [], []
    for index, views in enumerate((100, 200, 300, 400, 900)):
        vid = str(start + index)
        script_id = f"20261222-{start + index:06}"
        script = dict(SCRIPT, id=script_id)
        scripts.append(script)
        measured = video(vid, views)
        measured["result"]["values"].update(inquiries=(4, 8, 3, 4, 9)[index], reach=views,
                                              origins={"inquiries": {"kind": "code", "reference": "MULTA",
                                                                     "count": (4, 8, 3, 4, 9)[index]}},
                                              **{"from": "2026-12-01", "to": "2026-12-08"})
        assets.extend([measured, script_asset(script_id, vid)])
        review = dict(scope=scope, topic="Comprobantes", need="Comparar dos horas", subniche=subniche,
                      openings=[dict(emotion="inquietud", pattern={"motive": "riesgo" if index < 2 else "accion"}),
                                dict(emotion="duda", pattern={"motive": "contraste"})])
        record = publication_context(script, recording_hooks(script), review, intent_summary(script))
        path = context_path(folder, ENDPOINT, "script", script_id)
        save_context(path, {"profile": profile, "publication": record})
    return assets, scripts


class ReelLearningsTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name).resolve()

    def test_only_the_matching_opening_of_the_published_edit_is_shown(self):
        assets = [video("1", 130), video("2", 500, publication={"published": False}), script_asset(SCRIPT["id"], "1")]
        text = printed(assets, [SCRIPT], text="YA la pagaste. Mirá la fecha.")
        self.assertIn("G2: ¿Ya la pagaste?", text, msg=diagnostic(*OPENING_ISSUE))
        self.assertNotIn("G1:", text, msg=diagnostic(*OPENING_ISSUE))
        self.assertNotIn("Reel 2", text, msg=diagnostic(*OPENING_ISSUE))

    def test_missing_partial_later_and_multiple_openings_are_inconclusive(self):
        assets = [video("1", 0), script_asset(SCRIPT["id"], "1")]
        for words in ("", "Te llegó una", "Te llegó una multada", "Después te llegó una multa.",
                      "Te llegó una multa. ¿Ya la pagaste?"):
            with self.subTest(words=words):
                text = printed(assets, [SCRIPT], text=words)
                self.assertIn("Gancho sin confirmar", text, msg=diagnostic(*OPENING_ISSUE))
                self.assertNotIn("G1:", text, msg=diagnostic(*OPENING_ISSUE))
                self.assertIn("Reproducciones: 0", text, msg=diagnostic(*OPENING_ISSUE))

    def test_a_shared_recording_or_code_cannot_select_the_first_account(self):
        other = dict(SCRIPT, id="20261222-110000")
        for source in ("1", "2"):
            assets = [video("1", 100, code="MISMO"), video("2", code="MISMO"),
                      script_asset(SCRIPT["id"], source), script_asset(other["id"], source)]
            text = printed(assets, [SCRIPT, other])
            self.assertNotIn("G1:", text, msg=diagnostic(*OPENING_ISSUE))
            self.assertNotIn("Guion 2026", text, msg=diagnostic(*OPENING_ISSUE))

    def test_without_measurements_it_says_so_and_ranks_nothing(self):
        text = printed([video("1"), script_asset(SCRIPT["id"], "1")], [SCRIPT])
        self.assertIn("Todavía no hay reels con resultados cargados", text, msg=diagnostic(*COMPARISON_ISSUE))
        self.assertNotIn("Reel 1", text, msg=diagnostic(*COMPARISON_ISSUE))

    def test_a_measured_reel_shows_its_confirmed_hook_and_distance_from_the_group_median(self):
        assets, scripts = reviewed_group(self.folder)
        text = printed([*assets, video("6", 100000)], scripts, workspace=self.folder)
        for expected in ("Mediana del grupo · 300 reproducciones", "3 × la mediana", "0,3 × la mediana",
                         "Vender · Caso real · Que escriba por privado", "G1: Te llegó una multa.",
                         "Reproducciones: 900", "Guardados: 3", "Sin guion vinculado"):
            self.assertIn(expected, text, msg=diagnostic(*COMPARISON_ISSUE))
        self.assertNotIn("G2:", text, msg=diagnostic(*OPENING_ISSUE))

    def test_with_fewer_than_five_it_warns_and_keeps_the_order_of_the_measurements(self):
        text = printed([video("1", 900), video("2", 100)])
        self.assertIn("Sin comparación", text, msg=diagnostic(*COMPARISON_ISSUE))
        self.assertNotIn("× la mediana", text, msg=diagnostic(*COMPARISON_ISSUE))
        self.assertLess(text.index("Reel 2"), text.index("Reel 1"), msg=diagnostic(*COMPARISON_ISSUE))

    def test_the_script_is_found_through_another_version_of_the_same_reel(self):
        text = printed([video("1", 100, code="MULTA"), video("2", code="MULTA"), script_asset(SCRIPT["id"], "2")], [SCRIPT])
        self.assertIn("G1: Te llegó una multa.", text, msg=diagnostic(*OPENING_ISSUE))

    def test_a_reel_without_views_is_listed_apart_from_the_median(self):
        assets, scripts = reviewed_group(self.folder)
        without_views = video("9", 1)
        without_views["result"]["values"] = {"saves": 7}
        assets[1]["takes"].append("video:9")
        text = printed([*assets, without_views], scripts, workspace=self.folder)
        self.assertIn("Mediana del grupo · 300 reproducciones", text, msg=diagnostic(*COMPARISON_ISSUE))
        self.assertIn("sin reproducciones cargadas", text[text.index("Reel 9"):], msg=diagnostic(*COMPARISON_ISSUE))

    def test_an_incomplete_catalog_disables_comparisons(self):
        assets, scripts = reviewed_group(self.folder)
        text = printed(assets, scripts, unavailable=["video"], workspace=self.folder)
        self.assertIn("no pudo leer todo", text, msg=diagnostic(*COMPARISON_ISSUE))
        self.assertNotIn("× la mediana", text, msg=diagnostic(*COMPARISON_ISSUE))

    def test_repeated_patterns_suggest_one_test_for_each_goal_and_only_its_own_brand(self):
        assets, scripts = reviewed_group(self.folder)
        broad, second = reviewed_group(self.folder, scope="reach", subniche=None, start=6)
        third, other = reviewed_group(self.folder, profile="otro", start=11)
        report = report_for(assets + broad + third, scripts + second + other, workspace=self.folder, profile="estudio")
        self.assertEqual(len(report["groups"]), 2, msg=diagnostic(*COMPARISON_ISSUE))
        results = {group["scope"]: group.get("hypothesis") for group in report["groups"]}
        for scope, metric, pattern, sample, typical in (
            ("reach", "reach", "accion", 3, 400), ("focused", "inquiriesPerThousand", "riesgo", 2, 40)):
            with self.subTest(scope=scope):
                expected = dict(metric=metric, motive=pattern, sample=sample, total=5, median=typical)
                self.assertTrue(results[scope], msg=diagnostic(*COMPARISON_ISSUE))
                for key, value in expected.items():
                    self.assertEqual(results[scope][key], value, msg=diagnostic(*COMPARISON_ISSUE))
        text = printed(assets, scripts, workspace=self.folder, profile="estudio")
        self.assertIn("Hipótesis", text, msg=diagnostic(*COMPARISON_ISSUE))
        self.assertIn("consultas con origen comprobable cada 1.000 reproducciones", text, msg=diagnostic(*COMPARISON_ISSUE))

    def test_an_inquiry_counts_for_a_video_only_with_its_origin(self):
        origin = {"inquiries": {"kind": "code", "reference": "MULTA", "count": 2}}
        for extra, note in (({}, "Consultas: 5 (sin atribución)"), ({"origins": origin}, "Consultas: 5 (2 con origen comprobable)"),
                            ({"inquiries": 0}, "Consultas: 0 ·")):
            with self.subTest(note=note):
                measured = video("1", 120)
                measured["result"]["values"].update({"inquiries": 5, "conversion": 1, **extra})
                self.assertIn(note, printed([measured]), msg=diagnostic(*COMPARISON_ISSUE))

    def test_missing_incomparable_or_repeated_results_do_not_trigger_advice(self):
        for field, value in (("views", 0), ("inquiries", None), ("origins", None), ("campaign", "Especial"),
                             ("platform", "tiktok"), ("account", "otra"), ("distribution", "paid"),
                             ("audience", "Otra"), ("to", "2026-12-02")):
            with self.subTest(field=field):
                assets, scripts = reviewed_group(self.folder)
                values = assets[0]["result"]["values"]
                if value is None:
                    del values[field]
                else:
                    values[field] = value
                groups = report_for(assets, scripts, workspace=self.folder)["groups"]
                self.assertTrue(all(not group.get("hypothesis") for group in groups), msg=diagnostic(*COMPARISON_ISSUE))
        assets, scripts = reviewed_group(self.folder)
        assets[1]["takes"].extend(assets[3]["takes"])
        del assets[3]
        group, = report_for(assets, scripts, workspace=self.folder)["groups"]
        self.assertFalse(group.get("hypothesis"), msg=diagnostic(*COMPARISON_ISSUE))

    def test_changing_the_script_in_the_browser_invalidates_its_private_labels(self):
        assets, scripts = reviewed_group(self.folder)
        scripts[0]["partes"] = [{"texto": "Una idea nueva"}]
        groups = report_for(assets, scripts, workspace=self.folder, profile="estudio")["groups"]
        self.assertEqual({group["scope"]: len(group["reels"]) for group in groups}, {None: 1, "focused": 4},
                         msg=diagnostic(*OPENING_ISSUE))
        self.assertTrue(all(group["medianViews"] is None for group in groups), msg=diagnostic(*COMPARISON_ISSUE))
        edited = next(group["reels"][0] for group in groups if not group["scope"])
        self.assertNotIn("motive", edited["opening"], msg=diagnostic(*OPENING_ISSUE))
        self.assertIsNone(edited["topic"], msg=diagnostic(*OPENING_ISSUE))

    def test_an_updated_caption_does_not_change_the_released_opening(self):
        assets, scripts = reviewed_group(self.folder)
        scripts[0].update(descripcion="¿Ya viste la fecha? 📅 #descargos", recursos={"archivos": []})
        group, = report_for(assets, scripts, workspace=self.folder, profile="estudio")["groups"]
        self.assertEqual((len(group["reels"]), group["scope"], group["medianViews"]), (5, "focused", 300),
                         msg=diagnostic(*COMPARISON_ISSUE))

    def test_a_known_profile_stays_visible_without_claiming_a_review_for_unverified_or_silent_scripts(self):
        for form in ("texto_corto", "caso"):
            with self.subTest(form=form):
                assets, scripts = reviewed_group(self.folder)
                for script in scripts:
                    script["forma"] = form
                    path = context_path(self.folder, ENDPOINT, "script", script["id"])
                    save_context(path, {"profile": "estudio", "publication": {}})
                group, = report_for(assets, scripts, workspace=self.folder, profile="estudio")["groups"]
                self.assertEqual(len(group["reels"]), 5, msg=diagnostic(*COMPARISON_ISSUE))
                self.assertIsNone(group["medianViews"], msg=diagnostic(*COMPARISON_ISSUE))
                self.assertIsNone(group["scope"], msg=diagnostic(*OPENING_ISSUE))
                self.assertTrue(all(not (row["opening"] or {}).get("emotion") for row in group["reels"]),
                         msg=diagnostic(*OPENING_ISSUE))

    def test_a_reused_identifier_cannot_inherit_the_previous_brand(self):
        assets, scripts = reviewed_group(self.folder)
        scripts[0]["creado"] = 42
        group, = report_for(assets, scripts, workspace=self.folder, profile="estudio")["groups"]
        self.assertEqual({row["id"] for row in group["reels"]}, {"2", "3", "4", "5"}, msg=diagnostic(*OPENING_ISSUE))

    def test_distinct_specialties_and_audience_labels_stay_separate(self):
        assets, scripts = reviewed_group(self.folder)
        other_assets, other_scripts = reviewed_group(self.folder, subniche="Divorcios", start=6)
        report = report_for(assets + other_assets, scripts + other_scripts, workspace=self.folder)
        self.assertEqual({group["subniche"] for group in report["groups"]},
                         {"Descargos de fotomultas", "Divorcios"}, msg=diagnostic(*COMPARISON_ISSUE))

    def test_a_shared_code_alone_cannot_associate_a_different_account_with_a_review(self):
        assets, scripts = reviewed_group(self.folder)
        assets[0]["code"] = "compartido"
        assets.append(video("9", 780, code="compartido", title="Otro público"))
        text = printed(assets, scripts, workspace=self.folder, profile="estudio", text="Contenido de otra marca.")
        self.assertNotIn("Otro público", text, msg=diagnostic(*OPENING_ISSUE))

    def test_a_purely_visual_reel_does_not_credit_words_from_a_background_voice(self):
        script = dict(SCRIPT, forma="texto_corto")
        text = printed([video("1", 100), script_asset(script["id"], "1")], [script])
        self.assertIn("Gancho sin confirmar", text, msg=diagnostic(*OPENING_ISSUE))
        self.assertNotIn("G1:", text, msg=diagnostic(*OPENING_ISSUE))


if __name__ == "__main__":
    unittest.main()
