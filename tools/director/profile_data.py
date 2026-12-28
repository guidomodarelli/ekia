"""Shared bounds and path validation for profile configuration and private preferences."""
import json
import math
import re

from editorial.audience import validate_audience
from editorial.plan import ACCENT_GAPS, validate_options

SLUG = re.compile(r"[a-z0-9][a-z0-9_-]*")
PROFILE = re.compile(rf"{SLUG.pattern}(?:/{SLUG.pattern})?")
PROJECTS_FOLDER = "projects"
RESOURCES_FOLDER = "resources"
WORKSPACE_ROLES = {PROJECTS_FOLDER: "proyectos", RESOURCES_FOLDER: "recursos"}
DEFAULT_STYLE = "ekia"
KINETIC = "kinetic"
AUTO_GRAPHICS = "auto"
GRAPHICS = (AUTO_GRAPHICS, "2d", "3d")
PREFERENCES = {"audience", "identity", "strength", "gap", "emotion", "purpose", "brief", "music", "music_level_db", "zoom"}
MUSIC_MIN_DB = -40
MUSIC_MAX_DB = -18


def identifier(value, field):
    pattern = PROFILE if field == "profile" else SLUG
    if not isinstance(value, str) or not pattern.fullmatch(value):
        raise ValueError(f"Usá letras minúsculas, números, guion o guion bajo en {field}.")
    return value


def workspace_folder(root, role):
    """Honor a declared production layout only for the editor's workspace, never internal storage."""
    if root is None:
        return role
    template = local_path(root, "plantillas", "edicion.json")
    if not template.exists():
        return role
    layout = read_record(template).get("perfil")
    key = WORKSPACE_ROLES[role]
    if not isinstance(layout, dict):
        raise ValueError("Revisá el ámbito perfil en plantillas/edicion.json.")
    return identifier(layout.get(key), key)


def profile_parts(profile, workspace=None):
    """Map a person or a single owner/project identifier onto private workspace folders."""
    owner, _, project = identifier(profile, "profile").partition("/")
    return (owner, workspace_folder(workspace, PROJECTS_FOLDER), project) if project else (owner,)


def profile_path(root, profile):
    """Resolve the same project settings for preproduction and automatic direction."""
    parts = profile_parts(profile, root)
    if len(parts) == 1:
        return local_path(root, "profiles", parts[0] + ".director.json")
    return local_path(root, "profiles", *parts, "director.json")


def local_path(root, *parts):
    """Paths in the workspace cannot redirect one profile into another through links."""
    path = root.joinpath(*parts)
    if path.resolve() != path:
        raise ValueError(f"Revisá la ruta {path.name}. Usá un archivo propio, sin enlaces ni directorios externos.")
    return path


def read_record(path):
    try:
        record = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return {}
    except (OSError, ValueError) as error:
        raise ValueError(f"No se pudo leer {path}. Revisá el acceso y el formato JSON.") from error
    if not isinstance(record, dict):
        raise ValueError(f"{path} debe contener un objeto JSON.")
    return record


def validate_preferences(settings):
    validate_options(settings)
    validate_audience(settings.get("audience", {}))
    if set(settings) - PREFERENCES:
        raise ValueError("Revisá los campos de preferences en tools/director/profiles.md.")
    if settings.get("music", "auto") not in ("auto", "off"):
        raise ValueError("Elegí auto u off en preferences.music.")
    for key in ("brief", "purpose"):
        if key in settings and (not isinstance(settings[key], str) or not settings[key].strip()):
            raise ValueError(f"Revisá el texto de preferences.{key}.")
    if "music_level_db" in settings:
        value = settings["music_level_db"]
        if type(value) not in (int, float) or not math.isfinite(value):
            raise ValueError("Indicá un número finito en preferences.music_level_db.")
        if not MUSIC_MIN_DB <= value <= MUSIC_MAX_DB:
            raise ValueError(f"Elegí entre {MUSIC_MIN_DB} y {MUSIC_MAX_DB} dB en preferences.music_level_db.")


def learned_path(workspace, profile, style):
    """Write only to the private store scoped to the workspace, person and style."""
    return local_path(workspace, "profiles", ".learned", *profile_parts(profile),
                      identifier(style, "style") + ".json")


def learned_state(history):
    """Replay explicit changes. A reset removes an override and reveals the current base setting."""
    if not isinstance(history, list):
        raise ValueError("El historial de aprendizaje debe ser una lista. Revisá profiles/.learned.")
    settings = {}
    sources = {}
    for entry in history:
        if (not isinstance(entry, dict) or not isinstance(entry.get("changes"), dict)
                or entry.get("source") not in ("feedback", "retention")):
            raise ValueError("Hay una corrección inválida en el historial de profiles/.learned.")
        for key, value in entry["changes"].items():
            if key not in {"gap", "strength", "emotion", "music", "zoom", "music_level_db", "graphics"}:
                raise ValueError("Campo de aprendizaje desconocido. Revisá profiles/.learned.")
            if key == "gap" and isinstance(value, dict):
                if value.keys() != ACCENT_GAPS.keys():
                    raise ValueError("Falta un formato del campo gap en profiles/.learned.")
                for interval in value.values():
                    validate_options({"gap": interval})
            if value is None:
                settings.pop(key, None)
                sources.pop(key, None)
            else:
                settings[key] = value
                sources[key] = entry["source"]
    return settings, sources
