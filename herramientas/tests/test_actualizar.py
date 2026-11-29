"""Tests for actualizar.is_kit_work_folder: the work folder is recognized by its AGENTS.md (CLAUDE.md only imports it).

Run with the kit's Python: python -m unittest discover -s herramientas/tests
"""
import os
import shutil
import sys
import tempfile
import unittest

TOOLS_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, TOOLS_DIR)

import actualizar  # noqa: E402


class WorkFolderTests(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.mkdtemp(prefix="ekia-work-folder-")
        self.addCleanup(shutil.rmtree, self.folder, ignore_errors=True)

    def write(self, name, text):
        with open(os.path.join(self.folder, name), "w", encoding="utf-8") as handle:
            handle.write(text)

    def test_a_work_folder_whose_rules_live_in_agents_md_is_recognized(self):
        self.write("AGENTS.md", "# Editar con IA: instrucciones para Claude\n")
        self.write("CLAUDE.md", "@AGENTS.md\n")
        self.assertTrue(actualizar.is_kit_work_folder(self.folder))

    def test_another_folder_is_not_mistaken_for_the_work_folder(self):
        self.write("AGENTS.md", "# Otro proyecto\n")
        self.assertFalse(actualizar.is_kit_work_folder(self.folder))

    def test_a_folder_without_rules_is_not_the_work_folder(self):
        self.assertFalse(actualizar.is_kit_work_folder(self.folder))


if __name__ == "__main__":
    unittest.main()
