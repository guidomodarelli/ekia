"""What is heard and seen in the first seconds of each opening, and when its proposal appears.

The clock is always named: the pace of the profile only estimates, and a transcribed take measures. They never mix.
"""
from difflib import SequenceMatcher
import re

from text_limits import one_line, visible_text

from .audience import normalized

CHECKPOINTS_SECONDS = (1, 3, 6)
ESTIMATED, MEASURED = "estimated", "measured"
# Below this, the take says something else. A changed word or a filler still matches.
SAME_OPENING_RATIO = 0.75
EXTRA_WORDS = 3
# Keep in sync with reloop/web/src/comun/spoken-text.ts (tests/script-texts-parity.test.ts).
# Structured directions live in tomas and como_decirlo.
QUOTED_OR_DIRECTION = re.compile(
    r'(?P<quote>«[^»]*»|“[^”]*”|(?<![0-9¼-¾⅐-⅞])"[^"]*")|'
    r'\[\s*(?:mir(?:á|a|ar) a (?:la )?cámara|pausa|(?:cámara|edición|nota)\s*:[^\[\]]+)\s*\]',
    re.IGNORECASE,
)


class OpeningTimesError(ValueError):
    """The opening could not be timed with what was provided."""


def dialogue_words(plain):
    """Words in visible dialogue. The caller has already resolved HTML and entities."""
    return words_in_dialogue(without_directions(plain))


def words_in_dialogue(plain):
    """Count words in text whose directions were already resolved in the whole line."""
    return [word for word in one_line(plain).split(" ") if any(char.isalnum() for char in word)]


def without_directions(plain, preserve_offsets=False):
    """Leave quoted dialogue intact when removing explicitly marked directions."""
    return QUOTED_OR_DIRECTION.sub(lambda match: match["quote"] or (" " * len(match[0]) if preserve_offsets else " "), plain)


def spoken_text(text):
    """Dialogue used for timing, with explicitly marked directions removed."""
    return without_directions(visible_text(text or ""))


def spoken_words(text):
    """The words that take time. Loose punctuation does not, exactly as the pace is measured."""
    return dialogue_words(visible_text(text or ""))


def spoken_word_count(text):
    """Count the dialogue with the same rules as the opening estimate."""
    return len(spoken_words(text))


def _blocks(script, opening):
    """What is said and shown in order. After a short opening, the body is already on."""
    yield opening.get("dice"), opening.get("placa"), opening.get("tomas")
    for part in script.get("partes") or []:
        yield part.get("texto"), part.get("pantalla"), part.get("tomas")
    yield script.get("cierre"), None, script.get("cierre_tomas")


def _picture(card, shots):
    """The planned picture. A take does not say what ended up on screen."""
    action = next((shot["accion"] for shot in shots or [] if shot.get("accion")), "")
    return {"card": visible_text(card or ""), "action": visible_text(action)}


def _token(word):
    return normalized(word).replace(" ", "")


def _said_until(blocks, written, following, spoken):
    """How many words the voice says before the body. The last ones may be others than the written ones."""
    last = max((block for block in blocks if block.size), key=lambda block: block.b)
    after = last.b + last.size
    changed = written - last.a - last.size
    for position in range(after, after + changed + EXTRA_WORDS + 1):
        if following and spoken[position:position + len(following)] == following:
            return position
    return min(after + changed, len(spoken))


def _measured(words, following, take):
    """Place each written word where the voice says it, and where the opening ends. A word the take skips has no time."""
    said = [(word, _token(word["word"])) for word in take if _token(word["word"])]
    wanted = [_token(word) for word in words]
    best, best_size = None, 0
    for start in range(len(said)):
        if said[start][1] not in wanted[:EXTRA_WORDS]:
            continue
        window = [token for _, token in said[start:start + len(wanted) + EXTRA_WORDS]]
        blocks = SequenceMatcher(None, wanted, window, autojunk=False).get_matching_blocks()
        size = sum(block.size for block in blocks)
        if size > best_size:
            best, best_size = (start, blocks), size
    if best_size < SAME_OPENING_RATIO * len(wanted):
        return None
    start, blocks = best
    zero = said[start][0]["start"]
    places = {}
    for written, spoken, size in blocks:
        for offset in range(size):
            word = said[start + spoken + offset][0]
            places[written + offset] = (word["start"] - zero, word["end"] - zero)
    end = start + _said_until(blocks, len(wanted), [_token(word) for word in following[:EXTRA_WORDS]],
                              [token for _, token in said[start:]])
    return places, [word for word, _ in said[start:end]], [
        (word["word"].strip(), word["end"] - zero) for word, _ in said[start:]]


def spoken_phrase(words, phrase):
    """Find a selected phrase in the dialogue. A quoted direction may itself be spoken."""
    tokens = [_token(word) for word in words]
    literal = visible_text(phrase)
    for candidate in (literal, without_directions(literal)):
        wanted = [_token(word) for word in words_in_dialogue(candidate)]
        if not wanted:
            continue
        for index in range(len(tokens) - len(wanted) + 1):
            if tokens[index:index + len(wanted)] == wanted:
                return index, len(wanted), one_line(candidate)
    return None


def opening_times(script, opening, pace, value=None, take=None):
    """Time one opening. `value` is the literal phrase that carries the proposal and `take`, its transcribed words."""
    words = spoken_words(opening.get("dice"))
    if not words:
        raise OpeningTimesError("Esta apertura no tiene voz para medir.")
    selection = spoken_phrase(words, value) if value else None
    if value and selection is None:
        raise OpeningTimesError(f"«{visible_text(value)}» no está en esta apertura. Copiá las palabras exactas.")
    blocks = [(spoken_words(text), _picture(card, shots)) for text, card, shots in _blocks(script, opening)]
    count, pauses = len(words), None
    if take is None:
        everything = [word for spoken, _ in blocks for word in spoken]
        places = {position: (position / pace, (position + 1) / pace) for position in range(len(words))}
        heard = [(word, (position + 1) / pace) for position, word in enumerate(everything)]
        seconds = len(words) / pace
    else:
        measured = _measured(words, [word for spoken, _ in blocks[1:] for word in spoken], take)
        if measured is None:
            raise OpeningTimesError("La toma no dice esta apertura. Elegí la que corresponde o medí sin --take.")
        places, recorded, heard = measured
        zero = recorded[0]["start"]
        count = sum(len(word["word"].split()) for word in recorded)
        seconds = recorded[-1]["end"] - zero
        pace = count / seconds if seconds > 0 else None
        pauses = [{"start": round(before["end"] - zero, 2), "end": round(after["start"] - zero, 2)}
                  for before, after in zip(recorded, recorded[1:])
                  if round(after["start"] - zero, 2) > round(before["end"] - zero, 2)]
    pictures = [(0, blocks[0][1])]
    begin = seconds
    for position, (spoken, picture) in enumerate(blocks[1:], 1):
        # The lines of a take are not located one by one, so only the change to the first one is known.
        if take is not None and position > 1:
            break
        if spoken:
            pictures.append((begin, picture))
            if take is None:
                begin += len(spoken) / pace
    moments = [{"seconds": moment,
                # hundredths: a word that ends right on the second was heard
                "heard": " ".join(word for word, end in heard if round(end, 2) <= moment),
                **[picture for start, picture in pictures if start <= moment][-1]}
               for moment in CHECKPOINTS_SECONDS]
    # the first word alone is not the proposal
    timed_value = None
    if selection:
        index, length, quote = selection
        place = places[index] if all(position in places for position in range(index, index + length)) else None
        timed_value = {"quote": quote, "at": None if place is None else round(place[0], 2)}
    return {"source": ESTIMATED if take is None else MEASURED, "words": count, "seconds": round(seconds, 2),
            "pace": None if pace is None else round(pace, 2), "pauses": pauses,
            "value": timed_value,
            "moments": moments}
