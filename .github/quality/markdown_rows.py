"""Match the GitHub document structure first, then read the project's row syntax."""
from bisect import bisect_right

from markdown_it import MarkdownIt, helpers
from markdown_it.rules_inline import html_inline, image, link


class BracketedDestination(str):
    """A URL whose original Markdown destination had angle brackets."""


class LinkHelpers:
    """Keep the parser's distinction between a destination, a title and literal code."""

    def __getattr__(self, name):
        return getattr(helpers, name)

    @staticmethod
    def parseLinkDestination(source, position, maximum):
        result = helpers.parseLinkDestination(source, position, maximum)
        if result.ok and source.startswith('<', position):
            result.str = BracketedDestination(result.str)
        return result


class IssueMarkdown(MarkdownIt):
    """Preserve destination syntax through URL normalization without changing the URL."""

    def normalizeLink(self, url):
        normalized = super().normalizeLink(url)
        return BracketedDestination(normalized) if isinstance(url, BracketedDestination) else normalized


def positioned_html(state, silent):
    """Keep the parser's position so literal copies of tags and comments cannot redirect it."""
    offset = state.pos
    if not html_inline(state, silent):
        return False
    if not silent:
        token = state.tokens[-1]
        key = 'comment_offset' if token.content.startswith('<!--') else 'tag_offset'
        token.meta[key] = offset
    return True


def positioned_reference(rule, token_type):
    """Locate reference uses in a paragraph even when it contains many fields."""
    def parse(state, silent):
        offset, first = state.pos, len(state.tokens)
        if not rule(state, silent):
            return False
        if not silent:
            # A pending text fragment may have been flushed before the opening token.
            token = next(item for item in state.tokens[first:] if item.type == token_type)
            token.meta['reference_offset'] = offset
            # The parser starts the image description after "![", using its
            # own offsets. Map nested labels back into the parent paragraph.
            if token.type == 'image':
                for child in active_tokens(token.children or ()):
                    if 'reference_offset' in child.meta:
                        child.meta['reference_offset'] += offset + len('![')
        return True

    return parse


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


def collect_references(block, references, *, item):
    """Use real Markdown blocks. Literal backticks in sibling items cannot pair."""
    offsets = [0]
    for line in block.content.split('\n'):
        offsets.append(offsets[-1] + len(line) + 1)
    for token in active_tokens(block.children or ()):
        if token.meta.get('label'):
            # A definition named X can turn a checked box into a shortcut link.
            # Only the initial marker is metadata. Keep references in the text.
            if (item and token.meta['reference_offset'] == 0 and block.content[:3].lower() == '[x]'
                    and (len(block.content) == 3 or block.content[3].isspace())):
                continue
            row = bisect_right(offsets, token.meta['reference_offset']) - 1
            references.setdefault(block.map[0] + row, []).append(
                (token.meta['label'], token.attrGet('href') or token.attrGet('src'), token.attrGet('title')))


MARKDOWN = IssueMarkdown('gfm-like', {'linkify': False, 'store_labels': True})
MARKDOWN.helpers = LinkHelpers()
MARKDOWN.inline.ruler.at('html_inline', positioned_html)
MARKDOWN.inline.ruler.at('link', positioned_reference(link, 'link_open'))
MARKDOWN.inline.ruler.at('image', positioned_reference(image, 'image'))


def rows(body, environment):
    """Only top-level paragraphs, headings and real list items can supply task data."""
    source = body.replace('\r\n', '\n').replace('\r', '\n').split('\n')
    # Code and HTML cannot create a row, but changing an example within a
    # requirement must invalidate its evidence. Keep that source separately.
    detail = source.copy()
    kinds = {}
    references = {}
    items = set()
    for token in MARKDOWN.parse(body, environment):
        if token.map is None:
            continue
        start, end = token.map
        if token.type in ('html_block', 'fence'):
            for position in range(start, end):
                source[position] = ''
        elif token.type == 'heading_open' and token.level == 0 and token.tag in ('h1', 'h2'):
            kinds[start] = 'heading'
        elif token.type == 'paragraph_open' and token.level == 0:
            for position in range(start, end):
                kinds[position] = 'field'
        elif token.type == 'list_item_open' and token.level == 1:
            items.add(start)
        elif token.type == 'paragraph_open' and token.level == 2 and start in items:
            kinds[start] = 'item'

        elif token.type == 'inline':
            hide_comments(source, token)
            if environment.get('references'):
                collect_references(token, references, item=kinds.get(start) == 'item')

    # Definitions belong to the rows that use them, never to the last row
    # that happens to precede the definitions in the document.
    for group in (environment.get('references', {}).values(), environment.get('duplicate_refs', ())):
        for definition in group:
            start, end = definition['map']
            for position in range(start, end):
                detail[position] = None

    for index, line in enumerate(source):
        # Skip definition lines altogether. Real empty lines still separate paragraphs.
        if detail[index] is not None:
            yield index + 1, kinds.get(index), line.rstrip(), detail[index], references.get(index, ())


def hide_comments(source, block):
    """Collapse only parsed comments. Keep the physical line numbers of later fields."""
    comments = [child for child in block.children or () if 'comment_offset' in child.meta]
    if not comments:
        return
    start, end = block.map
    lines = block.content.split('\n')
    offsets = [0]
    for line in lines:
        offsets.append(offsets[-1] + len(line) + 1)
    # The inline parser sees the paragraph without the list marker and indentation.
    padding = [source[start + index].replace('\x00', '\ufffd').find(line)
               for index, line in enumerate(lines)]
    for comment in reversed(comments):
        offset = comment.meta['comment_offset']
        row = bisect_right(offsets, offset) - 1
        first = start + row
        last = first + comment.content.count('\n')
        column = padding[row] + offset - offsets[row]
        if padding[row] < 0 or last >= end or not source[first].startswith('<!--', column):
            continue
        prefix = source[first][:column]
        if last == first:
            suffix = source[first][column + len(comment.content):]
        else:
            suffix = source[last].partition('-->')[2]
            for position in range(first + 1, last + 1):
                source[position] = ''
        # Preserve adjacent emphasis and never synthesize a checked box from broken markup.
        boundary = '<!---->' if prefix.strip() and suffix and not prefix[-1].isspace() else ''
        source[first] = prefix + boundary + suffix
