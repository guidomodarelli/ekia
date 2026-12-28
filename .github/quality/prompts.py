"""Distinguish template instructions from examples of actual product copy."""
import re

INLINE_LINK = re.compile(r'\[([^\[\]]+)\]\(([^()\s]+)\)')
QUOTED = re.compile(r'«[^»]*»|"[^"]*"|“[^”]*”|`[^`]*`')
DECORATION = ' \t*_`«»"“”.…!?'
ANGLE_PAIR = re.compile(r'(?<!\w)<(?!https?://|=)([^<>]+)>', re.I)
OPEN_PROMPT = re.compile(r'(?<!\w)<(?!https?://)[^\W\d_][^<>]*$', re.I)
EXPRESSION = re.compile(r'\s(?:y|o|and|or)\s|[,;]|[-=]$', re.I)
MARKER = re.compile(
    r'\[\s*(?:ejemplo|pendiente|todo|completar|escribir aqu[ií]|reemplazar aqu[ií]|nombre del revisor)\b|'
    r'\(\s*(?:ejemplo|todo|pendiente)\s*\)|\(\s*(?:completar\b|todo\s*:|pendiente de definir)|'
    r'^\(\s*ejemplo\s*:|\{\{[^{}]*\}\}', re.I)
PENDING = re.compile(r'\b(?:TBD|FIXME|XXX|lorem ipsum|por definir|por confirmar|por decidir)\b', re.I)
EXAMPLE_START = re.compile(r'^ejemplo\s+de\b', re.I)
PROMPT_START = re.compile(
    r'^(?:ejemplo(?:\s+sin completar|\s*:|$)|pendiente(?: de (?:definir|confirmar|decidir)\b|\s*:|$)|'
    r'N/?A\b|TODO:|completar aqu[ií]|(?:escribir|reemplazar) aqu[ií]|nombre del revisor)', re.I)


def visible_text(text):
    """Keep the visible label so formatting cannot disguise a duplicate assignment."""
    return INLINE_LINK.sub(r'\1', text).strip(DECORATION)


def has_instruction(text):
    """A pair of comparisons in a sentence may also contain both angle signs."""
    for pair in ANGLE_PAIR.finditer(text):
        middle = pair[1]
        if (pair.start() and pair.end() < len(text) and (middle[0].isspace() or middle[0].isdigit())
                and EXPRESSION.search(middle)):
            continue
        return True
    return bool(OPEN_PROMPT.search(text) or MARKER.search(text) or PENDING.search(text))


def is_placeholder(text):
    """Use the same empty and instructional values for labels and destinations."""
    text = text.strip(DECORATION)
    return (not any(char.isalnum() for char in text)
            or text.casefold() in {'todo', 'completar'}
            or has_instruction(text) or bool(PROMPT_START.search(text)))


def incomplete(text):
    """Check link targets before removing markup. Quoted UI copy requires context."""
    outside = QUOTED.sub(' ', text)
    if any(char.isalnum() for char in outside):
        text = outside
    for link in INLINE_LINK.finditer(text):
        if is_placeholder(link[2]):
            return True
    # A referenced example is an input. Unlinked instructions still need replacing.
    if EXAMPLE_START.search(text.strip(DECORATION)):
        return True
    return is_placeholder(visible_text(text))
