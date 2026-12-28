"""Validate current receipts in their graph and the ordering of integration checks."""
from dataclasses import dataclass, field
from datetime import datetime, timezone

from artifacts import recorded
from dependencies import GUIDANCE, row
from github_api import GitHubError, identity, listing, relations
from issue import finding
from receipts import DELIVERY, Receipt, comments, integrated_at, record, verify_record


@dataclass(frozen=True)
class Closure:
    identifier: int | None
    origin: str
    reopened: str | None


def read_closure(read, endpoint, timestamp):
    """Reject ambiguous or out-of-order event deliveries before attempting a write."""
    history = listing(read, endpoint + '/events')
    changes = [event for event in history if event.get('event') in ('closed', 'reopened')]
    if timestamp is None:
        if not changes:
            return Closure(None, 'open', None)
        if changes[-1]['event'] != 'reopened' or not recorded(changes[-1].get('created_at')):
            raise GitHubError('incomplete')
        return Closure(None, 'open', changes[-1]['created_at'])
    if (not changes or changes[-1]['event'] != 'closed' or changes[-1].get('created_at') != timestamp
            or sum(event.get('created_at') == timestamp for event in changes) != 1):
        raise GitHubError('incomplete')
    previous = next((event for event in reversed(changes) if event['event'] == 'reopened'), None)
    if previous and not recorded(previous.get('created_at')):
        raise GitHubError('incomplete')
    last = changes[-1]
    return Closure(last['id'], 'reference' if last.get('commit_id') else 'manual',
                   previous['created_at'] if previous else None)


def live_issue(read, endpoint, subject):
    issue = read(endpoint)
    if (identity(issue) != subject or 'pull_request' in issue or 'body' not in issue
            or not isinstance(issue['body'], (str, type(None)))
            or issue.get('state') not in ('open', 'closed')):
        raise GitHubError('incomplete')
    return issue


@dataclass
class Assessment:
    errors: list[dict]
    receipts: dict[str, Receipt] = field(default_factory=dict, repr=False)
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
            if datetime.fromisoformat(graph.documents[child]['closed_at']) > integration:
                assessment.reject(parent, row(path, 'D01'), 'La entrega se completó después de la integración.',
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
    branch, trusted = policy(repository)
    if context:
        closure, items = context
    else:
        closure = read_closure(read, endpoint, issue.get('closed_at'))
        if issue.get('state_reason') == 'reopened' and not closure.reopened:
            raise GitHubError('incomplete')
        items = comments(read, endpoint, issue)
    receipt = record(items, DELIVERY, trusted, cutoff, closure.reopened)
    errors = verify_record(subject, issue, items, receipt, trusted, closure.reopened, branch, read)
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
