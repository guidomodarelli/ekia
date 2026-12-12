"""Planos de apoyo en los tiempos del corte. La mezcla siempre conserva la toma principal."""
from decimal import Decimal
from itertools import repeat
import json
from math import ceil, floor, isfinite
from pathlib import Path
import subprocess

from PIL import Image, ImageOps

import ff
from .geometry import safe_bounds
from .visual import GRAPHIC_SIZE, MAX_ZOOM, graphic_center_y, visual_events

STILL_IMAGES = {".jpg", ".jpeg", ".png", ".webp"}
MATTE = (16, 16, 16)
GUTTER = 12


def _video_length(path):
    metadata = subprocess.check_output([
        ff.ffprobe(), "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=duration",
        "-of", "json", path,
    ])
    tracks = json.loads(metadata)["streams"]
    if not tracks:
        raise ValueError("falta una pista de video")
    return float(tracks[0].get("duration", "0"))


def _frame_range(start, end, duration, fps):
    """Conservar la fracción decimal del JSON. En binario 0.28 × 25 da 7.000000000000001."""
    first = ceil(Decimal(str(start)) * fps)
    stop = min(ceil(Decimal(str(end)) * fps), round(duration * fps))
    return first, stop


def validate(entries, duration, fps):
    """Comprobar recursos e intervalos semiabiertos antes de abrir el archivo de salida."""
    if not isinstance(entries, list):
        raise ValueError("b_roll debe ser una lista de apoyos con start, end y path.")
    previous_end = 0
    for index, entry in enumerate(entries):
        label = f"b_roll[{index}]"
        if not isinstance(entry, dict) or not isinstance(entry.get("path"), str):
            raise ValueError(f"{label} necesita un archivo en path.")
        start, end = entry.get("start"), entry.get("end")
        if not (all(type(value) in (float, int) and isfinite(value) for value in (start, end))
                and previous_end <= start < end <= duration):
            raise ValueError(f"{label} necesita tiempos en orden, sin solapes y dentro del corte.")
        first, stop = _frame_range(start, end, duration, fps)
        if first >= stop:
            raise ValueError(f"{label} no contiene cuadros. Ampliá el intervalo a {fps} fps.")
        path = Path(entry["path"])
        if not path.is_file():
            raise ValueError(f"{label} necesita un archivo local existente en {path}.")
        try:
            if path.suffix.lower() in STILL_IMAGES:
                with Image.open(path) as image:
                    if getattr(image, "is_animated", False):
                        raise ValueError("convertí la animación a un video")
                    image.load()
            elif round(_video_length(path) * fps) < stop - first:
                raise ValueError("el video es más corto que el intervalo. Acortá end")
        except (subprocess.CalledProcessError, OSError, ValueError) as error:
            raise ValueError(f"Revisá {label} en {path} · {error}") from error
        previous_end = end


def _viewport(size, events, cfg):
    """Reservar un lienzo que quepa entero incluso en el cuadro con más acercamiento."""
    width, height = size
    left, top, right, bottom = safe_bounds(width, height, height)
    layers = {event["layer"] for event in events}
    if "hook" in layers:
        lines = len(cfg["hook"])
        top = max(top, cfg["hook_y"] + cfg["hook_size"] * (lines * 0.65 + 1))
    if "text" in layers:
        bottom = min(bottom, cfg["sub_y"] - cfg["sub_size"])
    if any(event["layer"] == "graphic" and event["kind"] != "underline" for event in events):
        center = graphic_center_y(size, cfg)
        bottom = min(bottom, center - GRAPHIC_SIZE / 2)
    zoom = 1 + MAX_ZOOM * max((event["strength"] for event in events if event["layer"] == "camera"), default=0)
    x = ceil(width / 2 + (left + GUTTER - width / 2) / zoom)
    y = ceil(height / 2 + (top + GUTTER - height / 2) / zoom)
    right = floor(width / 2 + (right - GUTTER - width / 2) / zoom)
    bottom = floor(height / 2 + (bottom - GUTTER - height / 2) / zoom)
    if min(right - x, bottom - y) <= 0:
        raise ValueError("No queda lugar para b_roll. Separá hook_y de sub_y o acortá el título.")
    return x, y, (right - x, bottom - y)


def _illustrations(path, count, size, decode):
    if path.suffix.lower() in STILL_IMAGES:
        with Image.open(path) as source:
            image = ImageOps.exif_transpose(source).convert("RGBA")
            image = ImageOps.contain(image, size, Image.Resampling.LANCZOS)
            yield from repeat(image, count)
    else:
        yield from decode(str(path), size, count)


def replace_planes(frames, cfg, report, words, decode):
    """Sustituir únicamente la imagen, consumiendo la toma original en paralelo para mantener sincronía."""
    size = (report["width"], report["height"])
    fps = report["fps"]
    events = visual_events(report, words, cfg)
    position = 0
    duration = report["duration"]
    for index, entry in enumerate(cfg.get("b_roll", [])):
        start, end = entry["start"], entry["end"]
        first, stop = _frame_range(start, end, duration, fps)
        segment = [event for event in events if event["start"] < end and start < event["end"]]
        x, y, viewport = _viewport(size, segment, cfg)
        while position < first:
            original = next(frames, None)
            if original is None:
                raise ValueError(f"El video terminó antes de b_roll[{index}]. Revisá los tiempos.")
            position += 1
            yield original
        for image in _illustrations(Path(entry["path"]), stop - first, viewport, decode):
            if next(frames, None) is None:
                raise ValueError(f"La toma terminó durante b_roll[{index}]. Acortá el intervalo.")
            frame = Image.new("RGB", size, MATTE)
            offset = x + (viewport[0] - image.width) // 2, y + (viewport[1] - image.height) // 2
            frame.paste(image, offset, image if image.mode == "RGBA" else None)
            position += 1
            yield frame
        if position != stop:
            raise ValueError(f"Faltan cuadros de b_roll[{index}]. Revisá el clip o acortá end.")
    yield from frames
