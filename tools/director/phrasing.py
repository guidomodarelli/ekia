"""Bound the local model's context without losing absolute word or clause positions."""

WINDOW_SIZE = 20
SYNOPSIS_SIZE = WINDOW_SIZE * 2
SUSPENDED_ENDS = ("...", "…", ",", ":", "—")


def synopsis_indices(length):
    """Preserve both ends and sample the middle of long videos in chronological order."""
    if length <= SYNOPSIS_SIZE:
        return range(length)
    return [round(index * (length - 1) / (SYNOPSIS_SIZE - 1)) for index in range(SYNOPSIS_SIZE)]


def windows(items):
    for start in range(0, len(items), WINDOW_SIZE):
        yield range(start, min(start + WINDOW_SIZE, len(items)))
