"""Distinguish template instructions from examples of actual product copy."""
import re
import unicodedata
from urllib.parse import unquote

from markdown_rows import MARKDOWN, BracketedDestination

QUOTED = re.compile(r'«[^»]*»|"[^"]*"|“[^”]*”|`[^`]*`')
# Default_Ignorable_Code_Point outside the format category (Unicode 17, DerivedCoreProperties).
# Keep ordinary combining accents, punctuation and spaces between words.
IGNORABLE = re.compile(
    r'[\u034f\u115f-\u1160\u17b4-\u17b5\u180b-\u180f\u2065\u3164'
    r'\ufe00-\ufe0f\uffa0\ufff0-\ufff8\U000e0000-\U000e0fff]')
DECORATION = ' \t*_`«»"“”.…!?'
# Formatting can surround a list marker or follow it. Keep it out of role comparisons, too.
PROSE_EDGE = DECORATION + "'‘’~"
BLOCK_PREFIX = re.compile(
    rf'(?:[\s>@+•{re.escape(PROSE_EDGE)}-]|\[[ xX]\]|(?:[0-9]{{1,9}}[.)]|#{{1,6}})(?=\s|$))+')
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


def active_tokens(tokens):
    """Exclude withdrawn text, also inside nested image descriptions."""
    removed = 0
    for token in tokens:
        if token.type == 's_open':
            removed += 1
        elif token.type == 's_close':
            removed -= 1
        elif not removed:
            yield token
            if token.children:
                yield from active_tokens(token.children)


def inline_tokens(text, environment):
    """Remove NUL before Markdown replaces it with a visible replacement glyph."""
    inline = MARKDOWN.parseInline(text.replace('\x00', ''), environment)[0]
    return active_tokens(inline.children or ())


def visible_text(text, environment=None):
    """Read only the displayed label when comparing names."""
    return token_text(inline_tokens(text, environment))


def token_text(tokens):
    """Ignore formatting controls and compare composed and decomposed accents alike."""
    label = ''.join('\n' if token.type in ('softbreak', 'hardbreak') else token.content
                    for token in tokens if token.type in ('text', 'code_inline', 'softbreak', 'hardbreak'))
    return ' '.join(prose_label(line) for line in label.split('\n')).strip()


def prose_label(value):
    """Ignore list, quote and heading markers before checking the actual words."""
    label = visible_literal(value)
    prefix = BLOCK_PREFIX.match(label)
    if not prefix:
        return label.rstrip(PROSE_EDGE)
    label = label[prefix.end():].rstrip(PROSE_EDGE)
    # Only a space-separated closing sequence belongs to an ATX heading. Preserve C#.
    if '#' in prefix[0] and label.rstrip('#').endswith((' ', '\t')):
        label = label.rstrip('#').rstrip(PROSE_EDGE)
    return label


def visible_literal(value):
    """Compare visible characters without interpreting Markdown or stripping punctuation."""
    # A blank Braille cell and nonprinting controls cannot distinguish roles or results.
    visible = ''.join(char for char in IGNORABLE.sub('', value)
                      if char != '\u2800' and (char in '\t\n\r' or unicodedata.category(char) not in ('Cc', 'Cf')))
    return unicodedata.normalize('NFC', visible).strip()


def normalized_text(value):
    """Ignore invisible formatting in both rendered labels and decoded destinations."""
    return visible_literal(value).strip(DECORATION).strip()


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


def template_destination(token):
    """Bracketed names are prompts. Explicit paths, filenames and URLs are resources."""
    target = token.attrGet('src' if token.type == 'image' else 'href') or ''
    destination = normalized_text(unquote(target))
    return (is_placeholder(destination)
            or isinstance(target, BracketedDestination) and bool(re.fullmatch(r'[\w\s-]+', destination)))


def starts_with_example_link(tokens):
    """Only a resource whose own label begins with the example can supply that input."""
    for position, token in enumerate(tokens):
        if token.type == 'link_open':
            end = next(index for index in range(position + 1, len(tokens)) if tokens[index].type == 'link_close')
            return bool(EXAMPLE_START.search(token_text(tokens[position + 1:end])))
        if token.type == 'image':
            return bool(EXAMPLE_START.search(token_text(active_tokens(token.children or ()))))
        if token.type in ('text', 'code_inline') and prose_label(token.content):
            return False
    return False


def incomplete(text, environment=None):
    """Check link targets before removing markup. Quoted UI copy requires context."""
    tokens = list(inline_tokens(text, environment))
    if any(template_destination(token)
           for token in tokens if token.type in ('link_open', 'image')):
        return True
    outside = QUOTED.sub(' ', text)
    if outside != text and any(char.isalnum() for char in visible_text(outside, environment)):
        text = outside
        tokens = list(inline_tokens(text, environment))
    # A template instruction such as <nombre> can parse as a hidden HTML tag.
    has_tag = any(token.type == 'html_inline' and not token.content.startswith('<!--') for token in tokens)
    if has_tag and has_instruction(text):
        return True
    # A referenced example is an input. Unlinked instructions still need replacing.
    rendered = token_text(tokens)
    if EXAMPLE_START.search(rendered) and not starts_with_example_link(tokens):
        return True
    if is_placeholder(rendered):
        return True
    # Joining separate prompts can make them look like one sentence. Check each line
    # with its own links and quotes. A single line never recurses.
    lines = text.splitlines()
    return len(lines) > 1 and all(incomplete(line, environment) for line in lines)
