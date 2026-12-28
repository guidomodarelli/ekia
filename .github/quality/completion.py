"""Verify the signed-off delivery and its board history as a single record."""
import re

from artifacts import DIGEST, FLOATING, artifact, complete, same_version
from delivery_fields import DELIVERY_FIELDS, allowed_sections
from issue import finding, parse
from references import VERSION, proof_identity, resolve
from review import verify as verify_review
from transitions import DONE, REVIEW, VERIFY, verify as verify_history


def latest(events, state):
    """Use the last presentation after any corrections, suspensions or replays."""
    return next(event for event in reversed(events) if event['state'] == state)


def destination(current, repository):
    """Code requires a PR and an integrated commit. Content requires the reviewed piece."""
    change = latest(current['events'], REVIEW)['change']
    delivery = current.get('delivery')
    if not isinstance(delivery, str):
        return False
    if current['kind'] == 'content':
        return (artifact(delivery, current) and '#issuecomment-' in delivery
                and proof_identity(change) == proof_identity(delivery))
    base = 'https://github.com/' + repository
    return (re.fullmatch(re.escape(base) + r'/pull/[1-9][0-9]*', change.lower())
            and delivery.lower() == base + '/commit/' + current['version'].lower())


def integration_runs(current):
    """Find the actual checks cited by the final verification step."""
    integration = proof_identity(current['events'][-1]['integration'])
    return [run for run in current['runs'].values()
            if run['case'] == 'integration' and proof_identity(run['link']) == integration
            and any(point.startswith('CA') for point in run['covers'])]


def component_proof(proof):
    """Reject incomplete records locally. Only GitHub can confirm the reported closure and version."""
    return (isinstance(proof, dict) and proof.keys() == {'version', 'event', 'snapshot'}
            and type(proof['event']) is int and proof['event'] > 0
            and isinstance(proof['snapshot'], str) and DIGEST.fullmatch(proof['snapshot'])
            and proof['snapshot'] != '0' * 64 and complete(proof['version'])
            and VERSION.fullmatch(proof['version']) and proof['version'].lower() not in FLOATING)


def joint_checks(current, issue, repository, runs):
    """Check the declared scope before posting the receipt or using it in a graph."""
    children = {f'H{index:02}': resolve(reference, repository)
                for index, (reference, _) in enumerate(issue.children, 1)}
    dependencies = issue.fields['Dependencias']
    required = children.copy()
    if dependencies != 'Ninguna':
        required.update({f'B{index:02}': resolve(reference.strip(), repository)
                         for index, reference in enumerate(dependencies.split(','), 1)})
    inputs = current.get('inputs', {})
    if not isinstance(inputs, dict) or not set(required.values()) <= inputs.keys():
        yield finding('D02', 'Faltan entregas en la integración.',
                      'Registrá la versión, la huella y el cierre de cada hija y dependencia.')
        return
    if not inputs:
        return
    labels = {subject: identifier for identifier, subject in required.items()}
    for subject, proof in inputs.items():
        if resolve(subject, '') != subject or not component_proof(proof):
            label = labels[subject] + '/D02' if subject in labels else 'D02'
            yield finding(label, 'El comprobante de una entrega está incompleto.',
                          'Usá la referencia canónica, la versión, la huella y el ID del cierre comprobado.')
    coverage = [set(run['covers']) for run in runs]
    if any(children.keys() | {'CA03', 'V03'} <= covered for covered in coverage):
        return
    missing = set(children).difference(*coverage)
    for point in sorted(missing):
        yield finding(f'{point}/V03', 'La prueba integral no incluye esta hija.',
                      'Ejecutá el recorrido conjunto y registrá las entregas que comprueba.')
    if not missing:
        yield finding('V03', 'Falta una prueba integral del recorrido completo.',
                      'Acreditá CA03, V03 y las hijas en una misma ejecución de integración.')


def final_checks(request):
    """Only called after verifying the complete assignment, checklist, history and evidence."""
    current = request['current']
    events = current['events']
    repository, number = resolve(current['subject'], '').split('#')
    expected = f'https://github.com/{repository}/issues/{number}'
    if events[0]['scope'].lower() != expected or any(
            not same_version(current, latest(events, state)['version']) for state in (REVIEW, VERIFY, DONE)):
        yield finding('D02', 'El historial pertenece a otra tarea o versión.',
                      'Contrastá el alcance y la última entrega con la revisión y el cierre.')
    if proof_identity(latest(events, VERIFY)['review']) != proof_identity(request['audit']['link']):
        yield finding('V04', 'La revisión del historial no coincide con el dictamen.',
                      'Registrá la revisión independiente de esta entrega.')
    if not destination(current, repository):
        yield finding('D04', 'Falta el destino de la entrega revisada.',
                      'Enlazá el PR y el commit integrado o la pieza de la versión comprobada.')
    if type(current.get('reviewer_id')) is not int or current['reviewer_id'] <= 0:
        yield finding('V04', 'Falta la cuenta de revisión.',
                      'Indicá el ID numérico de la cuenta que acredita la revisión independiente.')
    runs = integration_runs(current)
    yield from joint_checks(current, parse(request['issue']), repository, runs)
    if not runs:
        yield finding('D04', 'Falta la prueba de integración de la entrega.',
                      'Vinculá el recorrido de integración comprobado con la última etapa.')


def verify(request):
    """The local check validates a complete record. The event handler reads GitHub independently."""
    if not isinstance(request, dict) or not all(isinstance(request.get(key), dict) for key in ('current', 'evidence')):
        return [finding('D02', 'Falta el registro de la entrega.',
                        'Adjuntá la evidencia completa de la última versión antes de cerrar.')], []
    if request.keys() - DELIVERY_FIELDS:
        return [finding('D02', 'Hay secciones ajenas al registro de entrega.',
                        'Conservá los datos locales por separado y revisá solo las cuatro secciones de entrega.')], []
    errors, identifiers = verify_review(request)
    if errors:
        return errors, []
    history, errors = verify_history({'issue': request['issue'], 'events': request['current'].get('events')})
    if errors:
        return errors, []
    if history.state != DONE:
        return [finding('D01', 'Falta completar el trabajo y su verificación.',
                        'Completá las etapas, resolvé los bloqueos y verificá todas las casillas.')], []
    if not allowed_sections(request):
        return [finding('D02', 'Hay datos ajenos al registro de entrega.',
                        'Separá los datos locales y volvé a comprobar la entrega y el dictamen.')], []
    errors = list(final_checks(request))
    return errors, [] if errors else identifiers
