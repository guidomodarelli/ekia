"""Tests for ff.carpeta_del_kit: the kit has to work wherever its folder lives (it moved from ~/editar-con-ia to ~/ekia).

Run with the kit's Python: python -m unittest discover -s herramientas/tests
"""
import os
import shutil
import subprocess
import sys
import tempfile
import unittest

TOOLS_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FF_SOURCE = os.path.join(TOOLS_DIR, "ff.py")


def kit_root_seen_from(tools_dir, extra_env=None):
    """Imports ff from `tools_dir` in a fresh interpreter and returns the kit root it computed."""
    env = {key: value for key, value in os.environ.items() if key != "EKIA_HOME"}
    env.update(extra_env or {})
    result = subprocess.run([sys.executable, "-c", "import ff; print(ff.EIA); print(ff.FELIA)"], cwd=tools_dir, env=env,
                            capture_output=True, text=True, check=True)
    return result.stdout.splitlines()


class KitRootTests(unittest.TestCase):
    def setUp(self):
        self.workspace = tempfile.mkdtemp(prefix="ekia-ff-test-")
        self.addCleanup(shutil.rmtree, self.workspace, ignore_errors=True)

    def copy_tools_into(self, kit_name):
        tools_dir = os.path.join(self.workspace, kit_name, "herramientas")
        os.makedirs(tools_dir)
        shutil.copy(FF_SOURCE, tools_dir)
        return tools_dir

    def test_a_renamed_kit_finds_its_own_folder(self):
        tools_dir = self.copy_tools_into("un-nombre-nuevo")
        kit_root, felia_dir = kit_root_seen_from(tools_dir)
        self.assertEqual(os.path.normcase(kit_root), os.path.normcase(os.path.join(self.workspace, "un-nombre-nuevo")))
        self.assertEqual(os.path.normcase(felia_dir), os.path.normcase(os.path.join(kit_root, "felia")))

    def test_ekia_home_overrides_the_folder(self):
        tools_dir = self.copy_tools_into("ekia")
        elsewhere = os.path.join(self.workspace, "otra-compu")
        kit_root, _ = kit_root_seen_from(tools_dir, {"EKIA_HOME": elsewhere})
        self.assertEqual(os.path.normcase(kit_root), os.path.normcase(elsewhere))

    def test_the_kit_no_longer_points_at_the_old_folder(self):
        kit_root, _ = kit_root_seen_from(TOOLS_DIR)
        self.assertEqual(os.path.normcase(kit_root), os.path.normcase(os.path.dirname(TOOLS_DIR)))


if __name__ == "__main__":
    unittest.main()
