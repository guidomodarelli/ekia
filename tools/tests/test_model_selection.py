"""Local director selection is limited by available resources and optional explicit preference."""
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from director import model_files


class ModelSelectionTests(unittest.TestCase):
    def test_cpu_and_available_memory_both_limit_auto(self):
        for memory, threads, expected in [(105, 16, "4b"), (24, 8, "4b"), (23, 8, "4b"), (64, 4, "4b"),
                                          (12, 16, "4b"), (7, 16, "2b"), (32, 2, "2b"), (None, 16, "4b")]:
            with self.subTest(memory=memory, threads=threads):
                self.assertEqual(model_files.select_model("auto", memory, threads), expected)

    def test_manual_choice_does_not_silently_change_or_exhaust_memory(self):
        self.assertEqual(model_files.select_model("4B", 100, 16), "4b")
        for preference, memory in [("9b", 5), ("auto", 2), ("unknown", 100)]:
            with self.assertRaises(ValueError):
                model_files.select_model(preference, memory, 16)

    def test_standard_edit_uses_four_even_on_a_large_computer(self):
        self.assertEqual(model_files.select_model("auto", 105, 16), "4b")
        self.assertEqual(model_files.select_model("9b", 105, 16), "9b")
