"""Choose an approved musical layer or a deliberate pause."""
from pathlib import Path
import re

from editorial.audio import has_audio
from .music_detection import contains_music
from .instrumental import compose

MIN_MUSIC_SECONDS = 1.5


def choose_music(direction, observations, context, folder, *, progress=None):
    """Choose locally from the active person's approved tracks, never model-generated paths."""
    preferences = context.get("preferences", {})
    intent = " ".join(preferences.get(key, "") for key in ("brief", "purpose")).casefold()
    if preferences.get("music") == "off" or re.search(r"\b(sin música|sin musica|en silencio|solo voz|a capela)\b", intent):
        return {"path": None, "reason": "Se respeta el pedido de dejar la pieza sin música adicional."}
    duration = observations["duration"]
    if duration < MIN_MUSIC_SECONDS:
        return {"path": None, "reason": "La pieza es demasiado breve para iniciar una frase musical."}
    if progress:
        progress("Revisando la pista original")
    if observations["voice"]["has_audio"] and contains_music(
            observations["source"], duration, observations["words"]):
        return {"path": None, "reason": "Se conserva el audio original porque se detectó posible música o sonido sin voz."}
    emotion = direction["emotion"]
    for track in context.get("music", []):
        if track["emotion"] == emotion:
            path = Path(track["path"])
            if not path.is_file() or not has_audio(str(path)):
                raise ValueError(f"La pista aprobada {path.name} ya no está disponible. Revisá el catálogo.")
            return {"path": str(path.resolve()), "reason": "Pista del catálogo autorizado que coincide con el tono."}
    if progress:
        progress("Componiendo una base instrumental local")
    path, tempo = compose(Path(folder).resolve(), emotion, observations["voice"]["pace"], duration)
    return {"path": path, "reason": f"Base original adaptada al tono y al ritmo de la pieza, {tempo} pulsos por minuto."}
