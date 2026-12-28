"""Distinguish template instructions from examples of actual product copy."""
import re
import unicodedata
from urllib.parse import unquote

from markdown_rows import MARKDOWN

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


def inline_tokens(text):
    """Include nested image descriptions, which Markdown stores outside the main sequence."""
    def walk(tokens):
        for token in tokens:
            yield token
            if token.children:
                yield from walk(token.children)

    return walk(MARKDOWN.parseInline(text)[0].children or ())


def visible_text(text):
    """Read only the displayed label when comparing names."""
    return token_text(inline_tokens(text))


def token_text(tokens):
    """Ignore formatting controls and compare composed and decomposed accents alike."""
    label = ''.join(' ' if token.type in ('softbreak', 'hardbreak') else token.content
                    for token in tokens if token.type in ('text', 'code_inline', 'softbreak', 'hardbreak'))
    visible = ''.join(char for char in label if unicodedata.category(char) != 'Cf')
    return unicodedata.normalize('NFC', visible).strip().strip(DECORATION)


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
    if outside != text and any(char.isalnum() for char in visible_text(outside)):
        text = outside
    tokens = list(inline_tokens(text))
    for token in tokens:
        # A template instruction such as <nombre> can parse as a hidden HTML tag.
        if token.type == 'html_inline' and has_instruction(text):
            return True
        if token.type not in ('link_open', 'image'):
            continue
        destination = unquote(token.attrGet('src' if token.type == 'image' else 'href') or '')
        # Markdown strips brackets from both <url> and valid paths like <./report.md>.
        if is_placeholder(destination) or (destination.isidentifier() and f'<{destination}>' in text):
            return True
    # A referenced example is an input. Unlinked instructions still need replacing.
    if EXAMPLE_START.search(text.strip(DECORATION)):
        return True
    return is_placeholder(token_text(tokens))
