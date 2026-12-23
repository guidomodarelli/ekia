"""Check the shared frame operations against FFmpeg and Pillow, which define the look they replace."""
import subprocess
import threading

import cv2
import numpy as np
from PIL import Image, ImageDraw
import pytest

import ff
import raster
import render_cache

SIZE = WIDTH, HEIGHT = 96, 160
GRADE = "eq=contrast=1.10:brightness=-0.03:saturation=0.86,curves=all='0/0 0.5/0.45 1/0.94',colorbalance=rs=0.03:bh=-0.02"


@pytest.fixture(autouse=True)
def cache(tmp_path, monkeypatch):
    monkeypatch.setenv(render_cache.VARIABLE, str(tmp_path / "cache"))
    raster.color_table.cache_clear()


@pytest.fixture
def planar():
    """Smooth colors plus noise, so chroma and luma vary independently."""
    rng = np.random.default_rng(4)
    rows, columns = np.mgrid[:HEIGHT, :WIDTH]
    luma = np.clip(30 + rows + columns / 2 + rng.normal(0, 6, (HEIGHT, WIDTH)), 16, 235)
    chroma = [np.clip(128 + sign * (columns[::2, ::2] - WIDTH / 2) / 2, 16, 240) for sign in (1, -1)]
    return np.concatenate([plane.astype(np.uint8).ravel() for plane in (luma, *chroma)])


def convert(planar, filters):
    pixels = subprocess.run([
        ff.ffmpeg(), "-v", "error", "-f", "rawvideo", "-pix_fmt", "yuv420p", "-s", f"{WIDTH}x{HEIGHT}", "-i", "-",
        "-vf", ",".join(filter(None, ["setparams=colorspace=bt709:range=tv", "format=yuv444p", filters, "format=rgb24"])),
        "-f", "rawvideo", "-"], input=planar.tobytes(), capture_output=True, check=True).stdout
    return np.frombuffer(pixels, np.uint8).reshape(HEIGHT, WIDTH, 3).astype(int)


@pytest.mark.parametrize("filters", ["", GRADE])
def test_color_table_matches_ffmpeg_for_the_same_filters(planar, filters):
    rgba = raster.to_rgba(planar, SIZE, raster.color_table(filters))
    difference = np.abs(rgba[..., :3] - convert(planar, filters))
    assert difference.mean() < 1 and difference.max() <= 4 and (rgba[..., 3] == 255).all(), (
        f"ERROR: el color cambió ({difference.mean():.2f} de media, {difference.max()} de máximo). POR QUÉ: los reels "
        "tendrían otro tono. CÓMO: revisá color_table y to_rgba en tools/raster.py.")


def test_color_table_is_built_once_per_filter(monkeypatch):
    first = np.array(raster.color_table(GRADE)[:1000])
    raster.color_table.cache_clear()
    monkeypatch.setattr(raster.subprocess, "run", lambda *_, **__: pytest.fail(
        "ERROR: se volvió a calcular la tabla. POR QUÉ: cada proceso repetiría ese trabajo. "
        "CÓMO: revisá la caché de color_table en tools/raster.py."))
    assert np.array_equal(first, raster.color_table(GRADE)[:1000]), (
        "ERROR: la tabla guardada no es la que se calculó. POR QUÉ: el reel saldría con otros colores al repetirlo. "
        "CÓMO: revisá cómo se guarda color_table en tools/raster.py.")


def test_color_table_is_built_while_the_reel_is_prepared(monkeypatch):
    allowed, build = threading.Event(), raster._build_table

    def slow_build(filters):
        assert allowed.wait(30), (
            "ERROR: start_color_table no volvió hasta tener la tabla. POR QUÉ: el sonido y las poses esperarían sin necesidad. "
            "CÓMO: armala en otro hilo en tools/raster.py.")
        return build(filters)
    monkeypatch.setattr(raster, "_build_table", slow_build)
    wait_for_table = raster.start_color_table(GRADE)
    allowed.set()
    wait_for_table()
    raster.color_table.cache_clear()
    monkeypatch.setattr(raster, "_build_table", lambda _: pytest.fail(
        "ERROR: la tabla se armó otra vez. POR QUÉ: cada proceso del render repetiría ese trabajo. "
        "CÓMO: esperá a start_color_table antes de abrir los procesos."))
    raster.color_table(GRADE)


def test_a_failed_color_table_stops_the_render(monkeypatch):
    def broken(_):
        raise subprocess.CalledProcessError(1, "ffmpeg")
    monkeypatch.setattr(raster, "_build_table", broken)
    wait_for_table = raster.start_color_table(GRADE)
    with pytest.raises(subprocess.CalledProcessError):
        wait_for_table()


def test_vignette_matches_the_ffmpeg_filter(planar):
    rgba = raster.to_rgba(planar, SIZE, raster.color_table(""), raster.vignette(SIZE, np.pi / 4.6))
    difference = np.abs(rgba[..., :3] - convert(planar, "format=rgb24,vignette=PI/4.6"))
    assert difference.mean() < 1.2 and difference.max() <= 4, (
        f"ERROR: la viñeta cambió ({difference.mean():.2f} de media). POR QUÉ: cambiaría la luz de los bordes. "
        "CÓMO: revisá vignette en tools/raster.py.")


@pytest.mark.parametrize("coefficients", [(.9, 0, 4.3, 0, .9, 7.7), (.88, .05, 3, -.05, .88, 9)])
def test_affine_matches_pillow(planar, coefficients):
    rgba = raster.to_rgba(planar, SIZE, raster.color_table(""))
    expected = Image.fromarray(rgba[..., :3]).transform(SIZE, Image.Transform.AFFINE, coefficients, Image.Resampling.BILINEAR)
    difference = np.abs(raster.affine(rgba, coefficients)[..., :3].astype(int) - np.asarray(expected))[2:-2, 2:-2]
    assert difference.mean() < .7 and difference.max() <= 3, (
        f"ERROR: el encuadre se corrió ({difference.mean():.2f} de media). POR QUÉ: la cara y los textos anclados a ella "
        "no coincidirían. CÓMO: revisá el medio píxel de affine en tools/raster.py.")


@pytest.mark.parametrize("scale", [1.002, 1.05, 1.13])
def test_enlarging_keeps_the_detail_of_a_bicubic_camera(planar, scale):
    rgba = raster.to_rgba(planar, SIZE, raster.color_table(""))
    coefficients = (1 / scale, 0, 3.3, 0, 1 / scale, 5.6)
    matrix = np.float64([coefficients[:3], coefficients[3:]])
    matrix[:, 2] += (matrix[:, 0] + matrix[:, 1] - 1) / 2
    bicubic = cv2.warpAffine(rgba, matrix, SIZE, flags=cv2.INTER_CUBIC | cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_REPLICATE)
    sharp, soft = (np.abs(image.astype(int) - bicubic)[..., :3].mean()
                   for image in (raster.enlarge(rgba, coefficients), raster.affine(rgba, coefficients, border=None)))
    assert sharp < .6 and sharp < soft / 2, (
        f"ERROR: al ampliar, el cuadro se aparta {sharp:.2f} del bicúbico (el lineal, {soft:.2f}). POR QUÉ: el acercamiento se "
        "vería borroso o corrido. CÓMO: revisá enlarge en tools/raster.py.")
    assert (raster.enlarge(rgba, coefficients)[..., 3] == 255).all(), (
        "ERROR: el cuadro ampliado quedó con transparencia. POR QUÉ: los textos se mezclarían mal encima. "
        "CÓMO: revisá el alfa de enlarge en tools/raster.py.")


def test_canvas_draws_directly_on_the_frame():
    frame = np.full((HEIGHT, WIDTH, 4), 255, np.uint8)
    canvas = raster.canvas(frame)
    ImageDraw.Draw(canvas).rectangle((10, 20, 30, 40), fill=(200, 10, 20, 255))
    canvas.alpha_composite(Image.new("RGBA", (8, 8), (0, 255, 0, 255)), (50, 60))
    canvas.paste((1, 2, 3), (0, 0, 4, 4))
    assert [tuple(frame[y, x]) for x, y in ((20, 30), (52, 62), (1, 1))] == [
        (200, 10, 20, 255), (0, 255, 0, 255), (1, 2, 3, 255)], (
        "ERROR: Pillow dibujó en una copia. POR QUÉ: el video saldría sin textos ni gráficos. "
        "CÓMO: revisá canvas en tools/raster.py.")


def test_pixels_returns_what_was_drawn_and_not_the_original_frame_of_a_copy():
    frame = np.zeros((HEIGHT, WIDTH, 4), np.uint8)
    image = raster.canvas(frame)
    changed = image.copy()
    ImageDraw.Draw(changed).rectangle((10, 10, 20, 20), fill=(255, 0, 0, 255))
    assert raster.pixels(image) is frame and tuple(raster.pixels(changed)[15, 15]) == (255, 0, 0, 255), (
        "ERROR: se leen los píxeles de otra imagen. POR QUÉ: el reel sale sin lo que se dibujó sobre una copia. "
        "CÓMO: revisá canvas y pixels en tools/raster.py.")


def test_the_edge_can_repeat_instead_of_showing_black():
    white = np.full((HEIGHT, WIDTH, 4), 255, np.uint8)
    shift = (1, 0, -8, 0, 1, 0)   # leaves 8 columns without a source
    assert raster.affine(white, shift)[80, 2, 0] == 0 and raster.affine(white, shift, border=None)[80, 2, 0] == 255, (
        "ERROR: el borde del cuadro no se completa. POR QUÉ: el acercamiento deja una línea negra al costado. "
        "CÓMO: revisá border en affine, en tools/raster.py.")
