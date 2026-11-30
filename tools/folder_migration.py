"""The app's folders, moved once from Felia's name to Reloop's (30/11/2026).

Felia became Reloop: the kit's app folder went from `felia/` to `reloop/`, and Claude atento's state from
`~/.config/felia-atento` to `~/.config/reloop-atento`. Git moves the code, but what git does not track stays behind in
the old folder: the data, the daily backups, the development store, the keys of the server and of the phone gate,
node_modules and the logs. This step moves it once, before Reloop starts (reloop.py start/open, before the schema
migration and before wrangler) or with `python tools/reloop.py migrate`, so it works on any computer after a `git pull`.

  1. Plans everything first: if the same file is in both folders it stops without moving anything and says which ones
     (which copy stays is the person's decision, never a guess).
  2. Refuses while something of the old Felia is still running (its server, its phone gate or its Claude atento) and
     gives the exact command to stop each one: moving files under a running program breaks it, and on Windows the files
     it holds open cannot be moved.
  3. Moves each entry with a rename (atomic on the same disk). What the build makes again (`dist`, `.wrangler`,
     `__pycache__`) is deleted instead; `node_modules` moves only when the new folder has none. A run cut halfway goes on
     from there the next time.
  4. Deletes the old folders once they are empty.
  5. Claude atento's config names each source's address with the key `url`, without the app's name (it was `felia`).
"""
import json
import os
import shutil
import socket
import time

import ff

LEGACY_APP_FOLDER, APP_FOLDER = "felia", "reloop"
REBUILT_NAMES = frozenset({"dist", ".wrangler", "__pycache__"})   # the build makes them again: deleted, never moved
REUSED_NAMES = frozenset({"node_modules"})                         # moved if the new folder has none, else deleted
SERVER_PORT, PHONE_PORT = 8795, 8796
WATCHER_CONFIG_FILE = "config.json"
WATCHER_HEARTBEAT_FILE = "correr.pid"   # touched every 15 s by a running Claude atento (watcher.HEARTBEAT_FILE)
WATCHER_ALIVE_SECONDS = 45              # the same margin as watcher.ALIVE_SECONDS
LEGACY_SOURCE_KEY, SOURCE_KEY = "felia", "url"   # a Claude atento source's address, in its config.json


class FolderMigrationError(Exception):
    """The move cannot go on. The message says what is in the way and how to fix it."""


class Locations:
    """Where the old and the new folders are. `legacy_watcher_dir` is None when there is no old Claude atento state to
    look at (tests, or a RELOOP_ATENTO_DIR of its own); `ports` are the old server's and the old phone gate's."""

    def __init__(self, kit_dir, watcher_dir=None, legacy_watcher_dir=None, ports=(SERVER_PORT, PHONE_PORT)):
        self.legacy_app_dir = os.path.join(kit_dir, LEGACY_APP_FOLDER)
        self.app_dir = os.path.join(kit_dir, APP_FOLDER)
        self.watcher_dir, self.legacy_watcher_dir, self.ports = watcher_dir, legacy_watcher_dir, tuple(ports)

    def folder_pairs(self):
        """(old folder, new folder) for each move this kit needs, Claude atento's first (if it cannot move, the app folder
        stays where it is and the next run tries both again). Nothing without the kit's own felia/: a kit made after the
        rename (a test's temporary kit, a new install) never touches Claude atento's state outside it."""
        if not os.path.lexists(self.legacy_app_dir):
            return []
        pairs = [(self.legacy_app_dir, self.app_dir)]
        if self.legacy_watcher_dir and self.watcher_dir:
            pairs.insert(0, (self.legacy_watcher_dir, self.watcher_dir))
        return pairs


class Result:
    """What a run did: `moved` ((old, new) paths), `deleted` (rebuilt output) and the Claude atento sources converted."""

    def __init__(self, moved=None, deleted=None, converted_sources=0):
        self.moved, self.deleted, self.converted_sources = moved or [], deleted or [], converted_sources


# ---------------------------------------------------------------- the plan (reads only)
def plan_merge(source_dir, target_dir, relative=""):
    """What moving the contents of `source_dir` into `target_dir` takes: (moves, deletions, conflicts).

    moves: (source, target) renames. deletions: rebuilt output in `source_dir`. conflicts: relative paths that exist on
    both sides and are not two folders (those are merged entry by entry).
    """
    moves, deletions, conflicts = [], [], []
    for name in sorted(os.listdir(source_dir)):
        source, target = os.path.join(source_dir, name), os.path.join(target_dir, name)
        shown = f"{relative}{name}"
        if name in REBUILT_NAMES:
            deletions.append(source)
        elif not os.path.lexists(target):
            moves.append((source, target))
        elif name in REUSED_NAMES:
            deletions.append(source)
        elif _is_real_folder(source) and _is_real_folder(target):
            inner_moves, inner_deletions, inner_conflicts = plan_merge(source, target, f"{shown}/")
            moves += inner_moves
            deletions += inner_deletions
            conflicts += inner_conflicts
        else:
            conflicts.append(shown)
    return moves, deletions, conflicts


def legacy_sources(config):
    """The Claude atento sources of a config that still name their address with the old key."""
    return [source for source in config.get("fuentes", []) if isinstance(source, dict) and LEGACY_SOURCE_KEY in source]


def needs_migration(locations):
    """The kit still has its old app folder (felia/): this step has not run yet, or it was cut halfway."""
    return os.path.lexists(locations.legacy_app_dir)


PORT_NAMES = ("el servidor de Felia", "la puerta del celu de Felia")   # in the order of Locations.ports


def still_running(locations):
    """What of the old Felia is still running, each with the exact command that stops it (empty if nothing is).

    The ports count only while the old app folder exists (after the move, whatever listens there is Reloop), and the
    old Claude atento only while its old folder exists."""
    running = []
    if os.path.isdir(locations.legacy_app_dir):
        for index, port in enumerate(locations.ports):
            if _listens(port):
                pids = sorted(ff.listening_pids(port))
                how = "; ".join(ff.stop_process_command(pid) for pid in pids) or "cerrá el programa que lo usa o reiniciá la compu"
                who = PORT_NAMES[index] if index < len(PORT_NAMES) else "un programa"
                running.append(f"{who} en el puerto {port}" + (f" (PID {', '.join(map(str, pids))})" if pids else "") + f": {how}")
    if locations.legacy_watcher_dir and os.path.isdir(locations.legacy_watcher_dir):
        heartbeat = os.path.join(locations.legacy_watcher_dir, WATCHER_HEARTBEAT_FILE)
        if _modified_within(heartbeat, WATCHER_ALIVE_SECONDS):
            pid = _read_pid(heartbeat)
            how = ff.stop_process_command(pid) if pid else "reiniciá la compu"
            running.append("Claude atento de Felia" + (f" (PID {pid})" if pid else "") + f": {how}")
    return running


# ---------------------------------------------------------------- the move
def plan(locations):
    """What migrate would do, without doing it: ([(old folder, new folder, moves, deletions)], conflicts to show)."""
    plans, conflicts = [], []
    for old, new in locations.folder_pairs():
        if not os.path.isdir(old):
            continue
        moves, deletions, pair_conflicts = plan_merge(old, new) if os.path.isdir(new) else ([(old, new)], [], [])
        plans.append((old, new, moves, deletions))
        old_name, new_name = os.path.basename(old), os.path.basename(new)
        conflicts += [f"{old_name}/{path} (y {new_name}/{path})" for path in pair_conflicts]
    return plans, conflicts


def migrate(locations):
    """Moves what is still under the old name to Reloop's folders, once. Raises FolderMigrationError (with nothing
    touched) on a conflict or while the old Felia runs; a failure halfway says what moved and goes on next time."""
    plans, conflicts = plan(locations)
    if conflicts:
        raise FolderMigrationError(
            "folder_migration: Felia pasó a llamarse Reloop y estos archivos están en la carpeta vieja y en la nueva a la "
            "vez:\n  · " + "\n  · ".join(conflicts) + "\nNo moví nada. Decidí cuál conservás: sacá de una de las dos carpetas "
            "lo que no quieras (movelo a otro lado si dudás) y volvé a prender Reloop (python tools/reloop.py open).")
    running = still_running(locations) if plans else []
    if running:
        raise FolderMigrationError(
            "folder_migration: antes de pasar tus datos de Felia a Reloop hay que apagar lo que quedó prendido de Felia "
            "(si se mudan con eso andando, se rompe):\n  · " + "\n  · ".join(running) + "\nNo moví nada. Después volvé "
            "a prender Reloop: python tools/reloop.py open")
    result = Result()
    for old, new, moves, deletions in plans:
        _apply(old, new, moves, deletions, result)
    if plans and locations.watcher_dir:
        result.converted_sources = convert_watcher_sources(os.path.join(locations.watcher_dir, WATCHER_CONFIG_FILE))
    return result


def convert_watcher_sources(config_path):
    """Renames each Claude atento source's `felia` key to `url` in its config.json. Returns how many it converted."""
    config = read_json(config_path)
    sources = legacy_sources(config)
    for source in sources:
        address = source.pop(LEGACY_SOURCE_KEY)
        source.setdefault(SOURCE_KEY, address)
    if sources:
        temporary = config_path + ".tmp"
        with open(temporary, "w", encoding="utf-8") as handle:
            json.dump(config, handle, ensure_ascii=False, indent=1)
        os.replace(temporary, config_path)
    return len(sources)


def _apply(old, new, moves, deletions, result):
    done = []
    try:
        for source, target in moves:
            os.makedirs(os.path.dirname(target), exist_ok=True)
            os.rename(source, target)
            done.append(source)
            result.moved.append((source, target))
        for path in deletions:
            _delete(path)
            result.deleted.append(path)
        _remove_empty_folders(old)
    except OSError as error:
        moved = ", ".join(os.path.relpath(path, old) for path in done) or "nada"
        raise FolderMigrationError(
            f"folder_migration: no pude pasar {old} a {new} ({error}). Ya pasé: {moved}. Seguramente lo tiene abierto un "
            "programa de Felia que quedó prendido (la puerta del celu, Claude atento) o el explorador de archivos. "
            "Cerralo (o reiniciá la compu) y volvé a prender Reloop: sigue desde donde quedó.") from error


def _delete(path):
    """Deletes rebuilt output. A link (or a Windows junction) is removed itself, never what it points to."""
    if os.path.islink(path) or is_junction(path):
        if os.name == "nt" and os.path.isdir(path):
            os.rmdir(path)   # a folder link or junction: rmdir takes the link away and leaves its target alone
        else:
            os.unlink(path)
    elif os.path.isdir(path):
        shutil.rmtree(path)
    elif os.path.lexists(path):
        os.remove(path)


def _remove_empty_folders(root):
    """Removes `root` and the folders under it that are left empty (a folder with anything inside stays)."""
    if not os.path.isdir(root):
        return
    for base, folders, files in os.walk(root, topdown=False):
        if not os.listdir(base):
            os.rmdir(base)


def is_junction(path):
    try:
        return bool(os.lstat(path).st_file_attributes & 0x400) if os.name == "nt" else False   # FILE_ATTRIBUTE_REPARSE_POINT
    except (OSError, AttributeError):
        return False


def _is_real_folder(path):
    return os.path.isdir(path) and not os.path.islink(path) and not is_junction(path)


def _listens(port):
    try:
        socket.create_connection(("127.0.0.1", port), timeout=1).close()
        return True
    except OSError:
        return False


def _modified_within(path, seconds):
    try:
        return time.time() - os.path.getmtime(path) < seconds
    except OSError:
        return False


def _read_pid(path):
    try:
        with open(path, encoding="utf-8") as handle:
            return int(handle.read().strip())
    except (OSError, ValueError):
        return None


def read_json(path):
    try:
        with open(path, encoding="utf-8") as handle:
            data = json.load(handle)
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}
