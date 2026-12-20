"""Private viewer briefs and a literal, audience-specific plain-language check."""
import re
import unicodedata

BRIEF_FIELDS = ("viewer", "problem", "stakes", "fear", "attempts", "objection", "benefit", "proof", "action")
INTENTS = ("vender", "educar", "inspirar", "entretener")
MAX_TERMS = 40
MAX_TEXT = 400


def validate_audience(audience):
    """Limit the data passed to local inference. Empty settings opt out of the corresponding checks."""
    if not isinstance(audience, dict) or set(audience) - {*BRIEF_FIELDS, "intent", "jargon"}:
        raise ValueError("Revisá los campos de audience en director/profiles.md.")
    if "intent" in audience and audience["intent"] not in INTENTS:
        raise ValueError("Elegí una intención válida en audience.intent.")
    for key in BRIEF_FIELDS:
        if key in audience and not _valid_text(audience[key]):
            raise ValueError(f"Usá de 1 a {MAX_TEXT} caracteres en audience.{key}.")
    terms = audience.get("jargon", {})
    if (not isinstance(terms, dict) or len(terms) > MAX_TERMS or any(
            not _valid_text(term) or not _valid_text(plain) or not normalized(term) or not normalized(plain)
            or normalized(term) == normalized(plain) for term, plain in terms.items())):
        raise ValueError(f"En audience.jargon indicá hasta {MAX_TERMS} términos con su explicación en palabras simples.")


def _valid_text(value):
    return isinstance(value, str) and value.strip() and len(value) <= MAX_TEXT


def normalized(text):
    folded = unicodedata.normalize("NFD", text.casefold())
    return " ".join(re.findall(r"\w+", "".join(char for char in folded if not unicodedata.combining(char))))


def unexplained(text, audience):
    """Report a first mention only. A longer word containing the term is not an occurrence."""
    sentence = f" {normalized(text)} "
    for term, plain in audience.get("jargon", {}).items():
        position = sentence.find(f" {normalized(term)} ")
        if position >= 0 and f" {normalized(plain)} " not in sentence[:position + 1]:
            yield term, plain, len(sentence[:position].split())
