"""Reconcile a specific close event against GitHub without executing any issue text."""
from artifacts import recorded
from deliveries import assess, live_issue, read_closure
from dependencies import GUIDANCE, inspect
from github_api import GitHubError, get, identity
from issue import finding
from receipts import cancellation, comments

UNCERTAIN = {'configuration', 'forbidden', 'client', 'timeout', 'access', 'limit', 'rejected',
             'unavailable', 'incomplete'}


def result(outcome, errors=(), origin=None):
    """Only expose controlled messages, local checklist IDs and classifications."""
    return {'outcome': outcome, 'origin': origin, 'errors': list(errors)}


def blocked(error):
    cause = finding('GitHub', *GUIDANCE[error.code])
    cause['code'] = error.code
    if error.status:
        cause['status'] = error.status
    return result('blocked', [cause])


def correct(read, write, subject, endpoint, issue, items, closure, errors):
    """Comment before reopening. Re-read both the close and the document after a partial write."""
    marker = f'<!-- quality:reopen:{closure.identifier} -->'
    existing = any(item['user'].get('login') == 'github-actions[bot]' and item['user'].get('type') == 'Bot'
                   and item['body'].startswith(marker) for item in items)
    if not existing:
        first = errors[0]
        message = (f"{marker}\nSe detectó un cierre incompleto. **{first['id']}** · {first['reason']} "
                   f"{first['correction']} Repetí la comprobación de cierre antes de volver a cerrar.")
        response = write('POST', endpoint + '/comments', {'body': message})
        if not isinstance(response, dict) or response.get('body') != message:
            raise GitHubError('incomplete')
    current = live_issue(read, endpoint, subject)
    if (current['state'] != 'closed' or current.get('state_reason') != 'completed'
            or current.get('closed_at') != issue['closed_at'] or current['body'] != issue['body']
            or read_closure(read, endpoint, issue['closed_at']) != closure):
        return result('stale', origin=closure.origin)
    response = write('PATCH', endpoint, {'state': 'open', 'state_reason': 'reopened'})
    if identity(response) != subject or response.get('state') != 'open':
        raise GitHubError('incomplete')
    return result('reopened', errors, closure.origin)


def reconcile(payload, repository, branch, trusted, read, write):
    event = payload.get('issue') if isinstance(payload, dict) else None
    if (not isinstance(event, dict) or payload.get('action') != 'closed' or 'pull_request' in event
            or type(event.get('number')) is not int or not recorded(event.get('closed_at'))
            or event.get('state') != 'closed' or identity(event) != f"{repository}#{event['number']}"):
        raise GitHubError('incomplete')
    subject = identity(event)
    endpoint = f"repos/{repository}/issues/{event['number']}"
    issue = live_issue(read, endpoint, subject)
    if issue['state'] == 'open':
        return result('already_open')
    if (issue.get('closed_at') != event['closed_at']
            or issue.get('state_reason') != event.get('state_reason')):
        return result('stale')
    closure = read_closure(read, endpoint, issue['closed_at'])
    items = comments(read, endpoint, issue)
    if issue.get('state_reason') in ('not_planned', 'duplicate'):
        justified = cancellation(items, trusted, issue['closed_at'], closure.reopened)
        return result('cancelled' if justified else 'unexplained', origin=closure.origin)
    if issue.get('state_reason') != 'completed':
        raise GitHubError('incomplete')
    graph = inspect(subject, repository, read=read)
    if any(error['code'] in UNCERTAIN for error in graph.errors):
        return result('blocked', graph.errors, closure.origin)
    if graph.documents.get(subject) != issue:
        return result('stale', origin=closure.origin)
    def policy(owner):
        if owner != repository:
            raise GitHubError('forbidden')
        return branch, trusted

    errors = assess(graph, policy, read, root_context=(closure, items)).errors
    if live_issue(read, endpoint, subject) != issue:
        return result('stale', origin=closure.origin)
    if not errors:
        return result('verified', origin=closure.origin)
    if not write:
        return result('reported', errors, closure.origin)
    return correct(read, write, subject, endpoint, issue, items, closure, errors)


def handle_closure(payload, repository, branch, trusted, *, read=get, write=None):
    """Informational by default. The caller must explicitly supply an authorized writer."""
    try:
        return reconcile(payload, repository.lower(), branch, trusted, read, write)
    except GitHubError as error:
        return blocked(error)
