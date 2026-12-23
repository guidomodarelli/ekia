"""Pieces of a render that cost time and can be reused: color tables, animated layers, finished segments.

The key of each piece includes everything that defines it, so an entry never goes stale: another input is another key.
Deleting the folder only makes the next render slower."""
import hashlib
import os
from pathlib import Path
import tempfile

VARIABLE = "EKIA_RENDER_CACHE"
MAX_BYTES = 4 << 30
UNFINISHED = ".unfinished"
READ_WHOLE_BYTES = 4 << 20


def folder():
    return Path(os.environ.get(VARIABLE) or Path.home() / ".cache" / "ekia-render")


def key(*parts):
    """A name for these parts (text or bytes). Each one is framed by its length, so «ab» + «c» is not «a» + «bc»."""
    digest = hashlib.sha256()
    for part in parts:
        data = part if isinstance(part, bytes) else str(part).encode()
        digest.update(f"{len(data)}:".encode() + data)
    return digest.hexdigest()[:40]


def identity(path):
    """The content of a file, or the date of a big one: writing the same picture again is not a change."""
    status = os.stat(path)
    version = hashlib.sha256(Path(path).read_bytes()).hexdigest() if status.st_size <= READ_WHOLE_BYTES else status.st_mtime_ns
    return f"{os.path.abspath(path)}|{status.st_size}|{version}"


def path(kind, name, suffix):
    return folder() / f"{kind}-{name}{suffix}"


def publish(target, write):
    """write(temporary path) and then rename: an interrupted run or two at once never leave a broken entry."""
    target.parent.mkdir(parents=True, exist_ok=True)
    handle, name = tempfile.mkstemp(dir=target.parent, suffix=UNFINISHED)
    os.close(handle)
    temporary = Path(name)
    try:
        write(temporary)
        os.replace(temporary, target)
    except PermissionError:
        # On Windows another process may be reading the same finished entry.
        if not target.exists():
            raise
    finally:
        temporary.unlink(missing_ok=True)


def touch(entry):
    """Mark an entry as used. False if it does not exist."""
    try:
        os.utime(entry)
    except (FileNotFoundError, NotADirectoryError):
        return False
    return True


def read(entry):
    return entry.read_bytes() if touch(entry) else None


def prune(limit=MAX_BYTES):
    """Keep the most recently used entries within the limit."""
    entries = []
    for entry in folder().glob("*"):
        try:
            status = entry.stat()
        except FileNotFoundError:
            continue   # another render pruned it
        entries.append((status.st_mtime, status.st_size, entry))
    total = 0
    for _, size, entry in sorted(entries, reverse=True):
        total += size
        if total > limit:
            try:
                entry.unlink(missing_ok=True)
            except PermissionError:
                pass   # Windows keeps an entry that another render has open
