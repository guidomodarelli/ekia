"""One way to measure a pause, for every decision that depends on it.

Two moments a fixed distance apart must give the same answer anywhere in the video. In binary, 1.32 - 1 is a bit more
than 0.32 and 2.32 - 2 a bit less. Whole milliseconds remove that difference before comparing.
"""
from .plan import MIN_GRAPHIC_SECONDS

MILLISECONDS = 1000
MIN_SCREEN_MS = round(MIN_GRAPHIC_SECONDS * MILLISECONDS)  # shorter than this, a shot or a return to camera is a flash
# A breath, a comma or the wait before an answer keep the same subject. From here on, a pause ends the reference.
REFERENCE_MS = 700
KEPT, CHANGED, UNRESOLVED = "kept", "changed", "unresolved"  # what happens to the subject from one shot to the next


def pause_ms(end, start):
    """Whole milliseconds between two moments. Exactly the limit already counts as reaching it: compare with <."""
    return round(start * MILLISECONDS) - round(end * MILLISECONDS)
