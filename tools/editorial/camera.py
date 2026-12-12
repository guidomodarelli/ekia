"""Hold the same pivot throughout a camera gesture when an edge graphic is part of the source."""
from collections import deque
from itertools import islice

import numpy as np

CENTER = (0.5, 0.5)
SAMPLE_FRAMES = 3
CORNER_SHARE = .125
EDGE_CONTRAST = 60  # luminance steps on a 0–255 scale
MIN_EDGE_SHARE = .45  # stable pixels in each direction, relative to the shorter ROI side


def frame_windows(frames):
    """Look ahead at the original pixels without waiting for a full shot or caching the video."""
    reader = iter(frames)
    window = deque(islice(reader, SAMPLE_FRAMES))
    while window:
        yield window
        window.popleft()
        window.extend(islice(reader, 1))


def corner_pivot(window):
    """Choose the strongest corner with fixed lettering-like edges in both directions."""
    if len(window) < SAMPLE_FRAMES:
        return CENTER
    width, height = window[0].size
    span_x = round(width * CORNER_SHARE)
    span_y = round(height * CORNER_SHARE)
    best_score = min(span_x, span_y) * MIN_EDGE_SHARE
    pivot = CENTER
    for right, bottom in ((0, 0), (1, 0), (0, 1), (1, 1)):
        x = right * (width - span_x)
        y = bottom * (height - span_y)
        bounds = (x, y, x + span_x, y + span_y)
        corner = np.asarray([np.asarray(frame.crop(bounds).convert("L")) for frame in window], dtype=np.int16)
        score = min(np.count_nonzero(np.all(np.abs(np.diff(corner, axis=axis)) >= EDGE_CONTRAST, axis=0))
                    for axis in (1, 2))
        if score > best_score:
            pivot, best_score = (right, bottom), score
    return pivot
