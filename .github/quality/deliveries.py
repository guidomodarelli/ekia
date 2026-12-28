"""Validate current receipts in their graph and the ordering of integration checks."""
from dataclasses import dataclass, field
from datetime import datetime

from artifacts import recorded
from dependencies import row
from github_api import GitHubError, identity, listing
from issue import finding
from receipts import DELIVERY, Receipt, comments, integrated_at, record, verify_record


@dataclass(frozen=True)
class Closure:
    identifier: int
    origin: str
    reopened: str | None


def read_closure(read, endpoint, timestamp):
    """Reject ambiguous or out-of-order event deliveries before attempting a write."""
    history = listing(read, endpoint + '/events')
    changes = [event for event in history if event.get('event') in ('closed', 'reopened')]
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
            if child not in assessment.receipts:
                continue
            path = row(parent_path, identifier)
            if not assessment.matches(child, inputs[child]):
                assessment.reject(parent, row(path, 'D02'), 'Cambió la entrega utilizada en la integración.',
                                  'Contrastá el comprobante de la entrega y volvé a probar el conjunto.')
            if datetime.fromisoformat(graph.documents[child]['closed_at']) > integration:
                assessment.reject(parent, row(path, 'D01'), 'La entrega se completó después de la integración.',
                                  'Repetí la prueba integral con todas las entregas ya comprobadas.')


def assess(graph, branch, trusted, read, root_closure, root_items):
    """Check each unique delivery once. Do not treat a checked task as its own receipt."""
    result = Assessment(list(graph.errors))
    for subject, issue in graph.documents.items():
        if issue.get('state') != 'closed' or issue.get('state_reason') != 'completed':
            continue
        repository, number = subject.split('#')
        endpoint = f'repos/{repository}/issues/{number}'
        if not recorded(issue.get('closed_at')):
            raise GitHubError('incomplete')
        if subject == graph.root:
            closure, items = root_closure, root_items
        else:
            closure = read_closure(read, endpoint, issue['closed_at'])
            items = comments(read, endpoint, issue)
        receipt = record(items, DELIVERY, trusted, issue['closed_at'], closure.reopened)
        errors = verify_record(subject, issue, items, receipt, trusted, closure.reopened, branch, read)
        if not errors:
            result.receipts[subject] = receipt
            result.closures[subject] = closure
        result.errors.extend({**error, 'id': row(graph.paths[subject], error['id'])} for error in errors)
    check_order(graph, result)
    for subject, issue in graph.documents.items():
        if subject != graph.root:
            repository, number = subject.split('#')
            if live_issue(read, f'repos/{repository}/issues/{number}', subject) != issue:
                raise GitHubError('incomplete')
    return result
