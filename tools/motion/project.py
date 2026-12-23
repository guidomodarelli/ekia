"""A motion project: a folder with `movie.tsx` (the picture) and `movie.json` (duration, voice and sounds)."""
from dataclasses import dataclass
import json
from pathlib import Path
import shutil

from .soundtrack import SOUNDS, Sound

TEMPLATE = Path(__file__).resolve().parent / "template"
MOVIE, SETTINGS = "movie.tsx", "movie.json"
SETTING_NAMES = {"duration", "voice", "sounds"}


class ProjectError(ValueError):
    """What the person has to fix in the project, in their language."""


@dataclass(frozen=True)
class Project:
    folder: Path
    duration: float
    voice: Path | None
    sounds: tuple[Sound, ...]

    @property
    def movie(self):
        return self.folder / MOVIE


def is_number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def create(folder):
    """Copies the example movie into a new folder. It never writes over something that exists."""
    folder = Path(folder).expanduser().resolve()
    if folder.exists() and (not folder.is_dir() or any(folder.iterdir())):
        raise ProjectError(f"{folder} ya existe y no está vacía: elegí una carpeta nueva")
    shutil.copytree(TEMPLATE, folder, dirs_exist_ok=True)
    return folder


def load(folder):
    folder = Path(folder).expanduser().resolve()
    settings_path = folder / SETTINGS
    for path in (folder / MOVIE, settings_path):
        if not path.is_file():
            raise ProjectError(f"falta {path}: creá el proyecto con «reel_3d.py new <carpeta>»")
    try:
        settings = json.loads(settings_path.read_text(encoding="utf-8"))
    except ValueError as error:
        raise ProjectError(f"{settings_path} no es un JSON válido: {error}") from error
    if not isinstance(settings, dict):
        raise ProjectError(f"{settings_path} tiene que ser un objeto con {', '.join(sorted(SETTING_NAMES))}")
    unknown = settings.keys() - SETTING_NAMES
    if unknown:
        raise ProjectError(f"{settings_path}: no existe {', '.join(sorted(unknown))}. Valen {', '.join(sorted(SETTING_NAMES))}")
    duration = settings.get("duration")
    if not is_number(duration) or duration <= 0:
        raise ProjectError(f"{settings_path}: «duration» tiene que ser un número de segundos mayor que cero")
    voice = settings.get("voice")
    if voice is not None:
        voice = (folder / str(voice)).resolve()
        if not voice.is_file():
            raise ProjectError(f"{settings_path}: no encuentro la voz en {voice}")
    return Project(folder, float(duration), voice, read_sounds(settings.get("sounds", []), duration, settings_path))


def read_sounds(entries, duration, settings_path):
    if not isinstance(entries, list):
        raise ProjectError(f"{settings_path}: «sounds» tiene que ser una lista")
    sounds = []
    for number, entry in enumerate(entries, 1):
        where = f"{settings_path}: el sonido {number}"
        if not isinstance(entry, dict) or entry.get("kind") not in SOUNDS:
            raise ProjectError(f"{where} necesita «kind», uno de {', '.join(SOUNDS)}")
        settings = {name: value for name, value in entry.items() if name != "kind"}
        shape = SOUNDS[entry["kind"]].shape
        allowed = {"time", "level_db", "pan", *shape}
        if settings.keys() - allowed:
            raise ProjectError(f"{where} ({entry['kind']}) no admite {', '.join(sorted(settings.keys() - allowed))}. Valen {', '.join(sorted(allowed))}")
        if not all(is_number(value) for value in settings.values()):
            raise ProjectError(f"{where} ({entry['kind']}) solo lleva números")
        if not 0 <= settings.get("time", -1) < duration:
            raise ProjectError(f"{where} ({entry['kind']}) necesita «time» entre 0 y {duration}")
        if not -1 <= settings.get("pan", 0) <= 1:
            raise ProjectError(f"{where} ({entry['kind']}) necesita «pan» entre -1 (izquierda) y 1 (derecha)")
        if any(settings.get(name, 1) <= 0 for name in shape):
            raise ProjectError(f"{where} ({entry['kind']}) necesita {' y '.join(f'«{name}»' for name in shape)} mayor que cero")
        sounds.append(Sound(entry["kind"], settings["time"], settings.get("level_db"), settings.get("pan", 0.0),
                            {name: settings[name] for name in shape if name in settings}))
    return tuple(sounds)
