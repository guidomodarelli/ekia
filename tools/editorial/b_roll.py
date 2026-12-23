"""Planos de apoyo en los tiempos del corte. La mezcla siempre conserva la toma principal."""
from dataclasses import dataclass
from itertools import repeat
import json
from math import ceil, floor, isfinite
from pathlib import Path
import subprocess

import numpy as np
from PIL import Image, ImageOps

import ff
from segments import read_raw
from .geometry import frame_range, safe_bounds
from .visual import GRAPHIC_SIZE, MAX_ZOOM, graphic_center_y, visual_events

STILL_IMAGES = {".jpg", ".jpeg", ".png", ".webp"}
MATTE = (16, 16, 16)
GUTTER = 12


def video_length(path):
    metadata = subprocess.check_output([
        ff.ffprobe(), "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=duration",
        "-of", "json", path,
    ])
    tracks = json.loads(metadata)["streams"]
    if not tracks:
        raise ValueError("falta una pista de video")
    return float(tracks[0].get("duration", "0"))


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
        first, stop = frame_range(start, end, duration, fps)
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
            elif round(video_length(path) * fps) < stop - first:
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


@dataclass(frozen=True)
class Placement:
    """A placed insert: which frames it covers and which box of the frame it goes in."""
    path: str
    first: int
    stop: int
    x: int
    y: int
    viewport: tuple
    filters: str   # how a clip is decoded; empty for a still picture


def placements(cfg, report, words, clip_filters):
    """clip_filters(path, box) gives the FFmpeg filters that fit a clip into its box."""
    size = (report["width"], report["height"])
    events = visual_events(report, words, cfg)
    placed = []
    for entry in cfg.get("b_roll", []):
        start, end = entry["start"], entry["end"]
        first, stop = frame_range(start, end, report["duration"], report["fps"])
        segment = [event for event in events if event["start"] < end and start < event["end"]]
        x, y, viewport = _viewport(size, segment, cfg)
        still = Path(entry["path"]).suffix.lower() in STILL_IMAGES
        placed.append(Placement(str(entry["path"]), first, stop, x, y, viewport,
                                "" if still else clip_filters(entry["path"], viewport)))
    return placed


class Planes:
    """Replaces the picture of the take in the frames of each insert. Reads each clip in order from wherever it is asked."""

    def __init__(self, placed, fps):
        self.placed, self.fps = placed, fps
        self._reading = self._pictures = None
        self._next = None

    def cover(self, index, pixels):
        """The frame (RGBA) with its insert, or the same one if there is none."""
        placement = next((item for item in self.placed if item.first <= index < item.stop), None)
        if placement is None:
            return pixels
        if self._reading is not placement or self._next != index:
            self.close()
            self._reading, self._pictures = placement, self._open(placement, index)
        self._next = index + 1
        picture = next(self._pictures)
        height, width = picture.shape[:2]
        left = placement.x + (placement.viewport[0] - width) // 2
        top = placement.y + (placement.viewport[1] - height) // 2
        frame = np.empty_like(pixels)
        frame[:] = (*MATTE, 255)
        target = frame[top:top + height, left:left + width]
        if picture[..., 3].min() == 255:
            target[:] = picture
        else:
            base = Image.new("RGBA", (width, height), (*MATTE, 255))
            base.alpha_composite(Image.fromarray(picture))
            target[:] = np.asarray(base)
        return frame

    def _open(self, placement, index):
        if not placement.filters:
            with Image.open(placement.path) as source:
                image = ImageOps.exif_transpose(source).convert("RGBA")
            return repeat(np.asarray(ImageOps.contain(image, placement.viewport, Image.Resampling.LANCZOS)))
        width, height = placement.viewport
        frames = read_raw(placement.path, f"{placement.filters},format=rgba", width * height * 4, self.fps,
                          index - placement.first, placement.stop - placement.first)
        return (frame.reshape(height, width, 4) for frame in frames)

    def close(self):
        if self._pictures is not None and hasattr(self._pictures, "close"):
            self._pictures.close()
        self._pictures = None
