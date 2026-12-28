"""Read a maintainer's delivery record as data, with the issue body supplied by GitHub."""
from dataclasses import dataclass
from datetime import datetime
from urllib.parse import unquote

from artifacts import complete, recorded
from completion import integration_runs, latest, verify
from github_api import GitHubError, listing
from issue import finding
from markdown_rows import MARKDOWN
from prompts import is_placeholder
from references import COMMIT, resolve
from runner import decode_document
from transitions import REVIEW

DELIVERY = '<!-- quality:delivery -->'
CANCELLATION = '<!-- quality:cancellation -->'


@dataclass(frozen=True)
class Receipt:
    data: dict
    date: str


def account_known(item):
    user = item.get('user')
    return isinstance(user, dict) and type(user.get('id')) is int and user['id'] > 0


def comments(read, endpoint, issue):
    """Never attribute a redirected or incomplete conversation to this issue."""
    if type(issue.get('comments')) is not int:
        raise GitHubError('incomplete')
    items = listing(read, endpoint + '/comments', issue['comments'])
    for item in items:
        if (not isinstance(item.get('body'), str) or not account_known(item)
                or not recorded(item.get('created_at')) or not recorded(item.get('updated_at'))
                or not isinstance(item.get('issue_url'), str)
                or item['issue_url'].lower() != 'https://api.github.com/' + endpoint):
            raise GitHubError('incomplete')
    return items


def record(items, marker, trusted, cutoff, reopened):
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
    return Receipt(value, date) if isinstance(value, dict) else None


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
            or not isinstance(head, dict) or not isinstance(head.get('sha'), str) or not COMMIT.fullmatch(head['sha'])):
        raise GitHubError('incomplete')
    if not pull['merged']:
        return None
    if (not recorded(pull.get('merged_at')) or not isinstance(pull.get('merge_commit_sha'), str)
            or not COMMIT.fullmatch(pull['merge_commit_sha'])):
        raise GitHubError('incomplete')
    if (str(pull['number']) == number and datetime.fromisoformat(pull['merged_at']) <= integration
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
                target = part.attrGet('href' if part.type == 'link_open' else 'src')
                if not target or is_placeholder(unquote(target)):
                    return False
            elif not removed and part.type in ('text', 'code_inline'):
                visible.append(part.content)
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


def review_exists(request, items, cutoff, repository, head, trusted, reopened, read):
    """Resolve validated GitHub anchors against the API, never as caller-supplied URLs."""
    audit, current = request['audit'], request['current']
    link = audit['link']
    marker = f"<!-- quality:review:approved:{audit['snapshot']} -->"
    if link.lower().startswith(f'https://github.com/{repository}/issues/'):
        item = linked_comment(link, items, cutoff)
        return (assigned(item, current, trusted) and marked_text(item, marker)
                and (not reopened or datetime.fromisoformat(item['updated_at']) > reopened))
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
        if (not isinstance(item.get('commit_id'), str) or not COMMIT.fullmatch(item['commit_id'])
                or item.get('state') not in ('APPROVED', 'CHANGES_REQUESTED', 'COMMENTED', 'DISMISSED', 'PENDING')):
            raise GitHubError('incomplete')
    elif not isinstance(item.get('body'), str):
        raise GitHubError('incomplete')
    if (not assigned(item, current, trusted) or datetime.fromisoformat(date) > cutoff
            or (reopened and datetime.fromisoformat(date) <= reopened)):
        return False
    if review:
        return item['state'] == 'APPROVED' and item['commit_id'] == head
    return marked_text(item, marker)


def integrated_at(current):
    return min(datetime.fromisoformat(run['date']) for run in integration_runs(current))


def verify_record(subject, issue, items, receipt, trusted, reopened, branch, read):
    """Combine the latest immutable report with the current checklist and destination."""
    if not receipt:
        return [finding('D02', 'Falta evidencia vigente del cierre.',
                        'Registrá la entrega revisada completa antes de cerrar.')]
    request = {**receipt.data, 'issue': issue['body'] or ''}
    errors, _ = verify(request)
    if errors:
        return errors
    current = request['current']
    if resolve(current['subject'], '') != subject:
        return [finding('D02', 'El registro pertenece a otra tarea.',
                        'Presentá la versión revisada de esta tarea.')]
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
        integrated = marked_text(piece, f"<!-- quality:content:{current['version']} -->")
    if not integrated:
        return [finding('D04', 'La entrega no coincide con el destino real.',
                        'Contrastá la versión con el commit integrado o con la pieza publicada.')]
    if not review_exists(request, items, datetime.fromisoformat(receipt.date), repository, head, trusted, reopened, read):
        return [finding('V04', 'No se encontró el dictamen independiente vigente.',
                        'Verificá la huella del comentario o la aprobación del último cambio antes del cierre.')]
    return []
