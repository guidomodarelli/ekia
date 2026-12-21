"""Read the editing context of one workspace, person and style."""
from pathlib import Path
import re

from editorial.plan import ACCENT_GAPS
from editorial.visual import DEFAULTS, MIN_FONT_SIZE

from .animations import animation_terms
from .profile_data import (AUTO_GRAPHICS, DEFAULT_STYLE, GRAPHICS, KINETIC, identifier, learned_path, learned_state,
                           local_path, read_record, validate_preferences)
from .profile_catalog import load_catalog


def _render_options(path):
    options = read_record(path)
    for key, value in options.items():
        if key == "hook_box":
            valid = value in ("black", "white")
        elif key == "hook_color":
            valid = value in ("green", "red")
        elif key in DEFAULTS and key != "crf":
            valid = type(value) is type(DEFAULTS[key])
            if valid and key.endswith("_size"):
                valid = value >= MIN_FONT_SIZE
        else:
            valid = False
        if not valid:
            raise ValueError(f"Parámetro visual inválido en {path}: revisá {key} en tools/director/profiles.md.")
    return options


def load_profile(workspace, profile=None, style=None, *, orientation="vertical", graphics=None):
    """Merge style defaults and explicit personal settings. Never pick an identity automatically."""
    root = Path(workspace).resolve()
    if orientation not in ACCENT_GAPS:
        raise ValueError("Elegí orientación vertical u horizontal.")
    warnings = []
    person = {}
    if profile is not None:
        identifier(profile, "profile")
        path = local_path(root, "profiles", profile + ".director.json")
        person = read_record(path)
        if not path.exists():
            warnings.append(f"El perfil {profile} todavía no tiene {path.name}. Se omiten sus recursos privados.")
    style = identifier(style if style is not None else person.get("style", DEFAULT_STYLE), "style")
    folder = local_path(root, "styles", style)
    if style not in (DEFAULT_STYLE, KINETIC) and not folder.is_dir():
        raise ValueError(f"No existe styles/{style}. Elegí un estilo instalado.")
    defaults = read_record(local_path(folder, "director.json"))
    engine = KINETIC if style == KINETIC else DEFAULT_STYLE
    if engine == KINETIC and orientation == "horizontal":
        warnings.append("El estilo kinético necesita un vertical. El video horizontal se edita con el motor EKIA.")
        engine = DEFAULT_STYLE
    history = read_record(learned_path(root, profile, style)).get("history", []) if profile else []
    learned, _ = learned_state(history)
    preferred = learned.pop("graphics", person.get("graphics", defaults.get("graphics", AUTO_GRAPHICS)))
    if graphics is None:
        graphics = preferred
    if graphics not in GRAPHICS:
        raise ValueError("Elegí auto, 2d o 3d en graphics.")
    settings = {}
    for record in (defaults, person):
        update = record.get("preferences", {})
        validate_preferences(update)
        settings.update(update)
    if isinstance(learned.get("gap"), dict):
        learned["gap"] = learned["gap"][orientation]
    if "music_level_db" in learned and learned.get("music", settings.get("music")) == "off":
        warnings.append("El volumen aprendido se conserva sin aplicar porque la música está desactivada.")
    validate_preferences(learned)
    settings.update(learned)
    render = _render_options(local_path(folder, "reel_config.json"))
    catalog, files, music = load_catalog(root, profile, person.get("library"))
    captions = person.get("captions", {})
    if not isinstance(captions, dict) or any(
            not isinstance(target, str) or not source.strip() or len(source.split()) != len(target.split())
            for source, target in captions.items()):
        raise ValueError("Cada regla de captions debe conservar la cantidad de palabras.")
    return {"profile": profile, "style": style, "engine": engine, "graphics": graphics,
            "preferences": settings, "render": render, "catalog": catalog, "files": files, "music": music,
            "captions": captions, "warnings": warnings, "animation_terms": animation_terms(defaults.get("animation_terms", {}))}


def apply_captions(words, context):
    """Replace authorized phrases on a timed copy, matching the longest phrase first."""
    copy = [word.copy() for word in words]
    rules = {tuple(source.casefold().split()): target.split() for source, target in context["captions"].items()}
    sizes = sorted({len(phrase) for phrase in rules}, reverse=True)
    parts = [re.fullmatch(r"(\W*)(.*?)(\W*)", item["word"]).groups() for item in words]
    terms = [center.casefold() for _, center, _ in parts]
    index = 0
    while index < len(copy):
        for size in sizes:
            phrase = tuple(terms[index:index + size])
            if len(phrase) == size and phrase in rules:
                for offset, replacement in enumerate(rules[phrase], index):
                    prefix, original, suffix = parts[offset]
                    if original.isupper():
                        replacement = replacement.upper()
                    elif original.istitle():
                        replacement = replacement[:1].upper() + replacement[1:]
                    copy[offset]["word"] = prefix + replacement + suffix
                index += size
                break
        else:
            index += 1
    return copy
