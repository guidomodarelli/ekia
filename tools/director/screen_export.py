"""Compare the card requested by the draft with its pixels in the finished public render."""
from math import ceil

import numpy as np

import ff
from editorial.geometry import FPS, frame_range
from segments import read_raw
from update import sha256_of
from .scene_previews import frames_at, settled_frame
from .screens import ENTER, HIGHLIGHT, SCREEN

# Average luma in small tiles to tolerate compression without averaging a changed digit into the entire card.
TILE = 4
LUMA = np.float32([.299, .587, .114])
MAX_TILE_DELTA = 40


def _tiles(pixels):
    height, width = pixels.shape[:2]
    pad = ((0, -height % TILE), (0, -width % TILE))
    light = np.pad(pixels.astype(np.float32) @ LUMA, pad, mode="edge")
    return light.reshape(light.shape[0] // TILE, TILE, -1, TILE).mean((1, 3))


def _difference(expected, actual, card):
    x, y = round(card["x"]), round(card["y"])
    right, bottom = round(card["x"] + card["width"]), round(card["y"] + card["height"])
    height, width = expected.shape[:2]
    if not (0 <= x < right <= width and 0 <= y < bottom <= height):
        raise ValueError("La pantalla sale del cuadro. Revisá el encuadre y la cámara antes de entregar.")
    return float(np.abs(_tiles(expected[y:bottom, x:right]) - _tiles(actual[y:bottom, x:right])).max())


def _samples(scene, duration):
    """Check the first settled card, its highlighted values and the last visible frame."""
    _, stop = frame_range(scene["start"], scene["end"], duration, FPS)
    first = min(ceil((scene["start"] + ENTER) * FPS), stop - 1)
    yield from sorted({first, stop - 1, settled_frame(scene, duration),
                       *(max(first, min(ceil((item["at"] + HIGHLIGHT) * FPS), stop - 1)) for item in scene["shows"])})


def compare_screens(draft, job, video):
    """Rebuild each sample independently of the encoded insert. Keep measurements with this attempt's digest."""
    duration = ff.duration(draft.video)
    ids = [item["id"] for item in job["inserts"]]
    moments = [(ids.index(scene["insert"]), scene, index)
               for scene in draft.direction["scenes"] if SCREEN in scene for index in _samples(scene, duration)]
    report = {"video_sha256": sha256_of(video), "frames": [], "issues": []}
    expected = frames_at(job, draft.words, duration, moments, draft.context["files"])
    for (_, scene, index), (pixels, box) in zip(moments, expected, strict=True):
        height, width = pixels.shape[:2]
        frames = read_raw(str(video), "format=rgb24", width * height * 3, FPS, index, index + 1)
        actual, = frames
        delta = _difference(pixels, actual.reshape(height, width, 3), box)
        report["frames"].append({"insert": scene["insert"], "frame": index, "max_delta": round(delta, 2)})
        if delta > MAX_TILE_DELTA:
            report["issues"].append({"code": "screen_mismatch", "severity": "error",
                                     "message": f"ERROR: La pantalla de «{scene['phrase']}» difiere a los {index / FPS:.2f} s. "
                                                "POR QUÉ: El MP4 no conserva la imagen prevista. "
                                                "CÓMO: Compará el texto y los bordes con el borrador y volvé a exportar."})
    return report
