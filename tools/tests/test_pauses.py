"""The pauses of a reel for Reloop (tools/pauses.py): what `reloop.py upload --pauses` sends, where each pause falls in
the reel, and the marks file it writes back (`<raw>.pause_marks.json`, schema `slate.pause_marks/1`, the same one
slate's cut.py reads). No Reloop here: the round trip with a real Reloop is in test_reloop_integration.py.

Run with the kit's Python, from tools/: ../python/Scripts/python.exe -m pytest tests/test_pauses.py
"""
import json
import os
import shutil
import sys
import tempfile
import unittest

TOOLS_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, TOOLS_DIR)

import pauses  # noqa: E402


def pause(pause_id, start, end, result=0.13, **extra):
    return {"id": pause_id, "segment": 1, "before": {"index": 6, "word": "que"}, "after": {"index": 7, "word": "escriba"},
            "start": start, "end": end, "duration": round(end - start, 3), "kind": "unintentional",
            "reasons": ["la voz sigue en el mismo tono"], "signals": {}, "confidence": "high", "confidence_reasons": [],
            "decided_by": "classifier", "result_duration": result, "shortened": True, "mark": None, **extra}


def write_json(path, document):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as handle:
        json.dump(document, handle, ensure_ascii=False)


class ProjectFolder(unittest.TestCase):
    """A folder like the work folder: «2 Raw/skill/IMG_5064.MOV» and «3 Edited/skill» with the cut, its pauses and
    a reel with its cuts list."""

    def setUp(self):
        self.root = tempfile.mkdtemp(prefix="pauses-test-")
        self.addCleanup(shutil.rmtree, self.root, ignore_errors=True)
        self.raw = os.path.join(self.root, "2 Raw", "skill", "IMG_5064.MOV")
        os.makedirs(os.path.dirname(self.raw))
        open(self.raw, "wb").close()
        self.project = os.path.join(self.root, "3 Edited", "skill")
        os.makedirs(self.project)
        self.reel = os.path.join(self.project, "reel_v1.mp4")
        open(self.reel, "wb").close()
        self.pauses_file = os.path.join(self.project, "IMG_5064_cut.pauses.json")
        write_json(self.pauses_file, {"schema": "slate.cut_pauses/1", "source": "../../2 Raw/skill/IMG_5064.MOV",
                                      "transcript": "IMG_5064.words.json", "motion_source": "../../2 Raw/skill/IMG_5064.MOV",
                                      "pauses": [pause("p8e9e40e389", 4.17, 4.5), pause("p1454050aa1", 9.0, 10.2, 1.2),
                                                 pause("p0000000001", 30.0, 30.5)]})
        self.marks_file = os.path.join(self.project, "IMG_5064.pause_marks.json")

    def cuts(self, document):
        write_json(os.path.join(self.project, "reel_v1.cuts.json"), document)


class BuildUploadTests(ProjectFolder):
    def test_ignores_a_project_file_with_an_unrelated_name(self):
        with open(os.path.join(self.project, "proyecto.txt"), "w", encoding="utf-8") as handle:
            handle.write("para: anterior")
        self.assertIsNone(pauses.person_of(self.project))

    def test_requires_the_current_cuts_manifest(self):
        write_json(os.path.join(self.project, "reel_v1.cortes.json"), {"fuente": self.raw, "segmentos": [[0, 1]]})
        pieces, reason = pauses.reel_pieces(self.reel)
        self.assertEqual(pieces, [])
        self.assertIn("reel_v1.cuts.json", reason)

    def test_each_pause_gets_its_moment_in_the_reel_from_the_cuts_list(self):
        self.cuts({"fuente": "../../2 Raw/skill/IMG_5064.MOV", "transcripcion_fuente": "IMG_5064.words.json",
                   "segmentos": [[1.0, 4.3], [4.4, 12.0]]})
        upload = pauses.build_upload(self.reel, [self.project])
        source = upload["sources"][0]
        self.assertEqual(source["raw"], "IMG_5064.MOV")
        self.assertEqual(os.path.normcase(source["marksFile"]), os.path.normcase(self.marks_file))
        self.assertEqual(source["marksSource"], "../../2 Raw/skill/IMG_5064.MOV")
        by_id = {item["id"]: item for item in source["pauses"]}
        self.assertAlmostEqual(by_id["p8e9e40e389"]["reelAt"], 3.17)          # 4.17 - 1.0
        self.assertAlmostEqual(by_id["p1454050aa1"]["reelAt"], 3.3 + 4.6)     # first segment 3.3 s, then 9.0 - 4.4
        self.assertIsNone(by_id["p0000000001"]["reelAt"])
        self.assertIn("no quedó en este reel", by_id["p0000000001"]["reelNote"])

    def test_a_reel_joined_from_pieces_places_each_pause_after_the_pieces_before(self):
        self.cuts({"piezas": [{"fuente": "../../2 Raw/skill/OTRO.MOV", "segmentos": [[0, 2]], "duracion": 2.5},
                              {"fuente": "../../2 Raw/skill/IMG_5064.MOV", "segmentos": [[4.0, 5.0], [9.0, 11.0]],
                               "duracion": 3.0}]})
        source = pauses.build_upload(self.reel, [self.pauses_file])["sources"][0]
        by_id = {item["id"]: item for item in source["pauses"]}
        self.assertAlmostEqual(by_id["p8e9e40e389"]["reelAt"], 2.5 + 0.17)
        self.assertAlmostEqual(by_id["p1454050aa1"]["reelAt"], 2.5 + 1.0)

    def test_without_a_cuts_list_the_pauses_go_without_a_moment_and_say_why(self):
        source = pauses.build_upload(self.reel, [self.project])["sources"][0]
        self.assertTrue(all(item["reelAt"] is None for item in source["pauses"]))
        self.assertIn(".cuts.json", source["pauses"][0]["reelNote"])

    def test_the_person_comes_from_the_project_and_the_marks_of_the_file_come_along(self):
        with open(os.path.join(self.project, "project.txt"), "w", encoding="utf-8") as handle:
            handle.write("para: guido\nestilo: kinetic\n")
        mark = {"id": "p8e9e40e389", "decision": "keep", "author": "claude", "at": "2026-12-03T10:00:00-03:00",
                "needs_review": True, "note": "¿piensa?"}
        write_json(self.marks_file, {"schema": "slate.pause_marks/1", "source": "x", "marks": [mark]})
        upload = pauses.build_upload(self.reel, [self.project])
        self.assertEqual(upload["person"], "guido")
        self.assertEqual(upload["sources"][0]["marks"], [mark])

    def test_a_folder_takes_only_the_pauses_of_the_raw_files_in_the_reel(self):
        write_json(os.path.join(self.project, "OTRO_cut.pauses.json"),
                   {"schema": "slate.cut_pauses/1", "source": "../../2 Raw/skill/OTRO.MOV", "pauses": [pause("pz", 1, 2)]})
        self.cuts({"fuente": "../../2 Raw/skill/IMG_5064.MOV", "segmentos": [[0, 40]]})
        upload = pauses.build_upload(self.reel, [self.project])
        self.assertEqual([source["raw"] for source in upload["sources"]], ["IMG_5064.MOV"])

    def test_a_project_with_a_cuts_folder_finds_its_pauses_and_its_person(self):
        """One folder per version (15/12/2026): the cut, its pauses and the marks live in <project>/cuts."""
        cuts_folder = os.path.join(self.project, "cuts")
        os.makedirs(cuts_folder)
        os.replace(self.pauses_file, os.path.join(cuts_folder, "IMG_5064_cut.pauses.json"))
        with open(os.path.join(self.project, "project.txt"), "w", encoding="utf-8") as handle:
            handle.write("para: guido\n")
        write_json(os.path.join(cuts_folder, "IMG_5064_cut.pauses.json"),
                   {"schema": "slate.cut_pauses/1", "source": "../../../2 Raw/skill/IMG_5064.MOV",
                    "pauses": [pause("p8e9e40e389", 4.17, 4.5)]})
        self.cuts({"fuente": "../../2 Raw/skill/IMG_5064.MOV", "segmentos": [[0, 40]]})
        upload = pauses.build_upload(self.reel, [self.project])
        self.assertEqual(upload["person"], "guido")
        self.assertEqual([source["raw"] for source in upload["sources"]], ["IMG_5064.MOV"])
        self.assertEqual(os.path.dirname(upload["sources"][0]["marksFile"]), cuts_folder)

    def test_it_fails_saying_what_to_do_when_there_are_no_pauses_or_they_are_broken(self):
        empty = tempfile.mkdtemp(prefix="pauses-empty-")
        self.addCleanup(shutil.rmtree, empty, ignore_errors=True)
        with self.assertRaisesRegex(pauses.PausesError, "cut.py"):
            pauses.build_upload(self.reel, [empty])
        write_json(self.pauses_file, {"schema": "otra/1", "pauses": []})
        with self.assertRaisesRegex(pauses.PausesError, "slate.cut_pauses/1"):
            pauses.build_upload(self.reel, [self.pauses_file])


class MarksFileTests(ProjectFolder):
    def test_marks_are_written_in_slates_shape_and_read_back(self):
        marks = [{"id": "p8e9e40e389", "decision": "shorten", "author": "guido", "at": "2026-12-03T13:00:00.000Z",
                  "needs_review": False}]
        pauses.write_marks(self.marks_file, "../../2 Raw/skill/IMG_5064.MOV", marks)
        with open(self.marks_file, encoding="utf-8") as handle:
            document = json.load(handle)
        self.assertEqual(document, {"schema": "slate.pause_marks/1", "source": "../../2 Raw/skill/IMG_5064.MOV",
                                    "marks": marks})
        self.assertEqual(pauses.read_marks(self.marks_file), marks)
        self.assertEqual(pauses.read_marks(os.path.join(self.project, "no-existe.pause_marks.json")), [])

    def test_a_broken_marks_file_fails_with_its_name(self):
        write_json(self.marks_file, {"schema": "slate.pause_marks/1", "marks": [{"id": "p1", "decision": "borrar"}]})
        with self.assertRaisesRegex(pauses.PausesError, "IMG_5064.pause_marks.json"):
            pauses.read_marks(self.marks_file)


class ReviewStateTests(unittest.TestCase):
    def test_the_person_decides_over_claude_and_claude_over_the_measure(self):
        item = pause("p1", 1, 2)
        claude = {"id": "p1", "decision": "keep", "author": "claude", "at": "2026-12-03T10:00:00Z", "needs_review": True}
        person = {"id": "p1", "decision": "ok", "author": "guido", "at": "2026-12-03T09:00:00Z", "needs_review": False}
        self.assertEqual(pauses.review_state(item, []), {"person": None, "claude": None, "decision": None,
                                                         "decided_by": "medición", "waits_for_person": False})
        self.assertEqual(pauses.review_state(item, [claude]), {"person": None, "claude": claude, "decision": "keep",
                                                               "decided_by": "Claude", "waits_for_person": True})
        state = pauses.review_state(item, [claude, person])
        self.assertEqual((state["decision"], state["decided_by"], state["waits_for_person"]), ("ok", "la persona", False))

    def test_a_low_confidence_pause_without_marks_waits_for_the_person(self):
        self.assertTrue(pauses.review_state(pause("p1", 1, 2, confidence="low"), [])["waits_for_person"])


class ArrivedCountTests(unittest.TestCase):
    """What Claude atento counts as «marcas sincronizadas»: the new or changed marks a sync left in the file."""

    def test_counts_new_and_changed_marks_but_not_the_ones_already_there(self):
        kept = {"id": "p1", "decision": "ok", "author": "guido", "at": "2026-12-03T09:00:00Z", "needs_review": False}
        changed_before = {"id": "p2", "decision": "keep", "author": "claude", "at": "2026-12-03T09:00:00Z", "needs_review": True}
        changed_after = dict(changed_before, decision="shorten", at="2026-12-03T10:00:00Z")
        new = {"id": "p3", "decision": "keep", "author": "guido", "at": "2026-12-03T11:00:00Z", "needs_review": False}
        self.assertEqual(pauses.arrived_count([kept, changed_before], [kept, changed_after, new]), 2)
        self.assertEqual(pauses.arrived_count([kept], [dict(reversed(list(kept.items())))]), 0)
        self.assertEqual(pauses.arrived_count([], []), 0)


if __name__ == "__main__":
    unittest.main()
