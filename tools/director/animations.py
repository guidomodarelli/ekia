"""Keep a style's animated phrases clear of automatically chosen personal stills."""
from decimal import Decimal
import re
import unicodedata

from editorial.anchors import phrases
from editorial.plan import validate_options

SCENE_MARGIN = Decimal("0.8")  # Seconds of separation needed by the kinetic scene planner.
# Keep dotted initials together (I.A. → ia), but let punctuation separate ordinary words.
INITIALS = r"\b(?:[^\W\d_]\.)+[^\W\d_]\b"
WORDS = re.compile(INITIALS + r"|[^\W_]+")
FINAL_INITIALS = re.compile(INITIALS + r"\.$")


def _tokens(text):
    plain = "".join(char for char in unicodedata.normalize("NFD", text.casefold()) if not unicodedata.combining(char))
    return tuple(word.replace(".", "") for word in WORDS.findall(plain))


def animation_terms(mapping):
    """Validate all identities up front, including ones not selected for this piece."""
    if not isinstance(mapping, dict):
        raise ValueError("Indicá un mapa de identidades en animation_terms de director.json.")
    for identity, terms in mapping.items():
        try:
            validate_options({"identity": identity})
        except ValueError as error:
            raise ValueError(f"Revisá animation_terms de director.json. {error}") from error
        if not isinstance(terms, list) or any(not isinstance(term, str) or not _tokens(term) for term in terms):
            raise ValueError(f"Indicá una lista de expresiones con palabras en animation_terms.{identity} de director.json.")
    return mapping


def _windows(words, terms):
    patterns = {_tokens(term) for term in terms}
    sizes = {len(pattern) for pattern in patterns}
    # Only the animation matcher treats the last dot of an acronym as part of the word.
    segmented = [{**item, "word": item["word"][:-1]} if FINAL_INITIALS.search(item["word"]) else item
                 for item in words]
    for phrase in phrases(segmented):
        tokens = _tokens(" ".join(words[index]["word"] for index in phrase))
        if any(tokens[index:index+size] in patterns for size in sizes for index in range(len(tokens)-size+1)):
            # Decimal preserves exact gaps such as 1.2 - 0.4, like the timeline planner.
            start = Decimal(str(words[phrase.start]["start"]))
            end = Decimal(str(words[phrase.stop - 1]["end"]))
            yield start - SCENE_MARGIN, end + SCENE_MARGIN


def reserve_animations(plan, words, terms, personal_stills):
    """Filter only automatic proposals. The catalog remains available for later manual choices."""
    if not terms or not personal_stills or not plan["inserts"]:
        return
    # Both timelines are chronological, so advance through them only once.
    windows = _windows(words, terms)
    window = next(windows, None)
    kept = []
    for item in plan["inserts"]:
        start = Decimal(str(item["start"]))
        while window and window[1] <= start:
            window = next(windows, None)
        if window and item["id"] in personal_stills and Decimal(str(item["end"])) > window[0]:
            plan["decisions"].append({"id": item["id"], "start": item["start"], "end": item["end"],
                                      "verdict": "reserved_animation"})
        else:
            kept.append(item)
    plan["inserts"] = kept
