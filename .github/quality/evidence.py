"""Compare the submitted record with a separate inventory of the actual checks."""
import hashlib
import json

from artifacts import artifact, complete, files_match, literal, recorded, same_version, snapshot, steps, valid_delivery
from checks import identity, readiness
from issue import finding, parse
from references import proof_identity

FAMILIES = {'positive', 'negative', 'edge', 'regression', 'integration'}


def contract(issue):
    """Bind the review to the prepared task, independent of check marks and progress notes."""
    result = {}
    for key, value in (issue.fields | issue.requirements).items():
        block = '\n'.join([value, *issue.continuations.get(key, ())]).rstrip()
        if key in issue.references:
            block += '\x00' + json.dumps(issue.references[key])
        result[key] = hashlib.sha256(block.encode()).hexdigest()
    return result


def changed_requirements(issue, prepared):
    if not isinstance(prepared, dict):
        return [finding('Contrato', 'Falta la preparación original.',
                        'Adjuntá el contrato registrado con issue-contract antes de implementar.')]
    latest = contract(issue)
    errors = [finding(identifier, 'Cambió la especificación de la tarea.',
                      'Revisá el cambio y volvé a acreditar este requisito con el contrato aprobado.')
              for identifier, value in latest.items() if value != prepared.get(identifier)]
    if prepared.keys() - latest.keys():
        errors.append(finding('Contrato', 'Se omitió un requisito de la preparación original.',
                              'Restablecé los requisitos obligatorios antes de avanzar.'))
    return errors


def unique_list(items):
    return (isinstance(items, list) and bool(items) and all(isinstance(item, str) for item in items)
            and len(set(items)) == len(items))


def valid_scope(run, current):
    """A narrower component scope must be explicit and verifiable on both versions."""
    if 'uses' not in run:
        return True
    inputs = current.get('inputs', {})
    uses = run['uses']
    if not isinstance(inputs, dict) or (uses != [] and not unique_list(uses)):
        return False
    if run.get('case') == 'integration':
        return set(uses) == inputs.keys()
    return set(uses) <= inputs.keys()


def component_scope(run, current):
    """An unspecified scope depends on every component of the task."""
    inputs = current.get('inputs', {})
    return {key: inputs[key] for key in run.get('uses', inputs)}


def check_run(run, current):
    """Keep each error actionable without quoting a command, path or observed output."""
    if not valid_scope(run, current):
        return 'Identificá cada entrega utilizada en la prueba. La integración debe incluirlas todas.'
    if not steps(run.get('command')) or not recorded(run.get('date')):
        return 'Registrá el comando o los pasos de la prueba con su fecha UTC.'
    expected, observed = run.get('expected'), run.get('observed')
    if not literal(expected) or not literal(observed):
        return 'Registrá ambos resultados con contenido visible y sin marcadores pendientes.'
    if expected != observed:
        return 'Resolvé la diferencia entre el resultado esperado y el observado y repetí la prueba.'
    if run.get('result') != 'passed':
        return 'Revisá el estado de la prueba, corregí la causa del fallo y repetila antes de acreditar el resultado.'
    if run.get('case') not in (*FAMILIES, 'inspection'):
        return 'Identificá el caso positivo, negativo, extremo, de regresión, integración o inspección.'
    if not same_version(current, run.get('version')) or not files_match(run.get('files'), current.get('files')):
        return 'Comprobá la versión y las huellas de los archivos utilizados en la prueba.'
    if not artifact(run.get('link'), current):
        return 'Enlazá la ejecución, el comentario o la captura de la entrega evaluada.'
    return None


def review_matches(review, issue, current):
    actor = review.get('by')
    return (complete(actor) and identity(actor) == identity(issue.fields.get('Revisa', ''), issue.environment)
            and identity(actor) != identity(issue.fields.get('Implementa', ''), issue.environment)
            and same_version(current, review.get('version'))
            and artifact(review.get('link'), current, review=True))


def check_record(identifier, record, required, runs, failures, verdicts):
    if not isinstance(record, dict) or not complete(record.get('implementation')):
        return 'Describí la implementación concreta de este requisito.'
    if not unique_list(record.get('runs')) or set(record['runs']) != required:
        return 'Contrastá las pruebas de la fila con la ejecución completa de esta versión.'
    for name in record['runs']:
        if name in failures:
            return failures[name]
    files = {path for name in required for path in runs[name]['files']}
    if not unique_list(record.get('files')) or set(record['files']) != files:
        return 'Identificá los archivos y dependencias comprobados por las pruebas de este requisito.'
    if verdicts.get(identifier) != 'approved':
        return 'Obtené el dictamen favorable de la revisión independiente para este requisito.'
    return None


def valid_sections(request):
    if not isinstance(request, dict) or not isinstance(request.get('issue'), str):
        return False
    current, submitted = request.get('current'), request.get('evidence')
    if not isinstance(current, dict) or not isinstance(submitted, dict):
        return False
    review = submitted.get('review')
    return (isinstance(current.get('runs'), dict) and isinstance(submitted.get('requirements'), dict)
            and isinstance(review, dict) and isinstance(review.get('verdicts'), dict))


def index_runs(issue, current, review, criteria_only):
    """Use the full run inventory, never just the subset included in the report."""
    errors = []
    runs = current['runs']
    expected = {identifier: set() for identifier in issue.identifiers()}
    failures = {}
    families = set()
    observed_files = set()
    for name, run in runs.items():
        if not complete(name) or not isinstance(run, dict):
            errors.append(finding('Pruebas', 'Falta el registro de una ejecución.',
                                  'Indicá el identificador y los resultados de cada prueba.'))
            continue
        covered = run.get('covers')
        if not unique_list(covered) or not set(covered) <= expected.keys():
            errors.append(finding('Pruebas', 'Hay una ejecución sin asignación válida.',
                                  'Vinculá cada ejecución, incluso cada fallo, con sus requisitos.'))
            continue
        if isinstance(run.get('link'), str) and proof_identity(run['link']) == proof_identity(str(review.get('link'))):
            errors.append(finding('Revisa', 'El dictamen repite la prueba de la implementación.',
                                  'Enlazá la revisión independiente en una referencia propia.'))
        if correction := check_run(run, current):
            failures[name] = correction
        else:
            if any(identifier.startswith('CA') for identifier in covered):
                families.add(run['case'])
            observed_files.update(run['files'])
        for identifier in covered:
            expected[identifier].add(name)
    files = current.get('files')
    if not files_match(files, files) or (not criteria_only and observed_files != files.keys()):
        errors.append(finding('Archivos', 'Entrega sin comprobar en su totalidad.',
                              'Incluí las huellas y las pruebas de cada archivo de la entrega.'))
    if failures and criteria_only:
        errors.append(finding('Pruebas', 'Hay pruebas incumplidas en el registro de la entrega.',
                              'Comprobá la ejecución completa, incluso los resultados fuera de los criterios.'))
    if not FAMILIES <= families:
        errors.append(finding('Pruebas', 'Faltan familias de pruebas aprobadas.',
                              'Comprobá los casos positivos, negativos, extremos, regresiones e integración.'))
    return expected, failures, errors


def verify(request, *, criteria_only):
    """Trace each requirement to all matching runs, including those the author omitted."""
    if not valid_sections(request):
        return [finding('Informe', 'Faltan datos o el documento no es válido.',
                        'Incluí la tarea, los resultados y la revisión en un único JSON sin claves repetidas.')], []
    issue = parse(request['issue'])
    errors = readiness(issue)
    current, submitted = request['current'], request['evidence']
    if not valid_delivery(current, submitted):
        return [finding('Entrega', 'No coincide la entrega.',
                        'Contrastá la tarea y el commit completo o la versión de contenido.')], []
    errors.extend(changed_requirements(issue, current.get('contract')))
    review = submitted['review']
    observed = snapshot(current)
    if submitted.get('snapshot') != observed:
        errors.append(finding('Entrega', 'El informe no corresponde al registro comprobado.',
                              'Contrastá las pruebas, el contrato y los archivos con la entrega actual.'))
    if review.get('snapshot') != observed or not review_matches(review, issue, current):
        errors.append(finding('Revisa', 'Falta una revisión vigente e independiente.',
                              'Comprobá la asignación y enlazá el dictamen de esta versión.'))
    records = submitted['requirements']
    expected, failures, run_errors = index_runs(issue, current, review, criteria_only)
    errors.extend(run_errors)
    if (records.keys() | review['verdicts'].keys()) - expected.keys():
        errors.append(finding('Informe', 'Hay identificadores ajenos al contrato.',
                              'Contrastá las filas y los dictámenes con la tarea actual.'))
    runs = current['runs']
    selected = [key for key in expected if not criteria_only or key.startswith('CA') or key in issue.targets]
    for identifier in selected:
        names = expected[identifier]
        correction = check_record(identifier, records.get(identifier), names, runs, failures, review['verdicts'])
        if not correction and identifier.startswith('CA') and not any(
                runs[name]['case'] in FAMILIES for name in names):
            correction = 'Probá el comportamiento del criterio además de inspeccionar la entrega.'
        if correction:
            errors.append(finding(identifier, 'Evidencia incompleta o inválida.', correction))
    for verifier, criterion in issue.targets.items():
        shared = expected[verifier].intersection(expected.get(criterion, ()))
        if not any(name not in failures and runs[name]['case'] in FAMILIES for name in shared):
            errors.append(finding(verifier, 'Prueba sin el criterio declarado.',
                                  'Acreditá el criterio y su verificador con la misma ejecución.'))
    return errors, [] if errors else selected
