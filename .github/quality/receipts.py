"""Read a maintainer's delivery record as data, with the issue body supplied by GitHub."""
from dataclasses import dataclass
from datetime import datetime

from artifacts import DIGEST, artifact, complete, recorded, same_version, snapshot
from delivery_history import DeliveryHistory
from completion import integration_runs, latest, verify
from github_api import GitHubError, listing
from issue import finding
from markdown_rows import MARKDOWN
from prompts import template_destination
from receipt_files import unpack
from references import resolve, valid_commit
from runner import decode_document
from transitions import REVIEW

DELIVERY = '<!-- quality:delivery -->'
CANCELLATION = '<!-- quality:cancellation -->'


@dataclass(frozen=True)
class Receipt:
    identifier: int
    data: dict
    date: str
    invalid_files: bool = False


def account_known(item):
    user = item.get('user')
    return isinstance(user, dict) and type(user.get('id')) is int and user['id'] > 0


def dated_comment(item):
    """GitHub cannot edit a comment before its creation, even if the edit predates the cutoff."""
    return (recorded(item.get('created_at')) and recorded(item.get('updated_at'))
            and datetime.fromisoformat(item['created_at']) <= datetime.fromisoformat(item['updated_at']))


def comments(read, endpoint, issue):
    """Never attribute a redirected or incomplete conversation to this issue."""
    if type(issue.get('comments')) is not int:
        raise GitHubError('incomplete')
    items = listing(read, endpoint + '/comments', issue['comments'])
    for item in items:
        if (not isinstance(item.get('body'), str) or not account_known(item)
                or not dated_comment(item)
                or not isinstance(item.get('issue_url'), str)
                or item['issue_url'].lower() != 'https://api.github.com/' + endpoint):
            raise GitHubError('incomplete')
    return items


def record(items, marker, trusted, cutoff, reopened, *, delivery=False):
    """A newer broken attestation supersedes an older positive one. Never use an edited approval."""
    candidates = [item for item in items if item['body'].startswith(marker) and item['user']['id'] in trusted]
    if not candidates:
        return None
    latest_item = max(candidates, key=lambda item: item['id'])
    body = latest_item['body'].replace('\r\n', '\n').strip()
    date = latest_item.get('created_at')
    if (not recorded(date) or date != latest_item.get('updated_at')
            or datetime.fromisoformat(date) > datetime.fromisoformat(cutoff)
            or (reopened and datetime.fromisoformat(date) <= datetime.fromisoformat(reopened))):
        return None
    prefix = marker + '\n```json\n'
    if not body.startswith(prefix) or not body.endswith('\n```'):
        return None
    value = decode_document(body[len(prefix):-4])
    if not isinstance(value, dict):
        return None
    if marker == DELIVERY or delivery:
        document = unpack(value)
        # A damaged inventory cannot authorize closure, but its links still belong to this attempt.
        return Receipt(latest_item['id'], document if document is not None else value, date, document is None)
    return Receipt(latest_item['id'], value, date)


ACCEPTED = '<!-- quality:accepted -->'


def reassessment(items, trusted, event, closed, cutoff):
    """The new evidence is distinct from the historical receipt, even for the same commit."""
    marker = f'<!-- quality:reassessment:{event} -->'
    return record(items, marker, trusted, cutoff, closed, delivery=True)


def acceptance(items, trusted, event, closed, cutoff):
    """Only the latest unchanged pair can attest a new review of this exact close."""
    receipt = reassessment(items, trusted, event, closed, cutoff)
    decision = record(items, ACCEPTED, trusted, cutoff, closed)
    if not receipt or receipt.invalid_files or not decision:
        return None
    data = decision.data
    if (type(data.get('event')) is not int or type(data.get('receipt')) is not int
            or data != {'event': event, 'receipt': receipt.identifier, 'document': snapshot(receipt.data)}
            or receipt.identifier >= decision.identifier
            or datetime.fromisoformat(receipt.date) >= datetime.fromisoformat(decision.date)):
        return None
    return receipt, decision.date


def cancellation(items, trusted, cutoff, reopened):
    statement = record(items, CANCELLATION, trusted, cutoff, reopened)
    return bool(statement and complete(statement.data.get('reason')))


def merged_head(current, repository, branch, integration, read):
    """The recorded commit must be the actual merge into the repository's default branch."""
    number = latest(current['events'], REVIEW)['change'].rsplit('/', 1)[1]
    pull = read(f'repos/{repository}/pulls/{number}')
    if not isinstance(pull, dict):
        raise GitHubError('incomplete')
    base, head = pull.get('base'), pull.get('head')
    if (type(pull.get('number')) is not int or type(pull.get('merged')) is not bool
            or not isinstance(base, dict) or not isinstance(base.get('ref'), str) or not base['ref']
            or not isinstance(base.get('repo'), dict) or not isinstance(base['repo'].get('full_name'), str)
            or not isinstance(head, dict) or not valid_commit(head.get('sha'))):
        raise GitHubError('incomplete')
    if not pull['merged']:
        return None
    if (not recorded(pull.get('merged_at')) or not valid_commit(pull.get('merge_commit_sha'))):
        raise GitHubError('incomplete')
    if (str(pull['number']) == number and datetime.fromisoformat(pull['merged_at']) < integration
            and pull['merge_commit_sha'] == current['version'].lower() and base['ref'] == branch
            and base['repo']['full_name'].lower() == repository):
        return head['sha']
    return None


def linked_comment(link, items, cutoff):
    """Use a specific issue comment as it existed at the relevant milestone."""
    identifier = link.rsplit('#issuecomment-', 1)[-1]
    for item in items:
        if (str(item['id']) == identifier and recorded(item.get('updated_at'))
                and datetime.fromisoformat(item['updated_at']) <= cutoff):
            return item
    return {}


def marked_text(item, marker):
    """Reject empty comments, template prompts and unrelated or superseded versions."""
    body = item.get('body')
    if not isinstance(body, str):
        return False
    first, _, rest = body.replace('\r\n', '\n').partition('\n')
    if first != marker:
        return False
    statements = []
    for block in MARKDOWN.parse(rest):
        if block.type != 'inline':
            continue
        visible = []
        removed = False
        for part in block.children or ():
            if part.type in ('s_open', 's_close'):
                removed = part.type == 's_open'
            elif not removed and part.type in ('link_open', 'image'):
                if template_destination(part):
                    return False
            elif not removed and part.type == 'text':
                visible.append(part.content)
            elif not removed and part.type == 'code_inline':
                # Preserve quoting so an example link in a code span never becomes a real destination.
                visible.extend((part.markup, part.content, part.markup))
            elif part.type in ('softbreak', 'hardbreak'):
                visible.append('\n')
        for line in ''.join(visible).splitlines():
            value = line.strip()
            if value.startswith('[ ]'):
                return False
            if value:
                statements.append(value.removeprefix('[x]').removeprefix('[X]').strip())
    return bool(statements) and all(complete(text) for text in statements)


def assigned(item, current, trusted):
    """The reviewed snapshot names the account transmitting the independent verdict."""
    return (account_known(item) and item['user']['id'] == current['reviewer_id']
            and item['user']['id'] in trusted)


def review_exists(request, items, cutoff, repository, head, trusted, reopened, read, *, renewed=False):
    """Resolve validated GitHub anchors against the API, never as caller-supplied URLs."""
    audit, current = request['audit'], request['current']
    def fresh(item, date):
        if not renewed:
            return True
        # A new reservation is allowed, but its final text must follow all observations.
        return (datetime.fromisoformat(item.get('created_at', date)) > reopened
                and all(datetime.fromisoformat(run['date']) <= datetime.fromisoformat(date)
                        for group in (current['runs'], audit['replays'], audit['controls'])
                        for run in group.values()))

    link = audit['link']
    marker = f"<!-- quality:review:approved:{audit['snapshot']} -->"
    if link.lower().startswith(f'https://github.com/{repository}/issues/'):
        item = linked_comment(link, items, cutoff)
        return (assigned(item, current, trusted) and marked_text(item, marker)
                and (not reopened or datetime.fromisoformat(item['updated_at']) > reopened)
                and fresh(item, item['updated_at']))
    base, fragment = link.split('#')
    if current['kind'] != 'commit' or base.lower() != latest(current['events'], REVIEW)['change'].lower():
        return False
    number = base.rsplit('/', 1)[-1]
    review = fragment.startswith('pullrequestreview-')
    if review:
        identifier = fragment.removeprefix('pullrequestreview-')
        path = f'pulls/{number}/reviews/{identifier}'
    elif fragment.startswith('discussion_r'):
        identifier = fragment.removeprefix('discussion_r')
        path = 'pulls/comments/' + identifier
    else:
        identifier = fragment.removeprefix('issuecomment-')
        path = 'issues/comments/' + identifier
    item = read(f'repos/{repository}/{path}')
    if (not isinstance(item, dict) or type(item.get('id')) is not int or str(item['id']) != identifier
            or not account_known(item) or str(item.get('html_url')).lower() != link.lower()):
        raise GitHubError('incomplete')
    date = item.get('submitted_at' if review else 'updated_at')
    if not recorded(date):
        raise GitHubError('incomplete')
    if review:
        if (not valid_commit(item.get('commit_id'))
                or item.get('state') not in ('APPROVED', 'CHANGES_REQUESTED', 'COMMENTED', 'DISMISSED', 'PENDING')):
            raise GitHubError('incomplete')
    elif not isinstance(item.get('body'), str) or not dated_comment(item):
        raise GitHubError('incomplete')
    if (not assigned(item, current, trusted) or datetime.fromisoformat(date) > cutoff
            or (reopened and datetime.fromisoformat(date) <= reopened)):
        return False
    if not fresh(item, date):
        return False
    if review:
        return item['state'] == 'APPROVED' and item['commit_id'] == head
    return marked_text(item, marker)


def integrated_at(current):
    return min(datetime.fromisoformat(run['date']) for run in integration_runs(current))


def preparation_exists(current, items, trusted):
    """Require an unedited authorization covering the original snapshot and the new contract."""
    approval = current.get('preparation')
    if not isinstance(approval, dict):
        return False
    link = approval.get('authorization')
    origin = approval.get('snapshot')
    if (not isinstance(origin, str) or not DIGEST.fullmatch(origin)
            or not artifact(link, current) or '#issuecomment-' not in link):
        return False
    first_run = min(datetime.fromisoformat(row['date']) for row in current['runs'].values())
    item = linked_comment(link, items, first_run)
    marker = f"<!-- quality:preparation:{origin}:{snapshot(current['contract'])} -->"
    return (account_known(item) and item['user']['id'] in trusted
            and item['created_at'] == item['updated_at'] and datetime.fromisoformat(item['created_at']) < first_run
            and marked_text(item, marker))


def verify_single(subject, issue, items, receipt, trusted, reopened, branch, read, *, renewed=False):
    """Combine the latest immutable report with the current checklist and destination."""
    if not receipt or receipt.invalid_files:
        return [finding('D02', 'Falta evidencia vigente del cierre.',
                        'Registrá la entrega revisada completa antes de cerrar.')]
    request = receipt.data
    errors, _ = verify(request)
    if errors:
        return errors
    if issue is not None and issue['body'] != request['issue']:
        errors, _ = verify({**request, 'issue': issue['body'] or ''})
        if errors:
            return errors
    current = request['current']
    if resolve(current['subject'], '') != subject:
        return [finding('D02', 'El registro pertenece a otra tarea.',
                        'Presentá la versión revisada de esta tarea.')]
    if 'preparation' in current and not preparation_exists(current, items, trusted):
        return [finding('Contrato', 'Falta autorización para el contrato revisado.',
                        'Vinculá la aprobación original y repetí todas las pruebas después del acuerdo.')]
    repository = subject.split('#')[0]
    audit = request['audit']
    if any(datetime.fromisoformat(check['date']) > datetime.fromisoformat(receipt.date)
           for checks in (audit['replays'], audit['controls']) for check in checks.values()):
        return [finding('V04', 'Hay comprobaciones posteriores al registro de la entrega.',
                        'Registrá el dictamen una vez terminadas las pruebas y la revisión.')]
    integration = integrated_at(current)
    reopened = datetime.fromisoformat(reopened) if reopened else None
    if reopened and (integration <= reopened or any(
            datetime.fromisoformat(check['date']) <= reopened
            for checks in (audit['replays'], audit['controls']) for check in checks.values())):
        return [finding('V04', 'Se reutilizó una comprobación previa a la reapertura.',
                        'Repetí la integración y la revisión independiente de la presentación actual.')]
    head = None
    if current['kind'] == 'commit':
        head = merged_head(current, repository, branch, integration, read)
        integrated = head is not None
    else:
        piece = linked_comment(current['delivery'], items, integration)
        integrated = (marked_text(piece, f"<!-- quality:content:{current['version']} -->")
                      and datetime.fromisoformat(piece['updated_at']) < integration)
    if not integrated:
        return [finding('D04', 'La entrega no coincide con el destino real.',
                        'Comprobá la versión y repetí la prueba después de integrar el commit o publicar la pieza.')]
    if not review_exists(request, items, datetime.fromisoformat(receipt.date), repository, head, trusted, reopened, read, renewed=renewed):
        return [finding('V04', 'No se encontró el dictamen independiente vigente.',
                        'Verificá la huella del comentario o la aprobación del último cambio antes del cierre.')]
    return []


def approval_date(receipt, items):
    current = receipt.data['current']
    if 'preparation' not in current:
        return None
    item = linked_comment(current['preparation']['authorization'], items, datetime.fromisoformat(receipt.date))
    return datetime.fromisoformat(item['created_at']) if item else None


def prior_deliveries(items, subject, receipt, trusted, branch, read):
    """Replay authorized records in order. A failed attempt never becomes an approved origin."""
    history = DeliveryHistory()
    missing = []
    earlier = []
    for item in sorted(items, key=lambda entry: entry['id']):
        if item['id'] >= receipt.identifier:
            break
        previous = record([item], DELIVERY, trusted, receipt.date, None)
        if previous and snapshot(previous.data) not in history.approvals:
            try:
                errors = verify_single(subject, None, earlier, previous, trusted, None, branch, read)
            except GitHubError as error:
                # A missing reference can only be superseded by an independently verified correction.
                if error.code != 'access' or error.status != 404:
                    raise
                missing.append(previous.data['current'])
                history.reject(previous.data)
            else:
                if errors or history.check(previous.data, authorization=approval_date(previous, earlier)):
                    history.reject(previous.data)
                else:
                    history.accept(previous.data, datetime.fromisoformat(previous.date))
                    missing = [entry for entry in missing
                               if not same_version(entry, previous.data['current']['version'])]
        earlier.append(item)
    if any(not same_version(entry, receipt.data['current']['version']) for entry in missing):
        raise GitHubError('access', 404)
    return history


def verify_record(subject, issue, items, receipt, trusted, reopened, branch, read, *, renewed=False):
    """Use the live task for the current submission and authenticated comments for prior approvals."""
    errors = verify_single(subject, issue, items, receipt, trusted, reopened, branch, read, renewed=renewed)
    if errors:
        return errors
    history = prior_deliveries(items, subject, receipt, trusted, branch, read)
    return history.check(receipt.data, authorization=approval_date(receipt, items))
