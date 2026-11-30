"""Reloop's saved data, moved once to the English names (schema 2, 29/11/2026).

Until schema 1 the data had Spanish or old names: the `reloop/datos` folder with the `doom-videos` store, `reloop/respaldos`,
`celu.json`, keys like `p/g/<id>.json` or `papelera/…`, and values like the status «hacer de nuevo». Schema 2 renames all of
that (the tables of NEW NAMES below). There is no compatibility layer: the code only knows the new names, and this
migration runs once, before Reloop starts (reloop.py start/open) or with `python reloop.py migrate`.

  1. Checks everything it is going to rewrite (a JSON that does not parse stops it before touching anything).
  2. Makes a full backup of what it rewrites in reloop/backups/before-schema-2-<date>/ (the old `datos` folder whole, the
     daily backups, celu.json and .dev.vars). If the backup cannot be made, it stops without touching anything.
  3. Writes a journal (reloop/schema-migration.json) and does each step; every step can run again (a run cut halfway
     finishes the next time, with the same backup).
  4. Marks the data with reloop/data/schema.json = {"version": 2}. With that mark it never runs again.

The store is Reloop's local R2 (miniflare): an sqlite index per bucket (key → blob file) and a folder of blobs. The
migration changes the index rows (key, blob, size, etag, custom metadata) in one transaction and writes the rewritten
JSON as new blob files, while Reloop is off. The index file name is derived from the bucket name the way workerd names a
Durable Object (bucket_index_name), so renaming the bucket is renaming the blob folder and the index files.
"""
import contextlib
import datetime
import hashlib
import hmac
import json
import os
import secrets
import shutil
import sqlite3
import time

SCHEMA_VERSION = 2
BUCKET = "videos"
LEGACY_BUCKET = "doom-videos"
DATA_FOLDER, LEGACY_DATA_FOLDER = "data", "datos"
BACKUPS_FOLDER, LEGACY_BACKUPS_FOLDER = "backups", "respaldos"
SCHEMA_FILE = "schema.json"                 # in reloop/data
JOURNAL_FILE = "schema-migration.json"      # in reloop/, only while a migration is halfway
BACKUP_PREFIX = f"before-schema-{SCHEMA_VERSION}-"
BACKUP_NAME_FORMAT = "%Y-%m-%d_%H%M%S"
INDEX_FOLDER = "miniflare-R2BucketObject"   # where Reloop's store keeps one sqlite index per bucket
INDEX_UNIQUE_KEY = b"miniflare-R2BucketObject"
SQLITE_SUFFIXES = ("", "-wal", "-shm")

# ---------------------------------------------------------------- NEW NAMES
# Store keys. The one-letter media prefixes (v/ video, c/ camera, a/ audio, t/ thumbnail, m/ meta) and f/folders.json
# stay: they are not Spanish, every video has them and the backups tell media apart by them.
KEY_PREFIX_RENAMES = (
    ("p/g/", "preproduction/scripts/"), ("p/e/", "preproduction/styles/"), ("p/x/", "preproduction/trash/"),
    ("er/", "scale/render-queues/"), ("e/", "scale/boards/"),
    ("est/p/", "studio/pieces/"), ("est/v/", "studio/versions/"),
)
KEY_RENAMES = {"p/ritmo.json": "preproduction/pace.json", "p/mis-skills.json": "settings/custom-skills.json",
               "p/atento.json": "watch/state.json"}
DROPPED_KEYS = {"i/resumen.json",            # the library summary: a cache, Reloop rebuilds it (now index/library.json)
                "p/ayudante-escala.json"}    # the automatic render's heartbeat: it writes it again every 15 s
LEGACY_TRASH_PREFIX, TRASH_PREFIX = "papelera/", "trash/"
CUSTOM_METADATA_RENAMES = {"oculto": "hidden", "borrado": "deletedAt"}

VIDEO_STATUSES = {"revisar": "review", "pendiente": "review", "hacer de nuevo": "redo", "hacer_de_nuevo": "redo",
                  "rechazado": "rejected", "aprobado": "approved"}
VERDICTS = {"bien": "good", "mal": "bad"}
VIDEO_FIELDS = {"papelera": "trashedAt", "ajustes": "settings"}
VIDEO_DROPPED_FIELDS = ("reactions", "rx")   # removed from Reloop on 29/11/2026

WATCH_FIELDS = {"prendido": "enabled", "latido": "heartbeatAt", "arranca": "startingAt", "trabajando": "workingAt",
                "cambios": "changes", "progreso": "progress", "rutas": "paths", "revelar": "reveals", "revelados": "revealed",
                "rapido": "fastPollAt"}
WATCH_CLAUDE_STATES = {"listo": "ready", "falta_autorizar": "needs_authorization", "no_instalado": "not_installed"}
WATCH_CHANGE_FIELDS = {"tipo": "kind", "titulo": "title", "tablero": "board"}
WATCH_CHANGE_KINDS = {"hacer_de_nuevo": "redo", "aprobado": "approved", "renderizar": "render", "proyecto": "project"}
WATCH_PROGRESS_FIELDS = {"que": "task", "pasos": "steps", "empezo": "startedAt", "fin": "finishedAt", "motivo": "reason", "archivo": "file"}
WATCH_VIDEO_FIELDS = {"estado": "state", "titulo": "title", "pedido": "requestedAt", "tomado": "takenAt", "fin": "finishedAt",
                      "motivo": "reason", "nueva": "newVersion"}
WATCH_VIDEO_STATES = {"pedido": "requested", "trabajando": "working", "listo": "done", "no_pudo": "failed"}
WATCH_REVEAL_FIELDS = {"tam": "size", "titulo": "title", "ruta": "path", "tomado": "takenAt"}
WATCH_REVEALED_FIELDS = {"ruta": "path"}

BACKUP_MANIFEST, LEGACY_BACKUP_MANIFEST = "manifest.json", "respaldo.json"
BACKUP_MANIFEST_FIELDS = {"creado": "created", "motivo": "reason", "objetos": "objects", "sin_copiar": "skipped"}
BACKUP_OBJECT_FIELDS = {"clave": "key", "tam": "size", "tipo": "type"}
LEGACY_BACKUP_STAGING_SUFFIX = ".armando"

PHONE_CONFIG_FIELDS = {"codigo": "code", "galleta": "session_token", "puerta": "door_key", "activo": "enabled"}
# The app folder's files in schema 1, when the app was still called Felia (felia.log and felia.pid are those names).
APP_FILE_RENAMES = (("celu.log", "phone.log"), ("celu.pid", "phone.pid"), ("celu.html", "phone.html"),
                    ("felia.log", "server.log"), ("felia.pid", "server.pid"))
DEV_VARS_RENAMES = {"CELU_PUERTA": "PHONE_DOOR_KEY"}
DATA_FILE_RENAMES = (("mis-skills.json", "custom-skills.json"),)
KIT_FOLDER_RENAMES = (("preproduccion", "preproduction"), ("estudio", "studio"), ("escala", "scale"), ("respaldos", "backups"),
                      ("actualizacion", "update-downloads"))
KIT_FILE_RENAMES = ((".actualizacion.json", ".update-state.json"), ("actualizacion.log", "update.log"),
                    # inside the kit folders, once those have their new names
                    ("preproduction/estilos", "preproduction/styles"), ("studio/placas", "studio/slides"),
                    ("studio/referencias", "studio/references"), ("studio/hoja_de_fondos.jpg", "studio/backgrounds-sheet.jpg"),
                    ("scale/versiones", "scale/versions"), ("scale/ayudante.json", "scale/helper.json"),
                    ("scale/ayudante.pid", "scale/helper.pid"), ("scale/ayudante.log", "scale/helper.log"))
SCALE_HELPER_STATE = "scale/helper.json"     # the automatic render's switch: {"activo"} → {"enabled"}
SCALE_HELPER_FIELDS = {"activo": "enabled"}


class MigrationError(Exception):
    """The migration cannot go on. The message says what failed, what was touched and how to go back."""


class Paths:
    """Where the data of one kit lives (tests use a temporary kit)."""

    def __init__(self, kit_dir, reloop_dir=None):
        self.kit_dir = kit_dir
        self.reloop_dir = reloop_dir or os.path.join(kit_dir, "reloop")
        self.data_dir = os.path.join(self.reloop_dir, DATA_FOLDER)
        self.legacy_data_dir = os.path.join(self.reloop_dir, LEGACY_DATA_FOLDER)
        self.backups_dir = os.path.join(self.reloop_dir, BACKUPS_FOLDER)
        self.legacy_backups_dir = os.path.join(self.reloop_dir, LEGACY_BACKUPS_FOLDER)
        self.schema_file = os.path.join(self.data_dir, SCHEMA_FILE)
        self.journal_file = os.path.join(self.reloop_dir, JOURNAL_FILE)


class Result:
    """What a run did: `migrated` (False when there was nothing to move) and the backup it made or used."""

    def __init__(self, migrated, backup_dir=None):
        self.migrated, self.backup_dir = migrated, backup_dir


# ---------------------------------------------------------------- names and values (pure)
def bucket_index_name(bucket):
    """The index file of a bucket in Reloop's store: workerd's id for the Durable Object named after the bucket.

    id = HMAC(key, name)[:16] + HMAC(key, those 16 bytes)[:16], with key = SHA-256 of the class's unique key.
    """
    key = hashlib.sha256(INDEX_UNIQUE_KEY).digest()
    first = hmac.new(key, bucket.encode(), hashlib.sha256).digest()[:16]
    return (first + hmac.new(key, first, hashlib.sha256).digest()[:16]).hex() + ".sqlite"


def new_key(key):
    """The schema 2 key of a store key (the same key if it is already new or never changed), or None if it goes away."""
    if key in DROPPED_KEYS:
        return None
    if key in KEY_RENAMES:
        return KEY_RENAMES[key]
    if key.startswith(LEGACY_TRASH_PREFIX):
        day, _, inner = key[len(LEGACY_TRASH_PREFIX):].partition("/")
        moved = new_key(inner)
        return None if moved is None else f"{TRASH_PREFIX}{day}/{moved}"
    for old_prefix, new_prefix in KEY_PREFIX_RENAMES:
        if key.startswith(old_prefix):
            return new_prefix + key[len(old_prefix):]
    return key


def rename_fields(record, renames, values=None):
    """A copy of `record` with its keys renamed (unknown keys stay); `values` = {new key: {old value: new value}}."""
    out = {}
    for field, value in record.items():
        target = renames.get(field, field)
        if values and target in values and isinstance(value, str):
            value = values[target].get(value, value)
        out[target] = value
    return out


def migrate_video_meta(meta):
    """m/<vid>.json: the status and verdicts in English, papelera → trashedAt, ajustes → settings, no reactions."""
    out = rename_fields({k: v for k, v in meta.items() if k not in VIDEO_DROPPED_FIELDS}, VIDEO_FIELDS, {"status": VIDEO_STATUSES})
    if "trashedAt" in out and not out["trashedAt"]:
        del out["trashedAt"]
    if isinstance(out.get("comments"), list):
        out["comments"] = [rename_fields(c, {}, {"verdict": VERDICTS}) if isinstance(c, dict) else c for c in out["comments"]]
    return out


def migrate_watch_state(state):
    """watch/state.json («Claude atento»): every field and value in English."""
    out = rename_fields(state, WATCH_FIELDS, {"claude": WATCH_CLAUDE_STATES})
    if isinstance(out.get("changes"), list):
        out["changes"] = [rename_fields(c, WATCH_CHANGE_FIELDS, {"kind": WATCH_CHANGE_KINDS}) for c in out["changes"] if isinstance(c, dict)]
    if isinstance(out.get("progress"), dict):
        out["progress"] = rename_fields(out["progress"], WATCH_PROGRESS_FIELDS)
    if isinstance(out.get("videos"), dict):
        out["videos"] = {vid: rename_fields(e, WATCH_VIDEO_FIELDS, {"state": WATCH_VIDEO_STATES})
                         for vid, e in out["videos"].items() if isinstance(e, dict)}
    if isinstance(out.get("reveals"), list):
        out["reveals"] = [rename_fields(r, WATCH_REVEAL_FIELDS) for r in out["reveals"] if isinstance(r, dict)]
    if isinstance(out.get("revealed"), dict):
        out["revealed"] = {k: rename_fields(r, WATCH_REVEALED_FIELDS) for k, r in out["revealed"].items() if isinstance(r, dict)}
    return out


def content_migration_for(key):
    """The function that rewrites the JSON saved under `key` (its schema 2 name), or None if it stays as it is."""
    if key.startswith("m/") and key.endswith(".json"):
        return migrate_video_meta
    if key == "watch/state.json":
        return migrate_watch_state
    return None


def migrate_content(key, data):
    """The rewritten bytes of the object saved under `key` (schema 2), or None if they do not change.

    Raises ValueError if the JSON does not parse.
    """
    migration = content_migration_for(key)
    if not migration:
        return None
    document = json.loads(data.decode("utf-8"))
    if not isinstance(document, dict):
        raise ValueError("no es un objeto JSON")
    rewritten = migration(document)
    return None if rewritten == document else json.dumps(rewritten, ensure_ascii=False).encode("utf-8")


def migrate_custom_metadata(custom):
    return {CUSTOM_METADATA_RENAMES.get(k, k): v for k, v in custom.items()}


# ---------------------------------------------------------------- the store (Reloop's local R2)
class Store:
    """One bucket of Reloop's local store: `<r2>/<INDEX_FOLDER>/<index>.sqlite` (key → blob) and `<r2>/<bucket>/blobs/`."""

    def __init__(self, data_dir, bucket):
        self.r2_dir = os.path.join(data_dir, "v3", "r2")
        self.bucket = bucket
        self.index = os.path.join(self.r2_dir, INDEX_FOLDER, bucket_index_name(bucket))
        self.bucket_dir = os.path.join(self.r2_dir, bucket)
        self.blobs = os.path.join(self.bucket_dir, "blobs")

    def exists(self):
        return os.path.isfile(self.index)

    def rows(self):
        uri = "file:" + self.index.replace("\\", "/") + "?mode=ro"
        with contextlib.closing(sqlite3.connect(uri, uri=True, timeout=10)) as connection:   # closed right away: Windows cannot rename an open file
            return connection.execute("SELECT key, blob_id, custom_metadata FROM _mf_objects").fetchall()

    def read_blob(self, blob):
        with open(os.path.join(self.blobs, blob), "rb") as handle:
            return handle.read()


def plan_store(store):
    """What changes in the store, read without writing: [(old key, new key or None, new bytes or None, new custom metadata or None, blob)].

    Raises MigrationError listing every object that cannot be read or rewritten (corrupt data), before anything is touched.
    """
    changes, problems, targets = [], [], {}
    rows = store.rows()
    existing = {key for key, _, _ in rows}
    for key, blob, custom_text in rows:
        target = new_key(key)
        try:
            custom = json.loads(custom_text or "{}")
            new_custom = migrate_custom_metadata(custom)
            content = None
            if target and content_migration_for(target):
                if not blob:
                    raise ValueError("no tiene archivo en el almacén")
                content = migrate_content(target, store.read_blob(blob))
        except (OSError, ValueError) as error:
            problems.append(f"{key} ({error})")
            continue
        if target is not None and target != key and (target in existing or target in targets):
            problems.append(f"{key} (ya hay otro objeto con su nombre nuevo, {target})")
            continue
        if target is not None:
            targets[target] = key
        if target != key or content is not None or new_custom != custom:
            changes.append((key, target, content, new_custom if new_custom != custom else None, blob))
    if problems:
        raise MigrationError("data_migration: hay datos que no se pueden leer, así que no toqué nada: " + "; ".join(problems[:10])
                             + (f" y {len(problems) - 10} más" if len(problems) > 10 else ""))
    return changes


def new_blob_id():
    """A blob file name like the ones Reloop's store writes: 32 random bytes and the time in ms, in hex."""
    return secrets.token_hex(32) + format(int(time.time() * 1000), "016x")


def apply_store(store, changes):
    """Writes the planned changes: the rewritten JSON as new blobs, then every index row in one transaction."""
    if not changes:
        return
    written, replaced = {}, []
    for key, target, content, _, blob in changes:
        if content is not None:
            blob_id = new_blob_id()
            with open(os.path.join(store.blobs, blob_id), "wb") as handle:
                handle.write(content)
            written[key] = (blob_id, content)
    connection = sqlite3.connect(store.index, timeout=30)
    try:
        with connection:
            for key, target, content, custom, blob in changes:
                if target is None:
                    connection.execute("UPDATE _mf_multipart_parts SET object_key = NULL WHERE object_key = ?", (key,))
                    connection.execute("DELETE FROM _mf_objects WHERE key = ?", (key,))
                    replaced.append(blob)
                    continue
                assignments, values = ["key = ?"], [target]
                if key in written:
                    blob_id, data = written[key]
                    assignments += ["blob_id = ?", "size = ?", "etag = ?", "version = ?", "checksums = ?"]
                    values += [blob_id, len(data), hashlib.md5(data).hexdigest(), secrets.token_hex(16), "{}"]
                    replaced.append(blob)
                if custom is not None:
                    assignments.append("custom_metadata = ?")
                    values.append(json.dumps(custom, ensure_ascii=False))
                connection.execute(f"UPDATE _mf_objects SET {', '.join(assignments)} WHERE key = ?", (*values, key))
                if target != key:
                    connection.execute("UPDATE _mf_multipart_parts SET object_key = ? WHERE object_key = ?", (target, key))
        connection.execute("PRAGMA wal_checkpoint(TRUNCATE)")
    except sqlite3.Error:
        for blob_id, _ in written.values():   # the index did not change: the new blobs are not used by anything
            _remove_file(os.path.join(store.blobs, blob_id))
        raise
    finally:
        connection.close()
    in_use = {blob for _, blob, _ in store.rows()}
    for blob in replaced:
        if blob and blob not in in_use:
            _remove_file(os.path.join(store.blobs, blob))


def rename_bucket(data_dir):
    """r2/doom-videos → r2/videos and its index files (the store finds them by the bucket name)."""
    old, new = Store(data_dir, LEGACY_BUCKET), Store(data_dir, BUCKET)
    if not os.path.exists(old.bucket_dir) and not os.path.exists(old.index):
        return
    if os.path.exists(new.bucket_dir) or os.path.exists(new.index):
        raise MigrationError(f"data_migration: están el almacén viejo ({old.bucket_dir}) y el nuevo ({new.bucket_dir}) a la vez: "
                             "no sé cuál es el bueno, así que no los toqué")
    if os.path.exists(old.index):
        with contextlib.closing(sqlite3.connect(old.index, timeout=30)) as connection:   # everything into the main file before renaming it
            connection.execute("PRAGMA wal_checkpoint(TRUNCATE)")
        for suffix in SQLITE_SUFFIXES:
            if os.path.exists(old.index + suffix):
                os.replace(old.index + suffix, new.index + suffix)
    if os.path.exists(old.bucket_dir):
        os.replace(old.bucket_dir, new.bucket_dir)


# ---------------------------------------------------------------- files and folders
def _remove_file(path):
    try:
        os.remove(path)
    except FileNotFoundError:
        pass


def _read_json(path):
    with open(path, encoding="utf-8") as handle:
        return json.load(handle)


def _write_json(path, data, indent=None):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8", newline="\n") as handle:
        json.dump(data, handle, ensure_ascii=False, indent=indent)
        if indent is not None:
            handle.write("\n")
    os.replace(tmp, path)


def _is_empty_dir(path):
    return os.path.isdir(path) and not os.listdir(path)


def move(old, new):
    """Renames `old` to `new`. If `new` already exists: an empty `old` folder just goes away; anything else is an error."""
    if not os.path.lexists(old):
        return
    if os.path.lexists(new):
        if _is_empty_dir(old):
            os.rmdir(old)
            return
        raise MigrationError(f"data_migration: no puedo pasar {old} a {new} porque {new} ya existe. "
                             f"Fijate qué tiene cada una, dejá una sola (o mové {new} a otro lado) y volvé a probar")
    os.replace(old, new)


def migrate_data_files(paths):
    """reloop/data: mis-skills.json → custom-skills.json ({value: name}; the old {value: {nombre}} becomes the name)."""
    for old, new in DATA_FILE_RENAMES:
        old_path, new_path = os.path.join(paths.data_dir, old), os.path.join(paths.data_dir, new)
        if not os.path.exists(old_path):
            continue
        if os.path.exists(new_path):
            raise MigrationError(f"data_migration: están {old_path} y {new_path} a la vez: dejá uno solo y volvé a probar")
        skills = _read_json(old_path)
        flat = {value: (name.get("nombre") if isinstance(name, dict) else name) for value, name in skills.items()} if isinstance(skills, dict) else {}
        _write_json(new_path, flat, indent=1)
        os.remove(old_path)


def migrate_backup_folder(folder):
    """A daily backup (backup.py) in schema 2: each file at its new key, rewritten, and manifest.json in English."""
    legacy_manifest = os.path.join(folder, LEGACY_BACKUP_MANIFEST)
    if not os.path.exists(legacy_manifest):
        return
    manifest = rename_fields(_read_json(legacy_manifest), BACKUP_MANIFEST_FIELDS)
    objects = []
    for entry in manifest.get("objects") or []:
        entry = rename_fields(entry, BACKUP_OBJECT_FIELDS)
        old_path = os.path.join(folder, *entry["key"].split("/"))
        target = new_key(entry["key"])
        if target is None:
            _remove_file(old_path)
            continue
        new_path = os.path.join(folder, *target.split("/"))
        if os.path.exists(old_path):
            with open(old_path, "rb") as handle:
                data = handle.read()
            content = migrate_content(target, data)
            if content is not None:
                data = content
            os.makedirs(os.path.dirname(new_path), exist_ok=True)
            with open(new_path, "wb") as handle:
                handle.write(data)
            if new_path != old_path:
                os.remove(old_path)
            entry["size"], entry["etag"] = len(data), hashlib.md5(data).hexdigest()
        entry["key"] = target
        objects.append(entry)
    manifest["objects"] = sorted(objects, key=lambda entry: entry["key"])
    manifest["skipped"] = [k for k in (new_key(k) for k in manifest.get("skipped") or []) if k]
    _write_json(os.path.join(folder, BACKUP_MANIFEST), manifest, indent=1)
    os.remove(legacy_manifest)
    for base, _, _ in sorted(os.walk(folder), key=lambda item: -len(item[0])):   # the folders the old keys left empty
        if base != folder and _is_empty_dir(base):
            os.rmdir(base)


def migrate_daily_backups(paths):
    """reloop/respaldos → reloop/backups, each backup converted before it moves."""
    if not os.path.isdir(paths.legacy_backups_dir):
        return
    os.makedirs(paths.backups_dir, exist_ok=True)
    for name in sorted(os.listdir(paths.legacy_backups_dir)):
        folder = os.path.join(paths.legacy_backups_dir, name)
        if name.endswith(LEGACY_BACKUP_STAGING_SUFFIX):   # a half-made backup (backup.py never uses it)
            shutil.rmtree(folder, ignore_errors=True)
            continue
        if os.path.isdir(folder):
            migrate_backup_folder(folder)
        move(folder, os.path.join(paths.backups_dir, name))
    if _is_empty_dir(paths.legacy_backups_dir):
        os.rmdir(paths.legacy_backups_dir)


def migrate_reloop_files(paths):
    """celu.json → phone.json (fields in English), the phone and server logs and pids, and the door key in .dev.vars."""
    legacy_phone, phone = os.path.join(paths.reloop_dir, "celu.json"), os.path.join(paths.reloop_dir, "phone.json")
    if os.path.exists(legacy_phone):
        if os.path.exists(phone):
            raise MigrationError(f"data_migration: están {legacy_phone} y {phone} a la vez: dejá uno solo y volvé a probar")
        _write_json(phone, rename_fields(_read_json(legacy_phone), PHONE_CONFIG_FIELDS), indent=1)
        os.remove(legacy_phone)
    for old, new in APP_FILE_RENAMES:
        move(os.path.join(paths.reloop_dir, old), os.path.join(paths.reloop_dir, new))
    dev_vars = os.path.join(paths.reloop_dir, ".dev.vars")
    if os.path.exists(dev_vars):
        with open(dev_vars, encoding="utf-8") as handle:
            lines = handle.read().splitlines()
        renamed = []
        for line in lines:
            name, separator, value = line.partition("=")
            renamed.append(DEV_VARS_RENAMES.get(name, name) + separator + value if separator else line)
        if renamed != lines:
            with open(dev_vars, "w", encoding="utf-8", newline="\n") as handle:
                handle.write("\n".join(renamed) + "\n")


def migrate_kit_folders(paths):
    """~/ekia/preproduccion, estudio, escala (and what is inside them) and the update files, with their new names."""
    for old, new in KIT_FOLDER_RENAMES + KIT_FILE_RENAMES:
        move(os.path.join(paths.kit_dir, *old.split("/")), os.path.join(paths.kit_dir, *new.split("/")))
    helper_state = os.path.join(paths.kit_dir, *SCALE_HELPER_STATE.split("/"))
    if os.path.exists(helper_state):
        state = _read_json(helper_state)
        renamed = rename_fields(state, SCALE_HELPER_FIELDS) if isinstance(state, dict) else state
        if renamed != state:
            _write_json(helper_state, renamed)


# ---------------------------------------------------------------- the run
def _legacy_paths(paths):
    """What of schema 1 is still around."""
    candidates = [paths.legacy_data_dir, paths.legacy_backups_dir, os.path.join(paths.reloop_dir, "celu.json")]
    candidates += [os.path.join(paths.reloop_dir, old) for old, _ in APP_FILE_RENAMES]
    candidates += [os.path.join(paths.kit_dir, old) for old, _ in KIT_FOLDER_RENAMES + KIT_FILE_RENAMES]
    return [path for path in candidates if os.path.lexists(path)]


def schema_version(paths):
    """The version the data is marked with (0 when there is no mark)."""
    try:
        return int(_read_json(paths.schema_file).get("version") or 0)
    except (OSError, ValueError, AttributeError):
        return 0


def needs_migration(paths):
    """The data is still in an older schema (or a migration was cut halfway): the new server cannot read it yet."""
    return schema_version(paths) < SCHEMA_VERSION and (os.path.exists(paths.journal_file) or bool(_legacy_paths(paths)))


def _mark_current(paths):
    os.makedirs(paths.data_dir, exist_ok=True)
    _write_json(paths.schema_file, {"version": SCHEMA_VERSION, "migratedAt": datetime.datetime.now(datetime.timezone.utc).isoformat()
                                    .replace("+00:00", "Z")}, indent=1)


def _current_store(paths):
    data_dir = paths.legacy_data_dir if os.path.isdir(paths.legacy_data_dir) else paths.data_dir
    legacy = Store(data_dir, LEGACY_BUCKET)
    return data_dir, legacy if legacy.exists() else Store(data_dir, BUCKET)


def preflight(paths):
    """Everything the migration will rewrite, checked without writing. Returns the store plan."""
    if os.path.isdir(paths.legacy_data_dir) and os.path.isdir(paths.data_dir) and not os.path.exists(paths.journal_file):
        raise MigrationError(f"data_migration: están {paths.legacy_data_dir} (los datos viejos) y {paths.data_dir} a la vez: "
                             "no sé cuál es el bueno, así que no toqué nada. Dejá una sola y volvé a probar")
    _, store = _current_store(paths)
    changes = plan_store(store) if store.exists() else []
    problems = []
    daily_backups = os.listdir(paths.legacy_backups_dir) if os.path.isdir(paths.legacy_backups_dir) else []
    for name in daily_backups:
        folder = os.path.join(paths.legacy_backups_dir, name)
        manifest = os.path.join(folder, LEGACY_BACKUP_MANIFEST)
        if not os.path.exists(manifest):
            continue
        try:
            for entry in _read_json(manifest).get("objetos") or []:
                target = new_key(entry["clave"])
                file = os.path.join(folder, *entry["clave"].split("/"))
                if target and content_migration_for(target) and os.path.exists(file):
                    with open(file, "rb") as handle:
                        migrate_content(target, handle.read())
        except (OSError, ValueError, KeyError, AttributeError) as error:
            problems.append(f"{folder} ({error})")
    if problems:
        raise MigrationError("data_migration: hay copias de seguridad que no se pueden leer, así que no toqué nada: " + "; ".join(problems))
    return changes


def make_backup(paths):
    """Copies everything the migration rewrites to reloop/backups/before-schema-2-<date>/. Nothing else is touched until it is done."""
    stamp = datetime.datetime.now().strftime(BACKUP_NAME_FORMAT)
    target = os.path.join(paths.backups_dir, BACKUP_PREFIX + stamp)
    staging = target + ".partial"
    try:
        os.makedirs(paths.backups_dir, exist_ok=True)
        os.makedirs(staging)
        for folder, name in ((paths.legacy_data_dir, LEGACY_DATA_FOLDER), (paths.legacy_backups_dir, LEGACY_BACKUPS_FOLDER)):
            if os.path.isdir(folder):
                shutil.copytree(folder, os.path.join(staging, name))
        for name in ("celu.json", ".dev.vars"):
            if os.path.exists(os.path.join(paths.reloop_dir, name)):
                shutil.copy2(os.path.join(paths.reloop_dir, name), os.path.join(staging, name))
        os.replace(staging, target)
    except OSError as error:
        shutil.rmtree(staging, ignore_errors=True)
        raise MigrationError(f"data_migration: no pude hacer el respaldo completo en {paths.backups_dir} ({type(error).__name__}: {error}), "
                             "así que no toqué nada. Fijate que haya lugar en el disco y que esa carpeta se pueda escribir") from error
    return target


def restore_instructions(paths, backup_dir):
    return (f"Tus datos de antes están completos en {backup_dir}. Para volver a como estaban: "
            f"python tools/reloop.py migrate --restore \"{backup_dir}\" (con Reloop apagado) y después volvé a la versión anterior del kit")


def migrate(paths):
    """Moves the data to schema 2 once. Returns Result; raises MigrationError (with how to go back) if a step fails."""
    if schema_version(paths) >= SCHEMA_VERSION:
        return Result(False)
    journal = _read_json(paths.journal_file) if os.path.exists(paths.journal_file) else None
    if journal is None and not _legacy_paths(paths):
        _mark_current(paths)   # a new kit: nothing to move
        return Result(False)
    changes = preflight(paths)
    if journal is None:
        backup_dir = make_backup(paths)
        _write_json(paths.journal_file, {"version": SCHEMA_VERSION, "backup": backup_dir,
                                         "startedAt": datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z")}, indent=1)
    else:
        backup_dir = journal["backup"]
    step = "el almacén de videos"
    try:
        data_dir, store = _current_store(paths)
        if store.exists():
            apply_store(store, changes)
        step = "el nombre del almacén"
        rename_bucket(data_dir)
        step = f"la carpeta {paths.legacy_data_dir}"
        move(paths.legacy_data_dir, paths.data_dir)
        step = "tu lista de skills"
        migrate_data_files(paths)
        step = "las copias de seguridad de todos los días"
        migrate_daily_backups(paths)
        step = "los archivos de Reloop en el celu"
        migrate_reloop_files(paths)
        step = "las carpetas del kit"
        migrate_kit_folders(paths)
        _mark_current(paths)
        os.remove(paths.journal_file)
    except (OSError, ValueError, sqlite3.Error, MigrationError) as error:
        detail = str(error) if isinstance(error, MigrationError) else f"{type(error).__name__}: {error}"
        raise MigrationError(f"data_migration: se cortó al pasar {step} al formato nuevo ({detail}). "
                             f"Reloop no arranca con los datos a medio pasar: cuando lo arregles, la próxima vez sigue desde ahí. "
                             + restore_instructions(paths, backup_dir)) from error
    return Result(True, backup_dir)


def restore(paths, backup_dir):
    """Puts the data of a before-schema-2 backup back (Reloop has to be off). What schema 2 had is kept aside, not deleted."""
    if not os.path.isdir(os.path.join(backup_dir, LEGACY_DATA_FOLDER)):
        raise MigrationError(f"data_migration.restore: {backup_dir} no es un respaldo de antes de la migración (le falta la carpeta {LEGACY_DATA_FOLDER})")
    stamp = datetime.datetime.now().strftime(BACKUP_NAME_FORMAT)
    if os.path.exists(paths.data_dir):
        os.replace(paths.data_dir, f"{paths.data_dir}.after-migration-{stamp}")
    if os.path.exists(paths.legacy_data_dir):
        os.replace(paths.legacy_data_dir, f"{paths.legacy_data_dir}.before-restore-{stamp}")
    shutil.copytree(os.path.join(backup_dir, LEGACY_DATA_FOLDER), paths.legacy_data_dir)
    if os.path.isdir(os.path.join(backup_dir, LEGACY_BACKUPS_FOLDER)) and not os.path.exists(paths.legacy_backups_dir):
        shutil.copytree(os.path.join(backup_dir, LEGACY_BACKUPS_FOLDER), paths.legacy_backups_dir)
    for name in ("celu.json", ".dev.vars"):
        if os.path.exists(os.path.join(backup_dir, name)):
            shutil.copy2(os.path.join(backup_dir, name), os.path.join(paths.reloop_dir, name))
    helper_state = os.path.join(paths.kit_dir, *SCALE_HELPER_STATE.split("/"))
    if os.path.exists(helper_state):
        _write_json(helper_state, rename_fields(_read_json(helper_state), {new: old for old, new in SCALE_HELPER_FIELDS.items()}))
    for old, new in reversed(KIT_FOLDER_RENAMES + KIT_FILE_RENAMES):   # inner names first, while their folders still have the new name
        old_path, new_path = os.path.join(paths.kit_dir, *old.split("/")), os.path.join(paths.kit_dir, *new.split("/"))
        if os.path.lexists(new_path) and not os.path.lexists(old_path):
            os.replace(new_path, old_path)
    _remove_file(paths.journal_file)
