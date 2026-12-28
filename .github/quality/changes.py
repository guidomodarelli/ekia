"""Verify the selected local workspace and inventory through the requested entry point."""
from artifacts import DIGEST, snapshot
from comparison import compare_inventory, needs_history, new_observations, retained_rows, stale_review
from completion import verify as verify_done
from delivery_history import DeliveryHistory
from evidence import verify as verify_evidence
from issue import finding
from references import proof_identity
from review import verify as verify_review

ACCEPTANCE = 'verify-acceptance-criteria'
EVIDENCE = 'verify-issue-evidence'
REVIEW = 'verify-independent-review'
COMPLETION = 'verify-definition-of-done'
PLAN = 'plan-delivery-checks'
VERIFY = 'verify-delivery-changes'


def rejected(errors):
    return dict(errors=errors, verified=[], affected=[], preserved=[], pending=[])


def ordered_attempts(attempts):
    """Index rejected records by the last approval that existed when they were submitted."""
    if not isinstance(attempts, list):
        return None
    grouped = {}
    for attempt in attempts:
        if (not isinstance(attempt, dict) or attempt.keys() != {'after', 'record'}
                or not isinstance(attempt['record'], dict)):
            return None
        after = attempt['after']
        if after is not None and (not isinstance(after, str) or not DIGEST.fullmatch(after)):
            return None
        grouped.setdefault(after, []).append(attempt['record'])
    return grouped


def validated_history(previous, history, attempts):
    """A local archive lists only accepted records in order and identifies intervening attempts."""
    queued = ordered_attempts(attempts)
    if not isinstance(history, list) or queued is None:
        return None
    approved = DeliveryHistory()
    for attempt in queued.pop(None, []):
        approved.reject(attempt)
    for record in (*history, previous):
        if (not isinstance(record, dict) or verify_done(record)[0]
                or snapshot(record) in approved.approvals or approved.check(record)):
            return None
        approved.accept(record)
        for attempt in queued.pop(record['audit']['snapshot'], []):
            approved.reject(attempt)
    return None if queued else approved


def check_current(target, request):
    """Compare only the stage requested. Earlier checks cannot attest to closure."""
    if target in (ACCEPTANCE, EVIDENCE):
        return verify_evidence(request, criteria_only=target == ACCEPTANCE)
    if target == REVIEW:
        return verify_review(request)
    if target in (COMPLETION, VERIFY):
        return verify_done(request)
    raise ValueError('Control de entrega desconocido.')


def evaluate(previous, request, *, history, attempts, measured=None, target=VERIFY):
    """Return only row numbers and public contract IDs. Never copy a path, link or test name."""
    validated = validated_history(previous, history, attempts)
    if validated is None:
        return rejected([finding('Anterior', 'Falta una entrega comprobable en el historial.',
                                 'Recuperá las versiones aprobadas con su revisión y todos los resultados.')])
    errors = list(compare_inventory(previous, request, planning=target == PLAN))
    if errors:
        if target != PLAN:
            findings, _ = check_current(target, request)
            errors.extend(item for item in findings if item not in errors)
        return rejected(errors)
    current = request['current']
    reserved = validated.reserved(current)
    if measured is not None:
        if current['files'].keys() - measured.keys():
            return denied()
        if current['files'] != measured:
            return rejected([finding('Archivos', 'Los archivos no coinciden con la entrega.',
                                     'Compará las huellas con una copia autorizada de la versión completa.')])
    preserved = retained_rows(previous, current)
    retained = set(preserved)
    affected, pending = [], set()
    for position, run in enumerate(current['runs'].values(), 1):
        if position not in retained:
            affected.append(position)
            pending.update(run['covers'])
    verified = []
    if target != PLAN:
        errors, verified = check_current(target, request)
        audit = request.get('audit')
        if (errors and isinstance(audit, dict) and isinstance(audit.get('link'), str)
                and proof_identity(audit['link']) in reserved):
            errors.append(stale_review())
        if not errors:
            errors = list(new_observations(previous, request, retained, reserved,
                                           reviewed=target not in (ACCEPTANCE, EVIDENCE),
                                           finished=target in (VERIFY, COMPLETION)))
        pending = {item['id'] for item in errors}
    return dict(errors=errors, verified=[] if errors else verified, affected=affected, preserved=preserved,
                pending=sorted(pending))


def denied():
    return rejected([finding('Acceso', 'Falta permiso de lectura o material autorizado.',
                             'Recuperá el registro y los archivos en el entorno privado. Repetí el control allí.')])


def local(target, request):
    """The event workflow never accesses an operator's local directory."""
    import os
    from workspace import ROOT_VARIABLE, Unavailable, observe
    if target not in (PLAN, VERIFY) and ROOT_VARIABLE not in os.environ and not needs_history(request):
        errors, verified = check_current(target, request)
        return dict(errors=errors, verified=verified)
    try:
        previous, measured = observe()
    except Unavailable:
        failure = denied()
        if target == COMPLETION:
            failure['errors'].extend(verify_done(request)[0])
        return failure
    history = previous.pop('history', []) if isinstance(previous, dict) else []
    attempts = previous.pop('attempts', []) if isinstance(previous, dict) else []
    return evaluate(previous, request, history=history, attempts=attempts, measured=measured, target=target)
