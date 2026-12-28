"""Format only the checked document for an operator-selected issue, without writing to GitHub."""
import json
import os

from changes import COMPLETION, local, rejected
from completion import DELIVERY_FIELDS
from issue import finding
from receipt_files import MAX_COMMENT_CHARACTERS, pack, unpack
from receipts import DELIVERY
from references import resolve
from transitions import BLOCKED, CHANGES, DONE, REQUIREMENTS, REVIEW as REVIEW_STAGE, VERIFY, distinct_events

TARGET = 'QUALITY_DELIVERY_SUBJECT'
CURRENT = {'version', 'subject', 'kind', 'runs', 'files', 'contract', 'events', 'reviewer_id', 'delivery',
           'preparation', 'inputs'}
AUDIT = {'subject', 'version', 'by', 'link', 'snapshot', 'contract', 'files', 'changes', 'interface', 'risk',
         'replays', 'controls', 'decisions'}
EVIDENCE = {'version', 'subject', 'requirements', 'review', 'snapshot'}
REVIEW = {'by', 'version', 'link', 'verdicts', 'snapshot'}
RUN = {'case', 'covers', 'command', 'date', 'expected', 'observed', 'result', 'version', 'files', 'link', 'uses'}
CONTROL = {'change', 'expected_failure', 'expected', 'observed', 'result', 'command', 'version', 'date', 'link'}
EVENT_EXTRAS = {BLOCKED: {'cause', 'reason'}, CHANGES: {'version', 'criterion', 'scope'},
                REVIEW_STAGE: {'version'}, VERIFY: {'version'}, DONE: {'version'}}


def allowed_events(events):
    prior = None
    for event in distinct_events(events):
        state = event['state']
        allowed = {'state', 'actor', *REQUIREMENTS[state], *EVENT_EXTRAS.get(state, ())}
        if prior == BLOCKED:
            allowed.add('resolution')
        if event.keys() - allowed:
            return False
        prior = state
    return True


def allowed_sections(document):
    """The report is immutable. Reject undeclared fields instead of silently rewriting a snapshot."""
    audit, current, evidence = document['audit'], document['current'], document['evidence']
    if (document.keys() != DELIVERY_FIELDS or current.keys() - CURRENT or audit.keys() - AUDIT
            or evidence.keys() - EVIDENCE or evidence['review'].keys() - REVIEW):
        return False
    for group, fields in ((current['runs'], RUN | {'source'}), (audit['replays'], RUN),
                          (audit['controls'], CONTROL), (audit['decisions'], {'decision', 'observation'}),
                          (evidence['requirements'], {'implementation', 'files', 'runs'})):
        if any(row.keys() - fields for row in group.values()):
            return False
    return allowed_events(current['events'])


def prepare(document):
    """A read error, a different destination or any incomplete check precludes all comment output."""
    target = os.environ.get(TARGET, '')
    subject = resolve(target, '')
    repository = os.environ.get('GITHUB_REPOSITORY')
    current = document.get('current') if isinstance(document, dict) else None
    if (not subject or not isinstance(current, dict) or current.get('subject') != subject
            or (repository is not None and repository.lower() != subject.split('#')[0])):
        return rejected([finding('Destino', 'Falta el destino autorizado o no coincide con la entrega.',
                                 'Confirmá el repositorio y la tarea en QUALITY_DELIVERY_SUBJECT.')])
    result = local(COMPLETION, document)
    if result['errors']:
        return result
    if not allowed_sections(document):
        return rejected([finding('D02', 'Hay datos ajenos al registro de entrega.',
                                 'Separá los datos locales y volvé a comprobar la entrega y el dictamen.')])
    packed = pack(document)
    if unpack(packed) != document:
        return rejected([finding('D02', 'No se pudo recuperar el inventario completo.',
                                 'Compará los archivos y sus huellas con el documento comprobado.')])
    data = json.dumps(packed, ensure_ascii=False, separators=(',', ':'))
    receipt = DELIVERY + '\n```json\n' + data + '\n```'
    if len(receipt) > MAX_COMMENT_CHARACTERS:
        return rejected([finding('Tamaño', 'El registro excede la capacidad de un comentario.',
                                 'Enlazá los informes extensos en la misma tarea. Conservá todas las pruebas y repetí la revisión.')])
    return {**result, 'receipt': receipt}
