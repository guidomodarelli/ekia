"""One real frame of each scene, before exporting: the same place, letters and light the video will have.

It is drawn with the renderer's own functions from the validated draft, so a preview never promises something else.
"""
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
from .composition import FOCUS_SECONDS
from .profile_data import KINETIC
from .screens import ENTER, SCREEN, frames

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


def _instant(scene, duration):
    """A frame where the scene is in its place and the last value the voice names is lit."""
    first, stop = frame_range(scene["start"], scene["end"], duration, FPS)
    named = max((value["at"] + FOCUS_SECONDS for value in scene["shows"]), default=scene["start"])
    return min(max(first, ceil(max(scene["start"] + ENTER, named) * FPS)), stop - 1)


def _picture(draft, scene, index, folder):
    """The file the scene shows at that frame."""
    files = draft.context["files"]
    if SCREEN not in scene:
        return files[scene["component"]]
    path = Path(folder) / f"{scene['insert']}.png"
    next(frames(scene[SCREEN], scene["shows"], files, scene["start"], index, 1, FPS)).save(path)
    return str(path)


def draw_previews(draft, links):
    """A JPEG of each scene that was asked for and can be drawn, by its link."""
    wanted = [scene for scene in draft.direction["scenes"] if link_of(scene) in links and not undrawn_reason(draft, scene)]
    if not wanted:
        return {}
    size, duration = FRAME_SIZES[draft.orientation], ff.duration(draft.video)
    instants = {link_of(scene): _instant(scene, duration) for scene in wanted}
    with tempfile.TemporaryDirectory() as folder:
        entries = [{"start": scene["start"], "end": scene["end"],
                    "path": _picture(draft, scene, instants[link_of(scene)], folder)} for scene in wanted]
        cfg = layout_config({**draft.context["render"], "format": draft.orientation, "hook": draft.direction["hook"],
                             "editorial": draft.editorial(), "b_roll": entries})
        report = {"duration": duration, "width": size[0], "height": size[1], "fps": FPS,
                  "events": build_plan(draft.words, duration, cfg)}
        plans = plans_at(report, draft.words, cfg, size, instants.values())
        placed = placements(cfg, report, draft.words, clip_filters)
        previews = {}
        for scene in wanted:
            index = instants[link_of(scene)]
            planes = Planes(placed, FPS)
            try:
                pixels = planes.cover(index, np.full((size[1], size[0], 4), (*MATTE, 255), np.uint8))
            finally:
                planes.close()
            image = Image.fromarray(draw(pixels, plans[index], lambda _: CENTER)[..., :3])
            output = io.BytesIO()
            image.resize((size[0] // PREVIEW_SCALE, size[1] // PREVIEW_SCALE), Image.Resampling.LANCZOS).save(
                output, "JPEG", quality=JPEG_QUALITY)
            previews[link_of(scene)] = output.getvalue()
        return previews
