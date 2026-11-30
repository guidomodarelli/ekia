"""Tests of tools/data_migration.py: the one-time move of Reloop's saved data to the English names (schema 2).

Each test builds a legacy kit in a temporary folder with the same layout Reloop's local store (miniflare) uses on disk:
`reloop/datos/v3/r2/miniflare-R2BucketObject/<id>.sqlite` (key → blob) and `reloop/datos/v3/r2/doom-videos/blobs/<blob>`.
The end-to-end run against a real wrangler is in test_reloop_integration.py (ReloopDataMigrationTests).
"""
import contextlib
import hashlib
import json
import os
import shutil
import sqlite3
import sys
import tempfile
import unittest

TOOLS_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, TOOLS_DIR)

import data_migration  # noqa: E402

LEGACY_BUCKET = "doom-videos"
SCHEMA = """
CREATE TABLE _mf_objects (key TEXT PRIMARY KEY, blob_id TEXT, version TEXT NOT NULL, size INTEGER NOT NULL, etag TEXT NOT NULL,
    uploaded INTEGER NOT NULL, checksums TEXT NOT NULL, http_metadata TEXT NOT NULL, custom_metadata TEXT NOT NULL);
CREATE TABLE _mf_multipart_uploads (upload_id TEXT PRIMARY KEY, key TEXT NOT NULL, http_metadata TEXT NOT NULL,
    custom_metadata TEXT NOT NULL, state TINYINT DEFAULT 0 NOT NULL);
CREATE TABLE _mf_multipart_parts (upload_id TEXT NOT NULL REFERENCES _mf_multipart_uploads(upload_id), part_number INTEGER NOT NULL,
    blob_id TEXT NOT NULL, size INTEGER NOT NULL, etag TEXT NOT NULL, checksum_md5 TEXT NOT NULL,
    object_key TEXT REFERENCES _mf_objects(key) DEFERRABLE INITIALLY DEFERRED, PRIMARY KEY (upload_id, part_number));
"""

LEGACY_VIDEO_META = {"vid": "a1b2c3d4e5", "title": "Reel 1", "status": "hacer de nuevo", "papelera": None,
                     "ajustes": {"tx": True, "com": False, "dl": True}, "reactions": {"👍": 2}, "rx": 1,
                     "comments": [{"id": "c1", "name": "Guido", "text": "más corto", "verdict": "mal", "t": 1.5},
                                  {"id": "c2", "name": "Guido", "text": "bien ahí", "verdict": "bien", "t": 3}]}
LEGACY_WATCH_STATE = {"prendido": True, "latido": 1000, "claude": "falta_autorizar", "arranca": 900, "trabajando": 0,
                      "cambios": [{"ms": 5, "tipo": "hacer_de_nuevo", "vid": "a1b2c3d4e5", "titulo": "Reel 1", "skill": "reel"},
                                  {"ms": 6, "tipo": "renderizar", "tablero": "tienda-1a2b", "n": 2, "titulo": "Variante"}],
                      "progreso": {"que": "Corrigiendo", "pasos": ["Leyendo"], "empezo": 1, "fin": 2, "ok": False,
                                   "motivo": "Se cortó", "archivo": "C:/x.mp4", "video": None, "videos": ["a1b2c3d4e5"]},
                      "videos": {"a1b2c3d4e5": {"estado": "no_pudo", "titulo": "Reel 1", "pedido": "2026-11-29T10:00:00.000Z",
                                                "tomado": "2026-11-29T10:01:00.000Z", "fin": "2026-11-29T10:02:00.000Z",
                                                "motivo": "Se cortó", "nueva": None}},
                      "rutas": {"a1b2c3d4e5": "C:/x.mp4"}, "revelar": [{"id": "r0123456789", "vid": "a1b2c3d4e5", "tam": 10,
                                                                         "titulo": "Reel 1", "ruta": "", "ms": 7, "tomado": 8}],
                      "revelados": {"r0123456789": {"ruta": "C:/x.mp4", "ms": 9}}, "rapido": 11}
SCRIPT = {"id": "20261128-120000", "titulo": "Guion", "ganchos": [{"dice": "Hola"}], "partes": [{"texto": "Chau"}]}
BOARD = {"id": "tienda-1a2b", "nombre": "Tienda", "fuentes": []}


def write_json(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as handle:
        json.dump(data, handle, ensure_ascii=False)


def read_json(path):
    with open(path, encoding="utf-8") as handle:
        return json.load(handle)


class LegacyKit:
    """A kit folder as it was before schema 2: reloop/datos with the doom-videos store, reloop/respaldos, celu.json, …"""

    def __init__(self, root):
        self.root = root
        self.reloop = os.path.join(root, "reloop")
        self.store = os.path.join(self.reloop, "datos", "v3", "r2")
        self.index = os.path.join(self.store, "miniflare-R2BucketObject", data_migration.bucket_index_name(LEGACY_BUCKET))
        os.makedirs(os.path.join(self.store, LEGACY_BUCKET, "blobs"))
        os.makedirs(os.path.dirname(self.index))
        with contextlib.closing(sqlite3.connect(self.index)) as connection, connection:
            connection.executescript(SCHEMA)
        with contextlib.closing(sqlite3.connect(os.path.join(os.path.dirname(self.index), "metadata.sqlite"))) as connection:
            connection.execute("CREATE TABLE _mf_meta (x TEXT)")

    def put(self, key, content, custom_metadata=None, content_type="application/json"):
        data = content if isinstance(content, bytes) else json.dumps(content, ensure_ascii=False).encode()
        blob = hashlib.sha256(key.encode()).hexdigest() + "0000019a00000000"
        with open(os.path.join(self.store, LEGACY_BUCKET, "blobs", blob), "wb") as handle:
            handle.write(data)
        with contextlib.closing(sqlite3.connect(self.index)) as connection, connection:
            connection.execute("INSERT INTO _mf_objects VALUES (?,?,?,?,?,?,?,?,?)",
                               (key, blob, "v1", len(data), hashlib.md5(data).hexdigest(), 1795647526230, "{}",
                                json.dumps({"contentType": content_type}), json.dumps(custom_metadata or {})))

    def with_typical_content(self):
        self.put("m/a1b2c3d4e5.json", LEGACY_VIDEO_META)
        self.put("v/a1b2c3d4e5", b"video bytes", content_type="video/mp4")
        self.put("v/f0f0f0f0f0", b"slide", {"oculto": "1"}, content_type="image/jpeg")
        self.put("f/folders.json", [{"id": "reels", "name": "Reels"}])
        self.put("i/resumen.json", {"a1b2c3d4e5": {"etag": "x", "fila": {"vid": "a1b2c3d4e5"}}})
        self.put("p/ritmo.json", {"valor": 2.7})
        self.put("p/mis-skills.json", {"estilo-kallaway": "Estilo Kallaway"})
        self.put("p/atento.json", LEGACY_WATCH_STATE)
        self.put("p/ayudante-escala.json", {"t": 1})
        self.put(f"p/g/{SCRIPT['id']}.json", SCRIPT)
        self.put("p/e/20261128-130000.json", {"id": "20261128-130000", "nombre": "Mi estilo"})
        self.put("p/x/20261127-120000.json", {"id": "20261127-120000", "borrado": 1})
        self.put(f"e/{BOARD['id']}.json", BOARD)
        self.put(f"er/{BOARD['id']}.json", {"trabajos": []})
        self.put("est/p/e0123456789.json", {"id": "e0123456789"}, {"tipo": "carrusel", "estado": "revisar"})
        self.put("est/v/e0123456789/1.json", {"version": 1})
        self.put("papelera/2026-11-20/e/viejo-1a2b.json", {"id": "viejo-1a2b"}, {"borrado": "2026-11-20T10:00:00.000Z"})
        write_json(os.path.join(self.reloop, "datos", "mis-skills.json"), {"estilo-kallaway": {"nombre": "Estilo Kallaway"}})
        write_json(os.path.join(self.reloop, "celu.json"), {"codigo": "ABCD2345", "galleta": "g" * 48, "puerta": "p" * 48, "activo": True})
        for name in ("celu.log", "celu.pid", "celu.html", "felia.log", "felia.pid"):
            with open(os.path.join(self.reloop, name), "w", encoding="utf-8") as handle:
                handle.write(name)
        with open(os.path.join(self.reloop, ".dev.vars"), "w", encoding="utf-8", newline="\n") as handle:
            handle.write('OWNER_NAME="Guido"\nCELU_PUERTA="' + "p" * 48 + '"\n')
        daily = os.path.join(self.reloop, "respaldos", "2026-11-28_171810")
        write_json(os.path.join(daily, "m", "a1b2c3d4e5.json"), LEGACY_VIDEO_META)
        write_json(os.path.join(daily, "p", "g", f"{SCRIPT['id']}.json"), SCRIPT)
        write_json(os.path.join(daily, "i", "resumen.json"), {})
        write_json(os.path.join(daily, "respaldo.json"), {
            "creado": "2026-11-28T17:18:10-03:00", "motivo": "automática", "sin_copiar": [],
            "objetos": [{"clave": "m/a1b2c3d4e5.json", "tam": 1, "etag": "e1", "tipo": "application/json"},
                        {"clave": f"p/g/{SCRIPT['id']}.json", "tam": 1, "etag": "e2", "tipo": "application/json"},
                        {"clave": "i/resumen.json", "tam": 1, "etag": "e3", "tipo": "application/json"}]})
        for folder in ("preproduccion", "estudio", "escala"):
            write_json(os.path.join(self.root, folder, "algo.json"), {"carpeta": folder})
        return self


def migrated_store(root):
    """{key: (content bytes, custom metadata)} of the migrated store, read the way Reloop's store reads it."""
    store = os.path.join(root, "reloop", "data", "v3", "r2")
    index = os.path.join(store, "miniflare-R2BucketObject", data_migration.bucket_index_name(data_migration.BUCKET))
    with contextlib.closing(sqlite3.connect(index)) as connection:
        rows = connection.execute("SELECT key, blob_id, size, etag, custom_metadata FROM _mf_objects").fetchall()
    out = {}
    for key, blob, size, etag, custom in rows:
        with open(os.path.join(store, data_migration.BUCKET, "blobs", blob), "rb") as handle:
            data = handle.read()
        assert len(data) == size and hashlib.md5(data).hexdigest() == etag, f"{key}: size or etag do not match its blob"
        out[key] = (data, json.loads(custom))
    return out


def tree(folder):
    """Every file under `folder` with its bytes, to compare a folder before and after."""
    out = {}
    for base, _, files in os.walk(folder):
        for name in files:
            path = os.path.join(base, name)
            with open(path, "rb") as handle:
                out[os.path.relpath(path, folder)] = handle.read()
    return out


class DataMigrationTests(unittest.TestCase):
    def setUp(self):
        self.root = tempfile.mkdtemp(prefix="reloop-migration-")
        self.addCleanup(shutil.rmtree, self.root, ignore_errors=True)
        self.paths = data_migration.Paths(kit_dir=self.root)

    def test_keys_move_to_the_english_names_and_caches_go_away(self):
        LegacyKit(self.root).with_typical_content()
        data_migration.migrate(self.paths)
        keys = set(migrated_store(self.root))
        self.assertEqual(keys, {
            "m/a1b2c3d4e5.json", "v/a1b2c3d4e5", "v/f0f0f0f0f0", "f/folders.json",
            "preproduction/pace.json", "settings/custom-skills.json", "watch/state.json",
            f"preproduction/scripts/{SCRIPT['id']}.json", "preproduction/styles/20261128-130000.json",
            "preproduction/trash/20261127-120000.json", f"scale/boards/{BOARD['id']}.json",
            f"scale/render-queues/{BOARD['id']}.json", "studio/pieces/e0123456789.json", "studio/versions/e0123456789/1.json",
            "trash/2026-11-20/scale/boards/viejo-1a2b.json"})

    def test_the_bucket_and_the_folders_get_their_new_names(self):
        LegacyKit(self.root).with_typical_content()
        data_migration.migrate(self.paths)
        reloop = os.path.join(self.root, "reloop")
        self.assertFalse(os.path.exists(os.path.join(reloop, "datos")))
        self.assertFalse(os.path.exists(os.path.join(reloop, "data", "v3", "r2", LEGACY_BUCKET)))
        self.assertTrue(os.path.isdir(os.path.join(reloop, "data", "v3", "r2", "videos", "blobs")))
        self.assertEqual(read_json(os.path.join(reloop, "data", "schema.json"))["version"], data_migration.SCHEMA_VERSION)
        for old, new in (("preproduccion", "preproduction"), ("estudio", "studio"), ("escala", "scale")):
            self.assertFalse(os.path.exists(os.path.join(self.root, old)), old)
            self.assertEqual(read_json(os.path.join(self.root, new, "algo.json")), {"carpeta": old})

    def test_saved_values_are_rewritten_in_english(self):
        LegacyKit(self.root).with_typical_content()
        data_migration.migrate(self.paths)
        store = migrated_store(self.root)
        meta = json.loads(store["m/a1b2c3d4e5.json"][0])
        self.assertEqual(meta["status"], "redo")
        self.assertEqual(meta["settings"], {"tx": True, "com": False, "dl": True})
        self.assertEqual([c["verdict"] for c in meta["comments"]], ["bad", "good"])
        for gone in ("papelera", "ajustes", "reactions", "rx"):
            self.assertNotIn(gone, meta)
        self.assertEqual(store["v/f0f0f0f0f0"][1], {"hidden": "1"})
        self.assertEqual(store["trash/2026-11-20/scale/boards/viejo-1a2b.json"][1], {"deletedAt": "2026-11-20T10:00:00.000Z"})
        self.assertEqual(store["v/a1b2c3d4e5"][0], b"video bytes")
        self.assertEqual(json.loads(store[f"preproduction/scripts/{SCRIPT['id']}.json"][0]), SCRIPT)
        watch = json.loads(store["watch/state.json"][0])
        self.assertEqual(watch, {
            "enabled": True, "heartbeatAt": 1000, "claude": "needs_authorization", "startingAt": 900, "workingAt": 0,
            "changes": [{"ms": 5, "kind": "redo", "vid": "a1b2c3d4e5", "title": "Reel 1", "skill": "reel"},
                        {"ms": 6, "kind": "render", "board": "tienda-1a2b", "n": 2, "title": "Variante"}],
            "progress": {"task": "Corrigiendo", "steps": ["Leyendo"], "startedAt": 1, "finishedAt": 2, "ok": False,
                         "reason": "Se cortó", "file": "C:/x.mp4", "video": None, "videos": ["a1b2c3d4e5"]},
            "videos": {"a1b2c3d4e5": {"state": "failed", "title": "Reel 1", "requestedAt": "2026-11-29T10:00:00.000Z",
                                      "takenAt": "2026-11-29T10:01:00.000Z", "finishedAt": "2026-11-29T10:02:00.000Z",
                                      "reason": "Se cortó", "newVersion": None}},
            "paths": {"a1b2c3d4e5": "C:/x.mp4"},
            "reveals": [{"id": "r0123456789", "vid": "a1b2c3d4e5", "size": 10, "title": "Reel 1", "path": "", "ms": 7, "takenAt": 8}],
            "revealed": {"r0123456789": {"path": "C:/x.mp4", "ms": 9}}, "fastPollAt": 11})

    def test_the_phone_files_and_the_door_key_get_their_new_names(self):
        LegacyKit(self.root).with_typical_content()
        data_migration.migrate(self.paths)
        reloop = os.path.join(self.root, "reloop")
        self.assertEqual(read_json(os.path.join(reloop, "phone.json")),
                         {"code": "ABCD2345", "session_token": "g" * 48, "door_key": "p" * 48, "enabled": True})
        for old, new in (("celu.log", "phone.log"), ("celu.pid", "phone.pid"), ("celu.html", "phone.html"),
                         ("felia.log", "server.log"), ("felia.pid", "server.pid"), ("celu.json", "phone.json")):
            self.assertFalse(os.path.exists(os.path.join(reloop, old)), old)
            self.assertTrue(os.path.exists(os.path.join(reloop, new)), new)
        with open(os.path.join(reloop, ".dev.vars"), encoding="utf-8") as handle:
            self.assertEqual(handle.read(), 'OWNER_NAME="Guido"\nPHONE_DOOR_KEY="' + "p" * 48 + '"\n')
        self.assertEqual(read_json(os.path.join(reloop, "data", "custom-skills.json")), {"estilo-kallaway": "Estilo Kallaway"})

    def test_the_daily_backups_move_and_speak_the_new_format(self):
        LegacyKit(self.root).with_typical_content()
        data_migration.migrate(self.paths)
        daily = os.path.join(self.root, "reloop", "backups", "2026-11-28_171810")
        self.assertFalse(os.path.exists(os.path.join(self.root, "reloop", "respaldos")))
        manifest = read_json(os.path.join(daily, "manifest.json"))
        self.assertEqual(manifest, {"created": "2026-11-28T17:18:10-03:00", "reason": "automática", "skipped": [], "objects": [
            {"key": "m/a1b2c3d4e5.json", "size": manifest["objects"][0]["size"], "etag": manifest["objects"][0]["etag"], "type": "application/json"},
            {"key": f"preproduction/scripts/{SCRIPT['id']}.json", "size": manifest["objects"][1]["size"],
             "etag": manifest["objects"][1]["etag"], "type": "application/json"}]})
        self.assertEqual(read_json(os.path.join(daily, "m", "a1b2c3d4e5.json"))["status"], "redo")
        self.assertEqual(read_json(os.path.join(daily, "preproduction", "scripts", f"{SCRIPT['id']}.json")), SCRIPT)
        self.assertEqual(sorted(tree(daily)), sorted([os.path.join("m", "a1b2c3d4e5.json"), "manifest.json",
                                                      os.path.join("preproduction", "scripts", f"{SCRIPT['id']}.json")]))

    def test_a_full_backup_of_the_old_data_is_made_first(self):
        LegacyKit(self.root).with_typical_content()
        before = tree(os.path.join(self.root, "reloop", "datos"))
        result = data_migration.migrate(self.paths)
        self.assertEqual(tree(os.path.join(result.backup_dir, "datos")), before)
        self.assertEqual(read_json(os.path.join(result.backup_dir, "celu.json"))["codigo"], "ABCD2345")
        self.assertIn("2026-11-28_171810", os.listdir(os.path.join(result.backup_dir, "respaldos")))

    def test_running_it_twice_changes_nothing_the_second_time(self):
        LegacyKit(self.root).with_typical_content()
        first = data_migration.migrate(self.paths)
        after_first = tree(os.path.join(self.root, "reloop"))
        second = data_migration.migrate(self.paths)
        self.assertEqual((first.migrated, second.migrated), (True, False))
        self.assertEqual(tree(os.path.join(self.root, "reloop")), after_first)

    def test_a_new_kit_without_data_just_gets_the_schema_mark(self):
        os.makedirs(os.path.join(self.root, "reloop"))
        result = data_migration.migrate(self.paths)
        self.assertFalse(result.migrated)
        self.assertEqual(read_json(os.path.join(self.root, "reloop", "data", "schema.json"))["version"], data_migration.SCHEMA_VERSION)

    def test_corrupt_data_stops_it_before_touching_anything(self):
        kit = LegacyKit(self.root).with_typical_content()
        kit.put("m/0000000000.json", b"{esto no es json")
        before = tree(self.root)
        with self.assertRaises(data_migration.MigrationError) as raised:
            data_migration.migrate(self.paths)
        self.assertIn("m/0000000000.json", str(raised.exception))
        self.assertEqual(tree(self.root), before)

    def test_without_a_backup_nothing_is_touched(self):
        LegacyKit(self.root).with_typical_content()
        with open(os.path.join(self.root, "reloop", "backups"), "w", encoding="utf-8") as handle:   # a file where the backups folder goes
            handle.write("no soy una carpeta")
        before = tree(self.root)
        with self.assertRaises(data_migration.MigrationError) as raised:
            data_migration.migrate(self.paths)
        self.assertIn("respaldo", str(raised.exception))
        self.assertEqual(tree(self.root), before)

    def test_a_failure_halfway_says_where_the_backup_is_and_the_next_run_finishes(self):
        LegacyKit(self.root).with_typical_content()
        write_json(os.path.join(self.root, "preproduction", "ya-estaba.json"), {})   # the new folder name is taken: that step fails
        with self.assertRaises(data_migration.MigrationError) as raised:
            data_migration.migrate(self.paths)
        message = str(raised.exception)
        backups = [name for name in os.listdir(os.path.join(self.root, "reloop", "backups")) if name.startswith("before-schema-")]
        self.assertEqual(len(backups), 1)
        self.assertIn(backups[0], message)
        self.assertIn("preproduction", message)
        self.assertFalse(os.path.exists(os.path.join(self.root, "reloop", "data", "schema.json")))
        shutil.rmtree(os.path.join(self.root, "preproduction"))
        result = data_migration.migrate(self.paths)
        self.assertTrue(result.migrated)
        self.assertEqual([name for name in os.listdir(os.path.join(self.root, "reloop", "backups")) if name.startswith("before-schema-")], backups)
        self.assertEqual(json.loads(migrated_store(self.root)["m/a1b2c3d4e5.json"][0])["status"], "redo")

    def test_restore_puts_the_old_data_back(self):
        LegacyKit(self.root).with_typical_content()
        before = tree(os.path.join(self.root, "reloop", "datos"))
        result = data_migration.migrate(self.paths)
        self.assertFalse(os.path.exists(os.path.join(self.root, "reloop", "datos")))
        data_migration.restore(self.paths, result.backup_dir)
        self.assertEqual(tree(os.path.join(self.root, "reloop", "datos")), before)
        self.assertFalse(os.path.exists(os.path.join(self.root, "reloop", "data")))
        self.assertTrue(os.path.exists(os.path.join(self.root, "reloop", "celu.json")))


class KitFolderTests(unittest.TestCase):
    def setUp(self):
        self.root = tempfile.mkdtemp(prefix="reloop-migration-kit-")
        self.addCleanup(shutil.rmtree, self.root, ignore_errors=True)
        self.paths = data_migration.Paths(kit_dir=self.root)
        LegacyKit(self.root).with_typical_content()
        write_json(os.path.join(self.root, "preproduccion", "estilos", "e.json"), {"id": "e"})
        write_json(os.path.join(self.root, "estudio", "placas", "p.json"), {})
        write_json(os.path.join(self.root, "escala", "ayudante.json"), {"activo": True})
        os.makedirs(os.path.join(self.root, "escala", "versiones"))

    def test_what_is_inside_the_kit_folders_gets_its_new_name_too(self):
        data_migration.migrate(self.paths)
        self.assertEqual(read_json(os.path.join(self.root, "preproduction", "styles", "e.json")), {"id": "e"})
        self.assertTrue(os.path.exists(os.path.join(self.root, "studio", "slides", "p.json")))
        self.assertTrue(os.path.isdir(os.path.join(self.root, "scale", "versions")))
        self.assertEqual(read_json(os.path.join(self.root, "scale", "helper.json")), {"enabled": True})

    def test_restore_puts_the_kit_folders_back_with_their_old_names(self):
        result = data_migration.migrate(self.paths)
        data_migration.restore(self.paths, result.backup_dir)
        self.assertEqual(read_json(os.path.join(self.root, "preproduccion", "estilos", "e.json")), {"id": "e"})
        self.assertTrue(os.path.exists(os.path.join(self.root, "estudio", "placas", "p.json")))
        self.assertEqual(read_json(os.path.join(self.root, "escala", "ayudante.json")), {"activo": True})
        self.assertFalse(os.path.exists(os.path.join(self.root, "preproduction")))


class KeyMappingTests(unittest.TestCase):
    def test_every_old_key_has_its_new_name_and_new_keys_stay(self):
        cases = {"p/g/1.json": "preproduction/scripts/1.json", "p/e/1.json": "preproduction/styles/1.json",
                 "p/x/1.json": "preproduction/trash/1.json", "p/ritmo.json": "preproduction/pace.json",
                 "p/mis-skills.json": "settings/custom-skills.json", "p/atento.json": "watch/state.json",
                 "e/b.json": "scale/boards/b.json", "er/b.json": "scale/render-queues/b.json",
                 "est/p/e1.json": "studio/pieces/e1.json", "est/v/e1/3.json": "studio/versions/e1/3.json",
                 "papelera/2026-01-01/er/b.json": "trash/2026-01-01/scale/render-queues/b.json",
                 "i/resumen.json": None, "p/ayudante-escala.json": None,
                 "m/a.json": "m/a.json", "v/a": "v/a", "t/a": "t/a", "c/a": "c/a", "a/a": "a/a", "f/folders.json": "f/folders.json",
                 "log/1": "log/1", "preproduction/pace.json": "preproduction/pace.json", "trash/2026-01-01/scale/boards/b.json": "trash/2026-01-01/scale/boards/b.json"}
        self.assertEqual({old: data_migration.new_key(old) for old in cases}, cases)

    def test_the_index_name_is_the_one_reloops_store_derives_from_the_bucket(self):
        self.assertEqual(data_migration.bucket_index_name("doom-videos"),
                         "fa398f58ba7eb0c8c5c62352435241b894076254f5d72b5c98b503920a58df5b.sqlite")


if __name__ == "__main__":
    unittest.main()
