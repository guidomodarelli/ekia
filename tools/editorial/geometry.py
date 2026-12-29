"""Áreas de trabajo en píxeles con borde derecho e inferior exclusivos."""

from decimal import Decimal
from math import ceil

FPS = 25
MIN_MOTION_FRAMES = 3
MIN_INK_SECONDS = 0.2  # Caption reading time shared by the renderer and the kinetic review.
VERTICAL = (1080, 1920)
HORIZONTAL = (1920, 1080)
FRAME_SIZES = {"vertical": VERTICAL, "horizontal": HORIZONTAL}
SIDE_MARGIN = 130
TOP_MARGIN = 215
BUTTONS_TOP = 900
BUTTONS_LEFT = 845
CAPTION_TOP = 1460
LANDSCAPE_INSET = 0.05


def frame_range(start, end, duration, fps):
    """Conservar la fracción decimal del JSON. En binario 0.28 × 25 da 7.000000000000001."""
    first = ceil(Decimal(str(start)) * fps)
    stop = min(ceil(Decimal(str(end)) * fps), round(duration * fps))
    return first, stop


def safe_bounds(width, height, y_bottom):
    """A partir de la fila de botones, dejar más aire a la derecha del reel."""
    if width >= height:
        x, y = width * LANDSCAPE_INSET, height * LANDSCAPE_INSET
        return x, y, width - x, height - y
    scale_x, scale_y = width / VERTICAL[0], height / VERTICAL[1]
    right = BUTTONS_LEFT if y_bottom > BUTTONS_TOP * scale_y else VERTICAL[0] - SIDE_MARGIN
    return SIDE_MARGIN * scale_x, TOP_MARGIN * scale_y, right * scale_x, CAPTION_TOP * scale_y


def in_safe_area(box, width, height):
    """Whether nothing of the box is under the clock, the buttons or the description of the network."""
    right, bottom = box["x"] + box["width"], box["y"] + box["height"]
    left_bound, top_bound, right_bound, bottom_bound = safe_bounds(width, height, bottom)
    return left_bound <= box["x"] < right <= right_bound and top_bound <= box["y"] < bottom <= bottom_bound


def boxes_overlap(first, second):
    return (first["x"] < second["x"] + second["width"] and second["x"] < first["x"] + first["width"]
            and first["y"] < second["y"] + second["height"] and second["y"] < first["y"] + first["height"])
