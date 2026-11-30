"""Tests of tools/cutover_to_reloop.py: the one-time live switch from Felia to Reloop on Guido's computer.

Each test builds, in a temporary folder, a copy of what the switch touches: the kit right after merging the rename
(the code in reloop/, the untracked files still in felia/), a home folder with ~/.claude (skills, settings.json,
CLAUDE.md) and ~/.config/felia-atento, the work folder with its «Abrir Felia en …» files and the installer's skills,
and the prepared folder (reloop-cutover, with its MANIFEST.json). The script runs for real as a separate process, with
ports of its own: never the real kit, home, Felia or Reloop.
"""
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import unittest

TOOLS_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SCRIPT = os.path.join(TOOLS_DIR, "cutover_to_reloop.py")


def write(path, text="x", newline="\n"):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8", newline=newline) as handle:
        handle.write(text)


def read(path):
    with open(path, encoding="utf-8", newline="") as handle:
        return handle.read()


def tree(folder):
    files = {}
    for base, _, names in os.walk(folder):
        for name in names:
            path = os.path.join(base, name)
            files[os.path.relpath(path, folder).replace(os.sep, "/")] = read(path)
    return files


def free_port():
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        return probe.getsockname()[1]


class CutoverCase:
    """Everything the switch touches, as it is on Guido's computer, inside `root`."""

    def __init__(self, root):
        self.root = root
        self.kit, self.home = os.path.join(root, "ekia"), os.path.join(root, "home")
        self.work_folder, self.prepared = os.path.join(root, "Editar con IA"), os.path.join(root, "reloop-cutover")
        self.skills = os.path.join(self.home, ".claude", "skills")
        # the kit after the merge: tracked code in reloop/, the rest in felia/
        write(os.path.join(self.kit, "reloop", "web", "reloop-app.html"), "<!doctype html>")
        write(os.path.join(self.kit, "felia", "data", "schema.json"), '{"version": 2}')
        write(os.path.join(self.kit, "felia", "phone.json"), '{"code": "ABCD2345"}')
        write(os.path.join(self.kit, "felia", "dist", "felia", "index.js"), "old server")
        write(os.path.join(self.kit, ".instalado"), f"version=2.7.4\nkit={self.work_folder}\n")
        # Claude atento of Felia, off (its heartbeat is old)
        write(os.path.join(self.home, ".config", "felia-atento", "config.json"),
              json.dumps({"fuentes": [{"tipo": "kit", "felia": "http://127.0.0.1:8795", "carpeta": self.work_folder}]}))
        # the skills in use, the settings and the work folder
        write(os.path.join(self.skills, "feedback-felia", "SKILL.md"), "---\nname: feedback-felia\n---\nSubí a Felia.\n")
        write(os.path.join(self.skills, "editar-reels", "SKILL.md"), "---\nname: editar-reels\n---\nRevisalo en Felia.\n")
        write(os.path.join(self.skills, "otra-skill", "SKILL.md"), "---\nname: otra-skill\n---\nNada que ver.\n")
        write(os.path.join(self.home, ".claude", "settings.json"), '{"env": {"NOTA": "abrí Felia"}}')
        write(os.path.join(self.home, ".claude", "CLAUDE.md"), "Reglas sin la marca.\n")
        write(os.path.join(self.work_folder, "Abrir Felia en Windows.bat"), "@echo off\r\nfelia.py open\r\n", newline="")
        write(os.path.join(self.work_folder, "QUÉ SE INSTALA.txt"), "Felia, la app de feedback\n")   # same name after the switch
        write(os.path.join(self.work_folder, "instalador", "skills", "feedback-felia", "SKILL.md"), "vieja: Felia\n")
        # what was prepared for the switch
        write(os.path.join(self.prepared, "skills", "feedback-reloop", "SKILL.md"), "---\nname: feedback-reloop\n---\nSubí a Reloop.\n")
        write(os.path.join(self.prepared, "skills", "editar-reels", "SKILL.md"), "---\nname: editar-reels\n---\nRevisalo en Reloop.\n")
        write(os.path.join(self.prepared, "instalador-skills", "feedback-reloop", "SKILL.md"), "vieja: Reloop\n")
        write(os.path.join(self.prepared, "work-folder", "Abrir Reloop en Windows.bat"), "@echo off\r\nreloop.py open\r\n", newline="")
        write(os.path.join(self.prepared, "work-folder", "QUÉ SE INSTALA.txt"), "Reloop, la app de feedback\n")
        write(os.path.join(self.prepared, "system-config", "configs", "hermes", "skills", "media", "ekia-reloop", "SKILL.md"), "propuesta")
        write(os.path.join(self.prepared, "MANIFEST.json"), json.dumps({
            "skills": ["editar-reels", "feedback-reloop"], "renamed_skills": {"feedback-felia": "feedback-reloop"},
            "instalador_skills": ["feedback-reloop"],
            "work_folder_files": {"Abrir Felia en Windows.bat": "Abrir Reloop en Windows.bat", "QUÉ SE INSTALA.txt": "QUÉ SE INSTALA.txt"},
            "system_config_proposal": ["configs/hermes/skills/media/ekia-reloop/SKILL.md"]}))
        self.server_port, self.phone_port = free_port(), free_port()

    def snapshot(self):
        return {name: tree(os.path.join(self.root, name)) for name in os.listdir(self.root)}

    def run(self, *extra, server_port=None):
        command = [sys.executable, SCRIPT, "--kit", self.kit, "--home", self.home, "--prepared", self.prepared,
                   "--work-folder", self.work_folder, "--server-port", str(server_port or self.server_port),
                   "--phone-port", str(self.phone_port), *extra]
        env = {**os.environ, "PYTHONIOENCODING": "utf-8", "NO_COLOR": "1"}
        return subprocess.run(command, capture_output=True, text=True, encoding="utf-8", errors="replace", env=env, timeout=120)


class CutoverTests(unittest.TestCase):
    def setUp(self):
        self.root = tempfile.mkdtemp(prefix="reloop-cutover-test-")
        self.addCleanup(shutil.rmtree, self.root, ignore_errors=True)
        self.case = CutoverCase(self.root)

    def test_dry_run_shows_each_step_and_touches_nothing(self):
        before = self.case.snapshot()

        result = self.case.run("--dry-run")

        output = result.stdout + result.stderr
        self.assertEqual(result.returncode, 0, output)
        self.assertEqual(self.case.snapshot(), before, "ERROR: --dry-run cambió archivos. POR QUÉ: Guido lo corre para ver "
                         "qué va a pasar antes de hacerlo. CÓMO: en tools/cutover_to_reloop.py, cada paso solo describe con dry_run.")
        for number in range(1, 6):
            self.assertIn(f"[{number}/5]", output)
        for expected in ("felia/data", "feedback-felia", "feedback-reloop", "Abrir Reloop en Windows.bat", "settings.json",
                         "python tools/reloop.py open"):
            self.assertIn(expected, output, f"ERROR: --dry-run no muestra «{expected}». CÓMO: cada paso lista lo que haría.")

    def test_the_switch_moves_the_kit_applies_the_skills_and_backs_up_what_it_replaces(self):
        result = self.case.run()

        output = result.stdout + result.stderr
        self.assertEqual(result.returncode, 0, output)
        kit = self.case.kit
        self.assertFalse(os.path.exists(os.path.join(kit, "felia")), output)
        self.assertEqual(read(os.path.join(kit, "reloop", "data", "schema.json")), '{"version": 2}')
        self.assertFalse(os.path.exists(os.path.join(kit, "reloop", "dist", "felia")), "ERROR: se mudó el servidor viejo compilado.")
        atento = os.path.join(self.case.home, ".config", "reloop-atento", "config.json")
        self.assertEqual(json.loads(read(atento))["fuentes"][0].get("url"), "http://127.0.0.1:8795")

        skills = self.case.skills
        self.assertFalse(os.path.exists(os.path.join(skills, "feedback-felia")), "ERROR: quedó la skill feedback-felia.")
        self.assertIn("name: feedback-reloop", read(os.path.join(skills, "feedback-reloop", "SKILL.md")))
        self.assertIn("Reloop", read(os.path.join(skills, "editar-reels", "SKILL.md")))
        self.assertEqual(read(os.path.join(skills, "otra-skill", "SKILL.md")), "---\nname: otra-skill\n---\nNada que ver.\n")
        installer_skills = os.path.join(self.case.work_folder, "instalador", "skills")
        self.assertEqual(sorted(os.listdir(installer_skills)), ["feedback-reloop"])

        self.assertEqual(read(os.path.join(self.case.work_folder, "Abrir Reloop en Windows.bat")), "@echo off\r\nreloop.py open\r\n")
        self.assertFalse(os.path.exists(os.path.join(self.case.work_folder, "Abrir Felia en Windows.bat")))
        self.assertEqual(read(os.path.join(self.case.home, ".claude", "settings.json")), '{"env": {"NOTA": "abrí Reloop"}}')
        self.assertEqual(read(os.path.join(self.case.home, ".claude", "CLAUDE.md")), "Reglas sin la marca.\n")

        backups = [name for name in os.listdir(os.path.join(kit, "backups")) if name.startswith("reloop-cutover-")]
        self.assertEqual(len(backups), 1, output)
        backup = tree(os.path.join(kit, "backups", backups[0]))
        self.assertEqual(backup.get("skills/feedback-felia/SKILL.md"), "---\nname: feedback-felia\n---\nSubí a Felia.\n",
                         "ERROR: la skill vieja no quedó respaldada. POR QUÉ: si algo sale mal hay que poder volver. CÓMO: "
                         "apply_skills mueve las viejas al respaldo antes de copiar las nuevas.")
        self.assertEqual(backup.get("claude/settings.json"), '{"env": {"NOTA": "abrí Felia"}}')
        self.assertIn("Abrir Felia en Windows.bat", "".join(backup))
        self.assertIn("python tools/reloop.py open", output)

    def test_a_second_run_finds_nothing_left_to_do(self):
        self.assertEqual(self.case.run().returncode, 0)
        self.assertFalse(os.path.exists(os.path.join(self.case.kit, "felia")))
        after_first = self.case.snapshot()

        result = self.case.run()

        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertEqual(len(os.listdir(os.path.join(self.case.kit, "backups"))), 1, "ERROR: la segunda corrida volvió a "
                         "reemplazar algo y armó otro respaldo. POR QUÉ: correrlo de nuevo no tiene que hacer nada que ya esté "
                         "hecho. CÓMO: cada paso de tools/cutover_to_reloop.py saltea lo que ya está al día (también un archivo "
                         "que no cambia de nombre).\n" + result.stdout + result.stderr)
        backups_before = {key: value for key, value in after_first["ekia"].items() if not key.startswith("backups/")}
        backups_after = {key: value for key, value in self.case.snapshot()["ekia"].items() if not key.startswith("backups/")}
        self.assertEqual(backups_after, backups_before)
        self.assertEqual(self.case.snapshot()["home"], after_first["home"])

    def test_with_felia_running_it_stops_says_how_to_turn_it_off_and_touches_nothing(self):
        before = self.case.snapshot()
        with socket.socket() as old_server:
            old_server.bind(("127.0.0.1", 0))
            old_server.listen()
            result = self.case.run(server_port=old_server.getsockname()[1])

        output = result.stdout + result.stderr
        self.assertEqual(result.returncode, 1, output)
        stop_command = f"taskkill /PID {os.getpid()} /T /F" if os.name == "nt" else f"kill {os.getpid()}"
        self.assertIn(stop_command, output, "ERROR: con Felia prendida no dice el comando exacto para apagarla. CÓMO: el paso 1 "
                      "usa folder_migration.still_running.")
        self.assertIn("python tools/felia.py stop", output)
        self.assertEqual(self.case.snapshot(), before)

    def test_without_the_prepared_folder_it_stops_before_touching_anything(self):
        shutil.rmtree(self.case.prepared)
        before = self.case.snapshot()

        result = self.case.run()

        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertIn("MANIFEST.json", result.stdout + result.stderr)
        self.assertEqual(self.case.snapshot(), before)


if __name__ == "__main__":
    unittest.main()
