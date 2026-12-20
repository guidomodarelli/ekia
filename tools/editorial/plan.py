"""Convierte los tiempos de la voz en indicaciones para el motor de cada estilo."""
import math

from .anchors import suggest_anchors

TRANSCRIPT_TOLERANCE = 0.5
ACCENT_GAPS = {"vertical": 2.5, "horizontal": 4.0}
# Multiplicadores de intensidad y duración, respectivamente.
EMOTIONS = {"neutral": (1.0, 1.0), "calm": (0.7, 1.25), "urgent": (1.25, 0.75)}
DEFAULT_STRENGTH = 0.6
CAMERA_SECONDS = 1.20
MIN_GAP = CAMERA_SECONDS * max(length for _, length in EMOTIONS.values())
CAMERA_LEAD = 0.30
MIN_GRAPHIC_SECONDS = 0.32
GRAPHIC_SECONDS = 0.65
SOUND_SECONDS = {"click": 0.07, "pop": 0.13, "whoosh": 0.28, "impact": 0.24}
ACCENTS = {
    "warning": ("cross", "impact", "Señalar un problema"),
    "result": ("check", "pop", "Marcar la resolución"),
    "action": ("arrow", "whoosh", "Guiar el siguiente paso"),
    "focus": ("underline", "click", "Destacar un término o una cifra"),
}


def _event(layer, kind, index, start, end, strength, reason):
    return {"layer": layer, "kind": kind, "word_index": index, "start": start, "end": end,
            "strength": strength, "reason": reason}


def _number(value):
    return isinstance(value, (float, int)) and not isinstance(value, bool) and math.isfinite(value)


def validate_words(words, duration):
    if not _number(duration) or duration <= 0:
        raise ValueError("La duración de la pieza debe ser positiva y finita.")
    if not isinstance(words, list):
        raise ValueError("words debe ser una lista de palabras con tiempos.")
    previous_end = 0
    for index, word in enumerate(words):
        if not isinstance(word, dict):
            raise ValueError(f"words[{index}] debe ser un objeto con word, start y end.")
        start, end = word.get("start"), word.get("end")
        if not (_number(start) and _number(end) and previous_end <= start < min(end, duration)
                and end <= duration + TRANSCRIPT_TOLERANCE):
            raise ValueError(f"words[{index}] necesita tiempos crecientes, sin solapes y dentro del video.")
        if not isinstance(word.get("word"), str) or not word["word"].strip():
            raise ValueError(f"words[{index}] necesita una palabra visible.")
        previous_end = end


def validate_options(options):
    if not isinstance(options, dict):
        raise ValueError("Cada sección de editorial debe ser un objeto.")
    if "identity" in options and options["identity"] not in ("pixel", "classic"):
        raise ValueError("Elegí pixel o classic en editorial.identity.")
    if "strength" in options and not (_number(options["strength"]) and 0 < options["strength"] <= 1):
        raise ValueError("editorial requiere 0 < strength <= 1.")
    if "zoom" in options and not (_number(options["zoom"]) and 0 < options["zoom"] <= 1):
        raise ValueError("Usá un multiplicador mayor que 0 y hasta 1 en editorial.zoom.")
    if "gap" in options and not (_number(options["gap"]) and options["gap"] >= MIN_GAP):
        raise ValueError(f"El gap entre acentos debe ser de al menos {MIN_GAP} s.")
    if "emotion" in options and options["emotion"] not in tuple(EMOTIONS):
        raise ValueError(f"Usá uno de estos valores de emotion: {', '.join(EMOTIONS)}.")


def render_preferences(cfg):
    """Combine style, profile and per-video choices in increasing priority."""
    editorial = cfg.get("editorial", {})
    validate_options(editorial)
    preferences = {}
    for name in ("style", "profile"):
        options = editorial.get(name, {})
        validate_options(options)
        preferences.update(options)
    preferences.update(editorial)
    return preferences


def _direction(words, cfg):
    preferences = render_preferences(cfg)
    orientation = cfg.get("format", "vertical")
    if orientation not in tuple(ACCENT_GAPS):
        raise ValueError("format debe ser vertical u horizontal.")
    gap = preferences.get("gap", ACCENT_GAPS[orientation])
    cues = cfg.get("editorial", {}).get("cues", [])
    if not isinstance(cues, list):
        raise ValueError("editorial.cues debe ser una lista de indicaciones.")
    seen = set()
    for cue in cues:
        validate_options(cue)
        index = cue.get("word_index")
        if type(index) is not int or not 0 <= index < len(words) or index in seen:
            raise ValueError("Cada word_index de editorial.cues debe señalar una palabra única, desde cero.")
        seen.add(index)
        if cue.get("intent") not in (*ACCENTS, "rest"):
            raise ValueError(f"Usá uno de estos valores de intent: {', '.join(ACCENTS)}, rest.")
        if "reason" in cue and not (isinstance(cue["reason"], str) and cue["reason"].strip()):
            raise ValueError("Explicá el objetivo del acento en reason o quitá ese campo.")
    anchors = (list(suggest_anchors(words, cues, gap)) if words else
               [{"word_index": -1, "intent": "focus"}])
    if not anchors:
        raise ValueError("La dirección con rest cubre toda la pieza. Reservá al menos un acento.")
    for first, second in zip(anchors, anchors[1:]):
        if words[second["word_index"]]["start"] - words[first["word_index"]]["start"] < gap:
            raise ValueError(f"Separá las indicaciones de editorial.cues al menos {gap} s según gap.")
    return anchors, preferences


def build_plan(words, duration, cfg):
    """Devuelve eventos por tiempo, con índices sobre words. El índice -1 señala el título sin voz."""
    validate_words(words, duration)
    if not isinstance(cfg, dict):
        raise ValueError("La configuración del video debe ser un objeto.")
    hook = cfg.get("hook", [])
    if not isinstance(hook, list) or not all(isinstance(line, str) for line in hook):
        raise ValueError("hook debe ser una lista de líneas de texto.")
    if not words and not any(line.strip() for line in hook):
        raise ValueError("La edición necesita texto. Proporcioná una transcripción o un título en hook.")
    events = [_event("text", "word", index, word["start"], min(word["end"], duration), 0.3, "Seguir la voz")
              for index, word in enumerate(words)]
    if not words:
        events.append(_event("text", "hook", -1, 0, duration, 0.6, "Abrir con el título"))
    anchors, preferences = _direction(words, cfg)
    camera = "push"
    previous_camera = None
    previous_graphic = None
    for cue in anchors:
        index = cue["word_index"]
        start = words[index]["start"] if words else 0
        graphic, sound, rationale = ACCENTS[cue["intent"]]
        reason = cue.get("reason", rationale)
        emotion = cue.get("emotion", preferences.get("emotion", "neutral"))
        intensity, length_factor = EMOTIONS[emotion]
        strength = cue.get("strength", min(1, preferences.get("strength", DEFAULT_STRENGTH) * intensity))
        if words:
            events[index].update(kind="emphasis", strength=strength, reason=reason)
        else:
            events[0]["strength"] = strength
        # Preparar el encuadre antes del énfasis. Cerca del final, anticipar imagen y sonido juntos.
        graphic_start = max(0, min(start, duration - MIN_GRAPHIC_SECONDS))
        camera_start = max(0, graphic_start - CAMERA_LEAD)
        if previous_camera:
            previous_camera["end"] = min(previous_camera["end"], camera_start)
        camera_end = min(camera_start + CAMERA_SECONDS * length_factor, duration)
        previous_camera = _event("camera", camera, index, camera_start, camera_end, strength, reason)
        events.append(previous_camera)
        camera = "pull" if camera == "push" else "push"
        if cue.get("automatic") and graphic == previous_graphic:
            previous_graphic = None
            continue
        previous_graphic = graphic
        for layer, kind, length in (("graphic", graphic, GRAPHIC_SECONDS * length_factor),
                                    ("sfx", sound, SOUND_SECONDS[sound])):
            event = _event(layer, kind, index, graphic_start, min(graphic_start + length, duration), strength, reason)
            if kind == "underline" and cue.get("automatic"):
                event["automatic"] = True
            events.append(event)
    return sorted(events, key=lambda event: event["start"])
