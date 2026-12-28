"""Validate references to observed artifacts without dereferencing user-provided URLs."""
import hashlib
import json
import re
from datetime import datetime, timezone
from html import unescape
from urllib.parse import unquote

from prompts import (CHECKBOX, DECORATION, EXAMPLE_START, LIST_SYMBOLS, NUMBERED_ITEM, PENDING, PROMPT_START,
                     incomplete, inline_tokens, instruction_text, normalized_text, phrases, single_word,
                     visible_literal, visible_text)
from references import COMMIT, REPOSITORY, VERSION, canonical_version, resolve

DIGEST = re.compile(r'[a-f0-9]{64}')
FLOATING = {'main', 'master', 'latest', 'head', 'current', 'tip', 'develop', 'stable', 'trunk', 'next'}
# Read list markers and redirections as tokens before normalizing Markdown punctuation.
STEP_STYLE = r"""[*_`~'"«»“”‘’]"""
LIST_ITEM = re.compile(rf'(?:[-+*{LIST_SYMBOLS}]|{NUMBERED_ITEM.pattern}|{CHECKBOX}){STEP_STYLE}*(?:\s+|(?=<)|$)')
BRACKET_ITEM = re.compile(r'\[[^\]]*\](?:\s+|(?=<)|$)')
# Quoted data, escapes, comments and a forced redirect do not start another command.
CHAIN_OPERATOR = r'(?:&&|\|[|&]?)[^\S\n]*'
TEST_CHAIN = re.compile(r'\s*' + CHAIN_OPERATOR)
# Use the same quote boundaries when finding a logical line and an
# operator. A newline inside a quoted argument is just more argument data.
QUOTED_ARGUMENT = r"""(?:'[^']*'|"(?:\\[\s\S]|[^"\\])*")"""
SHELL_PART = re.compile(
    rf'(?P<join>\\(?:\n|\Z))|\\.|{QUOTED_ARGUMENT}|(?<!\S)#.*|>\||'
    r"""(?P<open_quote>(?<!\S)["'])|"""
    rf'~~(?=\S).*?(?<=\S)~~|<!--.*?-->|(?P<operator>{CHAIN_OPERATOR})|(?P<end>\n)')
NULL_COMMAND = re.compile(rf':(?={STEP_STYLE}*(?:\s|[;|&<>]|$))')
STEP_COMMENT = re.compile(r'<!--.*?-->')
INLINE_TAG = re.compile(r'</?([a-zA-Z][\w-]*)(?:\s[^<>]*)?>')
FORMATTING = re.compile(STEP_STYLE + r'+\s*')
CALL_OPERATOR = re.compile(r'(?<!\S)&\s+')
# A hash starts a comment at a word boundary. Quotes and escapes can be part of a longer path.
WORD_PART = rf"""(?:{QUOTED_ARGUMENT}|\\.|[^\s<>'"\\;|&])"""
REDIRECTION = re.compile(
    rf'(?:[0-9]*|&)(?:<<<|<<|<>|<&|>>|>&|>\||[<>])\s*(?!#){WORD_PART}+\s*')
# An assignment can contain quoted spaces and operators or an empty value.
# Only the command following these prefixes can establish the action.
ASSIGNMENT = re.compile(rf'(?:(?:/usr/bin/)?env\s+)?[A-Za-z_][A-Za-z_0-9]*\+?={WORD_PART}*(?=\s|[<>&;|]|$)\s*')
# A closing bracket has to end the label. The operators >>, >& and >| belong to the command.
# Before an argument, a multiword span can instead be a redirected
# action (<input sort> output). Let REDIRECTION isolate that command,
# keeping named instructions and single labels reserved for the template.
INSTRUCTION = r'(?:completar|escribir|reemplazar|pendiente|todo)'
OUTPUT_PROMPT = re.compile(rf'<\s*{INSTRUCTION}(?:[\s:][^<>]*)?>', re.I)
STEP_LABEL = rf'(?:comando|command|orden|acción|paso|nombre|{INSTRUCTION})'
STEP_PROMPT = re.compile(
    r'\{\{[^{}]+\}\}|<[^<>]+>(?![>&|])(?=\s*(?:(?:[0-9]*|&)[<>]|[|;&#]|\Z))|'
    rf'<(?:[^\s<>]+|{STEP_LABEL}\b[^<>]*)>(?=\s)', re.I)
ACTION_END = re.compile(r'[|;#&]')
REDIRECT_START = re.compile(r'(?<![0-9])[0-9]*[<>]')
SHELL_TEST = re.compile(r'\[{1,2}\s[^\]]+\s\]{1,2}(?=\s|[|;&<>]|$)')
# A marker ends at punctuation, except within an executable name such as todo.sh or todo-cli.
ACTION_MARKER = re.compile(phrases('TODO', 'pendiente') + r'(?![.-][^\W_])(?:\b|_)', re.I)
MANUAL_SCOPE = re.compile(r'todo el [\w ]+:\s*', re.I)
NA_COMMAND = re.compile(r'na\s+--?[a-zA-Z0-9]')
BAD_ESCAPE = re.compile(r'%(?![a-fA-F0-9]{2})')
URL = re.compile(rf'https://github\.com/({REPOSITORY.pattern})/([^?\s]+)')
COMMENT = re.compile(r'issues/([1-9][0-9]*)#issuecomment-[1-9][0-9]*')
REVIEW = re.compile(r'pull/[1-9][0-9]*#(?:pullrequestreview-|discussion_r|issuecomment-)[1-9][0-9]*')
WORKFLOW = re.compile(r'actions/runs/[1-9][0-9]*')
BLOB = re.compile(r'blob/([0-9a-fA-F]{40})/([^#]+)')


def snapshot(current):
    """A reproducible identifier of the independently observed task, files and test inventory."""
    serialized = json.dumps(current, ensure_ascii=False, separators=(',', ':'), sort_keys=True, allow_nan=False)
    return hashlib.sha256(serialized.encode()).hexdigest()


def complete(value):
    return isinstance(value, str) and not incomplete(value)


def literal(value):
    """Keep shell operators and literal output separate from Markdown instructions."""
    if not isinstance(value, str):
        return False
    visible = visible_literal(value)
    return (any(character.isprintable() for character in visible)
            and visible not in {'...', '…'} and not OUTPUT_PROMPT.fullmatch(visible))


def action_prefix(action):
    """Remove paired markup while keeping an unpaired <input> as two shell redirects."""
    if '~' in action:
        # Remove withdrawn operators first. Keep raw HTML tokens until redirects have been identified.
        action = ''.join(token.content for token in inline_tokens(action, None)
                         if token.type in ('text', 'code_inline', 'html_inline'))
    if '<!--' in action:
        action = STEP_COMMENT.sub('', action)
    # A closing tag in a comment or a later command cannot pair with an input file.
    action = ACTION_END.split(action, maxsplit=1)[0]
    if '</' in action:
        closing = {tag[1].casefold() for tag in INLINE_TAG.finditer(action) if tag[0].startswith('</')}
        action = INLINE_TAG.sub(lambda tag: '' if tag[1].casefold() in closing else tag[0], action)
    return REDIRECT_START.split(action, maxsplit=1)[0]


def has_action(action):
    """Reject instructions and punctuation before a comment or shell operator."""
    # A shell test can precede a search for a marker or a file named after it.
    if action.startswith(('[', '![')) and not SHELL_TEST.match(action) and incomplete(action):
        return False
    if action.startswith(('#', '//', '/*', '<!--')):
        return False
    # Split off filenames before Markdown can hide a redirect and join it to the action.
    prefix = action_prefix(action)
    if not SHELL_TEST.match(action):
        prefix = visible_text(prefix)
    label = normalized_text(instruction_text(prefix).strip(DECORATION + "[]()'@+-:,~‘’"))
    if NA_COMMAND.match(label):
        return True
    return (any(character.isalnum() for character in label)
            and not EXAMPLE_START.match(label)
            and single_word(label) not in {'todo', 'completar', 'reemplazar'}
            and not (ACTION_MARKER.match(label) or PROMPT_START.match(label) or PENDING.match(label)))


def command_text(value):
    """Join fragments around multiline comments without consuming quoted copies in code."""
    text = visible_literal(unescape(value)).replace('\r\n', '\n').replace('\r', '\n')
    if '<!--' not in text or '\n' not in text:
        return text
    parts = []
    position = 0
    for token in inline_tokens(text, None):
        start = token.meta.get('comment_offset')
        if (start is not None and start >= position and '\n' in token.content
                and text.startswith(token.content, start)):
            parts.append(text[position:start])
            position = start + len(token.content)
    parts.append(text[position:])
    return ''.join(parts)


def list_item(line, position):
    """Read a literal marker or a checkbox whose contents are split by inline formatting."""
    marker = LIST_ITEM.match(line, position)
    if marker:
        return marker
    bracket = BRACKET_ITEM.match(line, position)
    if bracket and not visible_text(bracket[0]):
        return bracket
    return None


def logical_lines(value):
    """Read quoted lines together and join escaped newlines outside literal arguments."""
    text = command_text(value)
    start = 0
    parts = []
    for part in SHELL_PART.finditer(text):
        if part.lastgroup == 'open_quote':
            # Balanced arguments were consumed as one token, including their newlines.
            return
        if part.lastgroup == 'join':
            if not part[0].endswith('\n'):
                return
            parts.append(text[start:part.start()])
            start = part.end()
        elif part.lastgroup == 'end':
            parts.append(text[start:part.start()])
            yield ''.join(parts)
            parts.clear()
            start = part.end()
    parts.append(text[start:])
    yield ''.join(parts)


def next_operator(line, position):
    """Read the next unquoted pipe or condition without evaluating any user input."""
    return next((token for token in SHELL_PART.finditer(line, position) if token.lastgroup == 'operator'), None)


def continuation(line, position, lines):
    """Only an open operator can continue onto another non-comment line."""
    while position == len(line) or line.startswith('#', position) or line[position:] == '\\':
        following = next(lines, None)
        if following is None:
            return '', 0
        line = following.strip()
        position = 0
    return line, position


def html_action(text):
    """Strip one complete HTML wrapper. Keep siblings separate and leave redirects unpaired."""
    tokens = inline_tokens(text, None)
    first = next(tokens, None)
    opening = INLINE_TAG.fullmatch(first.content) if first and first.type == 'html_inline' else None
    if not opening or first.content.startswith('</') or first.content.endswith('/>'):
        return None
    depth = 1
    for token in tokens:
        if token.type != 'html_inline':
            continue
        tag = INLINE_TAG.fullmatch(token.content)
        if not tag or tag[1].casefold() != opening[1].casefold() or token.content.endswith('/>'):
            continue
        depth += -1 if token.content.startswith('</') else 1
        if depth == 0:
            # Strip only the paired tags. The remainder may contain other
            # actions or be part of the same word, including a split prompt.
            end = token.meta.get('tag_offset')
            if end is None or end < len(first.content) or not text.startswith(token.content, end):
                return None
            return (text[len(first.content):end] + text[end + len(token.content):]).strip()
    return None


def steps(value):
    """Check the action, leaving quoted paths, manual steps and search arguments intact."""
    if not literal(value):
        return False
    # Look at the first action only. A comment can describe the example, but never replace it.
    # Discard control characters before splitlines can treat them as extra actions.
    lines = logical_lines(value)
    for raw in lines:
        line = raw.strip()
        if not line or line.startswith('#'):
            continue
        position = 0
        listed = False
        allow_null = False
        style_start = None
        while position < len(line):
            # A manual heading supplies context. Its action still goes through the full parser.
            scope = MANUAL_SCOPE.match(line, position)
            if scope:
                position = scope.end()
                style_start = None
                continue
            comment = STEP_COMMENT.match(line, position)
            if comment:
                position = comment.end()
                while position < len(line) and line[position].isspace():
                    position += 1
                continue
            if line.startswith('<!--', position):
                return False
            # Paired HTML encloses a label. A lone opening angle can redirect input.
            if line[position] == '<':
                action = html_action(line[position:])
                if action is not None:
                    line = action
                    position = 0
                    style_start = None
                    continue
            if STEP_PROMPT.match(line, position):
                return False
            test = SHELL_TEST.match(line, position)
            standalone_test = False
            if test:
                # A shell operator needs a following action. Do not credit a checkbox alone.
                # A listed [ x ] is ambiguous. A file test such as [ -f data ] is not.
                shell_test = not listed or bool(visible_text(test[0]))
                chain = TEST_CHAIN.match(line, test.end())
                if chain:
                    line, position = continuation(line, chain.end(), lines)
                    style_start = None
                    allow_null = shell_test
                    listed = False
                    continue
                rest = line[test.end():].lstrip()
                if shell_test and not rest.startswith('<!--') and not STEP_PROMPT.match(rest):
                    standalone_test = not rest or rest.startswith(('#', ';', '&')) or REDIRECTION.match(rest)
            # An expression may contain redirects or markup before a chain.
            # Keep its delimiters while checking all the remaining actions.
            item = None if standalone_test else list_item(line, position)
            if item:
                listed = True
                style_start = None
                position = item.end()
                continue
            # A withdrawn list or redirect cannot donate a command after its markers are removed.
            if line.startswith('~~', position) and incomplete(line[position:]):
                return False
            style = FORMATTING.match(line, position)
            if style:
                if style_start is None:
                    style_start = position
                position = style.end()
                continue
            prefix = (ASSIGNMENT.match(line, position) or CALL_OPERATOR.match(line, position)
                      or REDIRECTION.match(line, position))
            if prefix:
                position = prefix.end()
                style_start = None
                continue
            # Inspect split words with their opening emphasis, but only after consuming redirects.
            chain = next_operator(line, position if style_start is None else style_start)
            end = chain.start() if chain else len(line)
            if not (allow_null and NULL_COMMAND.match(line, position)):
                if not has_action(line[position:end]):
                    return False
                if style_start is not None and not has_action(line[style_start:end]):
                    return False
            if not chain:
                return True
            line, position = continuation(line, chain.end(), lines)
            style_start = None
            listed = False
            allow_null = True
        return False
    return False


def same_version(current, version):
    """Content labels are case sensitive, even when they look like hexadecimal IDs."""
    expected = current.get('version')
    if not isinstance(expected, str) or not isinstance(version, str):
        return False
    if current.get('kind') == 'commit':
        return canonical_version(expected) == canonical_version(version)
    return expected == version


def relative_path(value):
    """Allow normal repository paths including spaces, but no parent components."""
    return (isinstance(value, str) and value.isprintable() and bool(value.strip())
            and not any(character in value for character in '\\:?#')
            and all(part not in ('', '.', '..') for part in value.split('/')))


def files_match(files, delivered):
    return (isinstance(files, dict) and bool(files) and isinstance(delivered, dict)
            and all(relative_path(name) and isinstance(digest, str) and DIGEST.fullmatch(digest)
                    and digest != '0' * 64 and delivered.get(name) == digest for name, digest in files.items()))


def recorded(date):
    if not isinstance(date, str) or not date.endswith('Z') or 'T' not in date:
        return False
    try:
        return datetime.fromisoformat(date) <= datetime.now(timezone.utc)
    except (ValueError, TypeError):
        return False


def valid_delivery(current, submitted):
    subject, version = current.get('subject'), current.get('version')
    if (not isinstance(subject, str) or not resolve(subject, '') or not complete(version)
            or submitted.get('subject') != subject or not same_version(current, submitted.get('version'))):
        return False
    if current.get('kind') == 'commit':
        return bool(COMMIT.fullmatch(version)) and version != '0' * 40
    return (current.get('kind') == 'content' and bool(VERSION.fullmatch(version))
            and version.lower() not in FLOATING)


def artifact(link, current, *, review=False):
    """Evidence may point to an observed run, a pinned file or a specific discussion."""
    match = URL.fullmatch(link) if isinstance(link, str) else None
    if not match:
        return False
    repository, path = match.groups()
    owner, number = resolve(current['subject'], '').split('#')
    if repository.lower() != owner:
        return False
    if comment := COMMENT.fullmatch(path):
        return comment[1] == number
    if review:
        return bool(REVIEW.fullmatch(path))
    if blob := BLOB.fullmatch(path):
        if BAD_ESCAPE.search(blob[2]):
            return False
        try:
            filename = unquote(blob[2], errors='strict')
        except UnicodeDecodeError:
            return False
        return (current['kind'] == 'commit' and blob[1].lower() == current['version'].lower()
                and relative_path(filename))
    return bool(WORKFLOW.fullmatch(path))
