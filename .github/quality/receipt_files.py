"""Share identical file inventories in GitHub comments without changing reviewed data."""
from copy import deepcopy

from artifacts import snapshot

# Keep the envelope readable. Do not truncate evidence to fit the issue comment.
MAX_COMMENT_CHARACTERS = 65536


def sections(document):
    """Only these known fields may reference a set. Never interpret dates, IDs or test inputs."""
    for name, collection in (('current', 'runs'), ('audit', 'replays'), ('evidence', 'requirements')):
        section = document.get(name)
        if not isinstance(section, dict):
            continue
        if name != 'evidence' and 'files' in section:
            yield section
        group = section.get(collection)
        if isinstance(group, dict):
            for row in group.values():
                if isinstance(row, dict) and 'files' in row:
                    yield row


def pack(document):
    """Include each exact path list or path-to-digest map once, with a zero-based reference."""
    packed = deepcopy(document)
    groups, positions = [], {}
    for section in sections(packed):
        files = section['files']
        key = snapshot(files)
        if key not in positions:
            positions[key] = len(groups)
            groups.append(files)
        section['files'] = positions[key]
    packed['file_sets'] = groups
    return packed


def unpack(packed):
    """Reject ambiguous and dangling references before checking the original signed snapshot."""
    groups = packed.get('file_sets')
    if not isinstance(groups, list) or not groups:
        return None
    if any(not isinstance(group, (dict, list)) for group in groups):
        return None
    try:
        if len({snapshot(group) for group in groups}) != len(groups):
            return None
        document = deepcopy(packed)
    except RecursionError:
        # The JSON decoder can accept deeper trees than the recursive copy. Preserve
        # the original attempt for proof reservation, but never certify its inventory.
        return None
    document.pop('file_sets')
    referenced = set()
    for section in sections(document):
        index = section['files']
        if type(index) is not int or not 0 <= index < len(groups):
            return None
        referenced.add(index)
        section['files'] = groups[index]
    return document if len(referenced) == len(groups) else None
