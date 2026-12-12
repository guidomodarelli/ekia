"""Áreas de trabajo en píxeles con borde derecho e inferior exclusivos."""

FPS = 25
VERTICAL = (1080, 1920)
HORIZONTAL = (1920, 1080)
FRAME_SIZES = {"vertical": VERTICAL, "horizontal": HORIZONTAL}
SIDE_MARGIN = 130
TOP_MARGIN = 215
BUTTONS_TOP = 900
BUTTONS_LEFT = 845
CAPTION_TOP = 1460
LANDSCAPE_INSET = 0.05


def safe_bounds(width, height, y_bottom):
    """A partir de la fila de botones, dejar más aire a la derecha del reel."""
    if width >= height:
        x, y = width * LANDSCAPE_INSET, height * LANDSCAPE_INSET
        return x, y, width - x, height - y
    scale_x, scale_y = width / VERTICAL[0], height / VERTICAL[1]
    right = BUTTONS_LEFT if y_bottom > BUTTONS_TOP * scale_y else VERTICAL[0] - SIDE_MARGIN
    return SIDE_MARGIN * scale_x, TOP_MARGIN * scale_y, right * scale_x, CAPTION_TOP * scale_y
