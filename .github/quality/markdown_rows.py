"""Match the GitHub document structure first, then read the project's row syntax."""
import re

from markdown_it import MarkdownIt

MARKDOWN = MarkdownIt('gfm-like', {'linkify': False})
COMMENT = re.compile(r'<!--.*?(?:-->|\Z)', re.S)


def rows(body):
    """Only top-level paragraphs, headings and real list items can supply task data."""
    source = body.replace('\r\n', '\n').replace('\r', '\n').split('\n')
    kinds = {}
    items = set()
    for token in MARKDOWN.parse(body):
        if token.map is None:
            continue
        start, end = token.map
        if token.type in ('html_block', 'fence'):
            for position in range(start, end):
                source[position] = ''
        elif token.type == 'heading_open' and token.level == 0:
            kinds[start] = 'heading'
        elif token.type == 'paragraph_open' and token.level == 0:
            for position in range(start, end):
                kinds[position] = 'field'
        elif token.type == 'list_item_open' and token.level == 1:
            items.add(start)
        elif token.type == 'paragraph_open' and token.level == 2 and start in items:
            kinds[start] = 'item'

    # Keep the line numbers and never turn a comment into a new list marker.
    visible = COMMENT.sub(lambda match: ' ' + '\n' * match[0].count('\n'), '\n'.join(source))
    for index, line in enumerate(visible.split('\n')):
        yield index + 1, kinds.get(index), line.rstrip()
