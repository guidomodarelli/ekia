"""Top-level painters: the worker processes import them by name."""
import os

import numpy as np

LOG = "SEGMENT_PAINTERS_LOG"


def luma(job, indexes, frames, emit):
    """Each output frame is a flat gray with the brightness of its source frame."""
    seen = []
    for index, planar in zip(indexes, frames, strict=True):
        level = int(planar[:job["luma"]].mean())
        seen.append((index, level))
        emit(np.full((job["height"], job["width"], 4), level, np.uint8))
    return seen


def crash(job, indexes, frames, emit):
    os._exit(7)


def logged(job, indexes, frames, emit):
    with open(os.environ[LOG], "a") as stream:
        stream.write(f"{indexes[0]}\n")
    return luma(job, indexes, frames, emit)


def forbidden(job, indexes, frames, emit):
    """Fails with a system error of its own while the encoder waits for frames."""
    emit(np.zeros((job["height"], job["width"], 4), np.uint8))
    raise PermissionError("no se puede escribir la caché")
