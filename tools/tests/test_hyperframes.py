"""Exercise the real local compositor with a tiny transparent animation."""
import os
from pathlib import Path
import tempfile
import unittest
import pytest

from PIL import Image
import hyperframes


class HyperFramesTests(unittest.TestCase):
    def test_browserless_mode(self):
        previous = os.environ.get("EKIA_HYPERFRAMES")
        try:
            os.environ["EKIA_HYPERFRAMES"] = "off"
            self.assertFalse(hyperframes.available())
        finally:
            if previous is None:
                os.environ.pop("EKIA_HYPERFRAMES")
            else:
                os.environ["EKIA_HYPERFRAMES"] = previous

    def test_transparent_motion(self):
        if not hyperframes.available():
            self.skipTest("HyperFrames no está instalado")
        with tempfile.TemporaryDirectory() as folder:
            paths = hyperframes.render_frames(
                Path(folder), width=160, height=90, frames=5, fps=25,
                markup='<div id="tile"></div>',
                css='#tile{width:20px;height:20px;background:red}',
                script='timeline.to("#tile",{x:100,duration:0.2,ease:"none"},0);')
            self.assertEqual(len(paths), 5)
            for index, path in enumerate(paths):
                with Image.open(path) as image:
                    self.assertEqual(image.size, (160, 90))
                    self.assertEqual(image.getpixel((10 + index * 20, 10)), (255, 0, 0, 255))
                    self.assertEqual(image.getpixel((145, 80))[3], 0)

    def test_animation_failure_is_not_published_as_an_empty_layer(self):
        if not hyperframes.available():
            self.skipTest("HyperFrames no está instalado")
        with tempfile.TemporaryDirectory() as folder, self.assertRaisesRegex(RuntimeError, "Falló HyperFrames"):
            hyperframes.render_frames(Path(folder), width=160, height=90, frames=1, fps=25,
                                      markup="", css="", script="throw new Error('invalid scene');")


def test_incomplete_installation(tmp_path, monkeypatch):
    monkeypatch.setenv("HYPERFRAMES_BROWSER_PATH", str(tmp_path / "missing"))
    monkeypatch.setenv("EKIA_HYPERFRAMES", "auto")
    assert not hyperframes.available(), (
        "ERROR: se habilitó un navegador ausente. POR QUÉ: fallaría el render. "
        "CÓMO: revisá available() en tools/hyperframes/__init__.py.")
    monkeypatch.setenv("EKIA_HYPERFRAMES", "on")
    with pytest.raises(RuntimeError, match="Chromium"):
        hyperframes.available()
