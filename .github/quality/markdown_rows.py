"""Match the GitHub document structure first, then read the project's row syntax."""
from markdown_it import MarkdownIt

MARKDOWN = MarkdownIt('gfm-like', {'linkify': False, 'store_labels': True})


def rows(body, environment):
    """Only top-level paragraphs, headings and real list items can supply task data."""
    source = body.replace('\r\n', '\n').replace('\r', '\n').split('\n')
    # Definitions may follow the field and the parser removes their angle brackets.
    environment['source_lines'] = tuple(source)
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
            hide_comments(source, start, end, token.children or ())

    for index, line in enumerate(source):
        yield index + 1, kinds.get(index), line.rstrip()


def hide_comments(source, start, end, children):
    """Markdown can display literal delimiters across list rows or inside inline code."""
    for child in children:
        if child.type != 'html_inline' or not child.content.startswith('<!--'):
            continue
        lines = child.content.split('\n')
        for index in range(start, end):
            if lines[0] not in source[index]:
                continue
            if len(lines) == 1:
                source[index] = source[index].replace(child.content, ' ', 1)
            else:
                source[index] = source[index].partition(lines[0])[0]
                last = min(index + len(lines) - 1, end - 1)
                for position in range(index + 1, last):
                    source[position] = ''
                source[last] = source[last].partition('-->')[2]
            break
