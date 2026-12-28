"""Match the GitHub document structure first, then read the project's row syntax."""
from bisect import bisect_right

from markdown_it import MarkdownIt, helpers
from markdown_it.rules_inline import html_inline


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
    """Keep the parser's position so literal copies of a comment cannot redirect it."""
    offset = state.pos
    if not html_inline(state, silent):
        return False
    if not silent and state.tokens[-1].content.startswith('<!--'):
        state.tokens[-1].meta['comment_offset'] = offset
    return True


MARKDOWN = IssueMarkdown('gfm-like', {'linkify': False, 'store_labels': True})
MARKDOWN.helpers = LinkHelpers()
MARKDOWN.inline.ruler.at('html_inline', positioned_html)


def rows(body, environment):
    """Only top-level paragraphs, headings and real list items can supply task data."""
    source = body.replace('\r\n', '\n').replace('\r', '\n').split('\n')
    kinds = {}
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

    for index, line in enumerate(source):
        yield index + 1, kinds.get(index), line.rstrip()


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
