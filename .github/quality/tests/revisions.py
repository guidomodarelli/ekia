"""Create two synthetic versions. Every link, account and review in these fixtures is fictitious."""
from copy import deepcopy
import json

from test_completion import BASE, attest, content_delivery, delivery
from test_evidence import SOURCE, TEST, digest, prepare
from test_templates import example

TEXT = 'texto/frase.txt'
TIMINGS = 'datos/tiempos.json'
FIRST = 'Leé los dos pasos'
SECOND = 'Leé ambos pasos'
ORIGINAL = {TIMINGS: '[0.1,0.6]', TEXT: FIRST}
PROGRAM = {SOURCE: 'Lectura de tiempos', TEST: 'Pruebas de precisión'}
ROOT_VARIABLE = 'QUALITY_DELIVERY_ROOT'


def store(root, previous, files):
    """Stage authorized, disposable copies outside the repository."""
    (root / 'previous.json').write_text(json.dumps(previous), encoding='utf-8')
    for name, content in files.items():
        path = root / 'files' / name
        path.parent.mkdir(exist_ok=True, parents=True)
        path.write_text(content, encoding='utf-8')


def apply_files(document, files):
    current = document['current']
    hashes = current['files'] = {name: digest(content) for name, content in files.items()}
    audit = document['audit']
    audit['files'] = hashes.copy()
    first, second = files
    for name, run in current['runs'].items():
        if name in ('retry', 'inspection'):
            paths = [first, second]
        else:
            paths = [second if name == 'repeat' else first]
        run['files'] = {path: hashes[path] for path in paths}
        audit['replays'][name]['files'] = run['files'].copy()
    for record in document['evidence']['requirements'].values():
        record['files'] = sorted({path for name in record['runs'] for path in current['runs'][name]['files']})
    return attest(document)


def editorial(files):
    """Describe the timing proofs separately from the revised text and the joint check."""
    document = content_delivery()
    document['issue'] = example('editorial').replace('[ ]', '[x]')
    current, audit = document['current'], document['audit']
    current['contract'] = audit['contract'] = prepare(document['issue']).copy()
    for point, record in document['evidence']['requirements'].items():
        record['implementation'] = ('Control de marcas de tiempo' if point in ('CA01', 'V01', 'CA02', 'V02')
                                     else 'Comparación de la pieza con la frase guardada y sus marcas')
    for name, expected in (('retry', 'La frase conserva las dos marcas'), ('repeat', files[TEXT])):
        for group in (current['runs'], audit['replays'], audit['controls']):
            group[name]['expected'] = expected
            if group is not audit['controls']:
                group[name]['observed'] = expected
            group[name]['command'] = ('Leer la frase de la versión' if name == 'repeat'
                                      else 'Volver a leer la frase y los dos tiempos del paquete')
    control = audit['controls']['repeat']
    control['change'] = 'Sustituir la palabra que identifica la versión.'
    control['observed'] = control['expected_failure'] = 'Frase de otra versión'
    return apply_files(document, files)


def versions(kind='content'):
    if kind == 'content':
        previous = editorial(ORIGINAL)
        version = 'v4'
        files = dict(ORIGINAL, **{TEXT: SECOND})
    else:
        previous = apply_files(delivery(), PROGRAM)
        version = 'd' * 40
        files = dict(PROGRAM, **{TEST: 'Nuevas pruebas de precisión'})
    candidate = editorial(files) if kind == 'content' else apply_files(deepcopy(previous), files)
    current = candidate['current']
    audit = candidate['audit']
    review = candidate['evidence']['review']
    for record in (current, audit, candidate['evidence'], review, *current['events'][-3:]):
        record['version'] = version
    current['delivery'] = (BASE + '/issues/23#issuecomment-206' if kind == 'content'
                           else BASE + '/commit/' + version)
    current['events'][-3]['change'] = current['delivery'] if kind == 'content' else BASE + '/pull/42'
    current['events'][-3]['tests'] = BASE + '/actions/runs/400'
    review['link'] = audit['link'] = current['events'][-2]['review'] = BASE + '/issues/23#issuecomment-198'
    for group, hour in ((current['runs'], 10), (audit['replays'], 11), (audit['controls'], 12)):
        for index, run in enumerate(group.values(), 1):
            run.update(version=version, date=f'2026-01-03T{hour}:00:00Z',
                       link=f'{BASE}/actions/runs/3{hour}{index}')
    current['events'][-1].update(integration=current['runs']['retry']['link'],
                                 acceptance=BASE + '/issues/23#issuecomment-801',
                                 done=BASE + '/issues/23#issuecomment-802')
    current['events'] = deepcopy(previous['current']['events']) + [
        {'state': 'Changes Requested', 'actor': 'Revisa', 'criterion': 'CA03',
         'version': previous['current']['version'], 'finding': BASE + '/issues/23#issuecomment-3010'},
        {'state': 'In Progress', 'actor': 'Implementa', 'plan': BASE + '/issues/23#issuecomment-3011'},
        {'state': 'Blocked', 'actor': 'Implementa', 'cause': 'permission',
         'reason': 'Falta acceso al registro original.', 'block': BASE + '/issues/23#issuecomment-3012'},
        {'state': 'In Progress', 'actor': 'Implementa', 'plan': BASE + '/issues/23#issuecomment-3011',
         'resolution': BASE + '/issues/23#issuecomment-3013'},
        *current['events'][-3:]]
    for name in ('read', 'reject', 'preserve'):
        retain(previous, candidate, name)
    return previous, attest(candidate), files


def retain(previous, candidate, name):
    original = previous['current']['runs'][name]
    candidate['current']['runs'][name]['source'] = {
        'version': original['version'], 'link': original['link'], 'date': original['date'],
        'snapshot': previous['audit']['snapshot']}


def plan(document):
    current = document['current']
    draft = {field: deepcopy(current[field]) for field in ('kind', 'version', 'subject', 'files', 'contract')}
    draft['runs'] = {name: {key: deepcopy(run[key]) for key in ('command', 'case', 'covers', 'files', 'expected')}
                     for name, run in current['runs'].items()}
    for name, run in current['runs'].items():
        if 'uses' in run:
            draft['runs'][name]['uses'] = deepcopy(run['uses'])
    draft['inputs'] = deepcopy(current.get('inputs', {}))
    body = document['issue'].replace('[x]', '[ ]').replace('[ ] **R', '[x] **R')
    return {'issue': body, 'current': draft}


def published(previous, candidate, *later):
    """Add two completed records to the same synthetic issue without changing real repositories."""
    from test_closure import Archive, ATTESTATION, REPOSITORY
    from receipt_files import pack
    archive = Archive()
    archive.item['body'] = candidate['issue']
    day_of_close = 4 + len(later)
    archive.item['closed_at'] = archive.event['issue']['closed_at'] = f'2026-01-{day_of_close:02}T10:00:00Z'
    archive.history[0]['created_at'] = archive.item['closed_at']

    def comment(body, identifier, timestamp):
        entry = archive.comment(body, identifier=identifier)
        entry.update(created_at=timestamp, updated_at=timestamp)

    for index, data in enumerate((previous, candidate, *later), 1):
        request = deepcopy(data)
        current, audit = request['current'], request['audit']
        day = index + 1
        if current['kind'] == 'content':
            comment(f"<!-- quality:content:{current['version']} -->\nVersión de muestra {index}.",
                    204 + index, f'2026-01-0{index}T09:00:00Z')
        else:
            archive.links[f'repos/{REPOSITORY}/pulls/{40 + index}'] = dict(
                archive.pull, number=40 + index, merge_commit_sha=current['version'],
                merged_at=f'2026-01-0{index}T09:00:00Z')
        comment(f"<!-- quality:review:approved:{audit['snapshot']} -->\nSe verificó cada punto.",
                99 * index, f'2026-01-0{day}T13:00:00Z')
        comment(ATTESTATION + '\n```json\n' + json.dumps(pack(request)) + '\n```',
                300 + index, f'2026-01-0{day}T14:00:00Z')
    return archive


def third_version(second):
    """Keep the reviewed second version as the sole immediate source of the third."""
    request = deepcopy(second)
    current, audit = request['current'], request['audit']
    version = 'v5'
    prior = second['current']
    for record in (current, audit, request['evidence'], request['evidence']['review']):
        record['version'] = version
    current['delivery'] = BASE + '/issues/23#issuecomment-207'
    review = audit['link'] = request['evidence']['review']['link'] = BASE + '/issues/23#issuecomment-297'
    for group, hour in ((current['runs'], 10), (audit['replays'], 11), (audit['controls'], 12)):
        for index, run in enumerate(group.values(), 1):
            run.update(version=version, date=f'2026-01-04T{hour}:00:00Z',
                       link=f'{BASE}/actions/runs/4{hour}{index}')
    current['events'].extend([
        {'state': 'Changes Requested', 'actor': 'Revisa', 'criterion': 'CA03',
         'version': prior['version'], 'finding': BASE + '/issues/23#issuecomment-4010'},
        {'state': 'In Progress', 'actor': 'Implementa', 'plan': BASE + '/issues/23#issuecomment-4011'},
        {'state': 'In Review', 'actor': 'Implementa', 'tests': BASE + '/actions/runs/500',
         'version': version, 'change': current['delivery']},
        {'state': 'In Verification', 'actor': 'Revisa', 'version': version, 'review': review},
        {'state': 'Done', 'actor': 'Revisa', 'version': version, 'integration': current['runs']['retry']['link'],
         'acceptance': BASE + '/issues/23#issuecomment-901', 'done': BASE + '/issues/23#issuecomment-902'}])
    for name in ('read', 'reject', 'preserve', 'repeat'):
        retain(second, request, name)
    return attest(request)


def replacement(previous, updated):
    """A fresh preparation binds the earlier approval to the revised contract."""
    updated['issue'] = updated['issue'].replace('**CA02 · ', '**CA02 · Tiempos con signo. ')
    current = updated['current']
    current['contract'] = updated['audit']['contract'] = prepare(updated['issue']).copy()
    current['preparation'] = {'snapshot': previous['audit']['snapshot'],
                              'authorization': BASE + '/issues/23#issuecomment-250'}
    for row in current['runs'].values():
        row.pop('source', None)
    return attest(updated)


def repeated(previous):
    """A second independently reviewed record of the same delivered files."""
    updated = deepcopy(previous)
    current, audit = updated['current'], updated['audit']
    link = BASE + '/issues/23#issuecomment-246'
    updated['evidence']['review']['link'] = audit['link'] = current['events'][-2]['review'] = link
    for group, hour in ((current['runs'], 15), (audit['replays'], 16), (audit['controls'], 17)):
        for index, row in enumerate(group.values(), 1):
            row.update(date=f'2026-01-02T{hour}:00:00Z', link=f'{BASE}/actions/runs/5{hour}{index}')
    current['events'][-1]['integration'] = current['runs']['retry']['link']
    return attest(updated)


def insert_attempt(archive, document, *, approved=False):
    """Insert a prior receipt between the originals without changing the final record."""
    from test_closure import ATTESTATION
    from receipt_files import pack
    for row in archive.comments:
        if row['id'] >= 302:
            row['id'] += 1
    if approved:
        marker = f"<!-- quality:review:approved:{document['audit']['snapshot']} -->"
        review = archive.comment(marker + '\nSe comprobó el nuevo registro.', identifier=246)
        review.update(created_at='2026-01-02T18:00:00Z', updated_at='2026-01-02T18:00:00Z')
    attempt = archive.comment(ATTESTATION + '\n```json\n' + json.dumps(pack(document)) + '\n```', identifier=302)
    attempt.update(created_at='2026-01-02T19:00:00Z', updated_at='2026-01-02T19:00:00Z')
