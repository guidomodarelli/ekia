"""Exercise a real title, caption and graphic on the video time grid."""
import os

import pytest
from PIL import Image

from editorial.visual import DEFAULTS, compose
from editorial.geometry import FPS


@pytest.mark.parametrize("mode,expected", [("off", "pillow"), ("on", "hyperframes")])
def test_overlay_backend_keeps_caption_and_graphic_in_safe_boxes(mode, expected, monkeypatch):
    if mode == "on" and os.getenv("EKIA_HYPERFRAMES") != "on":
        pytest.skip("Activá EKIA_HYPERFRAMES=on para verificar Chromium.")
    monkeypatch.setenv("EKIA_HYPERFRAMES", mode)
    report = {"duration": .4, "fps": FPS, "width": 1080, "height": 1920, "boxes": [], "events": [
        {"layer": "text", "kind": "caption", "word_index": 0, "start": 0, "end": .4, "strength": .8},
        {"layer": "graphic", "kind": "check", "start": 0, "end": .4, "strength": .8},
    ]}
    source = (Image.new("RGB", (1080, 1920)) for _ in range(10))
    words = [{"word": "<Sí>", "start": 0, "end": .4}]
    frames = list(compose(source, report, words, {**DEFAULTS, "hook": ["La *clave*"]}))
    assert report.get("overlay_engine") == expected, (
        f"ERROR: se esperaba {expected}. POR QUÉ: no se verificó el motor solicitado. "
        "CÓMO: revisá EKIA_HYPERFRAMES en tools/hyperframes/__init__.py.")
    assert len(report["boxes"]) == 3, (
        "ERROR: faltan capas. POR QUÉ: no se pueden controlar las zonas seguras. "
        "CÓMO: revisá tools/editorial/visual.py.")
    for box in report["boxes"]:
        x, y = box["x"], box["y"]
        crop = frames[5].crop((x, y, x + box["width"], y + box["height"]))
        if box["layer"] == "text":
            assert frames[-1].crop((x, y, x + box["width"], y + box["height"])).getbbox(), (
                "ERROR: falta la última palabra. POR QUÉ: se cortó antes del fin de su intervalo. "
                "CÓMO: revisá el redondeo en tools/editorial/web_layers.py.")
        assert crop.getbbox() is not None, (
            f"ERROR: la capa {box['layer']} está vacía. POR QUÉ: se perdió contenido en el render. "
            "CÓMO: revisá la línea de tiempo en tools/editorial/web_layers.py.")


def test_a_word_grows_from_its_first_frame(monkeypatch):
    if os.getenv("EKIA_HYPERFRAMES") != "on":
        pytest.skip("Activá EKIA_HYPERFRAMES=on para verificar Chromium.")
    report = {"duration": .8, "fps": FPS, "width": 1080, "height": 1920, "boxes": [], "events": [
        {"layer": "text", "kind": "caption", "word_index": 0, "start": 0, "end": .8, "strength": .8}]}
    source = (Image.new("RGB", (1080, 1920)) for _ in range(20))
    words = [{"word": "problema", "start": 0, "end": .8}]
    widths = [(box := frame.getbbox())[2] - box[0] for frame in compose(source, report, words, DEFAULTS)]
    assert widths[0] < 0.9 * widths[10] and widths[0] <= widths[1] <= widths[2], (
        f"ERROR: los anchos de la palabra al entrar son {widths[:4]} y en reposo {widths[10]}. "
        "POR QUÉ: aparece entera, se achica y vuelve a crecer: se ve un parpadeo en cada palabra. "
        "CÓMO: revisá el estado inicial de la entrada en poses, en tools/editorial/web_layers.py.")
