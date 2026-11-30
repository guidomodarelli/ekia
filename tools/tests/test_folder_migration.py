"""Tests of tools/folder_migration.py: the one-time move of what the kit kept under the app's old name (Felia → Reloop).

Each test builds a kit in a temporary folder as git leaves it after the rename: the code already in `reloop/` and, in
`felia/`, only what git does not track (the data, the backups, the development store, the keys, node_modules, the
build output, the logs). Claude atento's state goes to temporary folders too: the real `~/.config` is never touched.
The end-to-end run (reloop.py migrate and reloop.py start on a real store) is in test_reloop_integration.py.
"""
import json
import os
import shutil
import socket
import sys
import tempfile
import time
import unittest

TOOLS_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, TOOLS_DIR)

import folder_migration  # noqa: E402


def write(path, text="x"):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="\n") as handle:
        handle.write(text)


def read(path):
    with open(path, encoding="utf-8") as handle:
        return handle.read()


def tree(folder):
    """{relative path: content} of every file under `folder` (empty if it does not exist)."""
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


class KitAfterTheRename:
    """A kit folder right after `git pull` brought the rename: tracked code in reloop/, the rest still in felia/."""

    def __init__(self, root):
        self.root = root
        self.felia = os.path.join(root, "felia")
        self.reloop = os.path.join(root, "reloop")
        write(os.path.join(self.reloop, "web", "reloop-app.html"), "<!doctype html>")
        write(os.path.join(self.reloop, "package.json"), "{}")

    def with_untracked_files(self):
        write(os.path.join(self.felia, "data", "schema.json"), '{"version": 2}')
        write(os.path.join(self.felia, "data", "v3", "r2", "videos", "blobs", "abc"), "video bytes")
        write(os.path.join(self.felia, "backups", "2026-11-29_101010", "manifest.json"), '{"objects": []}')
        write(os.path.join(self.felia, "dev-data", "v3", "r2", "videos", "blobs", "def"), "test video")
        write(os.path.join(self.felia, ".dev.vars"), "PHONE_DOOR_KEY=secreto\n")
        write(os.path.join(self.felia, "phone.json"), '{"code": "ABCD2345"}')
        write(os.path.join(self.felia, "server.log"), "log de antes\n")
        write(os.path.join(self.felia, "node_modules", "vite", "package.json"), '{"name": "vite"}')
        write(os.path.join(self.felia, "dist", "felia", "index.js"), "old server")
        write(os.path.join(self.felia, "dist", "client", "felia-app.html"), "old page")
        write(os.path.join(self.felia, ".wrangler", "tmp", "bundle.js"), "tmp")
        write(os.path.join(self.felia, "web", ".wrangler", "deploy", "config.json"), "{}")   # vite-plugin leftover in web/
        return self


class FolderMigrationTests(unittest.TestCase):
    def setUp(self):
        self.root = tempfile.mkdtemp(prefix="reloop-folder-migration-")
        self.addCleanup(shutil.rmtree, self.root, ignore_errors=True)
        self.kit = KitAfterTheRename(self.root)
        self.watcher_dir = os.path.join(self.root, "home", ".config", "reloop-atento")
        self.legacy_watcher_dir = os.path.join(self.root, "home", ".config", "felia-atento")
        self.closed_ports = (free_port(), free_port())

    def locations(self, ports=None):
        return folder_migration.Locations(self.root, watcher_dir=self.watcher_dir, legacy_watcher_dir=self.legacy_watcher_dir,
                                          ports=ports or self.closed_ports)

    def test_the_data_keys_and_logs_move_to_reloop_and_felia_goes_away(self):
        self.kit.with_untracked_files()
        before = tree(self.kit.felia)

        result = folder_migration.migrate(self.locations())

        after = tree(self.kit.reloop)
        for relative in ("data/schema.json", "data/v3/r2/videos/blobs/abc", "backups/2026-11-29_101010/manifest.json",
                         "dev-data/v3/r2/videos/blobs/def", ".dev.vars", "phone.json", "server.log", "node_modules/vite/package.json"):
            self.assertEqual(after.get(relative), before[relative],
                             f"ERROR: {relative} no llegó igual a reloop/. POR QUÉ: son los datos y las claves de la persona. "
                             "CÓMO: revisá plan_merge y migrate en tools/folder_migration.py.")
        self.assertFalse(os.path.exists(self.kit.felia), "ERROR: quedó la carpeta felia/ después de vaciarla. CÓMO: migrate "
                         "borra las carpetas viejas que quedaron vacías.")
        self.assertIn(os.path.join(self.kit.felia, "data"), [old for old, _ in result.moved])

    def test_the_build_output_is_deleted_instead_of_moved(self):
        self.kit.with_untracked_files()

        result = folder_migration.migrate(self.locations())

        self.assertFalse(os.path.exists(os.path.join(self.kit.reloop, "dist")), "ERROR: se mudó felia/dist. POR QUÉ: trae el "
                         "servidor viejo (dist/felia) y la compilación lo vuelve a armar. CÓMO: dist va en REBUILT_NAMES.")
        self.assertFalse(os.path.exists(os.path.join(self.kit.reloop, ".wrangler")))
        self.assertFalse(os.path.exists(os.path.join(self.kit.reloop, "web", ".wrangler")))
        self.assertEqual(read(os.path.join(self.kit.reloop, "web", "reloop-app.html")), "<!doctype html>")
        self.assertIn(os.path.join(self.kit.felia, "dist"), result.deleted)

    def test_node_modules_already_installed_in_reloop_wins(self):
        self.kit.with_untracked_files()
        write(os.path.join(self.kit.reloop, "node_modules", "vite", "package.json"), '{"name": "vite", "new": true}')

        folder_migration.migrate(self.locations())

        self.assertEqual(read(os.path.join(self.kit.reloop, "node_modules", "vite", "package.json")), '{"name": "vite", "new": true}')
        self.assertFalse(os.path.exists(self.kit.felia))

    def test_the_same_file_in_both_folders_stops_without_moving_anything(self):
        self.kit.with_untracked_files()
        write(os.path.join(self.kit.reloop, "data", "schema.json"), '{"version": 2, "de": "prueba"}')
        write(os.path.join(self.kit.reloop, "phone.json"), '{"code": "OTRO0000"}')
        before_felia, before_reloop = tree(self.kit.felia), tree(self.kit.reloop)

        with self.assertRaises(folder_migration.FolderMigrationError) as raised:
            folder_migration.migrate(self.locations())

        message = str(raised.exception)
        for name in ("data/schema.json", "phone.json"):
            self.assertIn(name, message, "ERROR: el aviso no dice qué está en las dos carpetas. POR QUÉ: la persona tiene que "
                          "elegir cuál conserva. CÓMO: FolderMigrationError lista cada conflicto de plan_merge.")
        self.assertIn("No moví nada", message)
        self.assertEqual((tree(self.kit.felia), tree(self.kit.reloop)), (before_felia, before_reloop),
                         "ERROR: con un conflicto se movió o borró algo. CÓMO: migrate revisa todo antes de tocar.")

    def test_a_second_run_does_nothing(self):
        self.kit.with_untracked_files()
        self.assertTrue(folder_migration.needs_migration(self.locations()))
        self.assertTrue(folder_migration.migrate(self.locations()).moved)
        after_first = tree(self.kit.reloop)

        self.assertFalse(folder_migration.needs_migration(self.locations()))
        result = folder_migration.migrate(self.locations())

        self.assertEqual((result.moved, result.deleted), ([], []))
        self.assertEqual(tree(self.kit.reloop), after_first)

    def test_a_kit_that_never_had_felia_needs_nothing(self):
        self.assertFalse(folder_migration.needs_migration(self.locations()))
        result = folder_migration.migrate(self.locations())
        self.assertEqual((result.moved, result.deleted, result.converted_sources), ([], [], 0))

    def test_schema_1_folders_move_as_they_are_for_the_data_migration(self):
        write(os.path.join(self.kit.felia, "datos", "v3", "r2", "doom-videos", "blobs", "abc"), "video")
        write(os.path.join(self.kit.felia, "respaldos", "2026-11-28_171810", "respaldo.json"), "{}")
        write(os.path.join(self.kit.felia, "celu.json"), '{"codigo": "ABCD2345"}')
        write(os.path.join(self.kit.felia, "felia.log"), "log")

        folder_migration.migrate(self.locations())

        self.assertEqual(sorted(tree(self.kit.reloop)), sorted([
            "datos/v3/r2/doom-videos/blobs/abc", "respaldos/2026-11-28_171810/respaldo.json", "celu.json", "felia.log",
            "web/reloop-app.html", "package.json"]))

    def test_it_refuses_while_the_old_server_or_phone_gate_listens_and_says_how_to_stop_them(self):
        self.kit.with_untracked_files()
        before = tree(self.kit.felia)
        with socket.socket() as old_server:
            old_server.bind(("127.0.0.1", 0))
            old_server.listen()
            port = old_server.getsockname()[1]

            with self.assertRaises(folder_migration.FolderMigrationError) as raised:
                folder_migration.migrate(self.locations(ports=(port, self.closed_ports[1])))

        message = str(raised.exception)
        self.assertIn(str(port), message)
        stop_command = f"taskkill /PID {os.getpid()} /T /F" if os.name == "nt" else f"kill {os.getpid()}"
        self.assertIn(stop_command, message, "ERROR: el aviso no da el comando exacto para apagar lo que quedó prendido. "
                      "POR QUÉ: después del cambio de nombre felia.py ya no existe y reloop.py stop no reconoce a Felia. "
                      "CÓMO: still_running arma el comando con el PID que escucha en el puerto (ff.listening_pids).")
        self.assertEqual(tree(self.kit.felia), before)

    def test_it_refuses_while_the_old_claude_atento_is_alive(self):
        self.kit.with_untracked_files()
        write(os.path.join(self.legacy_watcher_dir, "correr.pid"), "4321")   # touched just now: its heartbeat is fresh

        with self.assertRaises(folder_migration.FolderMigrationError) as raised:
            folder_migration.migrate(self.locations())

        self.assertIn("Claude atento", str(raised.exception))
        self.assertIn("4321", str(raised.exception))
        self.assertTrue(os.path.isdir(os.path.join(self.kit.felia, "data")))

    def test_claude_atento_state_moves_and_its_sources_lose_the_brand(self):
        self.kit.with_untracked_files()
        old_heartbeat = os.path.join(self.legacy_watcher_dir, "correr.pid")
        write(old_heartbeat, "4321")
        an_hour_ago = time.time() - 3600
        os.utime(old_heartbeat, (an_hour_ago, an_hour_ago))
        write(os.path.join(self.legacy_watcher_dir, "estado.json"), '{"http://127.0.0.1:8795": {"desde": 1}}')
        write(os.path.join(self.legacy_watcher_dir, "config.json"), json.dumps({"fuentes": [
            {"tipo": "kit", "felia": "http://127.0.0.1:8795", "carpeta": "C:/Editar con IA", "dirs": []},
            {"tipo": "saas", "felia": "https://online.example", "llave": "k"}]}))

        result = folder_migration.migrate(self.locations())

        with open(os.path.join(self.watcher_dir, "config.json"), encoding="utf-8") as handle:
            sources = json.load(handle)["fuentes"]
        self.assertEqual([(source.get("url"), "felia" in source) for source in sources],
                         [("http://127.0.0.1:8795", False), ("https://online.example", False)],
                         "ERROR: las fuentes de Claude atento siguen con la clave «felia». POR QUÉ: watcher.py lee «url» y, "
                         "sin eso, Claude atento queda apagado. CÓMO: revisá convert_watcher_sources en tools/folder_migration.py.")
        self.assertEqual(read(os.path.join(self.watcher_dir, "estado.json")), '{"http://127.0.0.1:8795": {"desde": 1}}')
        self.assertFalse(os.path.exists(self.legacy_watcher_dir))
        self.assertEqual(result.converted_sources, 2)

    def test_a_kit_without_felia_leaves_claude_atento_old_folder_alone(self):
        # a kit made after the rename (a test's temporary kit, a new install): the old Claude atento state is not its own
        write(os.path.join(self.legacy_watcher_dir, "config.json"), json.dumps({"fuentes": [{"tipo": "kit", "felia": "x"}]}))
        before = tree(self.legacy_watcher_dir)

        self.assertFalse(folder_migration.needs_migration(self.locations()))
        folder_migration.migrate(self.locations())

        self.assertEqual(tree(self.legacy_watcher_dir), before, "ERROR: un kit sin felia/ movió el estado de Claude atento de "
                         "afuera. POR QUÉ: los tests prenden Reloop en kits temporales y tocarían el ~/.config real. CÓMO: en "
                         "tools/folder_migration.py, todo depende de que exista la carpeta felia/ del kit.")
        self.assertFalse(os.path.exists(self.watcher_dir))

    def test_without_a_legacy_watcher_folder_it_never_looks_at_the_real_one(self):
        self.kit.with_untracked_files()
        locations = folder_migration.Locations(self.root, watcher_dir=self.watcher_dir, legacy_watcher_dir=None,
                                               ports=self.closed_ports)
        result = folder_migration.migrate(locations)
        self.assertTrue(result.moved)
        self.assertFalse(os.path.exists(self.watcher_dir))


if __name__ == "__main__":
    unittest.main()
