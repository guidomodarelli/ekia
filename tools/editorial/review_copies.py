"""Fixed review destinations. The job may request modes, never filesystem paths."""
import os
from pathlib import Path

from director.profile_data import identifier, local_path, read_record

AUTONOMY = "autonomy"
DIAGNOSTIC = "independence"
PROOF_NAMES = {AUTONOMY: "autonomy.mp4", DIAGNOSTIC: "independence.mp4"}
PREVIEW_FOLDER = "previews"
MODES_FIELD = "visual_reviews"


def review_modes(data):
    modes = data.get(MODES_FIELD, [])
    if (not isinstance(modes, list) or any(not isinstance(name, str) or name not in PROOF_NAMES for name in modes)
            or len(set(modes)) != len(modes)):
        raise ValueError("En visual_reviews usá una lista sin repeticiones con autonomy o independence.")
    return modes


def _layout(workspace):
    """Honor the installed editor's external layout without accepting paths from jobs."""
    if workspace is None:
        return PREVIEW_FOLDER, PROOF_NAMES
    template = read_record(local_path(workspace, "plantillas", "edicion.json"))
    if "pruebas" not in template and "revision" not in template:
        return PREVIEW_FOLDER, PROOF_NAMES
    review, files = template.get("revision"), template.get("pruebas")
    if not isinstance(review, dict) or not isinstance(files, dict) or set(files) != set(PROOF_NAMES):
        raise ValueError("Revisá las dos pruebas y la carpeta de revisión en plantillas/edicion.json.")
    for name in files.values():
        if not isinstance(name, str) or not name.endswith(".mp4"):
            raise ValueError("Indicá archivos MP4 de revisión en plantillas/edicion.json.")
        identifier(name[:-4], "pruebas")
    if len(set(files.values())) != len(PROOF_NAMES):
        raise ValueError("Cada prueba de revisión necesita un nombre diferente en plantillas/edicion.json.")
    return identifier(review.get("avances"), "avances"), files


def companions(video, workspace):
    """Name each companion by role, keeping a distinct voice file per output."""
    video = Path(video)
    folder = video.parent / "review"
    previews, names = _layout(workspace)
    paths = {"subtitles": folder / video.with_suffix(".srt").name,
             "voice": folder / previews / f"{video.stem}.voice-processed.wav",
             **{mode: folder / previews / name for mode, name in names.items()}}
    for path in paths.values():
        if folder.is_symlink() or path.parent.is_symlink() or path.is_symlink():
            raise ValueError(f"Revisá el enlace de la carpeta de control de {video.name}.")
    return paths


def link_copies(render, destination, published, workspace):
    targets = companions(destination, workspace)
    for role, source in companions(render, workspace).items():
        if source.is_file():
            target = targets[role]
            target.parent.mkdir(parents=True, exist_ok=True)
            os.link(source, target)
            published.append(target)
