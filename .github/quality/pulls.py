"""Inspect references using trusted base code and read-only GitHub metadata."""
from pathlib import Path
import re

from checks import readiness
from closure import UNCERTAIN, blocked, result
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
        if (data.get('errors') or repo['nameWithOwner'].lower() != repository or pull['number'] != number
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


def closing_targets(read, query, repository, pull, path):
    head = commit_id(pull['head'])
    targets = native_targets(query(repository, pull['number']), repository, pull['number'], head)
    if type(pull.get('commits')) is not int or pull['commits'] <= 0:
        raise GitHubError('incomplete')
    commits = paged(read, path + '/commits', pull['commits'], commit_id)
    if head not in commits:
        raise GitHubError('incomplete')
    texts = [pull['body'] or '']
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
            or not isinstance(event, dict) or event.get('number') != number
            or str(event.get('url')).lower() != 'https://api.github.com/' + path):
        raise GitHubError('incomplete')
    pull = read(path)
    if (not isinstance(pull, dict) or pull.get('number') != number or not isinstance(pull.get('base'), dict)
            or not isinstance(pull['base'].get('repo'), dict)
            or str(pull['base']['repo'].get('full_name')).lower() != repository
            or not isinstance(pull['base'].get('ref'), str) or 'body' not in pull
            or not isinstance(pull['body'], (str, type(None))) or 'head' not in pull):
        raise GitHubError('incomplete')
    if pull.get('state') != 'open' or commit_id(event.get('head')) != commit_id(pull['head']):
        return result('stale')
    if pull['base']['ref'] != branch:
        return result('deferred')
    if closing_targets(read, query, repository, pull, path):
        return result('reported', [finding('D04', 'El PR propone cerrar antes de verificar la integración.',
                                          'Quitá las referencias de cierre y usá Seguimiento de #23 con el número real.')])
    references = {resolve(match[1].lower(), repository) for match in TRACK.finditer(pull['body'] or '')}
    if not references:
        return result('unlinked')
    errors = []
    for subject in sorted(references):
        graph = inspect(subject, repository, read=read)
        if any(error['code'] in UNCERTAIN for error in graph.errors):
            return result('blocked', graph.errors)
        errors.extend(graph.errors)
        if subject in graph.issues:
            issue = graph.documents[subject]
            if issue.get('state') != 'open' or issue.get('state_reason') not in (None, 'reopened'):
                errors.append(finding('Estado', 'La tarea referenciada no está activa.',
                                      'Comprobá si corresponde reabrirla o corregí el número de seguimiento.'))
            errors.extend(readiness(graph.issues[subject]))
    return result('reported' if errors else 'ready', errors)


def handle_pull(payload, repository, branch, *, read=get, query=closing_links):
    """A proposed merge cannot certify its own integrated delivery."""
    try:
        return check_pull(payload, repository.lower(), branch, read, query)
    except GitHubError as error:
        return blocked(error)
