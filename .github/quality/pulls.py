"""Inspect references using trusted base code and read-only GitHub metadata."""
from dataclasses import dataclass
from functools import cache
from pathlib import Path
import re

from checks import readiness
from closure import UNCERTAIN, blocked, result
from deliveries import confirm_scope
from dependencies import inspect
from github_api import GitHubError, get, paged, request
from issue import finding
from references import COMMIT, REFERENCE, REPOSITORY, resolve

CLOSE = re.compile(r'\b(?:close[sd]?|fix(?:es|ed)?|resolve[sd]?):?\s+(' + REFERENCE.pattern + r')(?![\w-])', re.I)
TRACK = re.compile(r'(?im)^Seguimiento de (' + REFERENCE.pattern + r')(?![\w-])')


def closing_links(repository, number):
    owner, name = repository.split('/')
    return request('POST', 'graphql', {
        'query': Path(__file__).with_name('closing.graphql').read_text(encoding='utf-8'),
        'variables': {'owner': owner, 'name': name, 'number': number},
    })


def native_targets(data, repository, number, head):
    """Manual links can cause a closure even when there is no keyword in the PR body."""
    try:
        repo = data['data']['repository']
        pull = repo['pullRequest']
        connection = pull['closingIssuesReferences']
        nodes = connection['nodes']
        if (data.get('errors') or repo['nameWithOwner'].lower() != repository
                or type(pull['number']) is not int or pull['number'] != number
                or type(connection['totalCount']) is not int
                or pull['headRefOid'] != head or connection['pageInfo']['hasNextPage'] is not False
                or not isinstance(nodes, list) or len(nodes) != connection['totalCount']):
            raise GitHubError('incomplete')
        targets = {resolve(f"{item['repository']['nameWithOwner']}#{item['number']}", '') for item in nodes}
        if None in targets or len(targets) != len(nodes):
            raise GitHubError('incomplete')
        return targets
    except (KeyError, TypeError, AttributeError) as error:
        raise GitHubError('incomplete') from error


def commit_id(entry):
    value = entry.get('sha') if isinstance(entry, dict) else None
    if not isinstance(value, str) or not COMMIT.fullmatch(value):
        raise GitHubError('incomplete')
    return value.lower()


@dataclass(frozen=True)
class PullRevision:
    """Only the metadata that determines the target, comparison and issue checks."""
    number: int
    state: str
    head: str
    branch: str
    base: str | None
    commits: int
    body: str


def revision(pull, repository, number):
    base = pull.get('base') if isinstance(pull, dict) else None
    if (not isinstance(base, dict) or not isinstance(base.get('repo'), dict)
            or str(base['repo'].get('full_name')).lower() != repository
            or not isinstance(base.get('ref'), str) or not base['ref']
            or type(pull.get('number')) is not int or pull['number'] != number
            or pull.get('state') not in ('open', 'closed')
            or type(pull.get('commits')) is not int or pull['commits'] <= 0
            or 'body' not in pull or not isinstance(pull['body'], (str, type(None)))):
        raise GitHubError('incomplete')
    return PullRevision(number, pull['state'], commit_id(pull.get('head')), base['ref'],
                        commit_id(base) if 'sha' in base else None, pull['commits'], pull['body'] or '')


def closing_targets(read, query, repository, pull, path):
    targets = native_targets(query(repository, pull.number), repository, pull.number, pull.head)
    commits = paged(read, path + '/commits', pull.commits, commit_id)
    if pull.head not in commits:
        raise GitHubError('incomplete')
    texts = [pull.body]
    for entry in commits.values():
        value = entry.get('commit')
        if not isinstance(value, dict) or not isinstance(value.get('message'), str):
            raise GitHubError('incomplete')
        texts.append(value['message'])
    for text in texts:
        for match in CLOSE.finditer(text):
            targets.add(resolve(match[1].lower(), repository))
    if any(not target or target.split('#')[0] != repository for target in targets):
        raise GitHubError('forbidden')
    return targets


def check_pull(payload, repository, branch, read, query):
    number = payload.get('number') if isinstance(payload, dict) else None
    if type(number) is not int or number < 1 or not REPOSITORY.fullmatch(repository):
        raise GitHubError('incomplete')
    path = f'repos/{repository}/pulls/{number}'
    event = payload.get('pull_request')
    if (payload.get('action') not in ('opened', 'edited', 'reopened', 'synchronize', 'ready_for_review')
            or not isinstance(event, dict) or type(event.get('number')) is not int or event['number'] != number
            or str(event.get('url')).lower() != 'https://api.github.com/' + path):
        raise GitHubError('incomplete')
    pull = revision(read(path), repository, number)
    if pull.state != 'open' or commit_id(event.get('head')) != pull.head:
        return result('stale')
    if pull.branch != branch:
        return result('deferred')
    if closing_targets(read, query, repository, pull, path):
        return result('reported', [finding('D04', 'El PR propone cerrar antes de verificar la integración.',
                                          'Quitá las referencias de cierre y usá Seguimiento de #23 con el número real.')])
    references = {resolve(match[1].lower(), repository) for match in TRACK.finditer(pull.body)}
    if not references:
        return result('unlinked')
    errors = []
    graphs = []
    initial = cache(read)
    for subject in sorted(references):
        graph = inspect(subject, repository, read=initial)
        graphs.append(graph)
        if any(error['code'] in UNCERTAIN for error in graph.errors):
            return result('blocked', graph.errors)
        errors.extend(graph.errors)
        if subject in graph.issues:
            issue = graph.documents[subject]
            if issue.get('state') != 'open' or issue.get('state_reason') not in (None, 'reopened'):
                errors.append(finding('Estado', 'La tarea referenciada no está activa.',
                                      'Comprobá si corresponde reabrirla o corregí el número de seguimiento.'))
            errors.extend(readiness(graph.issues[subject]))
    if errors:
        return result('reported', errors)

    # Start a fresh pass only after inspecting the last reference. Shared dependencies
    # need one network read per pass. Commit messages remain immutable for the same IDs.
    final = cache(read)
    for graph in graphs:
        for subject in graph.postorder:
            confirm_scope(graph, subject, final, root_checked_separately=False)
    if (native_targets(query(repository, number), repository, number, pull.head)
            or revision(read(path), repository, number) != pull):
        return result('stale')
    return result('ready')


def handle_pull(payload, repository, branch, *, read=get, query=closing_links):
    """A proposed merge cannot certify its own integrated delivery."""
    try:
        return check_pull(payload, repository.lower(), branch, read, query)
    except GitHubError as error:
        return blocked(error)
