"""Evaluate an independent review without executing commands or quoting reviewer input."""
from datetime import datetime

from artifacts import artifact, complete, literal, recorded, same_version
from evidence import check_run, unique_list, verify as verify_evidence
from issue import finding
from prompts import visible_against, visible_literal
from references import proof_identity


def validate_auditor(audit, current, review):
    """Match the independent copy of the contract, inventory and inspected files."""
    if not isinstance(audit, dict) or not same_version(current, audit.get('version')):
        return False
    if not all(audit.get(key) == current.get(key) for key in ('subject', 'files', 'contract')):
        return False
    if not all(audit.get(key) == review.get(key) for key in ('by', 'link', 'snapshot')):
        return False
    return (all(complete(audit.get(key)) for key in ('changes', 'interface', 'risk'))
            and all(isinstance(audit.get(key), dict) for key in ('decisions', 'replays', 'controls')))


def repeated_check(replay, original, current, reserved_links):
    """A new independent observation is needed, even if the original run passed."""
    if not isinstance(replay, dict) or 'source' in replay or check_run(replay, current):
        return False
    return (all(replay.get(key) == original[key] for key in ('command', 'expected', 'case', 'files'))
            and replay.get('uses') == original.get('uses')
            and unique_list(replay.get('covers')) and set(replay['covers']) == set(original['covers'])
            and datetime.fromisoformat(replay['date']) >= datetime.fromisoformat(original['date'])
            and proof_identity(replay['link']) not in reserved_links)


def distinguishes_failure(control, replay, current, used_links):
    """A deliberately changed outcome must make the same assertion fail for the right reason."""
    if not isinstance(control, dict) or 'source' in control or not artifact(control.get('link'), current):
        return False
    observed = control.get('observed')
    if not isinstance(observed, str) or observed != control.get('expected_failure'):
        return False
    visible = visible_against(observed, replay['expected'])
    return (control.get('result') == 'failed' and complete(control.get('change'))
            and literal(visible) and visible != visible_literal(replay['expected'])
            and same_version(current, control.get('version'))
            and all(control.get(key) == replay[key] for key in ('command', 'expected'))
            and proof_identity(control['link']) not in used_links
            and recorded(control.get('date'))
            and datetime.fromisoformat(control['date']) >= datetime.fromisoformat(replay['date']))


def replay_findings(current, audit):
    """Report the affected criterion and verifier together, including missing evidence."""
    runs, replays, controls = current['runs'], audit['replays'], audit['controls']
    required = {key for key, run in runs.items() if run['case'] != 'inspection'}
    if replays.keys() - runs.keys() or controls.keys() - required:
        yield finding('V04', 'Hay ejecuciones sin correspondencia.',
                      'Contrastá las repeticiones y los casos de contraste con el inventario actual.')
    reserved = {proof_identity(run['link']) for run in runs.values()}
    reserved.add(proof_identity(audit['link']))
    used = reserved | {
        proof_identity(replay['link']) for replay in replays.values()
        if isinstance(replay, dict) and isinstance(replay.get('link'), str)
    }
    for key, run in runs.items():
        replay = replays.get(key)
        if not repeated_check(replay, run, current, reserved):
            for identifier in run['covers']:
                yield finding(identifier, 'Falta una repetición independiente válida.',
                              'Repetí el control sobre la misma entrega y vinculá el resultado nuevo.')
        elif key in required and not distinguishes_failure(controls.get(key), replay, current, used):
            for identifier in run['covers']:
                yield finding(identifier, 'La prueba no distingue el fallo.',
                              'Definí expected_failure antes del contraste y comprobá ese resultado en la copia aislada.')


def verify(request):
    """Require a direct, discriminating check before crediting a favorable verdict."""
    errors, identifiers = verify_evidence(request, criteria_only=False)
    if errors:
        return errors, []
    current, audit = request['current'], request.get('audit')
    if not validate_auditor(audit, current, request['evidence']['review']):
        return [finding('V04', 'Falta la inspección independiente de esta entrega.',
                        'Contrastá la tarea, la versión, los cambios, la interfaz y los falsos positivos.')], []
    if audit['decisions'].keys() - set(identifiers):
        errors.append(finding('V04', 'Dictamen ajeno al contrato.',
                              'Conservá los identificadores de la tarea que se verificó.'))
    for identifier in identifiers:
        decision = audit['decisions'].get(identifier)
        if (not isinstance(decision, dict) or decision.get('decision') != 'approved'
                or not complete(decision.get('observation'))):
            errors.append(finding(identifier, 'El dictamen independiente requiere atención.',
                                  'Resolvé la observación y solicitá una revisión nueva del requisito.'))
    errors.extend(replay_findings(current, audit))
    return errors, [] if errors else identifiers
