"""Classify the checks and proofs of two versions without consulting any external service."""
from datetime import datetime

from artifacts import artifact, complete, files_match, literal, same_version, steps, valid_delivery
from checks import readiness
from completion import component_proof
from evidence import FAMILIES, changed_requirements, component_scope, unique_list, valid_scope
from issue import finding, parse
from references import proof_identity
from transitions import DONE, distinct_events

SPECIFICATION = {'command', 'expected', 'case', 'covers', 'files'}
FRESH = {'inspection', 'integration'}


def needs_history(request):
    """A new version after Done must keep the previous evidence even if every check was rerun."""
    current = request.get('current') if isinstance(request, dict) else None
    if isinstance(current, dict) and 'preparation' in current:
        return True
    runs = current.get('runs') if isinstance(current, dict) else None
    if isinstance(runs, dict) and any(isinstance(run, dict) and 'source' in run for run in runs.values()):
        return True
    events = current.get('events') if isinstance(current, dict) else None
    return isinstance(events, list) and any(isinstance(event, dict) and event.get('state') == DONE
                                            and not same_version(current, event.get('version'))
                                            for event in events)


def amended(previous, current):
    """A new preparation may add obligations, never remove them."""
    preparation = current.get('preparation')
    contract = current.get('contract')
    original = previous['current']['contract']
    return (isinstance(contract, dict) and contract != original and original.keys() <= contract.keys()
            and isinstance(preparation, dict) and preparation.keys() == {'snapshot', 'authorization'}
            and preparation['snapshot'] == previous['audit']['snapshot']
            and artifact(preparation['authorization'], previous['current'])
            and '#issuecomment-' in preparation['authorization'])


def compare_inventory(previous, request, *, planning):
    """Check the new contract and every declared dependency before deciding what can be kept."""
    if (not isinstance(request, dict) or not isinstance(request.get('issue'), str)
            or not isinstance(request.get('current'), dict)):
        yield finding('Entrega', 'Faltan los datos de la entrega.', 'Indicá la tarea y el inventario autorizado.')
        return
    old, current = previous['current'], request['current']
    issue = parse(request['issue'])
    yield from readiness(issue)
    change = amended(previous, current)
    if not change:
        yield from changed_requirements(issue, old['contract'])
        if 'preparation' in current:
            yield finding('Contrato', 'La nueva preparación no corresponde a la entrega anterior.',
                          'Vinculá la autorización al contrato revisado y conservá todos los requisitos.')
    yield from changed_requirements(issue, current.get('contract'))
    if (not valid_delivery(current, current) or current['subject'] != old['subject']
            or current['kind'] != old['kind'] or same_version(old, current['version'])):
        yield finding('Entrega', 'No se pudo confirmar el cambio de versión.',
                      'Usá una versión nueva de la misma tarea y el mismo tipo de entrega.')
    inputs = current.get('inputs', {})
    required = old.get('inputs', {}).keys()
    if (not isinstance(inputs, dict) or not required <= inputs.keys() or (not change and inputs.keys() != required)
            or not all(component_proof(proof) for proof in inputs.values())):
        yield finding('D02', 'Las relaciones no corresponden a la tarea preparada.',
                      'Contrastá cada dependencia y su versión con la aprobación original.')
    files = current.get('files')
    if not files_match(files, files):
        yield finding('Archivos', 'Faltan las huellas de la entrega.', 'Comprobá cada archivo y sus dependencias.')
        return
    runs = current.get('runs')
    if not isinstance(runs, dict) or not old['runs'].keys() <= runs.keys():
        yield finding('Pruebas', 'Faltan controles de la versión anterior.',
                      'Recuperá el inventario completo antes de comparar.')
        return
    assigned = set()
    families = set()
    covered = set()
    for name, run in runs.items():
        if (not complete(name) or not isinstance(run, dict) or (planning and run.keys() - {'uses'} != SPECIFICATION)
                or not valid_scope(run, current)
                or not steps(run.get('command')) or not literal(run.get('expected'))
                or run.get('case') not in (*FAMILIES, 'inspection')
                or not unique_list(run.get('covers')) or not set(run['covers']) <= issue.requirements.keys()
                or not set(old['runs'].get(name, {}).get('covers', ())) <= set(run['covers'])):
            yield finding('Pruebas', 'El inventario de pruebas está incompleto.',
                          'Confirmá caso, pasos, resultado previsto, archivos y cobertura de cada prueba.')
            return
        if not files_match(run.get('files'), files):
            yield finding('Archivos', 'Hay entradas sin comprobar.',
                          'Vinculá cada control con sus dependencias vigentes.')
            return
        assigned.update(run['files'])
        if run['case'] in FAMILIES:
            covered.update(run['covers'])
            if any(point.startswith('CA') for point in run['covers']):
                families.add(run['case'])
    criteria = {point for point in issue.requirements if point.startswith('CA')}
    if not FAMILIES <= families or not criteria <= covered or any(
            not any(run['case'] in FAMILIES and {point, criterion} <= set(run['covers']) for run in runs.values())
            for point, criterion in issue.targets.items()):
        yield finding('Pruebas', 'Se perdió una comprobación obligatoria.',
                      'Conservá las familias de pruebas y ejercitá cada criterio junto con su verificador.')
    if assigned != files.keys():
        yield finding('Archivos', 'Hay archivos sin controles.', 'Asigná la prueba que comprueba cada archivo.')


def unchanged(old, current, name, run):
    """The version itself affects integration and inspection, even with identical files."""
    original = old['runs'].get(name)
    return (original is not None and run['case'] not in FRESH
            and component_scope(original, old) == component_scope(run, current)
            and all(run[key] == original[key] for key in SPECIFICATION - {'covers'})
            and set(run['covers']) == set(original['covers']))


def source_matches(source, previous, name):
    run = previous['current']['runs'][name]
    return source == {'version': run['version'], 'date': run['date'], 'link': run['link'],
                      'snapshot': previous['audit']['snapshot']}


def observations(document):
    """Include independent repetitions and negative controls when reserving earlier links."""
    audit = document['audit']
    for group in (document['current']['runs'], audit['replays'], audit['controls']):
        yield from group.values()


def used_proofs(document):
    """Even a rejected attempt can contain recognizable links to previous checks."""
    links = set()
    for section, keys in (('current', ('runs',)), ('audit', ('replays', 'controls')), ('evidence', ())):
        data = document.get(section)
        if not isinstance(data, dict):
            continue
        rows = [data, data.get('review'), data.get('preparation')]
        for key in keys:
            if isinstance(data.get(key), dict):
                rows.extend(data[key].values())
        for row in rows:
            if isinstance(row, dict):
                for key in ('link', 'authorization'):
                    if isinstance(row.get(key), str):
                        links.add(proof_identity(row[key]))
    return links


def consistent_history(previous, current, finished):
    """A prefix alone would let the next record silently skip an intervening Done."""
    if not finished and 'events' not in current:
        return True
    events = current.get('events')
    if not isinstance(events, list):
        return False
    events = distinct_events(events)
    prefix = distinct_events(previous['events'])
    if events[:len(prefix)] != prefix:
        return False
    for event in events[len(prefix):]:
        if not isinstance(event, dict):
            return False
        version = event.get('version')
        if event.get('state') == DONE and not (same_version(current, version) or same_version(previous, version)):
            return False
    return True


def stale_review():
    return finding('V04', 'Se repitió un dictamen anterior.', 'Solicitá una revisión de la versión actual.')


def new_observations(previous, candidate, preserved, reserved, *, reviewed=True, finished=True):
    """Require new links, independent replay and controls, including a new check of retained bytes."""
    current = candidate['current']
    if not consistent_history(previous['current'], current, finished):
        yield finding('Eventos', 'El historial omite o altera una entrega terminada.',
                      'Recuperá cada comprobante y conservá todas las etapas verificadas.')
    last = max(datetime.fromisoformat(row['date']) for row in observations(previous))
    if 'preparation' in current:
        link = proof_identity(current['preparation']['authorization'])
        if link in reserved:
            yield finding('Contrato', 'Se repitió una autorización anterior.',
                          'Vinculá una aprobación nueva de la preparación actual.')
        reserved = reserved | {link}
    if proof_identity(candidate['evidence']['review']['link']) in reserved:
        yield stale_review()
    for position, (name, run) in enumerate(current['runs'].items(), 1):
        copies = []
        if reviewed:
            audit = candidate['audit']
            copies.append(audit['replays'][name])
            if name in audit['controls']:
                copies.append(audit['controls'][name])
        if (('source' in run and (position not in preserved or not source_matches(run['source'], previous, name)))
                or any(proof_identity(row['link']) in reserved or datetime.fromisoformat(row['date']) <= last
                       for row in (run, *copies))):
            for point in run['covers']:
                yield finding(point, 'La prueba o su revisión no corresponden al cambio.',
                              'Comprobá el origen y los archivos. Repetí lo afectado y obtené una revisión nueva.')


def retained_rows(previous, current):
    if current['contract'] != previous['current']['contract']:
        return []
    return [position for position, (name, run) in enumerate(current['runs'].items(), 1)
            if unchanged(previous['current'], current, name, run)]
