"""Fixed review destinations. The job may request modes, never filesystem paths."""
import os
from pathlib import Path

AUTONOMY = "autonomia"
DIAGNOSTIC = "independencia"
PROOF_NAMES = {AUTONOMY: "autonomia.mp4", DIAGNOSTIC: "visual.mp4"}
MODES_FIELD = "visual_reviews"


def review_modes(data):
    modes = data.get(MODES_FIELD, [])
    if (not isinstance(modes, list) or any(not isinstance(name, str) or name not in PROOF_NAMES for name in modes)
            or len(set(modes)) != len(modes)):
        raise ValueError("En visual_reviews usá una lista sin repeticiones con autonomia o independencia.")
    return modes


def proof_path(video, mode):
    return Path(video).parent / "review" / "avances" / PROOF_NAMES[mode]


def companions(video):
    """Return only the approved types of review files generated alongside the selected attempt."""
    folder = Path(video).parent / "review"
    paths = [folder / Path(video).with_suffix(".srt").name, folder / "avances" / f"{Path(video).stem}.voice-processed.wav",
             *(proof_path(video, mode) for mode in PROOF_NAMES)]
    for path in paths:
        if folder.is_symlink() or path.parent.is_symlink() or path.is_symlink():
            raise ValueError(f"Revisá el enlace de la carpeta de control de {Path(video).name}.")
    return paths


def link_copies(render, destination, published):
    for source, target in zip(companions(render), companions(destination)):
        if source.is_file():
            target.parent.mkdir(parents=True, exist_ok=True)
            os.link(source, target)
            published.append(target)
