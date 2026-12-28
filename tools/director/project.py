"""Keep source files, previous renders and private work folders distinct."""
from dataclasses import dataclass
import json
import os
from pathlib import Path
import re
import subprocess

import ff
from editorial.review_copies import companions
from .profile_data import local_path, profile_parts

EDITED_FOLDER = "3 Edited"
WORK_SUFFIX = ".work"
VIDEO_SUFFIX = ".mp4"
REPORT_SUFFIX = ".director.json"
WORDS_SUFFIX = ".words.json"
CUTS_SUFFIX = ".cuts.json"
EDITORIAL_SUFFIX = ".editorial.json"
RENDER_SIDECARS = (WORDS_SUFFIX, CUTS_SUFFIX, EDITORIAL_SUFFIX, ".layout.json", ".sound.json", ".eyes.json")
ALL_OUTPUTS = (VIDEO_SUFFIX, REPORT_SUFFIX, *RENDER_SIDECARS)
PROJECT_FILE = "project.txt"
PROJECT_SEARCH_LEVELS = 3
# One folder per version: 3 Edited/<project>/v<N>/reel_v<N>.mp4 with every companion file inside. The same names are
# the contract of Slate's verification/reel_contracts.py (VERSION_FOLDER_PATTERN): this
# module cannot import it because the engine is only bound after the version is reserved.
VERSION_FOLDER_PATTERN = re.compile(r"v(\d+)[a-z]*")


def orientation(source):
    """Use displayed dimensions, including the rotation of a phone's recorded stream."""
    if not source.is_file():
        raise ValueError(f"No encuentro el video «{source}». Revisá la ruta de entrada.")
    command = [ff.ffprobe(), "-v", "error", "-select_streams", "v:0", "-of", "json",
               "-show_entries", "stream=width,height:stream_tags=rotate:stream_side_data=rotation", str(source)]
    try:
        stream = json.loads(subprocess.check_output(command, stderr=subprocess.PIPE))["streams"][0]
        width, height = stream["width"], stream["height"]
        rotation = next((item["rotation"] for item in stream.get("side_data_list", []) if "rotation" in item),
                        stream.get("tags", {}).get("rotate", 0))
        if int(rotation) % 180 == 90:
            width, height = height, width
        if min(width, height) <= 0:
            raise ValueError("Tamaño de cuadro vacío.")
    except (subprocess.CalledProcessError, KeyError, ValueError, IndexError) as error:
        raise ValueError(f"No pude leer el video «{source.name}». Revisá su pista de imagen con ffprobe.") from error
    return "horizontal" if width > height else "vertical"


def validate_output(path):
    if path is not None and (path.suffix != VIDEO_SUFFIX or path.stem in (".", "..")):
        raise ValueError("Indicá un archivo nuevo con extensión .mp4 en --output.")


@dataclass(frozen=True)
class Project:
    output: Path

    @property
    def work(self):
        return self.output.with_suffix(WORK_SUFFIX)

    @property
    def root(self):
        """The project folder, where project.txt lives: one level above a version folder (v3/reel_v3.mp4)."""
        folder = self.output.parent
        return folder.parent if VERSION_FOLDER_PATTERN.fullmatch(folder.name) else folder

    @property
    def draft(self):
        return self.work / "draft.json"

    def occupied(self, workspace):
        return (any(os.path.lexists(self.output.with_suffix(suffix)) for suffix in ALL_OUTPUTS)
                or any(os.path.lexists(path) for path in companions(self.output, workspace).values()))


def next_version_number(folder):
    """The next free version of a project folder: one more than the highest version folder (v12, v10b)."""
    taken = [0]
    if folder.is_dir():
        for entry in folder.iterdir():
            match = VERSION_FOLDER_PATTERN.fullmatch(entry.name) if entry.is_dir() else None
            if match:
                taken.append(int(match.group(1)))
    return max(taken) + 1


def reserve(workspace, source, output=None, *, profile=None):
    """Reserve the version by creating its private work directory exclusively."""
    validate_output(output)
    parts = profile_parts(profile, workspace) if profile is not None else ()
    if output is not None:
        project = Project(output.parent.resolve() / output.name)
        project.output.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        if project.occupied(workspace):
            raise ValueError(f"Ya hay archivos de «{output.name}». Elegí otra versión en --output.")
        try:
            project.work.mkdir(mode=0o700)
        except FileExistsError:
            raise ValueError(f"Ya existe «{project.work}». Elegí otra versión en --output.")
        return project
    if source.stem in (".", ".."):
        raise ValueError("El nombre de la grabación no sirve como carpeta. Usá --output.")
    project_scope = parts if len(parts) > 1 else ()
    folder = local_path(workspace, EDITED_FOLDER, *project_scope, source.stem)
    folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    version = next_version_number(folder)
    while True:
        version_folder = folder / f"v{version}"
        try:
            version_folder.mkdir(mode=0o700)
        except FileExistsError:   # another run took this number first
            version += 1
            continue
        project = Project(version_folder / f"reel_v{version}.mp4")
        project.work.mkdir(mode=0o700)
        return project


def _project_file(folder):
    """The project.txt in the version folder or in the ones above it, never above «3 Edited». A video
    saved straight in «3 Edited» still reads the file next to it."""
    for level in range(PROJECT_SEARCH_LEVELS):
        if level and folder.name == EDITED_FOLDER:
            break
        path = local_path(folder, PROJECT_FILE)
        if path.is_file():
            return path
        if folder.parent == folder:
            break
        folder = folder.parent
    return None


def project_settings(project, profile, style):
    """Honor the identity declared at the destination, never infer a person from the images."""
    path = _project_file(project.output.parent)
    if path is not None:
        saved = {}
        for line in path.read_text(encoding="utf-8").splitlines():
            key, _, value = line.partition(":")
            if value.strip():
                saved[key.strip().lower()] = value.strip().lower()
        if not profile or saved.get("para") == profile:
            return profile or saved.get("para"), style or saved.get("estilo")
    return profile, style
