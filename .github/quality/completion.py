"""Verify the signed-off delivery and its board history as a single record."""
import re

from artifacts import artifact, same_version
from issue import finding
from references import proof_identity, resolve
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
    if not integration_runs(current):
        yield finding('D04', 'Falta la prueba de integración de la entrega.',
                      'Vinculá el recorrido de integración comprobado con la última etapa.')


def verify(request):
    """The local check validates a complete record. The event handler reads GitHub independently."""
    if not isinstance(request, dict) or not all(isinstance(request.get(key), dict) for key in ('current', 'evidence')):
        return [finding('D02', 'Falta el registro de la entrega.',
                        'Adjuntá la evidencia completa de la última versión antes de cerrar.')], []
    errors, identifiers = verify_review(request)
    if errors:
        return errors, []
    history, errors = verify_history({'issue': request['issue'], 'events': request['current'].get('events')})
    if errors:
        return errors, []
    if history.state != DONE:
        return [finding('D01', 'Falta completar el trabajo y su verificación.',
                        'Completá las etapas, resolvé los bloqueos y verificá todas las casillas.')], []
    errors = list(final_checks(request))
    return errors, [] if errors else identifiers
