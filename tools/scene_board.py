"""Lo que muestra cada frase de un video, en Reloop: llevar el borrador, traer lo que se decidió en la página y dibujar las
vistas previas que faltan.

El borrador (`<versión>.work/draft.json`) sigue siendo lo que se exporta. Reloop guarda las escenas con sus versiones y,
como corre en wrangler, no puede escribir en la compu ni dibujar: eso lo hace `reloop.py scenes`.
"""
from dataclasses import dataclass, field
import json
import os
from pathlib import Path
import urllib.parse

from director.drafts import Draft, read_draft, save_json
from director.profile_data import read_record
from director.project import REPORT_SUFFIX, WORDS_SUFFIX
from director.scene_previews import draw_previews, link_of, times_of, undrawn_reason
from update import sha256_of

CUT, RENDER = "cut", "render"
DIRECTION = ("cases", "scenes")


class SceneBoardError(Exception):
    """A draft that does not go with the video or with Reloop: the message says what to do."""


def _written(path):
    """The direction as it is in the file, with no times."""
    draft = read_record(path)
    return {name: draft[name] for name in DIRECTION}


def _same_file(first, second):
    return second.is_file() and (os.path.samefile(first, second) or sha256_of(first) == sha256_of(second))


def _shown_video(video, draft):
    """Whether the uploaded video is the cut of the draft or what was exported from it."""
    if _same_file(video, draft.video):
        return CUT
    output = draft.project.output
    if not _same_file(video, output):
        raise SceneBoardError(f"«{Path(video).name}» no salió de ese borrador. Pasá en --scenes el draft.json de su carpeta .work.")
    exported = read_record(output.with_suffix(REPORT_SUFFIX))["direction"]
    if exported["scenes"] != json.loads(json.dumps(draft.direction["scenes"])):
        raise SceneBoardError("Las escenas del borrador cambiaron después de exportar ese video. Prepará otra versión.")
    words = json.loads(output.with_suffix(WORDS_SUFFIX).read_text(encoding="utf-8-sig"))
    if words != draft.words:
        raise SceneBoardError("La locución del borrador cambió después de exportar ese video. Prepará otra versión.")
    return RENDER


@dataclass
class SceneUpload:
    draft: Draft
    body: dict


def build_upload(workspace, video, draft_file):
    """What `reloop.py upload --scenes` sends, checked before the video is created."""
    path = Path(draft_file).expanduser().resolve()
    try:
        draft = read_draft(workspace, path, exported=True)
        shown = _shown_video(video, draft)
        written = _written(path)
    except (OSError, KeyError, ValueError) as error:
        raise SceneBoardError(f"No pude leer las escenas de «{path}». {error}") from error
    if not written["scenes"]:
        raise SceneBoardError(f"«{path}» no tiene escenas. Sacá --scenes o escribí qué muestra cada frase.")
    return SceneUpload(draft, {**written, "shown": shown, "draftFile": str(path), "times": times_of(draft)})


@dataclass
class Drawn:
    """What happened with the previews: the scenes drawn now and why the others have none."""
    links: list = field(default_factory=list)
    skipped: dict = field(default_factory=dict)


def draw_missing(request, vid, draft, board):
    """Draw only the scenes whose picture is not the one they need. The rest keep theirs."""
    missing = {view["link"]: view["key"] for view in board["views"]
               if not view["preview"] or view["preview"]["changed"]}
    skipped = {link_of(scene): reason for scene in draft.direction["scenes"]
               if link_of(scene) in missing and (reason := undrawn_reason(draft, scene))}
    pictures = draw_previews(draft, set(missing) - set(skipped))
    for link, picture in pictures.items():
        request("PUT", f"/api/scenes/{vid}/previews/{missing[link]}?link={urllib.parse.quote(link, safe='')}", raw=picture,
                content_type="image/jpeg")
    return Drawn(list(pictures), skipped)


def _replace_direction(path, direction):
    """Write the decisions of the page in the draft. What it said before stays in a numbered copy next to it."""
    before = path.read_text(encoding="utf-8")
    number = 1
    while (copy := path.with_name(f"{path.stem}.before-{number}.json")).exists():
        number += 1
    save_json(copy, json.loads(before))
    temporary = path.with_name(f"{path.name}.new")
    temporary.write_text(json.dumps({**json.loads(before), **direction}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    os.replace(temporary, path)
    return copy


def pull(request, workspace, vid, draft_file):
    """Reloop's scenes in the draft, checked with its voice. Returns the board, what was drawn and the copy, if any."""
    path = Path(draft_file).expanduser().resolve()
    board = request("GET", f"/api/scenes/{vid}")
    direction = {name: board[name] for name in DIRECTION}
    copy = None
    try:
        if _written(path) != direction:
            copy = _replace_direction(path, direction)
        draft = read_draft(workspace, path, exported=True)
    except (OSError, KeyError, ValueError) as error:
        if copy:
            os.replace(copy, path)
        raise SceneBoardError(f"Las escenas de Reloop no entran en «{path}», que quedó como estaba. {error}") from error
    sent = {**direction, "shown": board["shown"], "draftFile": str(path), "times": times_of(draft)}
    board = request("PUT", f"/api/scenes/{vid}", sent)
    return board, draw_missing(request, vid, draft, board), copy


def propose(request, workspace, vid, draft_file):
    """The scenes of the draft as a proposal over the ones in Reloop. The person decides there."""
    path = Path(draft_file).expanduser().resolve()
    try:
        read_draft(workspace, path, exported=True)
    except (OSError, ValueError) as error:
        raise SceneBoardError(f"No propuse nada. {error}") from error
    return request("POST", f"/api/history/scenes/{vid}/candidates", _written(path))
