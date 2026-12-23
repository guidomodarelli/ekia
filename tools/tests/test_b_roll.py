"""El apoyo cambia el plano sin mover los cortes de la toma ni reemplazar el audio."""
import json
from pathlib import Path
import subprocess
import sys

from PIL import Image
import numpy as np
import pytest

import ff
import reel


@pytest.fixture(scope="module")
def materials(tmp_path_factory):
    folder = tmp_path_factory.mktemp("materials")
    image = folder / "slide.png"
    Image.new("RGB", (160, 80), "red").save(image)
    source = folder / "person.mp4"
    clip = folder / "illustration.mp4"
    for path, color, frequency, duration in [(source, "blue", 440, 1.8), (clip, "lime", 880, 0.48)]:
        subprocess.run([
            ff.ffmpeg(), "-v", "error", "-f", "lavfi", "-i", f"color=c={color}:s=180x320:d={duration}",
            "-f", "lavfi", "-i", f"sine=frequency={frequency}:duration={duration}",
            "-c:v", "libx264", "-c:a", "aac", str(path),
        ], check=True)
    words = folder / "person.words.json"
    words.write_text(json.dumps([{"word": "Muestra", "start": 0, "end": 1.65}]))
    return {"input": str(source), "words": str(words), "b_roll": [
        {"start": 0.2, "end": 0.8, "path": str(image)},
        {"start": 0.8, "end": 1.28, "path": str(clip)},
    ]}


def _run(config, folder):
    path = folder / "config.json"
    path.write_text(json.dumps(config))
    return subprocess.run([sys.executable, reel.__file__, str(path)], text=True, capture_output=True)


def test_image_then_clip_then_original_with_same_voice(materials, tmp_path):
    output = tmp_path / "result.mp4"
    result = _run({**materials, "output": str(output)}, tmp_path)
    assert result.returncode == 0, (
        "ERROR: falló la exportación con imagen y clip. POR QUÉ: no se puede verificar el montaje. "
        f"CÓMO: revisá la decodificación en tools/reel.py. {result.stderr}"
    )
    pixels = subprocess.check_output([
        ff.ffmpeg(), "-v", "error", "-i", str(output), "-vf", "scale=270:480",
        "-pix_fmt", "rgb24", "-f", "rawvideo", "-",
    ])
    frames = np.frombuffer(pixels, dtype=np.uint8).reshape(-1, 480, 270, 3)
    for index, color in [(4, 2), (5, 0), (19, 0), (20, 1), (31, 1), (32, 2)]:
        assert frames[index, 200, 130, color] > 200, (
            f"ERROR: plano incorrecto en cuadro {index}. POR QUÉ: se perdió el apoyo. "
            "CÓMO: revisá los intervalos de b_roll en tools/editorial/b_roll.py."
        )
    red = (frames[:, :, :, 0] > 180) & (frames[:, :, :, 1] < 70)
    y, x = np.where(red[10])
    assert np.ptp(x) / np.ptp(y) == pytest.approx(2, abs=0.05), (
        "ERROR: la imagen perdió su proporción 2 a 1. POR QUÉ: el apoyo se deforma. "
        "CÓMO: revisá el ajuste al lienzo en tools/editorial/b_roll.py."
    )
    assert x.min() >= 32 and x.max() <= 237, (
        "ERROR: la imagen sale del margen lateral. POR QUÉ: la interfaz puede taparla. "
        "CÓMO: reservá espacio para el zoom en tools/editorial/b_roll.py."
    )
    assert red[10].sum() > red[19].sum(), (
        "ERROR: el apoyo quedó sin cambio de escala. POR QUÉ: se perdió el movimiento del plano. "
        "CÓMO: aplicá la cámara al montaje en tools/editorial/visual.py."
    )
    assert (frames[10, 330:360, :].min(axis=2) > 200).any(), (
        "ERROR: no se ve el subtítulo sobre el apoyo. POR QUÉ: se pierde lo dicho al mirar sin sonido. "
        "CÓMO: componé el texto sobre la imagen en tools/editorial/visual.py."
    )
    audio = subprocess.check_output([
        ff.ffmpeg(), "-v", "error", "-i", str(output), "-ac", "1", "-ar", "48000", "-f", "f32le", "-",
    ])
    samples = np.frombuffer(audio, dtype="<f4")
    for start in [0.3, 0.9, 1.35]:
        position = round(start * 48000)
        dominant_hz = np.abs(np.fft.rfft(samples[position:position + 9600])).argmax() * 5
        assert dominant_hz == 440, (
            f"ERROR: la frecuencia dominante a los {start} s es {dominant_hz} Hz. POR QUÉ: se perdió el tono original de 440 Hz. "
            "CÓMO: revisá la pista elegida en tools/reel.py."
        )


@pytest.mark.parametrize("problem", ["missing", "broken", "short", "overlap", "outside", "subframe"])
def test_invalid_b_roll_fails_before_writing(materials, tmp_path, problem):
    first, second = [entry.copy() for entry in materials["b_roll"]]
    if problem == "missing":
        first["path"] = str(tmp_path / "absent.png")
    elif problem == "broken":
        broken = tmp_path / "broken.mov"
        broken.write_bytes(b"broken")
        first["path"] = str(broken)
    elif problem == "short":
        second["end"] = 1.7
    elif problem == "overlap":
        first["end"] = 0.84
    elif problem == "outside":
        first["start"] = -0.1
    elif problem == "subframe":
        first.update(start=0.205, end=0.207)
    output = tmp_path / "result.mp4"
    result = _run({**materials, "b_roll": [first, second], "output": str(output)}, tmp_path)
    assert result.returncode != 0 and "b_roll" in result.stderr and not output.exists(), (
        f"ERROR: se aceptó un apoyo inválido ({problem}). POR QUÉ: la ilustración se pierde. "
        "CÓMO: revisá validate en tools/editorial/b_roll.py."
    )


@pytest.mark.parametrize("resource", ["b_roll", "music", "words"])
def test_no_input_can_be_overwritten(materials, tmp_path, resource):
    output = tmp_path / "material.mp4"
    config = {**materials, "output": str(output)}
    if resource == "words":
        target = output.with_suffix(".words.json")
        target.write_bytes(Path(config["words"]).read_bytes() + b"\n")
        config["words"] = str(target)
    else:
        target = output
        target.write_bytes(Path(config["b_roll"][1]["path"]).read_bytes())
        if resource == "music":
            config["music"] = str(output)
        else:
            config["b_roll"] = [{**config["b_roll"][1], "path": str(output)}]
    before = target.read_bytes()
    result = _run(config, tmp_path)
    assert result.returncode != 0 and "salida" in result.stderr and target.read_bytes() == before, (
        "ERROR: se pisó un recurso. POR QUÉ: se perdió un original. CÓMO: separá salidas y entradas en tools/reel.py."
    )


def test_frame_boundary_is_not_delayed_by_float_roundoff(materials):
    from editorial.b_roll import Planes, placements

    cfg = {**reel.DEFAULTS, "b_roll": [{"path": materials["b_roll"][0]["path"], "start": 0.28, "end": 0.56}]}
    report = {"fps": 25, "duration": 1, "events": [], "width": 1080, "height": 1920}
    planes = Planes(placements(cfg, report, [], reel._clip_filters), 25)
    blue = np.full((1920, 1080, 4), (0, 0, 255, 255), np.uint8)
    colors = [tuple(int(value) for value in planes.cover(index, blue)[800, 500, :3]) for index in range(15)]
    assert colors == [(0, 0, 255)] * 7 + [(255, 0, 0)] * 7 + [(0, 0, 255)], (
        "ERROR: el apoyo corre un cuadro. POR QUÉ: la voz y el gesto pierden sincronía. "
        "CÓMO: revisá el cálculo de cuadros en tools/editorial/b_roll.py para 0,28 s."
    )
