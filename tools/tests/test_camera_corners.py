"""Measure the edge label and the source's own motion across every zoomed frame."""
import numpy as np
import pytest
from PIL import Image, ImageDraw

from editorial.geometry import FPS
from editorial.visual import DEFAULTS, compose

REPAIR = "CÓMO: revisá el punto de apoyo del zoom en tools/editorial/visual.py."
FRAME_COUNT = FPS + 1


def _source(size, corner):
    width, height = size
    for index in range(FRAME_COUNT):
        frame = Image.new("RGB", size, (20 + index, 15, 36))
        draw = ImageDraw.Draw(frame)
        # A vertical bar left of center shows that the footage continues to move.
        draw.rectangle((width * .33, height * .38, width * .34, height * .62), fill="white")
        if corner is not None:
            left = width - 55 if corner[0] else 5
            top = height - 31 if corner[1] else 4
            draw.rectangle((left, top, left + 49, top + 26), fill=(255, 217, 16))
            for offset in (9, 20, 31):
                draw.rectangle((left + offset, top + 5, left + offset + 5, top + 21), fill="navy")
        yield frame


def _render(frames, kind):
    camera = {"layer": "camera", "kind": kind, "start": 0, "end": 1, "strength": .9}
    report = {"events": [camera], "fps": FPS, "duration": FRAME_COUNT / FPS, "boxes": []}
    return np.asarray([np.asarray(frame) for frame in compose(frames, report, [], DEFAULTS)])


@pytest.mark.parametrize("size,corner,kind", [
    ((640, 360), (1, 0), "push"), ((640, 360), (0, 0), "pull"),
    ((360, 640), (1, 1), "pull"), ((360, 640), (0, 1), "push"),
])
def test_corner_graphic_survives_every_frame_of_a_moving_shot(size, corner, kind):
    width, height = size
    frames = _render(_source(size, corner), kind)
    yellow = (frames[..., 0] > 210) & (frames[..., 1] > 170) & (frames[..., 2] < 80)
    bounds, margins = [], []
    for index, mask in enumerate(yellow):
        y, x = np.where(mask)
        assert x.size and x.min() > 0 and y.min() > 0 and x.max() < width - 1 and y.max() < height - 1, (
            f"ERROR: el rótulo toca el borde en el cuadro {index}. POR QUÉ: se recorta parte de la imagen. {REPAIR}")
        bounds.append((np.ptp(x), np.ptp(y)))
        margins.append((width - x.max() if corner[0] else x.min(), height - y.max() if corner[1] else y.min()))
    assert np.max(np.abs(np.diff(margins, axis=0))) <= 1, (
        f"ERROR: saltó una esquina del rótulo entre cuadros. POR QUÉ: el zoom tiembla al cambiar de apoyo. {REPAIR}")
    assert np.min(bounds, axis=0).tolist() == [49, 26], (
        f"ERROR: el rótulo perdió tamaño. POR QUÉ: puede faltar una parte. {REPAIR}")
    bars = (frames[:, height // 2, :, 0] > 150).argmax(axis=1)
    assert np.ptp(bars) > 5 and bars[-1] == bars[0], (
        f"ERROR: faltó el gesto o su salida. POR QUÉ: proteger el rótulo no debe apagar la cámara. {REPAIR}")


def test_a_transient_flash_does_not_change_the_pivot():
    size = (640, 360)
    frames = list(_source(size, None))
    reference = _render(frames, "push")
    frames[0] = next(_source(size, (0, 1)))
    result = _render(frames, "push")
    assert np.array_equal(reference[1:], result[1:]), (
        f"ERROR: un objeto de un cuadro desplazó el zoom. POR QUÉ: el plano se desvía sin un rótulo persistente. {REPAIR}")


def test_cutaway_keeps_centered_zoom_and_corner_is_safe_again_on_return():
    size = (640, 360)
    frames = list(_source(size, (1, 0)))
    frames[5:16] = list(_source(size, None))[5:16]
    # b_roll's title, picture and caption margins are based on a centered zoom.
    reference = _render(list(_source(size, None)), "push")
    report = {"events": [{"layer": "camera", "kind": "push", "strength": .9, "start": 0, "end": 1}],
              "fps": FPS, "duration": FRAME_COUNT / FPS, "boxes": []}
    config = {**DEFAULTS, "b_roll": [{"start": 5 / FPS, "end": 16 / FPS}]}
    result = np.array(list(compose(frames, report, [], config)))
    assert np.array_equal(result[5:16, 180, :, 0] > 150, reference[5:16, 180, :, 0] > 150), (
        f"ERROR: la gráfica de la toma desplazó el apoyo. POR QUÉ: invade sus márgenes seguros. {REPAIR}")
    assert result[16, :, -1, 0].max() < 180, (
        f"ERROR: al volver se cortó la gráfica. POR QUÉ: se perdió su posición de referencia. {REPAIR}")


def test_first_visible_source_after_a_cutaway_determines_its_own_pivot():
    source = list(_source((640, 360), (0, 0)))
    for index in range(7):
        source[index] = next(_source((640, 360), None))
    report = {"events": [{"layer": "camera", "kind": "pull", "strength": .9, "start": 0, "end": 1}],
              "fps": FPS, "duration": FRAME_COUNT / FPS, "boxes": []}
    config = {**DEFAULTS, "b_roll": [{"start": 0, "end": .28}]}
    result = np.array(list(compose(source, report, [], config)))
    assert result[7:, 0, :, 0].max() < 180 and result[7:, :, 0, 0].max() < 180, (
        f"ERROR: zoom cortado tras el apoyo. POR QUÉ: el gesto empezó antes de verse el rótulo. {REPAIR}")
