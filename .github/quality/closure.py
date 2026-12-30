"""Reconcile a specific close event against GitHub without executing any issue text."""
from artifacts import recorded
from deliveries import assess, closed_event, live_issue, read_closure
from dependencies import inspect
from github_api import GitHubError, get, identity
from policy import Policy, peers, repository_policy
from receipts import cancellation, comments
from workflow_results import CLOSURE, UNCERTAIN, blocked, explain, result


def correct(read, write, subject, endpoint, issue, items, closure, errors):
    """Comment before reopening. Re-read both the close and the document after a partial write."""
    marker = f'<!-- quality:reopen:{closure.identifier} -->'
    existing = any(item['user'].get('login') == 'github-actions[bot]' and item['user'].get('type') == 'Bot'
                   and item['body'].startswith(marker) for item in items)
    if not existing:
        explanation = explain(CLOSURE, errors[0])['message']
        message = (f"{marker}\nSe detectó un cierre incompleto. {explanation} "
                   "Repetí la comprobación de cierre antes de volver a cerrar.")
        response = write('POST', endpoint + '/comments', {'body': message})
        if not isinstance(response, dict) or response.get('body') != message:
            raise GitHubError('incomplete')
    current = live_issue(read, endpoint, subject)
    if (current['state'] != 'closed' or current.get('state_reason') != 'completed'
            or current.get('closed_at') != issue['closed_at'] or current['body'] != issue['body']
            or read_closure(read, endpoint, issue['closed_at']) != closure):
        return result(CLOSURE, 'stale', origin=closure.origin)
    response = write('PATCH', endpoint, {'state': 'open', 'state_reason': 'reopened'})
    if identity(response) != subject or response.get('state') != 'open':
        raise GitHubError('incomplete')
    return result(CLOSURE, 'reopened', errors, closure.origin)


def reconcile(event, repository, branch, trusted, read, write, *, requested=None, signer=None):
    if (not isinstance(event, dict) or 'pull_request' in event
            or type(event.get('number')) is not int or not recorded(event.get('closed_at'))
            or event.get('state') != 'closed' or identity(event) != f"{repository}#{event['number']}"):
        raise GitHubError('incomplete')
    subject = identity(event)
    endpoint = f"repos/{repository}/issues/{event['number']}"
    issue = live_issue(read, endpoint, subject)
    if issue['state'] == 'open':
        return result(CLOSURE, 'already_open')
    if (issue.get('closed_at') != event['closed_at']
            or issue.get('state_reason') != event.get('state_reason')):
        return result(CLOSURE, 'stale')
    closure = read_closure(read, endpoint, issue['closed_at'], requested=requested)
    items = comments(read, endpoint, issue)
    if issue.get('state_reason') in ('not_planned', 'duplicate'):
        justified = cancellation(items, trusted, issue['closed_at'], closure.reopened)
        return result(CLOSURE, 'cancelled' if justified else 'unexplained', origin=closure.origin)
    if issue.get('state_reason') != 'completed':
        raise GitHubError('incomplete')
    graph = inspect(subject, repository, read=read)
    if any(error['code'] in UNCERTAIN for error in graph.errors):
        return result(CLOSURE, 'blocked', graph.errors, closure.origin)
    if graph.documents.get(subject) != issue:
        return result(CLOSURE, 'stale', origin=closure.origin)

    external = repository_policy(read, repository, '')

    def policy(owner):
        if owner == repository:
            return Policy(branch, trusted, signer)
        if owner not in peers(repository):
            raise GitHubError('forbidden')
        return external(owner)

    errors = assess(graph, policy, read, root_context=(closure, items)).errors
    if live_issue(read, endpoint, subject) != issue:
        return result(CLOSURE, 'stale', origin=closure.origin)
    if not errors:
        return result(CLOSURE, 'verified', origin=closure.origin)
    if not write:
        return result(CLOSURE, 'reported', errors, closure.origin)
    return correct(read, write, subject, endpoint, issue, items, closure, errors)


def handle_closure(payload, repository, branch, trusted, *, read=get, write=None, signer=None):
    """Informational by default. The caller must explicitly supply an authorized writer."""
    try:
        if not isinstance(payload, dict) or payload.get('action') != 'closed':
            raise GitHubError('incomplete')
        return reconcile(payload.get('issue'), repository.lower(), branch, trusted, read, write,
                         signer=signer)
    except GitHubError as error:
        return blocked(CLOSURE, error)


def recheck(identifier, repository, branch, trusted, read, *, signer=None):
    """Use the real close event and the full current graph. Never provide a writer."""
    try:
        event = closed_event(read, repository.lower(), identifier)
        outcome = reconcile(event['issue'], repository.lower(), branch, trusted, read, None,
                            requested=event, signer=signer)
        return dict(outcome, closure_event=identifier, issue=event['issue']['number'])
    except GitHubError as error:
        return blocked(CLOSURE, error)
