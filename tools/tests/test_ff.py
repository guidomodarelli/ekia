"""Tests for ff.kit_folder: the kit has to work wherever its folder lives (it moved from ~/editar-con-ia to ~/ekia).

Run with the kit's Python, from tools/: ../python/Scripts/python.exe -m pytest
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
    result = subprocess.run([sys.executable, "-c", "import ff; print(ff.KIT_DIR); print(ff.RELOOP)"], cwd=tools_dir, env=env,
                            capture_output=True, text=True, check=True)
    return result.stdout.splitlines()


class KitRootTests(unittest.TestCase):
    def setUp(self):
        self.workspace = tempfile.mkdtemp(prefix="ekia-ff-test-")
        self.addCleanup(shutil.rmtree, self.workspace, ignore_errors=True)

    def copy_tools_into(self, kit_name):
        tools_dir = os.path.join(self.workspace, kit_name, "tools")
        os.makedirs(tools_dir)
        shutil.copy(FF_SOURCE, tools_dir)
        return tools_dir

    def test_a_renamed_kit_finds_its_own_folder(self):
        tools_dir = self.copy_tools_into("un-nombre-nuevo")
        kit_root, reloop_dir = kit_root_seen_from(tools_dir)
        self.assertEqual(os.path.normcase(kit_root), os.path.normcase(os.path.join(self.workspace, "un-nombre-nuevo")))
        self.assertEqual(os.path.normcase(reloop_dir), os.path.normcase(os.path.join(kit_root, "reloop")))

    def test_ekia_home_overrides_the_folder(self):
        tools_dir = self.copy_tools_into("ekia")
        elsewhere = os.path.join(self.workspace, "otra-compu")
        kit_root, _ = kit_root_seen_from(tools_dir, {"EKIA_HOME": elsewhere})
        self.assertEqual(os.path.normcase(kit_root), os.path.normcase(elsewhere))

    @unittest.skipIf(os.name == "nt", "en Windows crear un enlace pide permisos")
    def test_a_kit_reached_through_a_link_has_a_single_name(self):
        kit_root = os.path.realpath(os.path.dirname(self.copy_tools_into("clon")))
        link = os.path.join(self.workspace, "ekia")
        os.symlink(kit_root, link)
        for extra_env in ({}, {"EKIA_HOME": link}):
            with self.subTest(extra_env):
                # like «python ~/ekia/tools/reloop.py»: sys.path gets the link's path (the working folder would give the real one)
                env = {**{key: value for key, value in os.environ.items() if key != "EKIA_HOME"}, **extra_env}
                result = subprocess.run([sys.executable, "-c", "import sys; sys.path.insert(0, sys.argv[1]); import ff; print(ff.KIT_DIR)",
                                         os.path.join(link, "tools")], cwd=self.workspace, env=env, capture_output=True, text=True, check=True)
                self.assertEqual(result.stdout.strip(), kit_root, "ERROR: el kit tiene dos nombres, el del enlace ~/ekia y el de su carpeta. POR QUÉ: "
                                 "Node corre con la ruta real, y reloop.py stop no reconoce a su propio Reloop. CÓMO: "
                                 "ff.kit_folder() devuelve siempre la ruta real.")

    def test_the_kit_no_longer_points_at_the_old_folder(self):
        kit_root, _ = kit_root_seen_from(TOOLS_DIR)
        self.assertEqual(os.path.normcase(kit_root), os.path.normcase(os.path.dirname(TOOLS_DIR)))

    def test_the_kit_folders_have_their_english_names(self):
        """tools/, fonts/ and model/ (not herramientas/, fuentes/ nor modelo/): the skills and Slate call them by path."""
        tools_dir = self.copy_tools_into("ekia")
        kit_root = os.path.dirname(tools_dir)
        env = {key: value for key, value in os.environ.items() if key != "EKIA_HOME"}
        result = subprocess.run([sys.executable, "-c", "import ff; print(ff.TOOLS_DIR); print(ff.FONTS_DIR); print(ff.MODEL_DIR)"],
                                cwd=tools_dir, env=env, capture_output=True, text=True, check=True)
        tools_seen, fonts_seen, model_seen = result.stdout.splitlines()
        self.assertEqual(os.path.normcase(tools_seen), os.path.normcase(tools_dir))
        self.assertEqual(os.path.normcase(fonts_seen), os.path.normcase(os.path.join(kit_root, "fonts")))
        self.assertEqual(os.path.normcase(os.path.dirname(model_seen)), os.path.normcase(os.path.join(kit_root, "model")))


def run_in_kit(tools_dir, code):
    """Runs `code` after `import ff` in a fresh interpreter from `tools_dir`; returns (exit code, stdout, stderr)."""
    env = {key: value for key, value in os.environ.items() if key != "EKIA_HOME"}
    result = subprocess.run([sys.executable, "-c", "import ff\n" + code], cwd=tools_dir, env=env, capture_output=True,
                            text=True, encoding="utf-8")
    return result.returncode, result.stdout.strip(), result.stderr.strip()


class KitBunTests(unittest.TestCase):
    """Reloop's packages are installed with the kit's own Bun (`bun/`), never a global one, and the errors say how."""

    def setUp(self):
        self.workspace = tempfile.mkdtemp(prefix="ekia-ff-bun-test-")
        self.addCleanup(shutil.rmtree, self.workspace, ignore_errors=True)
        self.kit_root = os.path.join(self.workspace, "ekia")
        self.tools_dir = os.path.join(self.kit_root, "tools")
        os.makedirs(self.tools_dir)
        shutil.copy(FF_SOURCE, self.tools_dir)
        self.expected_bun = (os.path.join(self.kit_root, "bun", "bun.exe") if os.name == "nt"
                             else os.path.join(self.kit_root, "bun", "bin", "bun"))

    def place_bun(self):
        os.makedirs(os.path.dirname(self.expected_bun), exist_ok=True)
        with open(self.expected_bun, "w") as handle:
            handle.write("")

    def test_bun_lives_in_the_kit_folder(self):
        _, stdout, _ = run_in_kit(self.tools_dir, "print(ff.bun_path())")
        self.assertEqual(os.path.normcase(stdout), os.path.normcase(self.expected_bun))

    def test_a_missing_bun_stops_with_where_to_get_it(self):
        exit_code, _, stderr = run_in_kit(self.tools_dir, "ff.bun()")
        self.assertNotEqual(exit_code, 0)
        self.assertIn(self.expected_bun, stderr)
        self.assertIn("https://github.com/oven-sh/bun/releases/tag/bun-v1.4.5", stderr)

    def test_an_installed_bun_is_returned(self):
        self.place_bun()
        exit_code, stdout, _ = run_in_kit(self.tools_dir, "print(ff.bun())")
        self.assertEqual(exit_code, 0)
        self.assertEqual(os.path.normcase(stdout), os.path.normcase(self.expected_bun))

    def test_a_missing_package_asks_for_bun_install_with_the_kit_bun(self):
        self.place_bun()
        node = os.path.join(self.workspace, "node.exe")
        with open(node, "w") as handle:
            handle.write("")
        code = f"print(ff.node_package_missing_reason([{node!r}, 'no-existe/vite.js'], 'Vite'))"
        _, stdout, _ = run_in_kit(self.tools_dir, code)
        self.assertIn(f"corré «{self.expected_bun} install» en {os.path.join(self.kit_root, 'reloop')}", stdout)
        self.assertNotIn("npm", stdout)

    def test_without_bun_the_hint_also_says_where_to_download_it(self):
        _, stdout, _ = run_in_kit(self.tools_dir, "print(ff.bun_install_hint())")
        self.assertIn("bajá Bun 1.4.5", stdout)
        self.assertIn(f"corré «{self.expected_bun} install»", stdout)

    def test_the_kit_node_goes_first_in_the_path_and_then_its_bun(self):
        code = "import os; print(*ff.environment()['PATH'].split(os.pathsep)[:2], os.path.dirname(ff.node()), sep='\\n')"
        _, stdout, _ = run_in_kit(self.tools_dir, code)
        node_dir, bun_dir, expected_node_dir = stdout.splitlines()
        self.assertEqual(os.path.normcase(node_dir), os.path.normcase(expected_node_dir))
        self.assertEqual(os.path.normcase(bun_dir), os.path.normcase(os.path.dirname(self.expected_bun)))


if __name__ == "__main__":
    unittest.main()
