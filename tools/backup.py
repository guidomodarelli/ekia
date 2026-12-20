"""Copias de seguridad de lo que no se puede volver a hacer en Reloop: comentarios, estados, guiones, tableros y carpetas.

Los videos no entran (pesan GB y ya están en «3 Edited»): se copian los JSON del almacén de Reloop, todo menos
los archivos de video, cámara, audio y miniaturas (claves v/, c/, a/ y t/) y los videos de las historias
(stories/videos/); las fotos de las historias sí entran. Pesan poco: se guardan las últimas 30.

  python backup.py create               Hace una copia ahora (reloop.py la hace sola una vez por día, al prender Reloop).
  python backup.py list                 Las copias que hay, de la más nueva a la más vieja.
  python reloop.py backup restore <copia> [--key m/abc1234567.json ...]
                                        Repone una copia (o solo esas claves). Antes hace una copia de lo de ahora,
                                        así restaurar también se puede deshacer. Apaga Reloop un momento.
"""
import contextlib
import datetime
import glob
import hashlib
import hmac
import json
import os
import shutil
import sqlite3
import subprocess
import sys

import ff

BACKUPS_FOLDER = "backups"   # inside reloop/
BACKUPS_DIR = os.path.join(ff.RELOOP, BACKUPS_FOLDER)
BUCKET = "videos"            # Reloop's store (r2_buckets in reloop/wrangler.toml)
# video, camera, audio and thumbnail of the library, and the videos of the stories' screens: heavy and can be uploaded again
MEDIA_PREFIXES = ("v/", "c/", "a/", "t/", "stories/videos/")
KEPT_BACKUPS = 30
HOURS_BETWEEN_BACKUPS = 20
NAME_FORMAT = "%Y-%m-%d_%H%M%S"
MANIFEST_FILE = "manifest.json"
STAGING_SUFFIX = ".partial"   # a backup being made; it gets its date name only once complete
INDEX_FOLDER = "miniflare-R2BucketObject"   # where Reloop's local store keeps one sqlite index per bucket
INDEX_UNIQUE_KEY = b"miniflare-R2BucketObject"


class BackupError(Exception):
    """Something prevents creating or restoring a backup (no store, broken backup, wrangler failing)."""


DATA_DIR = ff.RELOOP_DATA   # what Reloop uses with --persist-to


def bucket_index_name(bucket):
    """The index file of a bucket in Reloop's local store: workerd's id for the Durable Object named after the bucket.

    id = HMAC(key, name)[:16] + HMAC(key, those 16 bytes)[:16], with key = SHA-256 of the class's unique key.
    """
    key = hashlib.sha256(INDEX_UNIQUE_KEY).digest()
    first = hmac.new(key, bucket.encode(), hashlib.sha256).digest()[:16]
    return (first + hmac.new(key, first, hashlib.sha256).digest()[:16]).hex() + ".sqlite"


def _r2_index_path(data_dir):
    """The sqlite database where Reloop's local store records every object (key → blob file)."""
    path = os.path.join(data_dir, "v3", "r2", INDEX_FOLDER, bucket_index_name(BUCKET))
    if not os.path.isfile(path):
        raise BackupError(f"backup: no encuentro el índice del almacén en {path}")
    return path


def is_media(key):
    """True for a key of the store that is heavy media (what a backup leaves out)."""
    return key.startswith(MEDIA_PREFIXES)


def _read_index(data_dir):
    """The rows (key, blob, size, etag, type) of everything that is not media, read without locking Reloop."""
    path = _r2_index_path(data_dir)
    uri = "file:" + path.replace("\\", "/") + "?mode=ro"
    with contextlib.closing(sqlite3.connect(uri, uri=True, timeout=10)) as connection:
        rows = connection.execute("SELECT key, blob_id, size, etag, http_metadata, custom_metadata FROM _mf_objects").fetchall()
    entries = []
    for key, blob, size, etag, http, custom in rows:
        if is_media(key) or not blob:
            continue
        try:
            content_type = json.loads(http or "{}").get("contentType") or "application/json"
        except ValueError:
            content_type = "application/json"
        entry = {"key": key, "blob": blob, "size": size, "etag": etag, "type": content_type}
        if key.startswith("outcomes/"):
            metadata = json.loads(custom or "{}")
            if metadata.get("cohort"):
                entry["customMetadata"] = {"cohort": metadata["cohort"]}
        entries.append(entry)
    return entries


def _backups(destination):
    """The backup folders in `destination`, newest first."""
    if not os.path.isdir(destination):
        return []
    names = []
    for name in os.listdir(destination):
        try:
            datetime.datetime.strptime(name, NAME_FORMAT)
        except ValueError:
            continue
        if os.path.isfile(os.path.join(destination, name, MANIFEST_FILE)):
            names.append(name)
    return [os.path.join(destination, name) for name in sorted(names, reverse=True)]


def create(data_dir=DATA_DIR, destination=BACKUPS_DIR, keep=KEPT_BACKUPS, reason="a mano"):
    """Copies the store's JSON objects to `destination/<date>` and keeps only the latest `keep` backups.

    Returns (new folder, manifest).
    """
    blobs = os.path.join(data_dir, "v3", "r2", BUCKET, "blobs")
    for stale in glob.glob(os.path.join(destination, "*" + STAGING_SUFFIX)):   # a half-made backup (power cut, laptop closed)
        shutil.rmtree(stale, ignore_errors=True)
    when = datetime.datetime.now()
    while os.path.exists(os.path.join(destination, when.strftime(NAME_FORMAT))):   # two backups in the same second: the second one goes one second later
        when += datetime.timedelta(seconds=1)
    folder = os.path.join(destination, when.strftime(NAME_FORMAT))
    staging = folder + STAGING_SUFFIX
    os.makedirs(staging, exist_ok=True)
    copied, skipped = [], []
    for attempt in range(2):   # if Reloop overwrote an object while copying, its old blob is gone: re-read the index once
        pending = {row["key"]: row for row in _read_index(data_dir)}
        for done in copied:
            pending.pop(done["key"], None)
        skipped = []
        for key, row in pending.items():
            source, target = os.path.join(blobs, row["blob"]), os.path.join(staging, *key.split("/"))
            os.makedirs(os.path.dirname(target), exist_ok=True)
            try:
                shutil.copyfile(source, target)
            except FileNotFoundError:
                skipped.append(key)
                continue
            copied.append({name: value for name, value in row.items() if name != "blob"})
        if not skipped:
            break
    manifest = {"created": datetime.datetime.now().astimezone().isoformat(timespec="seconds"), "reason": reason,
                "objects": sorted(copied, key=lambda f: f["key"]), "skipped": skipped}
    with open(os.path.join(staging, MANIFEST_FILE), "w", encoding="utf-8") as file:
        json.dump(manifest, file, ensure_ascii=False, indent=1)
    os.replace(staging, folder)   # only once complete does it get the date name: a half-made backup is never mistaken for a good one
    for stale in _backups(destination)[keep:]:
        shutil.rmtree(stale, ignore_errors=True)
    return folder, manifest


def create_if_due(data_dir=DATA_DIR, destination=BACKUPS_DIR, hours=HOURS_BETWEEN_BACKUPS):
    """The daily backup: made when the latest one is older than `hours`. Never blocks Reloop: on failure it warns and goes on."""
    try:
        latest = _backups(destination)[:1]
        if latest:
            when = datetime.datetime.strptime(os.path.basename(latest[0]), NAME_FORMAT)
            if datetime.datetime.now() - when < datetime.timedelta(hours=hours):
                return None
        folder, manifest = create(data_dir, destination, reason="automática")
        return folder
    except Exception as error:   # a failing backup must not leave Reloop off
        print(f"⚠️  backup.create_if_due: no pude hacer la copia de todos los días ({type(error).__name__}: {error})", file=sys.stderr)
        return None


def _restore_cohort(data_dir, entry):
    """Wrangler cannot put custom metadata. Restore only this index on the offline object just written."""
    key = entry["key"]
    if not key.startswith("outcomes/") or "customMetadata" not in entry:
        return
    metadata = entry["customMetadata"]
    if not isinstance(metadata, dict) or not isinstance(metadata.get("cohort"), str):
        raise BackupError(f"backup.restore: el índice de comparación de {key} no es válido.")
    try:
        with contextlib.closing(sqlite3.connect(_r2_index_path(data_dir), timeout=10)) as connection, connection:
            updated = connection.execute(
                "UPDATE _mf_objects SET custom_metadata = ? WHERE key = ? AND etag = ?",
                (json.dumps({"cohort": metadata["cohort"]}), key, entry["etag"]),
            )
            if updated.rowcount != 1:
                raise BackupError(f"backup.restore: el contenido de {key} no coincide con la copia. Revisá el respaldo.")
    except sqlite3.Error as error:
        raise BackupError(f"backup.restore: no pude reponer el índice de comparación de {key}: {error}") from error


def restore(backup_dir, keys=None, reloop_dir=ff.RELOOP, data_dir=DATA_DIR):
    """Writes a backup's objects (all of them or only `keys`) into the store with wrangler, from `reloop_dir` (the one with wrangler.toml).

    Reloop has to be off: another wrangler in the same folder breaks its build. Returns the restored keys.
    """
    with open(os.path.join(backup_dir, MANIFEST_FILE), encoding="utf-8") as file:
        manifest = json.load(file)
    objects = manifest["objects"]
    if keys:
        missing = sorted(set(keys) - {o["key"] for o in objects})
        if missing:
            raise BackupError(f"backup.restore: la copia {os.path.basename(backup_dir)} no tiene {', '.join(missing)}")
        objects = [o for o in objects if o["key"] in set(keys)]
    restored = []
    for entry in objects:
        file = os.path.join(backup_dir, *entry["key"].split("/"))
        command = ff.wrangler("r2", "object", "put", f"{BUCKET}/{entry['key']}", "--file", file,
                              "--content-type", entry["type"], "--local", "--persist-to", data_dir)
        result = subprocess.run(command, cwd=reloop_dir, env=ff.environment(), capture_output=True, text=True, errors="replace")
        if result.returncode != 0:
            raise BackupError(f"backup.restore: wrangler no pudo escribir {entry['key']} "
                          f"(salida {result.returncode}): {(result.stderr or result.stdout).strip()[-400:]}")
        _restore_cohort(data_dir, entry)
        restored.append(entry["key"])
    return restored


def list_backups(destination=BACKUPS_DIR):
    """Prints the existing backups."""
    backups = _backups(destination)
    if not backups:
        print(f"Todavía no hay copias en {destination}")
        return
    for folder in backups:
        with open(os.path.join(folder, MANIFEST_FILE), encoding="utf-8") as file:
            manifest = json.load(file)
        comment_count = 0
        for entry in manifest["objects"]:
            if entry["key"].startswith("m/"):
                try:
                    with open(os.path.join(folder, *entry["key"].split("/")), encoding="utf-8") as meta:
                        comment_count += len(json.load(meta).get("comments") or [])
                except (OSError, ValueError):
                    pass
        print(f"{os.path.basename(folder)}  {len(manifest['objects']):4d} objetos · {comment_count} comentarios · {manifest.get('reason', '')}")


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(prog="backup.py", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("action", choices=("create", "list"), help="create: hace una copia ahora · list: las copias que hay")
    options = parser.parse_args()
    if options.action == "create":
        folder, manifest = create()
        print(f"✔ Copia hecha: {folder} ({len(manifest['objects'])} objetos)"
              + (f" · ⚠️ sin copiar: {', '.join(manifest['skipped'])}" if manifest["skipped"] else ""))
    else:
        list_backups()
