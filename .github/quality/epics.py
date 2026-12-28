"""Report unique verified work by level. Rebuild the graph and receipts on every request."""
from collections import defaultdict, deque
import os
import sys

from deliveries import assess
from dependencies import inspect, row
from github_api import get
from policy import repository_policy
from runner import report


def confirmed(graph, assessment):
    """Reduce the graph from leaves to parents. An unresolved cycle never enters the queue."""
    parents = defaultdict(set)
    remaining = {}
    for parent, edges in graph.edges.items():
        children = set(edges.values())
        remaining[parent] = len(children)
        for child in children:
            parents[child].add(parent)
    eligible = assessment.receipts.keys() - assessment.invalid - graph.incomplete.keys()
    queue = deque(subject for subject in eligible if remaining.get(subject) == 0)
    passed = set()
    while queue:
        subject = queue.popleft()
        passed.add(subject)
        for parent in parents[subject]:
            remaining[parent] -= 1
            if remaining[parent] == 0 and parent in eligible:
                queue.append(parent)
    return passed


def levels(graph):
    """Use the closest path for each shared task, preferring child rows over dependencies."""
    positions = {}
    if graph.root in graph.paths:
        positions[graph.root] = (0, '')
    queue = deque(positions)
    while queue:
        current = queue.popleft()
        depth, path = positions[current]
        for identifier, child in graph.edges.get(current, {}).items():
            if child not in positions:
                positions[child] = (depth + 1, row(path, identifier))
                queue.append(child)
    return positions


def progress(graph, assessment, passed):
    """A successful preflight for an open root contributes no completed delivery."""
    completed = {subject for subject in passed if assessment.closures[subject].identifier is not None}
    grouped = defaultdict(set)
    positions = levels(graph)
    for subject, (depth, _) in positions.items():
        grouped[depth].add(subject)
    counts = []
    for depth, members in sorted(grouped.items()):
        pending = sorted(positions[subject][1] or 'Raíz' for subject in members - completed)
        counts.append({'depth': depth, 'total': len(members), 'completed': len(members & completed),
                       'pending': pending})
    # A dependency is a prerequisite, not work assigned to a subticket.
    terminals = {subject for subject, edges in graph.edges.items()
                 if 'H' not in graph.incomplete.get(subject, ())
                 and not any(key.startswith('H') for key in edges)
                 and graph.issues[subject].fields.get('Tipo') in ('Tarea', 'Subtarea')}
    complete = bool(not graph.incomplete and graph.root in graph.edges
                    and graph.paths.keys() == graph.edges.keys()
                    and not any(error['code'] in ('reference', 'invalid', 'cycle') for error in graph.errors))
    return {'total': len(graph.paths), 'completed': len(completed), 'levels': counts,
            'terminals': {'total': len(terminals), 'completed': len(terminals & completed)},
            'scope_complete': complete}


def evaluate(reference, repository, allowed=(), attestors='', *, read=get):
    """Check external projects only when the local caller explicitly authorized them."""
    graph = inspect(reference, repository, allowed, read=read)
    policy = repository_policy(read, repository.lower(), attestors)
    assessment = assess(graph, policy, read)
    if graph.root in graph.issues and graph.issues[graph.root].fields.get('Tipo') != 'Épica':
        assessment.reject(graph.root, 'Tipo', 'La referencia no corresponde a una épica.',
                          'Indicá la tarea superior que reúne las entregas obligatorias.')
    passed = confirmed(graph, assessment)
    return {'errors': assessment.errors, 'progress': progress(graph, assessment, passed),
            'ready': graph.root in passed and not assessment.errors}


def verify_epic():
    result = evaluate(sys.stdin.read().strip(), os.environ.get('GITHUB_REPOSITORY', ''),
                      os.environ.get('QUALITY_REPOSITORIES', '').split(','),
                      os.environ.get('QUALITY_ATTESTORS', ''))
    report('verify-epic-completion', **result)
