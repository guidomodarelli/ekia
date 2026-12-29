"""Compone sólo los eventos activos. Las imágenes de texto viven lo mismo que su frase."""
from dataclasses import dataclass
from decimal import Decimal
from functools import lru_cache
from itertools import count, islice
import math

import numpy as np
from PIL import Image, ImageDraw, ImageFont

import ff
import hyperframes
import raster
from . import web_layers
from .camera import CENTER, corner_pivot, frame_windows
from .geometry import MIN_INK_SECONDS, MIN_MOTION_FRAMES, frame_range, safe_bounds
from .plan import render_preferences

BLACK, WHITE = (0, 0, 0), (255, 255, 255)
MAX_ZOOM = 0.13
GRAPHIC_SIZE = 116
ENTER_SECONDS = 0.12
EXIT_SECONDS = 0.10
MIN_FONT_SIZE = 38
UNDERLINE_GAP = 6
UNDERLINE_HEIGHT = 16
MAX_TITLE_SECONDS = 4

RED, GREEN = (229, 57, 53), (67, 190, 90)
DEFAULTS = {"hook_y": 330, "hook_size": 64, "hook_tracking": -50, "hook_color": "green", "boxed": False,
            "sub_y": 1398, "sub_size": 78, "sub_tracking": -50, "sub_boxed": False, "crf": 17}
LANDSCAPE_LAYOUT = {"hook_y": 172, "sub_y": 900}


def layout_config(config):
    """The settings of a piece over the defaults of its orientation."""
    return {**DEFAULTS, **(LANDSCAPE_LAYOUT if config.get("format") == "horizontal" else {}), **config}


@lru_cache(maxsize=16)
def font(name, size):
    return ImageFont.truetype(ff.font("Poppins-" + name), size)


def draw_tracked(draw, x, y, text, face, tracking, fill, stroke=0):
    """Aplicar el contorno por debajo de toda la línea para que no se coma la letra vecina."""
    extra = tracking / 1000 * face.size
    offsets = [draw.textlength(text[:i], font=face) + i * extra for i in range(len(text))]
    if stroke:
        for offset, character in zip(offsets, text):
            draw.text((x + offset, y), character, font=face, fill=BLACK, stroke_width=stroke, stroke_fill=BLACK)
    for offset, character in zip(offsets, text):
        draw.text((x + offset, y), character, font=face, fill=fill)


def draw_hook(image, cfg):
    """Gancho compartido por historias y videos, con la barra detrás de la palabra en negrita."""
    width = image.width
    draw = ImageDraw.Draw(image)
    size, boxed, tracking = cfg["hook_size"], cfg["boxed"], cfg["hook_tracking"]
    regular, bold = font("Medium", size), font("Bold", size)
    def line_width(text, face):
        return draw.textlength(text, font=face) + len(text) * tracking / 1000 * face.size

    dark = cfg.get("hook_box") == "black"
    color = WHITE if dark or not boxed else BLACK
    line_height = int(size * 1.25)
    layouts = []
    for line in cfg["hook"]:
        parts, x, words = [], 0, line.split(" ")
        for i, word in enumerate(words):
            key = word.startswith("*")
            word = word.replace("*", "")   # también con puntuación pegada, como *querés*?
            face = bold if key else regular
            text = word + (" " if i < len(words) - 1 else "")
            parts.append((text, word, face, x, key))
            x += line_width(text, face)
        layouts.append((parts, x))
    max_width = max(line_size for _, line_size in layouts)
    top = cfg["hook_y"] - line_height * len(layouts) // 2
    if boxed:
        pad = int(size * 0.45)
        draw.rounded_rectangle([(width - max_width) / 2 - pad, top - pad * 0.7, (width + max_width) / 2 + pad, top + line_height * len(layouts) + pad * 0.5],
                            radius=int(size * 0.4), fill=BLACK if dark else WHITE)
    for line_index, (parts, measured_width) in enumerate(layouts):
        y, x0 = top + line_index * line_height, (width - measured_width) / 2
        for text, word, face, x, key in parts:   # primero el color de fondo y después las letras
            if key:
                base = y + face.getbbox("n")[3]
                bar_top = base - 0.27 * size
                draw.rectangle([x0 + x - 6, bar_top, x0 + x + line_width(word, face) - tracking / 1000 * size + 6, bar_top + 0.42 * size],
                            fill=RED if cfg["hook_color"] == "red" else GREEN)
        for text, word, face, x, key in parts:
            draw_tracked(draw, x0 + x, y, text, face, tracking, color, cfg.get('stroke', 0))


def _title(cfg, max_width):
    """Probar el ancho antes de recortar el lienzo para conservar también las palabras largas."""
    for size in range(cfg["hook_size"], MIN_FONT_SIZE - 1, -1):
        height = round(size * (len(cfg["hook"]) * 1.25 + 2))
        image = Image.new("RGBA", (max_width + 4 * size, height))
        stroke = 0 if cfg["boxed"] else round(size / 14)
        draw_hook(image, {**cfg, "hook_size": size, "hook_y": height // 2, "stroke": stroke})
        bounds = image.getbbox()
        if bounds and bounds[2] - bounds[0] <= max_width:
            return image.crop(bounds)
    raise ValueError("El gancho no entra en la zona segura. Acortá las líneas de hook o dividilas.")


def _subtitle(word, cfg, max_width):
    """Conservar siempre un contorno contra el plano o la caja del estilo."""
    text = word.replace("*", "").strip(".,;:")
    if not text:
        raise ValueError("Hay un subtítulo vacío. Revisá las palabras de la transcripción.")
    boxed = cfg["sub_boxed"]
    tracking = 0 if boxed else cfg["sub_tracking"]
    for size in range(cfg["sub_size"], MIN_FONT_SIZE - 1, -1):
        face = font("Bold" if boxed else "Medium", size)
        width = math.ceil(face.getlength(text) + (len(text) - 1) * tracking / 1000 * size)
        pad = round(size * (0.35 if boxed else 0.1))
        if width + 2 * pad <= max_width:
            image = Image.new("RGBA", (width + 2 * pad, size * 2))
            draw = ImageDraw.Draw(image)
            if boxed:
                draw.rounded_rectangle((0, pad, image.width - 1, image.height - pad), radius=pad, fill=WHITE)
            draw_tracked(draw, pad, size // 3, text, face, tracking, BLACK if boxed else WHITE,
                         0 if boxed else round(size / 14))
            # Share font metrics with SVG to preserve accents and descenders.
            bounds = image.getbbox()
            image.info["text_baseline"] = size // 3 + face.getmetrics()[0] - bounds[1]
            image.info["font_size"] = size
            return image.crop(bounds)
    raise ValueError("Una palabra no entra en la zona segura. Revisá su extensión y sub_size.")


@lru_cache(maxsize=4)
def _graphic(kind):
    """Trazos de punta redonda compuestos a doble resolución para suavizar las diagonales."""
    image = Image.new("RGBA", (2 * GRAPHIC_SIZE, 2 * GRAPHIC_SIZE))
    draw = ImageDraw.Draw(image)
    paths = {
        "check": [[(38, 121), (91, 173), (193, 58)]],
        "cross": [[(52, 52), (180, 180)], [(180, 52), (52, 180)]],
        "arrow": [[(174, 59), (55, 178)], [(55, 78), (55, 178), (155, 178)]],
    }
    accent = {"check": GREEN, "cross": RED, "arrow": WHITE}[kind]
    for color, thickness in ((BLACK, 40), (accent, 27)):
        for points in paths[kind]:
            draw.line(points, fill=color, width=thickness)
            for point in points:
                draw.circle(point, thickness // 2, fill=color)
    return image.resize((GRAPHIC_SIZE, GRAPHIC_SIZE), Image.Resampling.LANCZOS)


def _ease(progress):
    bounded = min(1, max(0, progress))
    return bounded * bounded * (3 - 2 * bounded)


def _zoom_scale(event, seconds):
    """Asymmetric curve that rests at both ends."""
    phase = (seconds - event["start"]) / (event["end"] - event["start"])
    peak = 0.35 if event["kind"] == "push" else 0.65
    envelope = _ease(min(phase / peak, (1 - phase) / (1 - peak)))
    return 1 + MAX_ZOOM * event["strength"] * envelope


def closest_zoom(events):
    """The most the camera comes closer during these events."""
    return 1 + MAX_ZOOM * max((event["strength"] for event in events if event["layer"] == "camera"), default=0)


def _zoom_inset(scale):
    """The part of each side left out of the crop."""
    return (1 - 1 / scale) * 0.5


def _zoom(pixels, scale, pivot):
    """The subpixel crop avoids 2 px jumps."""
    height, width = pixels.shape[:2]
    crop = 2 * _zoom_inset(scale)
    x, y = pivot
    return raster.enlarge(pixels, (1 / scale, 0, width * crop * x, 0, 1 / scale, height * crop * y))


def graphic_center_y(size, cfg):
    """Los símbolos se montan arriba del subtítulo sin pisar el espacio del apoyo."""
    width, height = size
    return cfg["sub_y"] - round(height * (0.16 if width > height else 0.10))


def overlay(event, words, cfg, size):
    """The picture of a title, a caption or a mark and the box it takes in the frame."""
    width, height = size
    layer = event["layer"]
    is_hook = layer == "hook"
    center_y = cfg["hook_y"] if is_hook else cfg["sub_y"]
    if layer == "graphic":
        center_y = graphic_center_y(size, cfg)
    left, top, right, bottom = safe_bounds(width, height, center_y + cfg["hook_size"] * len(cfg.get("hook") or []))
    max_width = int(right - left)
    bottom -= UNDERLINE_GAP + UNDERLINE_HEIGHT
    if is_hook:
        image = _title(cfg, max_width)
    elif layer == "text":
        image = _subtitle(words[event["word_index"]]["word"], cfg, max_width)
    else:
        image = _graphic(event["kind"])
    # Dejar la cara libre y apuntar desde el margen hacia los subtítulos.
    center_x = right - image.width / 2 if layer == "graphic" else width / 2
    x = round(min(right - image.width, max(left, center_x - image.width / 2)))
    y = round(min(bottom - image.height, max(top, center_y - image.height / 2)))
    box = {"layer": layer, "start": event["start"], "end": event["end"],
           "x": x, "y": y, "width": image.width, "height": image.height}
    if layer != "graphic":
        dark_text = cfg["boxed"] and cfg.get("hook_box") != "black" if is_hook else cfg["sub_boxed"]
        box.update(foreground=BLACK if dark_text else WHITE, background=WHITE if dark_text else BLACK)
    return image, box


def _pose(event, sprite, box, seconds):
    """The layer at one moment of its entrance or exit, drawn with Pillow, and where it goes."""
    duration = event["end"] - event["start"]
    enter = _ease((seconds - event["start"]) / min(ENTER_SECONDS, duration / 3))
    leave = _ease((event["end"] - seconds) / min(EXIT_SECONDS, duration / 3))
    amount = min(enter, leave)
    graphic = event["layer"] == "graphic"
    scale = 1 - (1 - amount) * (0.65 if graphic else 0.22) * event["strength"]
    if scale != 1:
        sprite = sprite.resize((round(sprite.width * scale), round(sprite.height * scale)), Image.Resampling.LANCZOS)
        if graphic or event["layer"] == "hook":
            sprite.putalpha(sprite.getchannel("A").point(lambda alpha: round(alpha * amount)))
    return sprite, box["x"] + (box["width"] - sprite.width) // 2, box["y"] + (box["height"] - sprite.height) // 2


def _focus_box(event, anchor, start, end):
    return {"layer": "graphic", "start": start, "end": end, "x": anchor["x"],
            "y": anchor["y"] + anchor["height"] + UNDERLINE_GAP, "width": anchor["width"],
            "height": UNDERLINE_HEIGHT}


def _underline(box, event, seconds):
    """A stroke drawn from left to right that leaves along the same axis when the word goes out."""
    if event.get("static"):
        enter = leave = 1
    else:
        elapsed = seconds - event["start"]
        remaining = event["end"] - seconds
        # An automatic mark can be shorter than its two animation ramps.
        ramp = (event["end"] - event["start"]) / 3 if event.get("automatic") else math.inf
        enter = _ease(elapsed / min(ENTER_SECONDS, ramp))
        leave = _ease(remaining / min(EXIT_SECONDS, ramp))
    left = box["x"] + round(box["width"] * (1 - leave))
    right = box["x"] + round(box["width"] * enter)
    return (left, box["y"], right - 1, box["y"] + UNDERLINE_HEIGHT - 1) if right > left else None


def _hold_short_captions(captions, duration):
    """Borrow silence for reading without flashing an even shorter blank before the next word."""
    # Keep decimal frame boundaries exact, e.g. 0.4 + 0.2 must not draw an extra frame at 0.6.
    next_start = Decimal(str(duration))
    reading_time = Decimal(str(MIN_INK_SECONDS))
    for caption in reversed(captions.values()):
        start = Decimal(str(caption["start"]))
        target = start + reading_time
        if caption["end"] < float(target):
            caption["end"] = float(next_start if next_start - target < reading_time else target)
        next_start = start


def visual_events(report, words, cfg):
    """Eventos visibles en orden de reproducción para reservar el espacio y dibujar las capas."""
    # Only project visual timing and zoom. Audio and other styles use the original events.
    zoom = render_preferences(cfg).get("zoom", 1)
    events = [event.copy() for event in report["events"] if event["layer"] != "sfx"]
    captions = {event["word_index"]: event for event in events if event["layer"] == "text" and event["kind"] != "hook"}
    _hold_short_captions(captions, report["duration"])
    for event in events:
        if event["layer"] == "camera":
            event["strength"] *= zoom
        elif event["kind"] == "underline" and event.get("automatic"):
            caption = captions[event["word_index"]]
            event["start"] = caption["start"]
            event["end"] = min(event["end"], caption["end"])
            first, stop = frame_range(event["start"], event["end"], report["duration"], report["fps"])
            event["static"] = stop - first < MIN_MOTION_FRAMES
        elif event["kind"] == "hook":
            event["layer"] = "hook"
    if cfg.get("hook") and words:
        sentence_end = next((word["end"] for word in words if word["word"].endswith((".", "?", "!", "…"))),
                            words[-1]["end"])
        end = min(report["duration"], sentence_end, MAX_TITLE_SECONDS)
        events.insert(0, {"layer": "hook", "start": 0, "end": end, "strength": 0.45})
    # A mark anticipated by the plan near the end can now start after another caption.
    return sorted(events, key=lambda event: event["start"])


@dataclass(frozen=True)
class FramePlan:
    """Everything drawn over the picture of a frame, already measured: it does not depend on the previous frame."""
    camera: tuple    # (scale, frame where the search for the anchor point starts, or None if centered)
    layers: tuple    # (RGBA image, x, y)
    underline: tuple | None
    color: tuple


def plan_frames(report, words, cfg, size, *, visual_only=False, keep_hook=False):
    """The plan of each frame, in order and without end. Notes in the report the boxes and whether the camera moves."""
    report["camera_motion"] = False
    events = visual_events(report, words, cfg)
    if visual_only:
        events = [event for event in events if event["layer"] != "text" and event.get("kind") != "underline"
                  and (event["layer"] != "hook" or keep_hook)]
    drawn = [event for event in events if event["layer"] != "camera" and event.get("kind") != "underline"]
    report["overlay_engine"] = "hyperframes" if drawn and hyperframes.available() else "pillow"
    if report["overlay_engine"] == "pillow":
        return _plan_frames(report, words, cfg, size, events)
    layers = [(event, *overlay(event, words, cfg, size)) for event in drawn]
    frames = web_layers.poses(report, words, cfg, layers, ENTER_SECONDS, EXIT_SECONDS)
    ready = {id(event): (images, box) for (event, _, box), images in zip(layers, frames)}
    return _plan_frames(report, words, cfg, size, events, ready)


def _plan_frames(report, words, cfg, size, events, ready=None):
    """ready holds the HyperFrames layers of each event. Without them, Pillow draws every pose."""
    pending = iter(events)
    upcoming = next(pending, None)
    active = []
    focus = anchor = mark = None
    color = RED if cfg["hook_color"] == "red" else GREEN
    inserts = iter(cfg.get("b_roll", []))
    insert = next(inserts, None)
    pivot = None
    for index in count():
        seconds = index / report["fps"]
        active = [entry for entry in active if entry[0]["end"] > seconds]
        while upcoming and upcoming["start"] <= seconds:
            if upcoming["end"] > seconds:
                if upcoming["layer"] == "camera":
                    pivot = None
                    active.append((upcoming, None, None))
                elif upcoming.get("kind") == "underline":
                    focus, anchor, mark = upcoming, None, None
                else:
                    image, box = ready[id(upcoming)] if ready else overlay(upcoming, words, cfg, size)
                    report["boxes"].append(box)
                    active.append((upcoming, image, box))
            upcoming = next(pending, None)
        camera, layers, underline = [], [], None
        for event, image, box in active:
            if event["layer"] == "camera":
                while insert and insert["end"] <= seconds:
                    insert = next(inserts, None)
                if insert and insert["start"] <= seconds:
                    # Inserts already reserve margins for the centered transform.
                    pivot = None
                    support = None
                else:
                    support = pivot = index if pivot is None else pivot
                scale = _zoom_scale(event, seconds)
                camera.append((scale, support))
                if min(size) * _zoom_inset(scale) >= 1:
                    report["camera_motion"] = True
            elif not ready:
                layers.append(_pose(event, image, box, seconds))
            elif index in image:
                layers.append((image[index], box["x"], box["y"]))
        if focus and seconds < focus["end"]:
            # A manual mark can follow multiple words. An automatic mark ends with its caption.
            target = "text" if words else "hook"
            current = next((box for event, _, box in active if event["layer"] == target), None)
            if not mark or current and current is not anchor:
                if current is None:
                    # El acento puede empezar antes de la última palabra para completar la salida.
                    _, current = overlay({**focus, "layer": target}, words, cfg, size)
                start = focus["start"]
                if mark:
                    start = current["start"]
                    mark["end"] = start
                mark = _focus_box(focus, current, start, focus["end"])
                report["boxes"].append(mark)
                anchor = current
            underline = _underline(mark, focus, seconds)
        yield FramePlan(tuple(camera), tuple(layers), underline, color)


def plans_at(report, words, cfg, size, indexes):
    """The plan of some frames, by index. Pillow draws them, so looking at one frame never opens a browser."""
    wanted = set(indexes)
    frames = _plan_frames({**report, "boxes": []}, words, cfg, size, visual_events(report, words, cfg))
    return {index: plan for index, plan in enumerate(islice(frames, max(wanted, default=-1) + 1)) if index in wanted}


def draw(pixels, plan, find_pivot):
    """Draw the plan on an RGBA frame. find_pivot(frame) gives the anchor point of the zoom that starts there."""
    for scale, support in plan.camera:
        pixels = _zoom(pixels, scale, CENTER if support is None else find_pivot(support))
    canvas = raster.canvas(pixels)
    for image, x, y in plan.layers:
        canvas.paste(image, (x, y), image)
    if plan.underline:
        ImageDraw.Draw(canvas).rounded_rectangle(plan.underline, UNDERLINE_HEIGHT // 2, fill=plan.color, outline=BLACK, width=4)
    return pixels


def compose(frames, report, words, cfg):
    """Combine the events over loose RGB frames and record their extent in pixels."""
    pivots, plans = {}, None
    for window in frame_windows(frames):
        plans = plans or plan_frames(report, words, cfg, window[0].size)

        def find_pivot(support, window=window):
            if support not in pivots:
                pivots[support] = corner_pivot(window)
            return pivots[support]
        pixels = draw(np.array(window[0].convert("RGBA")), next(plans), find_pivot)
        yield Image.fromarray(pixels[..., :3])
