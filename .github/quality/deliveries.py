"""Validate current receipts in their graph and the ordering of integration checks."""
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone

from artifacts import recorded
from dependencies import GUIDANCE, row
from github_api import RELATIONS, GitHubError, identity, listing, numeric_id, relation_count, relations
from issue import finding
from policy import peers
from references import valid_commit
from signatures import verify as verify_signature
from receipts import DELIVERY, Receipt, acceptance, comments, integrated_at, record, verify_record


@dataclass(frozen=True)
class Closure:
    identifier: int | None
    origin: str
    reopened: str | None


# GitHub can stamp the close and the last update moments before it logs the event.
LOG_DELAY = timedelta(seconds=5)


def read_too_early(current, timestamp, latest):
    """Tell whether the issue may have been read before its last close was logged."""
    updated, closed, logged = (datetime.fromisoformat(date) for date in
                               (current['updated_at'], timestamp, latest['created_at']))
    return updated < closed or (updated < logged and logged - closed > LOG_DELAY)


def closed_event(read, repository, identifier):
    """Resolve one immutable event by ID. Its nested issue is current, not historical."""
    event = read(f'repos/{repository}/issues/events/{identifier}')
    if (numeric_id(event) != identifier or event.get('event') != 'closed'
            or not isinstance(event.get('node_id'), str) or not event['node_id'].strip()
            or not recorded(event.get('created_at')) or 'commit_id' not in event
            or (event['commit_id'] is not None and not valid_commit(event['commit_id']))):
        raise GitHubError('incomplete')
    subject = identity(event.get('issue'))
    if subject.split('#')[0] != repository or 'pull_request' in event['issue']:
        raise GitHubError('incomplete')
    return event


def confirm_event(read, endpoint, timestamp, latest, requested):
    """Bind an explicitly requested or separately logged event to the last cycle."""
    repository, number = endpoint.removeprefix('repos/').rsplit('/issues/', 1)
    subject = f'{repository}#{number}'
    event = requested if requested is not None else closed_event(read, repository, latest['id'])
    current = live_issue(read, endpoint, subject)
    nested = event['issue']
    actor = numeric_id(event.get('actor'))
    if (any(key not in latest or latest[key] != event[key] for key in ('id', 'node_id', 'created_at', 'commit_id'))
            or identity(nested) != subject or not isinstance(current.get('node_id'), str)
            or not current['node_id'].strip() or current['node_id'] != nested.get('node_id')
            or numeric_id(nested) != numeric_id(current)
            or current['state'] != 'closed' or current.get('closed_at') != timestamp
            or nested.get('closed_at') != timestamp or nested.get('state') != 'closed'
            or current.get('state_reason') != nested.get('state_reason')
            or not recorded(current.get('updated_at'))
            or read_too_early(current, timestamp, latest)
            or numeric_id(latest.get('actor')) != actor or numeric_id(current.get('closed_by')) != actor):
        raise GitHubError('incomplete')


def read_closure(read, endpoint, timestamp, *, requested=None):
    """Reject ambiguous or out-of-order event deliveries before attempting a write."""
    history = listing(read, endpoint + '/events')
    changes = [event for event in history if event.get('event') in ('closed', 'reopened')]
    if changes and changes[0]['event'] != 'closed':
        raise GitHubError('incomplete')
    if not all(recorded(event.get('created_at')) for event in changes):
        raise GitHubError('incomplete')
    moments = [datetime.fromisoformat(event['created_at']) for event in changes]
    for index in range(1, len(changes)):
        if (changes[index]['event'] == changes[index - 1]['event']
                or moments[index] < moments[index - 1]):
            raise GitHubError('incomplete')
    if timestamp is None:
        if not changes:
            return Closure(None, 'open', None)
        if changes[-1]['event'] != 'reopened':
            raise GitHubError('incomplete')
        return Closure(None, 'open', changes[-1]['created_at'])
    if not changes or changes[-1]['event'] != 'closed' or not recorded(timestamp):
        raise GitHubError('incomplete')
    # Only the last transition can touch or follow the issue's original cutoff.
    cutoff = datetime.fromisoformat(timestamp)
    logged = moments[-1]
    if logged < cutoff or (len(changes) > 1 and moments[-2] >= cutoff):
        raise GitHubError('incomplete')
    if requested is not None or logged != cutoff:
        confirm_event(read, endpoint, timestamp, changes[-1], requested)
    previous = changes[-2] if len(changes) > 1 else None
    last = changes[-1]
    return Closure(last['id'], 'reference' if last.get('commit_id') else 'manual',
                   previous['created_at'] if previous else None)


def live_issue(read, endpoint, subject):
    issue = read(endpoint)
    if (identity(issue) != subject or 'pull_request' in issue or 'body' not in issue
            or not isinstance(issue['body'], (str, type(None)))
            or issue.get('state') not in ('open', 'closed')
            or (issue['state'] == 'open' and issue.get('closed_at') is not None)
            or ('comments' in issue and (type(issue['comments']) is not int or issue['comments'] < 0))):
        raise GitHubError('incomplete')
    # Python compares 0 and 1 equal to False and True. Validate the new data before comparing.
    for _, field_name, count, _ in RELATIONS:
        relation_count(issue, field_name, count)
    return issue


@dataclass
class Assessment:
    errors: list[dict]
    receipts: dict[str, Receipt] = field(default_factory=dict, repr=False)
    accepted: dict[str, str] = field(default_factory=dict)
    closures: dict[str, Closure] = field(default_factory=dict)
    invalid: set[str] = field(default_factory=set, repr=False)

    def reject(self, subject, identifier, reason, correction):
        self.invalid.add(subject)
        self.errors.append(finding(identifier, reason, correction))

    def unavailable(self, subject, path, error):
        self.invalid.add(subject)
        cause = finding(path or 'Raíz', *GUIDANCE[error.code])
        cause['code'] = error.code
        if error.status:
            cause['status'] = error.status
        self.errors.append(cause)

    def matches(self, subject, declared):
        data = self.receipts[subject].data
        return (isinstance(declared, dict) and type(declared.get('event')) is int
                and declared == {'version': data['current']['version'], 'snapshot': data['audit']['snapshot'],
                                 'event': self.closures[subject].identifier})


def check_order(graph, assessment):
    """Check each relationship, even when two parents require the same child."""
    for parent, edges in graph.edges.items():
        if parent not in assessment.receipts:
            continue
        current = assessment.receipts[parent].data['current']
        integration = integrated_at(current)
        inputs = current.get('inputs', {})
        parent_path = graph.paths[parent]
        if not isinstance(inputs, dict) or inputs.keys() != set(edges.values()):
            assessment.reject(parent, row(parent_path, 'D02'), 'Las relaciones no coinciden con la integración.',
                              'Registrá la versión, huella y cierre de cada hija o dependencia comprobada.')
            continue
        for identifier, child in edges.items():
            if child not in assessment.receipts or assessment.closures[child].identifier is None:
                continue
            path = row(parent_path, identifier)
            if not assessment.matches(child, inputs[child]):
                assessment.reject(parent, row(path, 'D02'), 'Cambió la entrega utilizada en la integración.',
                                  'Contrastá el comprobante de la entrega y volvé a probar el conjunto.')
            ready = assessment.accepted.get(child, graph.documents[child]['closed_at'])
            if datetime.fromisoformat(ready) >= integration:
                assessment.reject(parent, row(path, 'D01'), 'La aceptación de la entrega no precede a la prueba de integración.',
                                  'Repetí la prueba integral con todas las entregas ya comprobadas.')


def check_node(graph, result, subject, policy, read, context):
    """An open root can request preflight. Descendants always need an actual completed close."""
    issue = graph.documents[subject]
    repository, number = subject.split('#')
    endpoint = f'repos/{repository}/issues/{number}'
    if issue.get('state') == 'open' and subject == graph.root and context is None:
        if issue.get('closed_at') is not None or issue.get('state_reason') not in (None, 'reopened'):
            raise GitHubError('incomplete')
        cutoff = datetime.now(timezone.utc).isoformat()
    elif issue.get('state') == 'closed' and issue.get('state_reason') == 'completed':
        if not recorded(issue.get('closed_at')):
            raise GitHubError('incomplete')
        cutoff = issue['closed_at']
    else:
        if subject == graph.root:
            result.reject(subject, 'Estado', 'La épica no está activa ni completada.',
                          'Verificá el motivo de cierre y recuperá la entrega pendiente.')
        return
    branch, trusted, signer = policy(repository)
    if context:
        closure, items = context
    else:
        closure = read_closure(read, endpoint, issue.get('closed_at'))
        if issue.get('state_reason') == 'reopened' and not closure.reopened:
            raise GitHubError('incomplete')
        items = comments(read, endpoint, issue)
    boundary, limit = closure.reopened, issue.get('closed_at')
    receipt = record(items, DELIVERY, trusted, cutoff, boundary)
    # Never substitute evidence when auditing the original event itself.
    root_project = graph.root.partition('#')[0]
    if (subject != graph.root and closure.identifier and receipt is None
            and (repository == root_project or repository in peers(root_project))):
        renewed = acceptance(items, trusted, closure.identifier, cutoff, datetime.now(timezone.utc).isoformat())
        if renewed:
            receipt, limit = renewed
            boundary = cutoff
            result.accepted[subject] = limit
    errors = verify_record(subject, issue, items, receipt, trusted, boundary, branch, read,
                           renewed=subject in result.accepted)
    if not errors and subject in result.accepted:
        if (receipt.data['issue'] != issue['body'] or any(
                not datetime.fromisoformat(boundary) < datetime.fromisoformat(run['date']) <= datetime.fromisoformat(receipt.date)
                for run in receipt.data['current']['runs'].values())):
            errors = [finding('D02', 'La nueva aceptación no acredita el contrato actual.',
                              'Repetí las pruebas después del cierre con la tarea vigente.')]
    if not errors:
        errors = verify_signature(signer, receipt, items, trusted, limit,
                                  receipt.data['audit']['decisions'], read)
    if not errors:
        result.receipts[subject] = receipt
        result.closures[subject] = closure
    result.errors.extend({**error, 'id': row(graph.paths[subject], error['id'])} for error in errors)


def confirm_scope(graph, subject, read, *, root_checked_separately):
    """Compare native identities before merging aliases. Equal totals can hide replacements."""
    repository, number = subject.split('#')
    endpoint = f'repos/{repository}/issues/{number}'
    issue = graph.documents[subject]
    observed, failures = relations(read, endpoint, issue)
    changed = {group for group, links in observed.items() if links != graph.native[subject][group]}
    if changed or failures:
        graph.incomplete.setdefault(subject, set()).update(changed, failures)
        if failures:
            raise next(iter(failures.values()))
        raise GitHubError('incomplete')
    if not root_checked_separately:
        try:
            if live_issue(read, endpoint, subject) != issue:
                raise GitHubError('incomplete')
        except GitHubError:
            graph.incomplete[subject] = {'H', 'B'}
            raise


def assess(graph, policy, read, root_context=None):
    """Preserve other branches in a read-only report. An interrupted close must not authorize writes."""
    result = Assessment(list(graph.errors))
    for subject in graph.documents:
        try:
            check_node(graph, result, subject, policy, read, root_context if subject == graph.root else None)
        except GitHubError as error:
            if root_context:
                raise
            result.unavailable(subject, graph.paths[subject], error)
    check_order(graph, result)
    # Reconfirm every child before any parent, including the case of shared dependencies.
    for subject in graph.postorder:
        try:
            confirm_scope(graph, subject, read, root_checked_separately=bool(root_context and subject == graph.root))
        except GitHubError as error:
            if root_context:
                raise
            result.unavailable(subject, graph.paths[subject], error)
    return result
