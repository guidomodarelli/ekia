"""Exercise the real local compositor with a tiny transparent animation."""
import io
import os
from pathlib import Path
import tempfile
import unittest
import pytest

from PIL import Image
import hyperframes
import render_cache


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


def test_cells_keep_their_own_pose_order_and_size_and_are_reused(tmp_path, monkeypatch):
    if not hyperframes.available():
        pytest.skip("HyperFrames no está instalado")
    monkeypatch.setenv(render_cache.VARIABLE, str(tmp_path / "cache"))
    calls = []
    original = hyperframes._capture_sheets
    monkeypatch.setattr(hyperframes, "_capture_sheets", lambda page, size, count, *rest: calls.append(count)
                        or original(page, size, count, *rest))
    # More than one page, with mixed sizes, so packing has to reorder them.
    cells = [hyperframes.Cell(120 + 40 * (number % 3), 500, '<div class="tile" id="tile@cell@"></div>', {"x": number}) for number in range(60)]
    options = dict(css=".tile{width:10px;height:20px;background:rgb(0,80,200)}",
                   pose="gsap.timeline({paused:true}).to(document.getElementById('tile'+node.dataset.cell),{x:100,duration:100,ease:'none'}).time(state.x);")

    def check(layers):
        for number, (cell, layer) in enumerate(zip(cells, layers, strict=True)):
            with Image.open(io.BytesIO(layer)) as image:
                assert image.size == (cell.width, cell.height) and image.getbbox() == (number, 0, number + 10, 20), (
                    f"ERROR: la pose {number} salió corrida o de otra celda. POR QUÉ: una palabra mostraría otra imagen. "
                    "CÓMO: revisá render_cells en tools/hyperframes/__init__.py.")
                assert image.getpixel((number + 5, 10)) == (0, 80, 200, 255), (
                    "ERROR: la pose cambió de color. POR QUÉ: los textos y gráficos saldrían con otro tono. "
                    "CÓMO: revisá render_cells en tools/hyperframes/__init__.py.")

    check(hyperframes.render_cells(cells, **options))
    assert len(calls) == 1 and calls[0] < 10, (
        "ERROR: cada pose pidió su propia captura. POR QUÉ: preparar los textos tarda más que dibujar el reel. "
        "CÓMO: revisá _pack en tools/hyperframes/__init__.py.")
    check(hyperframes.render_cells(cells, **options))
    assert len(calls) == 1, ("ERROR: se volvió a abrir Chromium para las mismas poses. POR QUÉ: cada corrección espera de más. "
                             "CÓMO: revisá la caché de render_cells en tools/hyperframes/__init__.py.")


@pytest.mark.parametrize("pose,reason", [
    ("throw new Error('broken pose');", "broken pose"),
    ("node.innerHTML = '<img src=\"data:image/png;base64,AAAA\">';", "imagen"),
])
def test_a_pose_that_cannot_be_drawn_is_never_a_blank_layer(tmp_path, monkeypatch, pose, reason):
    if not hyperframes.available():
        pytest.skip("HyperFrames no está instalado")
    monkeypatch.setenv(render_cache.VARIABLE, str(tmp_path / "cache"))
    with pytest.raises(RuntimeError, match=reason):
        hyperframes.render_cells([hyperframes.Cell(100, 100, "<p>hola</p>", {})], css="", pose=pose)
    assert not list((tmp_path / "cache").rglob("*.png")), (
        "ERROR: quedó guardada una pose que falló. POR QUÉ: todos los renders siguientes mostrarían ese hueco. "
        "CÓMO: revisá render_cells en tools/hyperframes/__init__.py.")


def test_the_browser_is_located_once_and_again_when_it_is_gone(tmp_path, monkeypatch):
    """Asking Node costs a quarter of a second, more than the rest of a repeated render takes to start."""
    monkeypatch.delenv("HYPERFRAMES_BROWSER_PATH", raising=False)
    if not hyperframes.available():
        pytest.skip("HyperFrames no está instalado")
    monkeypatch.setenv(render_cache.VARIABLE, str(tmp_path / "cache"))
    asked, run = [], hyperframes.subprocess.run
    monkeypatch.setattr(hyperframes.subprocess, "run", lambda *a, **options: asked.append(a) or run(*a, **options))

    def locate():
        hyperframes._local_runtime.cache_clear()   # another process
        asked.clear()
        return hyperframes._local_runtime(), len(asked)
    first, again = locate(), locate()
    saved, = (tmp_path / "cache").glob("browser-*")
    saved.write_text(str(tmp_path / "uninstalled"), encoding="utf8")
    moved = locate()
    hyperframes._local_runtime.cache_clear()
    assert (first[1], again[1], moved[1]) == (1, 0, 1) and first[0] == again[0] == moved[0], (
        f"ERROR: consultas a Node: {first[1]}, {again[1]} al repetir y {moved[1]} con el navegador borrado; respuestas "
        f"{first[0]}, {again[0]} y {moved[0]}. POR QUÉ: preguntar de más frena cada corrección y no preguntar deja al reel sin "
        "animaciones. CÓMO: revisá _local_runtime en tools/hyperframes/__init__.py.")
