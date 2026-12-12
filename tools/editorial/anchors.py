"""Señales locales para sugerir un foco por frase cuando falta dirección explícita."""
import re

PHRASE_PAUSE = 0.45  # segundos sin voz
PHRASE_LIMIT = 5.0  # el reconocedor puede entregar párrafos sin puntuar
NEGATIONS = {"no", "nunca", "jamás", "sin", "tampoco", "ni", "ningún", "ninguna"}
UNCERTAIN = NEGATIONS | {"si", "quizá", "quizás", "podría", "sino", "aunque", "digo", "perdón", "corrijo", "rectifico"}
WARNING = {"error", "errores", "problema", "riesgo", "falla", "peligro", "evitá", "evita", "cuidado"}
RESULT = {"funciona", "resuelto", "listo", "resultado", "logré", "solución", "éxito", "correcto"}
ACTION = {"probá", "prueba", "abrí", "abre", "guardá", "guarda", "mirá", "mira", "tocá", "elegí"}


def _ambiguous(words, tokens, phrase):
    """Una negación, condición o rectificación puede cambiar el sentido del bloque completo."""
    terms = set(tokens[phrase.start:phrase.stop])
    return bool(terms & UNCERTAIN or (terms & WARNING and terms & RESULT)
                or any("?" in words[index]["word"] or "¿" in words[index]["word"] for index in phrase)
                or "mejor dicho" in " ".join(tokens[phrase.start:phrase.stop]))


def _signal(token, ambiguous):
    if token in NEGATIONS:
        return 2, "focus"
    if not ambiguous:
        if token in WARNING:
            return 3, "warning"
        if token in RESULT:
            return 3, "result"
        if token in ACTION:
            return 3, "action"
    if any(character.isdigit() for character in token):
        return 2, "focus"
    return 0, "focus"


def _phrases(words):
    start = 0
    for index in range(1, len(words)):
        previous = words[index - 1]
        if (previous["word"].endswith((".", "!", "?", "…", ";"))
                or words[index]["start"] - previous["end"] >= PHRASE_PAUSE
                or words[index]["start"] - words[start]["start"] >= PHRASE_LIMIT):
            yield range(start, index)
            start = index
    yield range(start, len(words))


def suggest_anchors(words, cues, gap):
    """Ante una frase ambigua, destacar un término sin asignarle un juicio de valor."""
    tokens = [re.sub(r"[^\w]", "", word["word"].casefold()) for word in words]
    selected = {cue["word_index"]: cue for cue in cues}
    directed = [words[index]["start"] for index, cue in selected.items() if cue["intent"] != "rest"]
    next_start = 0
    for phrase in _phrases(words):
        marks = [selected[index] for index in phrase if index in selected]
        if marks:
            yield from (cue for cue in marks if cue["intent"] != "rest")
            continue
        ambiguous = _ambiguous(words, tokens, phrase)
        options = []
        for index in phrase:
            priority, intent = _signal(tokens[index], ambiguous)
            if re.search(r"\*[^*]+\*", words[index]["word"]):
                priority, intent = 4, "focus"
            options.append((priority, len(tokens[index]) if not priority else 0, -index, intent))
        _, _, negative_index, intent = max(options)
        index = -negative_index
        start = words[index]["start"]
        if start >= next_start and all(abs(time - start) >= gap for time in directed):
            yield {"word_index": index, "intent": intent, "automatic": True}
            next_start = start + gap
