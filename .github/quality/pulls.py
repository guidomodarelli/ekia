"""Inspect references using trusted base code and read-only GitHub metadata."""
from dataclasses import dataclass
from functools import cache
from pathlib import Path
import re

from checks import readiness
from deliveries import confirm_scope
from dependencies import inspect
from github_api import GitHubError, get, paged, request
from issue import finding
from markdown_rows import MARKDOWN
from prompts import normalized_text
from references import REFERENCE, REPOSITORY, resolve, valid_commit
from workflow_results import PULL_REVIEW, UNCERTAIN, blocked, result

CLOSE = re.compile(r'\b(?:close[sd]?|fix(?:es|ed)?|resolve[sd]?):?\s+(' + REFERENCE.pattern + r')(?![\w-])', re.I)
TRACK_LINE = re.compile(r'\s*(?:(?:[-+*]|[0-9]{1,9}[.)])\s+)?Seguimiento\s+de\b', re.I)
TRACK = re.compile(r'Seguimiento de[ \t]+(.+)', re.ASCII | re.I)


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
    if not valid_commit(value):
        raise GitHubError('incomplete')
    return value.lower()


@dataclass(frozen=True)
class PullRevision:
    """Only the metadata that determines the target, comparison and issue checks."""
    number: int
    state: str
    head: str
    branch: str
    base: str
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
                        commit_id(base), pull['commits'], pull['body'] or '')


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


def tracking_lines(parts):
    """Expose a partially formatted reference, but leave whole examples in code alone."""
    row = []
    for part in parts:
        if part.type in ('softbreak', 'hardbreak'):
            yield row
            row = []
        else:
            row.append(part)
    yield row


def tracking_references(body, repository):
    """Only a complete, visible line of a top-level paragraph can link a task."""
    references = set()
    lines = body.replace('\r\n', '\n').replace('\r', '\n').split('\n')
    tokens = MARKDOWN.parse(body)
    for index, token in enumerate(tokens):
        if token.type != 'inline' or not token.map:
            continue
        start, end = token.map
        originals = {line.rstrip() for line in lines[start:end]}
        for row in tracking_lines(token.children or ()):
            if not any(part.type == 'text' and part.content.strip() for part in row):
                continue
            # Detect a visible prefix even when punctuation, code or a link splits it into several spans.
            line = ''.join(part.content for part in row if part.type in ('text', 'code_inline'))
            if not TRACK_LINE.match(normalized_text(line)):
                continue
            if (token.level != 1 or tokens[index - 1].type != 'paragraph_open' or line.rstrip() not in originals
                    or any(part.type != 'text' for part in row)):
                return None
            match = TRACK.fullmatch(line)
            value = match[1].strip().removesuffix('.') if match else ''
            subject = resolve(value.lower(), repository) if value.isascii() else None
            if not subject:
                return None
            references.add(subject)
    return references


def check_pull(payload, repository, branch, read, query):
    event = payload.get('pull_request') if isinstance(payload, dict) else None
    if (not isinstance(event, dict) or type(payload.get('number')) is not int
            or payload['number'] != event.get('number')
            or payload.get('action') not in ('opened', 'edited', 'reopened', 'synchronize', 'ready_for_review')):
        raise GitHubError('incomplete')
    return check_target(event, repository, branch, read, query)


def branch_name(value):
    """Reject empty names, invalid Git ref components and control characters."""
    return (isinstance(value, str) and bool(value.strip()) and not value.endswith('.')
            and not re.search(r'[\x00-\x20\x7f~^:?*\[\\]|\.\.|@\{', value)
            and all(part and not part.startswith('.') and not part.endswith('.lock')
                    for part in value.split('/')))


def target_identity(event, repository):
    """Validate the association before displaying it or reading from GitHub."""
    number = event.get('number')
    if type(number) is not int or number < 1 or not REPOSITORY.fullmatch(repository):
        raise GitHubError('incomplete')
    path = f'repos/{repository}/pulls/{number}'
    if str(event.get('url')).lower() != 'https://api.github.com/' + path:
        raise GitHubError('incomplete')
    base = event.get('base')
    if not isinstance(base, dict) or not branch_name(base.get('ref')):
        raise GitHubError('incomplete')
    return number, path, commit_id(base), commit_id(event.get('head'))


def check_target(event, repository, branch, read, query, *, trusted=None):
    """Compare the event's immutable association with a fresh view of the pull."""
    number, path, event_base, event_head = target_identity(event, repository)
    base = event['base']
    if trusted is not None and base['ref'] == branch and event_base != trusted:
        return result(PULL_REVIEW, 'stale')
    pull = revision(read(path), repository, number)
    if (pull.state != 'open' or event_head != pull.head
            or event_base != pull.base or base['ref'] != pull.branch):
        return result(PULL_REVIEW, 'stale')
    if pull.branch != branch:
        return result(PULL_REVIEW, 'deferred')
    if closing_targets(read, query, repository, pull, path):
        return result(PULL_REVIEW, 'reported', [finding('D04', 'El PR propone cerrar antes de verificar la integración.',
                                          'Quitá las referencias de cierre y usá Seguimiento de #23 con el número real.')])
    references = tracking_references(pull.body, repository)
    if references is None:
        error = finding('Tarea', 'La línea de seguimiento está incompleta o tiene un formato inválido.',
                        'Escribí Seguimiento de #23 en una línea propia por tarea, con su número real.')
        return result(PULL_REVIEW, 'reported', [dict(error, code='reference')])
    if not references:
        return result(PULL_REVIEW, 'unlinked')
    errors = []
    graphs = []
    initial = cache(read)
    for subject in sorted(references):
        graph = inspect(subject, repository, read=initial)
        graphs.append(graph)
        if any(error['code'] in UNCERTAIN for error in graph.errors):
            return result(PULL_REVIEW, 'blocked', graph.errors)
        errors.extend(graph.errors)
        if subject in graph.issues:
            issue = graph.documents[subject]
            if issue.get('state') != 'open' or issue.get('state_reason') not in (None, 'reopened'):
                errors.append(finding('Estado', 'La tarea referenciada no está activa.',
                                      'Comprobá si corresponde reabrirla o corregí el número de seguimiento.'))
            errors.extend(readiness(graph.issues[subject]))
    if errors:
        return result(PULL_REVIEW, 'reported', errors)

    # Start a fresh pass only after inspecting the last reference. Shared dependencies
    # need one network read per pass. Commit messages remain immutable for the same IDs.
    final = cache(read)
    for graph in graphs:
        for subject in graph.postorder:
            confirm_scope(graph, subject, final, root_checked_separately=False)
    if (native_targets(query(repository, number), repository, number, pull.head)
            or revision(read(path), repository, number) != pull):
        return result(PULL_REVIEW, 'stale')
    return result(PULL_REVIEW, 'ready')


def handle_pull(payload, repository, branch, *, read=get, query=closing_links):
    """A proposed merge cannot certify its own integrated delivery."""
    try:
        return check_pull(payload, repository.lower(), branch, read, query)
    except GitHubError as error:
        return blocked(PULL_REVIEW, error)
