"""Distinguish template instructions from examples of actual product copy."""
import re
import unicodedata
from urllib.parse import unquote

from markdown_rows import MARKDOWN, BracketedDestination, active_tokens

QUOTED = re.compile(r'«[^»]*»|"[^"]*"|“[^”]*”|`[^`]*`')
# Default_Ignorable_Code_Point outside the format category (Unicode 17, DerivedCoreProperties).
# Keep ordinary combining accents, punctuation and spaces between words.
IGNORABLE = re.compile(
    r'[\u034f\u115f-\u1160\u17b4-\u17b5\u180b-\u180f\u2065\u3164'
    r'\ufe00-\ufe0f\uffa0\ufff0-\ufff8\U000e0000-\U000e0fff]')
# Symbols that Unicode classifies as visible although fonts draw nothing.
BLANK_SYMBOLS = '\u2800\U00016fe4\U0001d159'
DECORATION = ' \t*_`«»"“”.…!?'
# Formatting can surround a list marker or follow it. Keep it out of role comparisons, too.
# Display markers never grant credit for a required row. Only issue.py reads actual checkboxes.
EMPTY_BOX = '☐'
BOX_SYMBOLS = EMPTY_BOX + '☑☒✅❌✓✔✗✘'
LIST_SYMBOLS = BOX_SYMBOLS + '•◦→'
SKIP_SYMBOLS = str.maketrans('', '', LIST_SYMBOLS)
PROSE_EDGE = DECORATION + "'‘’~" + LIST_SYMBOLS
CHECKBOX = rf'\[\s*(?:[xXｘＸ×{BOX_SYMBOLS}]\s*)?\]'
NUMBERED_ITEM = re.compile(r'[0-9]{1,9}[.)]')
BLOCK_PREFIX = re.compile(
    rf'(?:[\s>@+{re.escape(PROSE_EDGE)}-]|(?:{NUMBERED_ITEM.pattern}|#{{1,6}})(?=\s|$))+')
# Match from the end so a run of decorations is consumed once. Keep suffixes such as C# and C++.
TRAILING_MARK = rf'[\s{re.escape(PROSE_EDGE)}-]'
REVERSED_SUFFIX = re.compile(rf'(?:{TRAILING_MARK}|[#+]+(?={TRAILING_MARK}|$))+')
ANGLE_PAIR = re.compile(r'(?<!\w)<(?!https?://|=)([^<>]+)>', re.I)
OPEN_PROMPT = re.compile(r'(?<!\w)<(?!https?://)[^\W\d_][^<>]*$', re.I)
EXPRESSION = re.compile(r'\s(?:y|o|and|or)\s|[,;]|[-=]$', re.I)


def phrases(*alternatives):
    """A mark can split a word or separate two words. Match both without joining unrelated words."""
    fragment = rf'[{LIST_SYMBOLS}]*'
    boundary = rf'[\s{LIST_SYMBOLS}]+'
    patterns = []
    for alternative in alternatives:
        words = (fragment.join(re.escape(char) for char in word) for word in alternative.split())
        patterns.append(boundary.join(words))
    return '(?:' + '|'.join(patterns) + ')'


PUNCTUATION_GAP = rf'[\s{LIST_SYMBOLS}]*'
EXAMPLE_OR_PENDING = phrases('ejemplo', 'pendiente')
REPLACE_HERE = phrases('escribir aquí', 'escribir aqui', 'reemplazar aquí', 'reemplazar aqui', 'nombre del revisor')
MARKER = re.compile(
    rf'\[{PUNCTUATION_GAP}(?:{EXAMPLE_OR_PENDING}|{phrases("todo", "completar")}|{REPLACE_HERE})\b|'
    rf'\({PUNCTUATION_GAP}(?:{EXAMPLE_OR_PENDING}|{phrases("todo")}){PUNCTUATION_GAP}\)|'
    rf'\({PUNCTUATION_GAP}(?:{phrases("completar")}\b|{phrases("todo")}{PUNCTUATION_GAP}:|{phrases("pendiente de definir")})|'
    rf'^\({PUNCTUATION_GAP}{phrases("ejemplo")}{PUNCTUATION_GAP}:|' r'\{\{[^{}]*\}\}', re.I)
PENDING = re.compile(
    rf'\b{phrases("TBD", "FIXME", "XXX", "lorem ipsum", "por definir", "por confirmar", "por decidir")}\b', re.I)
EXAMPLE_START = re.compile('^' + phrases('ejemplo de') + r'\b', re.I)
PROMPT_START = re.compile(
    rf'^(?:{EXAMPLE_OR_PENDING}(?:{PUNCTUATION_GAP}:|$)|{phrases("ejemplo sin completar")}|'
    rf'{phrases("pendiente de definir", "pendiente de confirmar", "pendiente de decidir")}\b|'
    rf'{phrases("N/A", "NA")}\b|{phrases("TODO")}{PUNCTUATION_GAP}:|'
    rf'{phrases("completar aquí", "completar aqui")}|{REPLACE_HERE})', re.I)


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
    # Reassemble the complete label first. Formatting can split a checkbox into
    # several tokens and an encoded newline can appear inside the brackets.
    label = re.sub(CHECKBOX, EMPTY_BOX, visible_lines(label))
    return ' '.join(prose_label(line) for line in label.split('\n')).strip()


def prose_label(value):
    """Ignore list, quote and heading markers before checking the actual words."""
    label = value.strip()
    prefix = BLOCK_PREFIX.match(label)
    if prefix:
        label = label[prefix.end():]
    suffix = REVERSED_SUFFIX.match(label[::-1])
    return label[:-suffix.end()] if suffix else label


def without_fillers(value):
    """Drop characters without ink, such as controls and the blank Braille cell. Keep ordinary spacing."""
    return ''.join(char for char in IGNORABLE.sub('', value) if char not in BLANK_SYMBOLS
                   and (char in '\t\n\r' or unicodedata.category(char) not in ('Cc', 'Cf')))


def visible_lines(value):
    """Use one kind of space and one line break. Keep lines and punctuation."""
    visible = without_fillers(value).replace('\r\n', '\n').replace('\r', '\n')
    spaced = ''.join(' ' if unicodedata.category(char) == 'Zs' else '\n' if char in '\u2028\u2029' else char
                     for char in visible)
    return unicodedata.normalize('NFC', spaced).strip()


def visible_literal(value):
    """Compare what a reader can tell apart. The kind and amount of spacing look the same."""
    return ' '.join(visible_lines(value).split())


def visible_against(value, reference):
    """Return the reference when only characters without ink set both texts apart."""
    visible, expected = visible_literal(value), visible_literal(reference)
    # A filler can be as wide as a space or have no width, depending on the font.
    ambiguous = any(without_fillers(text) != text for text in (value, reference))
    return expected if ambiguous and visible.replace(' ', '') == expected.replace(' ', '') else visible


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


def instruction_text(label):
    """Compare the words of a prompt without changing shell operators or the original contract."""
    # A separate closing angle can belong to an instruction such as < nombre >.
    markers = LIST_SYMBOLS + ('-+#*' if '<' in label else '-+#*>')
    return ' '.join(word for word in label.split()
                    if word.strip(markers) and not NUMBERED_ITEM.fullmatch(word.translate(SKIP_SYMBOLS).strip(markers)))


def single_word(text):
    """Check one-word placeholders even when a display mark separates their letters."""
    return ''.join(text.translate(SKIP_SYMBOLS).casefold().split())


def is_placeholder(text):
    """Use the same empty and instructional values for labels and destinations."""
    text = text.strip(DECORATION)
    return (not any(char.isalnum() for char in text)
            or single_word(text) in {'todo', 'completar'}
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
        if token.type not in ('link_open', 'image'):
            continue
        if token_text(tokens[:position]):
            return False
        if token.type == 'link_open':
            end = next(index for index in range(position + 1, len(tokens)) if tokens[index].type == 'link_close')
            return bool(EXAMPLE_START.search(instruction_text(token_text(tokens[position + 1:end]))))
        label = token_text(active_tokens(token.children or ()))
        return bool(EXAMPLE_START.search(instruction_text(label)))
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
    rendered = instruction_text(token_text(tokens))
    if EXAMPLE_START.search(rendered) and not starts_with_example_link(tokens):
        return True
    if is_placeholder(rendered):
        return True
    # Joining separate prompts can make them look like one sentence. Check each line
    # with its own links and quotes. A single line never recurses.
    lines = text.splitlines()
    return len(lines) > 1 and all(incomplete(line, environment) for line in lines)
