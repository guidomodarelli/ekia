"""Before rendering: where each screen lands in the frame, how big its letters end up and whether there is time to read them.

It asks the same functions the renderer uses to place the title, the captions, the marks and the camera, so what is refused
here is what would have been hard to read in the video.
"""
from math import ceil

import ff
from editorial.b_roll import during, viewport
from editorial.geometry import FPS, FRAME_SIZES, boxes_overlap, in_safe_area
from editorial.plan import MIN_GRAPHIC_SECONDS, build_plan
from editorial.timing import MIN_SCREEN_MS, pause_ms
from editorial.visual import closest_zoom, layout_config, overlay, visual_events
from .concepts import SCENES
from .profile_data import KINETIC
from .screen_text import BODY_SIZES, NOTE_SIZE, WIDTH
from .screens import ENTER, HIGHLIGHT, RISE, SCREEN, sheets

# In pixels of a 1080 × 1920 frame. A phone 360 points wide shows a third of them.
# The message and the data. The smallest body size still reaches it with the closest camera.
MIN_TEXT = 34
# A label is never smaller than the description Instagram writes under the same video.
MIN_LABEL = 28
# Up to 17 characters per second for adults, as in the Spanish Timed Text Style Guide of Netflix.
READING_SPEED = 17
SLACK_MS = 250   # people do not all read at one speed: a shorter lack is not worth a warning
# A value has to be seen lit after its light arrives.
FOCUS_SECONDS = HIGHLIGHT + MIN_GRAPHIC_SECONDS


def reading_seconds(scene):
    """What it takes to read the message whole and to see the last value the voice names."""
    _, sheet = next(sheets(scene[SCREEN]))
    letters = sum(len(text) for text, *_, size, _ in sheet.letters if size in BODY_SIZES)
    letters += sum(len(item["value"]) for item in scene["shows"] if item["field"] in sheet.caption_fields)
    named = max((value["at"] - scene["start"] + FOCUS_SECONDS for value in scene["shows"]), default=0)
    return round(max(ENTER + letters / READING_SPEED, named), 2)


def settle(scenes, inserts, words, duration):
    """A screen that needs more time keeps the silence after its phrase. It never covers another word or picture."""
    pictures = [item["start"] for item in [*scenes, *(inserts if isinstance(inserts, list) else [])]
                if isinstance(item, dict) and type(item.get("start")) in (int, float)]
    for scene in scenes:
        if SCREEN not in scene:
            continue
        end = scene["end"]
        picture = min((start for start in pictures if start >= end), default=duration)
        voice = min((max(end, word["start"]) for word in words if word["end"] > end), default=duration)
        needed = scene["start"] + reading_seconds(scene)
        if needed > end:
            scene["end"] = max(end, min(needed, voice))
            if pause_ms(scene["end"], picture) < MIN_SCREEN_MS and voice >= picture:
                scene["end"] = picture   # neither covering it nor leaving a glimpse of the camera in between
        scene["reading"] = {"needs": reading_seconds(scene), "lasts": round(scene["end"] - scene["start"], 2),
                            "free": round(picture - scene["end"], 2)}


def _placed(screen, room):
    """The letters that end up easiest to read in this room, the biggest ones when several do."""
    left, top, (width, height) = room

    def fitted(sheet):
        return min(width / WIDTH, height / (sheet.height + 2 * RISE))

    size, sheet = max(sheets(screen), key=lambda option: min(option[0] * fitted(option[1]) / MIN_TEXT,
                                                             NOTE_SIZE * fitted(option[1]) / MIN_LABEL))
    scale = fitted(sheet)
    box = {"width": WIDTH * scale, "height": sheet.height * scale}
    return size, scale, {"x": left + (width - box["width"]) / 2, "y": top + (height - box["height"]) / 2, **box}


def _closer(box, zoom, width, height):
    """The box as it is seen when the camera is closest: the picture grows from its center and the captions do not."""
    return {"x": width / 2 + (box["x"] - width / 2) * zoom, "y": height / 2 + (box["y"] - height / 2) * zoom,
            "width": box["width"] * zoom, "height": box["height"] * zoom}


def _problems(scene, events, words, cfg, size):
    """Choose the letters of a screen and note where it goes. Yields what would keep it from being read."""
    room = viewport(size, events, cfg)
    letters, scale, box = _placed(scene[SCREEN], room)
    scene[SCREEN]["size"] = letters
    text, label = letters * scale, NOTE_SIZE * scale
    scene["layout"] = {**{key: round(value) for key, value in box.items()}, "text": round(text, 1), "label": round(label, 1)}
    if text < MIN_TEXT or label < MIN_LABEL:
        title = next((event for event in events if event["layer"] == "hook"), None)
        wait = f" o empezala a los {title['end']:.1f} s, cuando se va el título" if title and title["end"] < scene["end"] else ""
        yield (f"las letras quedan en {text:.0f} px y las etiquetas en {label:.0f}, y en el celular se leen desde {MIN_TEXT} y "
               f"{MIN_LABEL}. Acortá el texto, repartilo en dos escenas{wait}.")
    if pause_ms(scene["start"], scene["end"]) < MIN_SCREEN_MS:
        yield f"se ve {scene['end'] - scene['start']:.2f} s, menos de lo que tarda en reconocerse. Citá una frase más larga."
    seen = _closer(box, closest_zoom(events), *size)
    if not all(in_safe_area(placed, *size) for placed in (box, seen)):
        yield "queda debajo de los controles de la red. Revisá hook_y y sub_y del estilo."
    if any(boxes_overlap(placed, overlay(event, words, cfg, size)[1]) for event in events
           if event["layer"] != "camera" and event.get("kind") != "underline" for placed in (box, seen)):
        yield "se pisa con el título, los subtítulos o una marca. Revisá hook_y, sub_y y sus tamaños en el estilo."


def fit(draft):
    """Give each screen of a vertical piece its place and its letters. @raises ValueError with each one nobody could read."""
    scenes = [scene for scene in draft.direction[SCENES] if SCREEN in scene]
    if not scenes or draft.orientation != "vertical" or draft.context["engine"] == KINETIC:
        return
    size, duration = FRAME_SIZES[draft.orientation], ff.duration(draft.video)
    cfg = layout_config({**draft.context["render"], "format": draft.orientation, "hook": draft.direction["hook"],
                         "editorial": draft.editorial()})
    report = {"duration": duration, "width": size[0], "height": size[1], "fps": FPS,
              "events": build_plan(draft.words, duration, cfg)}
    events = visual_events(report, draft.words, cfg)
    problems = [f"[{scene['start']:.1f} s] La pantalla de «{scene['phrase']}»: {problem}" for scene in scenes
                for problem in _problems(scene, during(events, scene["start"], scene["end"]), draft.words, cfg, size)]
    if problems:
        raise ValueError(" ".join(problems))


def reading_notices(scenes, engine):
    """Say which screens go by faster than they are read, and how much longer they would have to stay."""
    for scene in scenes:
        if SCREEN not in scene:
            continue
        if engine == KINETIC:
            yield (f"[{scene['start']:.1f} s] El estilo kinético ubica la pantalla de «{scene['phrase']}» con sus propias "
                   "medidas. Comprobá en el video que se lea en el celular.")
        needs, lasts, free = (scene["reading"][key] for key in ("needs", "lasts", "free"))
        if pause_ms(lasts, needs) < SLACK_MS:
            continue
        advice = "Acortá el texto o repartilo en dos escenas."
        hold = ceil(pause_ms(scene["said"], scene["start"] + needs) / 100) / 10
        if hold - (scene["end"] - scene["said"]) <= free:
            advice = f"Subí hold a {hold:.1f} o acortá el texto."
        yield (f"[{scene['start']:.1f} s] La pantalla de «{scene['phrase']}» se ve {lasts:.1f} s y leerla lleva unos {needs:.1f} s. "
               f"{advice}")
