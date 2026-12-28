"""Read only an operator-selected, isolated delivery. Never use paths supplied by a task."""
from contextlib import contextmanager
from hashlib import file_digest
import os
import stat

from runner import decode_document

ROOT_VARIABLE = 'QUALITY_DELIVERY_ROOT'


class Unavailable(Exception):
    """No part of an incomplete delivery may be treated as verified."""


@contextmanager
def directory(name, parent=None):
    descriptor = os.open(name, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=parent)
    try:
        yield descriptor
    finally:
        os.close(descriptor)


def identity(details):
    return (details.st_dev, details.st_ino, details.st_size, details.st_mtime_ns, details.st_ctime_ns)


def read_file(parent, name, *, document=False):
    """Avoid links, devices and blocking reads. Fail if the file changes during inspection."""
    before = os.stat(name, dir_fd=parent, follow_symlinks=False)
    if not stat.S_ISREG(before.st_mode) or before.st_nlink != 1:
        raise Unavailable
    descriptor = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=parent)
    with os.fdopen(descriptor, 'rb') as stream:
        if identity(os.fstat(descriptor)) != identity(before):
            raise Unavailable
        if document:
            try:
                result = decode_document(stream.read().decode('utf-8'))
            except UnicodeDecodeError:
                result = None
        else:
            result = file_digest(stream, 'sha256').hexdigest()
        if identity(os.fstat(descriptor)) != identity(before):
            raise Unavailable
    if identity(os.stat(name, dir_fd=parent, follow_symlinks=False)) != identity(before):
        raise Unavailable
    return result


def inventory(folder, prefix=''):
    """Enumerate the selected files, so a missing or undeclared input cannot disappear silently."""
    before = os.fstat(folder)
    for name in os.listdir(folder):
        path = prefix + name
        details = os.stat(name, dir_fd=folder, follow_symlinks=False)
        if stat.S_ISDIR(details.st_mode):
            with directory(name, folder) as child:
                if identity(os.fstat(child)) != identity(details):
                    raise Unavailable
                yield from inventory(child, path + '/')
        else:
            yield path, read_file(folder, name)
    if identity(os.fstat(folder)) != identity(before):
        raise Unavailable


def observe():
    """Require a trusted local root, independent of the JSON being checked."""
    root = os.environ.get(ROOT_VARIABLE)
    if (not root or not os.path.isabs(root) or os.open not in os.supports_dir_fd
            or os.listdir not in os.supports_fd or not hasattr(os, 'O_NOFOLLOW')):
        raise Unavailable
    try:
        with directory(root) as folder:
            baseline = read_file(folder, 'previous.json', document=True)
            with directory('files', folder) as files:
                measured = dict(inventory(files))
        return baseline, measured
    except (OSError, RecursionError) as error:
        raise Unavailable from error
