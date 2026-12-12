"""Camera amplitude applies at composition time, independently from text, graphics and audio."""
import numpy as np
import pytest
from PIL import Image, ImageDraw

from editorial.plan import build_plan
from editorial.visual import DEFAULTS, compose


def _measure(zoom):
    editorial = {} if zoom is None else {"zoom": zoom}
    config = {**DEFAULTS, "editorial": editorial}
    words = [{"word": "Error", "start": 0, "end": 1.2}]
    plan = build_plan(words, 1.2, config)
    report = {"events": plan, "fps": 25, "duration": 1.2, "boxes": []}
    source = Image.new("RGB", (540, 960), "black")
    ImageDraw.Draw(source).rectangle((90, 0, 98, 959), fill="white")
    stripe = []
    overlays = []
    for frame in compose((source.copy() for _ in range(14)), report, words, config):
        pixels = np.asarray(frame)
        stripe.append(np.argmax(pixels[300, :, 0] > 120))
        overlays.append(pixels[540:, 120:].copy())
    return np.ptp(stripe), overlays, report


def test_zoom_reduces_only_camera_amplitude():
    initial, overlays, report = _measure(None)
    reduced, small_overlays, reduced_report = _measure(.5)
    assert 1 <= reduced < initial and reduced == pytest.approx(initial / 2, abs=1), (
        f"ERROR: el zoom pasó de {initial} a {reduced} px. POR QUÉ: la preferencia de cámara no se aplicó sola. "
        "CÓMO: escalá el desplazamiento de cámara en tools/editorial/visual.py.")
    assert np.array_equal(overlays, small_overlays) and report == reduced_report, (
        "ERROR: cambió otra capa con el zoom. POR QUÉ: el acento del texto, gráfico o sonido se alteró. "
        "CÓMO: mantené intacto el plan al componer en tools/editorial/visual.py.")


def test_subpixel_zoom_is_not_reported_as_visible_motion():
    _, _, report = _measure(.001)
    assert not report["camera_motion"], (
        "ERROR: se contó un zoom menor a un píxel. POR QUÉ: la entrega pasaría sin movimiento visible. "
        "CÓMO: usá la amplitud final para medir el encuadre en tools/editorial/visual.py.")


@pytest.mark.parametrize("zoom", [0, -1, 1.001, True, "0.3", float("nan")])
def test_zoom_rejects_invalid_amplitude(zoom):
    with pytest.raises(ValueError, match="zoom"):
        _measure(zoom)
