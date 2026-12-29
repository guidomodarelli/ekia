"""One real frame of each scene, before exporting: the same place, letters and light the video will have.

It is drawn with the renderer's own functions from the validated draft, so a preview never promises something else.
"""
from dataclasses import replace
from hashlib import sha256
import io
import json
from math import ceil
from pathlib import Path
import tempfile

import numpy as np
from PIL import Image

import ff
from editorial.b_roll import MATTE, Planes, placements
from editorial.camera import CENTER
from editorial.geometry import FPS, FRAME_SIZES, frame_range
from editorial.plan import build_plan
from editorial.visual import draw, layout_config, plans_at
from reel import clip_filters
from update import sha256_of
from .composition import FOCUS_SECONDS, closer
from .profile_data import KINETIC
from .screen_text import SHARPNESS
from .screens import ENTER, RISE, SCREEN, frames

# A phone shows a third of the frame. Half of it keeps the letters sharp on any of them.
PREVIEW_SCALE = 2
JPEG_QUALITY = 88


def link_of(scene):
    """What ties a scene to its phrase, the same as `linkOf` in reloop/web/src/comun/scenes.ts."""
    occurrence = scene.get("occurrence", 1)
    return f"{scene['phrase']} ({occurrence})" if occurrence > 1 else scene["phrase"]


def undrawn_reason(draft, scene):
    """Why this scene has no preview, or None when it can be drawn."""
    if draft.context["engine"] == KINETIC:
        return "el estilo kinético dibuja sus propias escenas"
    if SCREEN not in scene and scene["component"] not in draft.context["files"]:
        return "es una plantilla 3D"
    return None


def _look_of(draft, scene, spoken):
    """Changes with what is drawn around a scene, never with its data or with a voice that only moved."""
    pictures = {scene["component"]} if SCREEN not in scene else {scene[SCREEN].get("avatar"), scene[SCREEN].get("image")}
    files = draft.context["files"]
    around = {
        "engine": draft.context["engine"], "format": draft.orientation, "render": draft.context["render"],
        "hook": draft.direction["hook"], "emotion": draft.direction["emotion"],
        "editorial": {key: value for key, value in draft.editorial().items() if key not in ("cues", "emotion")},
        "captions": [draft.words[index]["word"] for index in spoken],
        "cues": [{**cue, "word_index": spoken.index(cue["word_index"])} for cue in draft.direction["cues"]
                 if cue["word_index"] in spoken],
        "pictures": sorted(sha256_of(files[name]) for name in pictures if name in files),
    }
    return sha256(json.dumps(around, sort_keys=True, ensure_ascii=False, default=str).encode()).hexdigest()


def _time_of(draft, scene):
    """Even with the same endpoints, a pause can change the caption or accent in the preview frame."""
    start, said = scene["start"], scene["said"]
    spoken = [index for index, word in enumerate(draft.words) if start <= word["start"] < said]
    timings = [(draft.words[index]["start"], draft.words[index]["end"]) for index in spoken]
    return {"link": link_of(scene), "start": start, "end": scene["end"], "said": said,
            "at": {value["field"]: value["at"] for value in scene["shows"]},
            "rhythm": sha256(json.dumps(timings).encode()).hexdigest(), "look": _look_of(draft, scene, spoken)}


def times_of(draft):
    """When the voice says each phrase and names each value in this cut."""
    return [_time_of(draft, scene) for scene in draft.direction["scenes"]]


def settled_frame(scene, duration):
    """A frame where the scene is in its place and the last value the voice names is lit."""
    first, stop = frame_range(scene["start"], scene["end"], duration, FPS)
    named = max((value["at"] + FOCUS_SECONDS for value in scene["shows"]), default=scene["start"])
    return min(max(first, ceil(max(scene["start"] + ENTER, named) * FPS)), stop - 1)


def _screen(scene, files, index, path):
    """The screen the draft asks for at that frame, drawn now. Returns its size."""
    picture = next(frames(scene[SCREEN], scene["shows"], files, scene["start"], index, 1, FPS))
    picture.save(path)
    return picture.size


def _card(placement, picture, plan, size):
    """Where the paper of a screen is seen in the frame, with the room it rises through left out."""
    (width, height), (room_width, room_height) = picture, placement.viewport
    scale = min(room_width / width, room_height / height)
    room = RISE * SHARPNESS
    box = {"x": placement.x + (room_width - width * scale) / 2, "width": width * scale,
           "y": placement.y + (room_height - height * scale) / 2 + room * scale, "height": (height - 2 * room) * scale}
    for zoom, _ in plan.camera:
        box = closer(box, zoom, *size)
    return box


def frames_at(settings, words, duration, moments, files):
    """What the renderer draws at some frames of a job, with each screen written again from its scene.

    moments are (position in b_roll, scene, frame). Yields the RGB frame and the box of its screen, or None without one.
    """
    size = FRAME_SIZES[settings["format"]]
    cfg = layout_config(settings)
    report = {"duration": duration, "width": size[0], "height": size[1], "fps": FPS, "events": build_plan(words, duration, cfg)}
    plans = plans_at(report, words, cfg, size, [index for *_, index in moments])
    placed = placements(cfg, report, words, clip_filters)
    with tempfile.TemporaryDirectory() as folder:
        for position, scene, index in moments:
            placement, card = placed[position], None
            if SCREEN in scene:
                path = str(Path(folder) / f"{position}-{index}.png")
                card = _card(placement, _screen(scene, files, index, path), plans[index], size)
                placement = replace(placement, path=path, filters="")
            planes = Planes([placement], FPS)
            try:
                pixels = planes.cover(index, np.full((size[1], size[0], 4), (*MATTE, 255), np.uint8))
            finally:
                planes.close()
            # over a cutaway the camera always closes in on the center
            yield draw(pixels, plans[index], lambda _: CENTER)[..., :3], card


def draw_previews(draft, links):
    """A JPEG of each scene that was asked for and can be drawn, by its link."""
    wanted = [scene for scene in draft.direction["scenes"] if link_of(scene) in links and not undrawn_reason(draft, scene)]
    if not wanted:
        return {}
    files, duration = draft.context["files"], ff.duration(draft.video)
    # a screen has no file until it is drawn
    entries = [{"start": scene["start"], "end": scene["end"], "path": files.get(scene["component"], "screen.png")}
               for scene in wanted]
    settings = {**draft.context["render"], "format": draft.orientation, "hook": draft.direction["hook"],
                "editorial": draft.editorial(), "b_roll": entries}
    moments = [(position, scene, settled_frame(scene, duration)) for position, scene in enumerate(wanted)]
    previews = {}
    for scene, (pixels, _) in zip(wanted, frames_at(settings, draft.words, duration, moments, files), strict=True):
        image = Image.fromarray(pixels)
        output = io.BytesIO()
        image.resize((image.width // PREVIEW_SCALE, image.height // PREVIEW_SCALE), Image.Resampling.LANCZOS).save(
            output, "JPEG", quality=JPEG_QUALITY)
        previews[link_of(scene)] = output.getvalue()
    return previews
