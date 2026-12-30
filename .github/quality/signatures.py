"""Match a delivery with the report signed by the fixed reviewer workflow."""
from dataclasses import dataclass
from datetime import datetime
from hashlib import sha256
import json
from pathlib import Path
import re
import subprocess
import tempfile

from artifacts import DIGEST, recorded, snapshot
from github_api import REQUEST_TIMEOUT, GitHubError
from issue import finding
from references import valid_commit
from runner import decode_document

CONFIGURATION = Path(__file__).resolve().parent / 'signers.json'
MARKER = '<!-- quality:signed-review:{} -->'
PREFIX, SUFFIX = '\n```json\n', '\n```'
PROVENANCE = 'https://slsa.dev/provenance/v1'
ISSUER = 'https://token.actions.githubusercontent.com'
SCHEMA = 1
OBSERVE, SIGN = 'Ensayar la entrega aislada', 'Firmar el informe comprobado'
FIELDS = {'schema', 'subject', 'version', 'receipt', 'review', 'policy', 'run', 'observed', 'requirements'}
SOURCE = re.compile(r'[a-zA-Z0-9][a-zA-Z0-9-]*/[a-zA-Z0-9._-]+/\.github/workflows/[a-z-]+\.yml')


def canonical(report):
    return json.dumps(report, ensure_ascii=False, separators=(',', ':'), sort_keys=True, allow_nan=False)


def comment(report):
    """The transmitter only copies this text. Its authority comes from the signature."""
    return MARKER.format(report['receipt']['document']) + PREFIX + canonical(report) + SUFFIX


@dataclass(frozen=True)
class Signer:
    """Values from the trusted branch. A report cannot select who may sign it."""
    repository: str
    identifier: int
    caller: str
    workflow: str
    policies: frozenset[str]
    since: datetime
    branch: str


def configured(repository, branch, path=CONFIGURATION):
    """A repository without a published reviewer keeps the previous rule."""
    entries = decode_document(path.read_text(encoding='utf-8')) if path.exists() else {}
    if not isinstance(entries, dict):
        raise GitHubError('configuration')
    if repository.lower() not in entries:
        return None
    entry = entries[repository.lower()]
    if (not isinstance(entry, dict)
            or entry.keys() != {'id', 'caller', 'workflow', 'policies', 'since'}
            or type(entry['id']) is not int or not isinstance(entry['workflow'], str)
            or not SOURCE.fullmatch(entry['workflow']) or not isinstance(entry['caller'], str)
            or not isinstance(entry['policies'], list) or not entry['policies']
            or not all(valid_commit(value) for value in entry['policies']) or not recorded(entry['since'])):
        raise GitHubError('configuration')
    return Signer(repository.lower(), entry['id'], entry['caller'], entry['workflow'],
                  frozenset(entry['policies']), datetime.fromisoformat(entry['since']), branch)


def cli(folder, *arguments):
    """Run GitHub CLI in a private folder. Only a missing or stalled program raises here."""
    try:
        return subprocess.run(['gh', 'attestation', *arguments], cwd=folder, capture_output=True,
                              stdin=subprocess.DEVNULL, timeout=REQUEST_TIMEOUT * 3)
    except subprocess.TimeoutExpired as error:
        raise GitHubError('timeout') from error
    except OSError as error:
        raise GitHubError('client') from error


def published(repository, digest, read):
    """Only a missing record proves that nobody signed. Any other failure is unknown."""
    try:
        page = read(f'repos/{repository}/attestations/sha256:{digest}?per_page=1')
    except GitHubError as error:
        if error.status == 404:
            return False
        raise
    entries = page.get('attestations') if isinstance(page, dict) else None
    if not isinstance(entries, list):
        raise GitHubError('incomplete')
    return bool(entries)


def downloaded_bundle(folder, digest):
    """GitHub CLI separates the algorithm with a dash on Windows and a colon on Unix."""
    names = {f'sha256-{digest}.jsonl', f'sha256:{digest}.jsonl'}
    matches = [entry for entry in folder.iterdir() if entry.name in names]
    if len(matches) != 1 or not matches[0].is_file() or matches[0].is_symlink():
        raise GitHubError('unavailable')
    return matches[0]


def attested(text, signer, report, read):
    """Fetch the signatures and the public keys first, then validate them without the network.

    GitHub CLI exits with 1 for both an outage and an invalid signature. After a complete
    download only the signature itself can make the validation fail.
    """
    digest = sha256(text.encode('utf-8')).hexdigest()
    if not published(signer.repository, digest, read):
        return []
    with tempfile.TemporaryDirectory() as temporary:
        folder = Path(temporary)
        (folder / 'review.json').write_bytes(text.encode('utf-8'))
        roots = cli(folder, 'trusted-root')
        fetched = cli(folder, 'download', 'review.json', '--repo', signer.repository,
                      '--predicate-type', PROVENANCE, '--limit', '100')
        if roots.returncode or not roots.stdout.strip() or fetched.returncode:
            raise GitHubError('unavailable')
        (folder / 'roots.jsonl').write_bytes(roots.stdout)
        downloaded_bundle(folder, digest).rename(folder / 'bundle.jsonl')
        process = cli(folder, 'verify', 'review.json', '--bundle', 'bundle.jsonl',
                      '--custom-trusted-root', 'roots.jsonl', '--repo', signer.repository,
                      '--signer-workflow', signer.workflow, '--signer-digest', report['policy'],
                      '--source-ref', 'refs/heads/' + signer.branch, '--source-digest', report['run']['source'],
                      '--predicate-type', PROVENANCE, '--deny-self-hosted-runners', '--format', 'json')
    if process.returncode:
        return []
    try:
        result = json.loads(process.stdout)
    except ValueError as error:
        raise GitHubError('incomplete') from error
    if not isinstance(result, list):
        raise GitHubError('incomplete')
    return result


def tested_version(current, source):
    """A commit supplies its own controls. A piece of content is reviewed with those of the run."""
    return current['version'].lower() if current['kind'] == 'commit' else source


def location(repository, run):
    return f"https://github.com/{repository}/actions/runs/{run['id']}/attempts/{run['attempt']}"


def moment(text):
    """Certificate times include a local offset. Normalize them only for this comparison."""
    try:
        value = datetime.fromisoformat(text)
    except (TypeError, ValueError):
        return None
    return value if value.tzinfo else None


def signed_at(entries, digest, signer, report):
    """Require one declaration to satisfy every condition. Never combine two of them."""
    expected = {
        'issuer': ISSUER, 'runnerEnvironment': 'github-hosted', 'buildTrigger': 'workflow_dispatch',
        'buildSignerURI': f"https://github.com/{signer.workflow}@{report['policy']}",
        'buildSignerDigest': report['policy'],
        'sourceRepositoryURI': 'https://github.com/' + signer.repository,
        'sourceRepositoryIdentifier': str(signer.identifier),
        'sourceRepositoryRef': 'refs/heads/' + signer.branch, 'sourceRepositoryDigest': report['run']['source'],
        'buildConfigURI': f'https://github.com/{signer.repository}/{signer.caller}@refs/heads/{signer.branch}',
        'runInvocationURI': location(signer.repository, report['run']),
    }
    for entry in entries:
        try:
            result = entry['verificationResult']
            certificate = result['signature']['certificate']
            subjects = result['statement']['subject']
            times = [moment(value['timestamp']) for value in result['verifiedTimestamps']]
            matches = (all(str(certificate[key]).lower() == value.lower() for key, value in expected.items())
                       and result['statement']['predicateType'] == PROVENANCE
                       and [item['digest'] for item in subjects] == [{'sha256': digest}])
        except (KeyError, TypeError):
            continue
        if matches and times and all(times):
            return times
    return None


def well_formed(report):
    """Check the shape before using any value in a GitHub path."""
    if not isinstance(report, dict) or report.keys() != FIELDS or report['schema'] != SCHEMA:
        return False
    receipt, run, observed = report['receipt'], report['run'], report['observed']
    return (isinstance(receipt, dict) and receipt.keys() == {'id', 'date', 'document'}
            and isinstance(run, dict) and run.keys() == {'id', 'attempt', 'source'}
            and all(type(run[key]) is int and run[key] > 0 for key in ('id', 'attempt'))
            and valid_commit(run['source']) and valid_commit(report['policy'])
            and isinstance(observed, dict) and observed.keys() == {'files', 'trials', 'version'}
            and valid_commit(observed['version'])
            and isinstance(observed['files'], str) and bool(DIGEST.fullmatch(observed['files']))
            and isinstance(observed['trials'], dict) and bool(observed['trials'])
            and all(isinstance(trial, dict) and trial.get('passed') is True
                    for trial in observed['trials'].values())
            and isinstance(report['requirements'], dict))


def completed_run(signer, report, read):
    """A signature may exist for an attempt that failed later. Read the attempt and every job."""
    run = report['run']
    endpoint = f"repos/{signer.repository}/actions/runs/{run['id']}"
    attempt = read(f"{endpoint}/attempts/{run['attempt']}")
    if not isinstance(attempt, dict) or not isinstance(attempt.get('repository'), dict):
        raise GitHubError('incomplete')
    current = read(endpoint)
    if not isinstance(current, dict) or type(current.get('run_attempt')) is not int:
        raise GitHubError('incomplete')
    called = [item.get('sha') for item in attempt.get('referenced_workflows') or ()
              if isinstance(item, dict) and str(item.get('path')).split('@')[0].lower() == signer.workflow.lower()]
    if (attempt.get('id') != run['id'] or attempt.get('run_attempt') != run['attempt']
            or current['run_attempt'] != run['attempt'] or attempt['repository'].get('id') != signer.identifier
            or attempt.get('status') != 'completed' or attempt.get('conclusion') != 'success'
            or attempt.get('event') != 'workflow_dispatch' or attempt.get('head_sha') != run['source']
            or attempt.get('head_branch') != signer.branch or called != [report['policy']]
            or str(attempt.get('path')).split('@')[0] != signer.caller):
        return None
    page = read(f"{endpoint}/attempts/{run['attempt']}/jobs?per_page=100")
    jobs = page.get('jobs') if isinstance(page, dict) else None
    if not isinstance(jobs, list) or page.get('total_count') != len(jobs):
        raise GitHubError('incomplete')
    names = sorted(str(job.get('name')).split(' / ')[-1] for job in jobs if isinstance(job, dict))
    if (names != sorted((OBSERVE, SIGN)) or any(
            job.get('conclusion') != 'success' or job.get('run_attempt') != run['attempt'] for job in jobs)):
        return None
    dates = moment(attempt.get('run_started_at')), moment(attempt.get('updated_at'))
    if not all(dates):
        raise GitHubError('incomplete')
    return dates


def rejected(correction):
    return [finding('V04', 'Falta la revisión automática firmada de esta entrega.', correction)]


def verify(signer, receipt, items, trusted, closed_at, requirements, read, attest=attested):
    """Require an exact signed report before accepting a receipt.

    Closures prior to the adoption date admit a later, dated review. All others need it
    before closing, so a signature can never repair a premature closure.
    """
    if signer is None:
        return []
    document = snapshot(receipt.data)
    marker = MARKER.format(document)
    found = [item for item in items if item['body'].startswith(marker) and item['user']['id'] in trusted]
    if not found:
        return rejected('Ejecutá el revisor automático sobre este comprobante y publicá su informe antes de cerrar.')
    item = max(found, key=lambda entry: entry['id'])
    body = item['body'].replace('\r\n', '\n').strip()
    text = body.removeprefix(marker + PREFIX).removesuffix(SUFFIX)
    report = decode_document(text)
    if body != marker + PREFIX + text + SUFFIX or not well_formed(report):
        return rejected('Publicá sin cambios el informe que entregó el revisor automático.')
    current = receipt.data['current']
    if (report['subject'] != current['subject'] or report['version'] != current['version']
            or report['receipt'] != {'id': receipt.identifier, 'date': receipt.date, 'document': document}
            or report['observed']['version'] != tested_version(current, report['run']['source'])
            or report['review'] != {key: receipt.data['audit'][key] for key in ('by', 'link')}
            or report['requirements'].keys() != set(requirements) or report['policy'] not in signer.policies):
        return rejected('Repetí la revisión automática sobre el comprobante y la versión vigentes.')
    times = signed_at(attest(text, signer, report, read), sha256(text.encode()).hexdigest(), signer, report)
    if times is None:
        return rejected('La firma no corresponde al flujo autorizado. Repetí la revisión automática desde main.')
    dates = completed_run(signer, report, read)
    if dates is None:
        return rejected('El intento firmado no terminó bien o fue reemplazado. Repetí la revisión automática completa.')
    issued = datetime.fromisoformat(receipt.date)
    if not (issued <= min(times) and dates[0] <= min(times) and max(times) <= dates[1]):
        return rejected('La firma no corresponde al momento de la revisión. Repetila después de publicar el comprobante.')
    limit = datetime.fromisoformat(closed_at) if closed_at else None
    if limit and limit >= signer.since and max(dates[1], datetime.fromisoformat(item['updated_at'])) > limit:
        return rejected('La revisión firmada llegó después del cierre. Dejá constancia en un comentario de la tarea.')
    return []
