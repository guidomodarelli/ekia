"""Construct a closed catalog from the selected person's explicit local manifest."""
import math
from pathlib import Path
import subprocess

from PIL import Image

from editorial.audio import has_audio
from editorial.b_roll import STILL_IMAGES, video_length
from editorial.plan import EMOTIONS
from .profile_data import RESOURCES_FOLDER, identifier, local_path, profile_parts, read_record, workspace_folder

MAX_CATALOG_SIZE = 64
MAX_DESCRIPTION = 140
TAKE_LABELS = ("place", "action")   # where an own take was recorded and what it shows
MAX_TAKE_LABEL = 60
CLEAR_ZONES = ("top", "center", "bottom")   # where a text fits, with the words of styles/kinetic/short_text.py
VIDEO_TYPES = {".mp4", ".mov", ".m4v", ".webm", ".mkv"}
AUDIO_TYPES = {".wav", ".mp3", ".m4a", ".aac", ".flac", ".ogg"}


def _resource(folder, entry, extensions):
    """Accept a file name, never a URL, nested path or a link into another library."""
    name = entry.get("path")
    if (not isinstance(name, str) or any(character in name for character in ("/", "\\", ":"))
            or Path(name).suffix.lower() not in extensions):
        raise ValueError(f"Indicá un nombre de archivo local válido en {folder.name}/director.json.")
    path = local_path(folder, name)
    if not path.is_file():
        raise ValueError(f"No está el recurso {path}. Revisá el catálogo de {folder.name}.")
    return path


def _take_labels(name, entry):
    """The optional labels of an own take, to choose it by place, action and room for the text."""
    labels = {}
    for field in TAKE_LABELS:
        if field not in entry:
            continue
        value = entry[field]
        if not isinstance(value, str) or not value.strip() or len(value) > MAX_TAKE_LABEL:
            raise ValueError(f"Revisá {field} en {name}. Usá entre 1 y {MAX_TAKE_LABEL} caracteres.")
        labels[field] = value.strip()
    if "clear_zone" in entry:
        if entry["clear_zone"] not in CLEAR_ZONES:
            raise ValueError(f"Revisá clear_zone en {name}. Usá {', '.join(CLEAR_ZONES)}.")
        labels["clear_zone"] = entry["clear_zone"]
    return labels


def validate_visual(folder, entry):
    """Return a validated path-free catalog item and its separate, authorized file path."""
    if not isinstance(entry, dict) or entry.get("kind") not in ("image", "video"):
        raise ValueError("Cada apoyo debe ser un objeto con kind image o video.")
    name = identifier(entry.get("id"), "id")
    family = identifier(entry.get("family", name), "family")
    description = entry.get("description")
    if not isinstance(description, str) or not description.strip() or len(description) > MAX_DESCRIPTION:
        raise ValueError(f"Revisá description en {name}. Usá entre 1 y {MAX_DESCRIPTION} caracteres.")
    item = {"id": name, "family": family, "description": description.strip(), "kind": entry["kind"],
            **_take_labels(name, entry)}
    path, duration = validate_visual_file(folder, entry)
    if duration is not None:
        item["duration"] = duration
    return item, str(path)


def validate_visual_file(folder, entry):
    """Inspect the original media before any model-generated labels are available."""
    image = entry["kind"] == "image"
    duration = None
    path = _resource(folder, entry, STILL_IMAGES if image else VIDEO_TYPES)
    try:
        if image:
            with Image.open(path) as picture:
                if getattr(picture, "is_animated", False):
                    raise ValueError("Convertí la animación a un video.")
                picture.verify()
        else:
            duration = video_length(path)
            if not math.isfinite(duration) or duration <= 0:
                raise ValueError("Falta duración de video.")
    except (OSError, subprocess.CalledProcessError, ValueError, SyntaxError) as error:
        raise ValueError(f"No se pudo validar el recurso {entry['id']} en {path}. Revisá el archivo.") from error
    return path, duration


def _track(folder, entry):
    if not isinstance(entry, dict) or entry.get("emotion") not in tuple(EMOTIONS):
        raise ValueError(f"Cada tema de {folder.name} necesita una emoción válida en emotion.")
    path = _resource(folder, entry, AUDIO_TYPES)
    try:
        if not has_audio(path):
            raise ValueError(f"Falta la pista de audio en {path}.")
    except (OSError, subprocess.CalledProcessError) as error:
        raise ValueError(f"No se pudo leer la música de {path}. Revisá el formato.") from error
    return {"path": str(path), "emotion": entry["emotion"]}


def load_catalog(root, profile, library):
    """Keep paths out of the model input and preserve the physical duration of every clip."""
    if library is None:
        return [], {}, []
    name = identifier(library, "library")
    parts = profile_parts(profile, root) if profile else ()
    if len(parts) > 1:
        if parts[-1] != name:
            raise ValueError("El campo library debe coincidir con el nombre del proyecto.")
        folder = local_path(root, "assets", *parts, workspace_folder(root, RESOURCES_FOLDER))
    else:
        folder = local_path(root, "assets", name)
    path = local_path(folder, "director.json")
    manifest = read_record(path)
    if not profile or manifest.get("owner") != profile:
        raise ValueError(f"Falta {path} o su owner pertenece a otra persona. Revisá library.")
    entries, tracks = manifest.get("catalog", []), manifest.get("music", [])
    if not isinstance(entries, list) or len(entries) > MAX_CATALOG_SIZE or not isinstance(tracks, list):
        raise ValueError(f"Usá listas en music y catalog, con hasta {MAX_CATALOG_SIZE} apoyos en {path}.")
    catalog, files = [], {}
    for entry in entries:
        item, file = validate_visual(folder, entry)
        name = item["id"]
        if name == "camera" or name in files:
            raise ValueError(f"El id {name} está repetido o reservado. Revisá {path}.")
        catalog.append(item)
        files[name] = file
    return catalog, files, [_track(folder, track) for track in tracks]
