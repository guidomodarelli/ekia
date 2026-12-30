"""Passages that may add nothing, for a person to judge. A signal never blocks a save and never counts seconds alone.

Each one names the literal phrase, why it looks spare, what it costs in every opening and what to try instead.
"""
import re

from text_limits import visible_text

from .audience import normalized
from .opening_times import without_directions, words_in_dialogue
from .quantities import stated

GREETING, DELAY, REPETITION, CONCEPTS, VARIANT = ("filler.greeting", "filler.delay", "filler.repetition",
                                                  "filler.concepts", "filler.variant")
SENTENCE = re.compile(r"[^.!?…\n]+(?:[.!?…]+[»\"”)]*)?")
GREETS = re.compile(r"(?:hola|buenas|buen dia|buenos dias|bienvenid[oa]s?|como estan|que tal)\b")
# These talk about the video or ask for attention. One can be a transition, two in a row delay the subject.
STALLS = [re.compile(rf"\b(?:{pattern})\b") for pattern in (
    r"algo (?:muy |realmente )?(?:fundamental|importante|clave|increible)", r"antes de (?:seguir|empezar|arrancar|continuar|contarte)",
    r"(?:estan|estas|estes|esten) (?:viendo|mirando)", r"vale la pena que", r"(?:nos )?tom(?:emos|ate|arnos) (?:unos|un) (?:segundos?|minutos?|momento)",
    r"lo importante que es", r"(?:prestar(?:le)?|presta|presten|prestemos) (?:mucha )?atencion", r"este tema",
    r"(?:este|el) video", r"quedate (?:hasta|que|conmigo)", r"como te (?:decia|venia diciendo|dije)",
    r"(?:con|a) la explicacion", r"(?:te|les) (?:voy|vamos) a (?:contar|explicar|mostrar)", r"sin mas (?:vueltas|preambulos)")]
MIN_STALLS = 2
# A needed limit is not filler, even next to one of those phrases.
LIMITS = re.compile(r"\b(?:salvo|excepto|solo si|siempre que|no (?:sirve|alcanza|vale|prueba|demuestra|significa|funciona))\b")
DENIES = re.compile(r"\b(?:no|nunca|tampoco|sin|jamas|ya)\b")
COMMON = {"para", "como", "esta", "este", "estas", "estos", "esto", "esos", "esas", "pero", "porque", "cuando", "donde",
          "desde", "hasta", "sobre", "entre", "tambien", "todo", "toda", "todos", "todas", "cada", "mismo", "misma",
          "tiene", "tenes", "puede", "podes", "hace", "algo", "cual", "cuales", "quien", "antes", "despues", "otra", "otro"}
MIN_SHARED_WORDS = 4
SAME_SENTENCE = 0.7
SAME_OPENING = 0.6
MANY_CONCEPTS = 5
WORDS_PER_CONCEPT = 4
MIN_REASON_WORDS = 3

ADVICE = {
    GREETING: ("Saluda antes de dar un motivo para quedarse.", "Empezá por lo que sigue y dejá el saludo solo si es parte del personaje."),
    DELAY: ("Habla del video o pide atención y no suma un dato, una prueba ni una emoción.",
            "Sacalo o reemplazalo por la próxima pista."),
    REPETITION: ("Repite lo que ya se dijo.", "Dejá la versión más concreta de las dos."),
    CONCEPTS: ("Nombra muchas cosas juntas y ninguna se llega a imaginar.", "Elegí una y mostrala con un caso."),
}


def _words(text):
    return [word for word in text.split() if re.search(r"\w", word)]


def _subject(text):
    return {word for word in normalized(text).split() if len(word) > 3 and word not in COMMON}


def _alike(first, second):
    return len(first & second) / len(first | second) if min(len(first), len(second)) >= MIN_SHARED_WORDS else 0


def _says_the_same(first, second):
    """A question and its answer, a change of mind or another figure are not a repetition."""
    return (_alike(_subject(first), _subject(second)) >= SAME_SENTENCE and ("?" in first) == ("?" in second)
            and set(DENIES.findall(normalized(first))) == set(DENIES.findall(normalized(second)))
            and stated(first) == stated(second))


def _blocks(script, opening):
    yield "G", visible_text(opening.get("dice") or ""), bool(opening.get("tomas") or opening.get("placa"))
    for number, part in enumerate(script.get("partes") or [], 1):
        yield f"B{number}", visible_text(part.get("texto") or ""), bool(part.get("tomas") or part.get("pantalla"))
    yield "C", visible_text(script.get("cierre") or ""), bool(script.get("cierre_tomas"))


def _sentences(text):
    return [(match.start() + len(match[0]) - len(match[0].lstrip()), match[0].strip())
            for match in SENTENCE.finditer(text) if match[0].strip()]


def _spare_passages(text, heard):
    """Yield (code, offset, quote). `heard` keeps what was already said in this version."""
    stalled = []

    def close():
        found = {pattern.pattern for _, sentence in stalled for pattern in STALLS if pattern.search(normalized(sentence))}
        if len(found) >= MIN_STALLS:
            begin, (last, sentence) = stalled[0][0], stalled[-1]
            yield DELAY, begin, text[begin:last + len(sentence)]
        stalled.clear()

    for offset, sentence in _sentences(text):
        plain = normalized(sentence)
        if (any(pattern.search(plain) for pattern in STALLS) and not LIMITS.search(plain) and not stated(sentence)
                and "«" not in sentence):
            stalled.append((offset, sentence))
        else:
            yield from close()
        if GREETS.match(plain):
            yield GREETING, offset, re.split(r"(?<=[,;:.!?])\s", sentence)[0]
        elif any(_says_the_same(before, sentence) for before in heard):
            yield REPETITION, offset, sentence
        named = [piece for piece in re.split(r"[,;:]|\s[ye]\s", sentence) if _words(piece)]
        if sum(len(_words(piece)) <= WORDS_PER_CONCEPT for piece in named) >= MANY_CONCEPTS:
            yield CONCEPTS, offset, sentence
        heard.append(sentence)
    yield from close()


def _answer_word(script, opening, item, proofs):
    """How many words go before the answer that the review names, or None when nobody located it."""
    proof = proofs.get(item.get("answer")) if isinstance(item, dict) and isinstance(item.get("answer"), str) else None
    if not isinstance(proof, dict) or proof.get("field", "text") != "text":
        return None
    count = 0
    for at, text, _ in _blocks(script, opening):
        dialogue = without_directions(text, preserve_offsets=True)
        if at == proof.get("at"):
            phrase = visible_text(str(proof.get("quote") or "")).rstrip(".")
            if not phrase:
                return None
            for mention in re.finditer(re.escape(phrase), text, re.IGNORECASE):
                if words_in_dialogue(dialogue[mention.start():mention.end()]):
                    return count + len(words_in_dialogue(dialogue[:mention.start()]))
            return None
        count += len(words_in_dialogue(dialogue))
    return None


def _explained(value):
    return isinstance(value, str) and len(value.split()) >= MIN_REASON_WORDS


def _accepted(review, at, code, quote):
    """The author explained this passage, or the independent reading found what it gives."""
    decisions = review.get("decisions")
    if isinstance(decisions, dict) and _explained(decisions.get(f"{at} {code}")):
        return True
    critique = review.get("critique")
    marks = critique.get("map") if isinstance(critique, dict) else None
    return any(isinstance(mark, dict) and mark.get("at") == at and mark.get("change") not in (None, "none")
               and normalized(str(mark.get("quote") or "")) and normalized(str(mark["quote"])) in normalized(quote)
               for mark in (marks if isinstance(marks, list) else []))


def _seconds(value):
    return f"{value:.1f}".replace(".", ",") + " s"


def _effect(first_word, words, answer, pace):
    if answer is None:
        return f"Ocupa {_seconds(words / pace)}."
    if first_word < answer:
        return f"La respuesta empieza a los {_seconds(answer / pace)}. Sin este tramo, a los {_seconds((answer - words) / pace)}."
    return f"Después de la respuesta suma {_seconds(words / pace)} sin algo nuevo."


def filler_signals(script, openings, pace, review=None):
    """List the signals of each opening in the order they are heard. Times are estimated with the pace, never measured."""
    review = review if isinstance(review, dict) else {}
    items = review.get("openings") if isinstance(review.get("openings"), list) else []
    proofs = review.get("proofs") if isinstance(review.get("proofs"), dict) else {}
    versions = []
    for number, opening in enumerate(openings, 1):
        answer = _answer_word(script, opening, items[number - 1] if number <= len(items) else None, proofs)
        signals, heard, count = [], [], 0
        for section, text, pictured in _blocks(script, opening):
            at = f"G{number}" if section == "G" else section
            dialogue = without_directions(text, preserve_offsets=True)
            for code, offset, heard_quote in _spare_passages(dialogue, heard):
                quote = text[offset:offset + len(heard_quote)]
                if _accepted(review, at, code, quote):
                    continue
                reason, alternative = ADVICE[code]
                if not pictured:
                    alternative += " Todavía no hay una toma ahí. Si la imagen va a mostrar algo nuevo, anotala."
                signals.append({"code": code, "at": at, "quote": quote, "reason": reason, "alternative": alternative,
                                "effect": _effect(count + len(words_in_dialogue(dialogue[:offset])), len(words_in_dialogue(heard_quote)), answer, pace)})
            count += len(words_in_dialogue(dialogue))
        said = _subject(visible_text(opening.get("dice") or ""))
        twin = next((before for before, other in enumerate(openings[:number - 1], 1)
                     if _alike(_subject(visible_text(other.get("dice") or "")), said) >= SAME_OPENING), None)
        if twin and not _accepted(review, f"G{number}", VARIANT, visible_text(opening["dice"])):
            signals.append({"code": VARIANT, "at": f"G{number}", "quote": visible_text(opening["dice"]),
                            "reason": f"Dice casi lo mismo que el gancho {twin}.",
                            "effect": "Compararlos no va a mostrar qué motivo atrae más.",
                            "alternative": "Cambiá el motivo para mirar, no solo las palabras.", "against": twin})
        versions.append({"opening": number, "signals": signals})
    return versions


def signal_lines(versions):
    """One line per passage. The shared body appears once, with what it costs in each opening."""
    merged = {}
    for version in versions:
        for signal in version["signals"]:
            key = tuple(signal[name] for name in ("code", "at", "quote"))
            merged.setdefault(key, (signal, {}))[1].setdefault(signal["effect"], []).append(str(version["opening"]))
    lines = []
    order = {"G": 0, "B": 1, "C": 2}
    heard = sorted(merged.values(), key=lambda entry: (order[entry[0]["at"][0]], int(entry[0]["at"][1:] or 0)))
    for signal, effects in heard:
        shared = len(effects) == 1
        cost = " ".join(effect if shared else f"Gancho {' y '.join(numbers)}: {effect}" for effect, numbers in effects.items())
        lines.append(f"[{signal['at']} {signal['code']}] «{signal['quote']}» {signal['reason']} {cost} {signal['alternative']}")
    return lines
