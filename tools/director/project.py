"""Keep source files, previous renders and private work folders distinct."""
from dataclasses import dataclass
from itertools import count
import json
import os
from pathlib import Path
import subprocess

import ff
from .profile_data import local_path

EDITED_FOLDER = "3 Editados"
WORK_SUFFIX = ".work"
VIDEO_SUFFIX = ".mp4"
REPORT_SUFFIX = ".director.json"
WORDS_SUFFIX = ".words.json"
CUTS_SUFFIX = ".cuts.json"
EDITORIAL_SUFFIX = ".editorial.json"
RENDER_SIDECARS = (WORDS_SUFFIX, CUTS_SUFFIX, EDITORIAL_SUFFIX, ".layout.json", ".sound.json", ".eyes.json")
ALL_OUTPUTS = (VIDEO_SUFFIX, REPORT_SUFFIX, *RENDER_SIDECARS)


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
    def draft(self):
        return self.work / "draft.json"

    def occupied(self):
        return any(os.path.lexists(self.output.with_suffix(suffix)) for suffix in ALL_OUTPUTS)


def reserve(workspace, source, output=None):
    """Reserve the version by creating its private work directory exclusively."""
    validate_output(output)
    if output is None:
        if source.stem in (".", ".."):
            raise ValueError("El nombre de la grabación no sirve como carpeta. Usá --output.")
        folder = local_path(workspace, EDITED_FOLDER, source.stem)
    else:
        folder = output.parent.resolve()
    folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    for version in count(1):
        project = Project(folder / (output.name if output is not None else f"reel_v{version}.mp4"))
        if not project.occupied():
            try:
                project.work.mkdir(mode=0o700)
                return project
            except FileExistsError:
                if output is not None:
                    raise ValueError(f"Ya existe «{project.work}». Elegí otra versión en --output.")
        if output is not None:
            raise ValueError(f"Ya hay archivos de «{output.name}». Elegí otra versión en --output.")


def project_settings(project, profile, style):
    """Honor the identity declared at the destination, never infer a person from the images."""
    for name in ("project.txt", "proyecto.txt"):
        path = local_path(project.output.parent, name)
        if path.is_file():
            saved = {}
            for line in path.read_text(encoding="utf-8").splitlines():
                key, _, value = line.partition(":")
                if value.strip():
                    saved[key.strip().lower()] = value.strip().lower()
            if profile and saved.get("para") != profile:
                break
            return profile or saved.get("para"), style or saved.get("estilo")
    return profile, style
