"""Check an issue without evaluating untrusted Markdown as code."""
from issue import FIELDS, REQUIRED, finding
from prompts import SKIP_SYMBOLS, incomplete, visible_text
from references import REFERENCE


def identity(name, environment=None):
    """Treat spacing and the optional GitHub mention prefix consistently."""
    return ' '.join(visible_text(name, environment).casefold().lstrip('@').split())


def role_key(name, environment):
    """Spacing and stand-alone marks cannot establish a distinct role. Preserve C# and C++."""
    label = identity(name, environment).translate(SKIP_SYMBOLS)
    return ''.join(word for word in label.split() if any(character.isalnum() for character in word))


def field_errors(issue):
    """Validate scope, assignments and reference syntax before any remote lookup."""
    fields = issue.fields
    roles = {role: role_key(fields.get(role, ''), issue.environment) for role in ('Implementa', 'Revisa')}
    for name in FIELDS:
        value = fields.get(name, '')
        unassigned = roles.get(name) in ('ninguna', 'ninguno', 'nadie')
        if incomplete(value, issue.environment) or unassigned:
            yield finding(name, 'Campo vacío o incompleto.', f'Completá {name} con los datos del caso.')
    kind = fields.get('Tipo')
    if kind not in ('Épica', 'Tarea', 'Subtarea'):
        yield finding('Tipo', 'Tipo desconocido.', 'Elegí Épica, Tarea o Subtarea.')
    if kind == 'Épica' and not issue.children:
        yield finding('Hijas', 'Épica sin entregas.', 'Enumerá sus tareas obligatorias.')
    if fields.get('Prioridad') not in ('P0', 'P1', 'P2', 'P3'):
        yield finding('Prioridad', 'Prioridad inválida.', 'Elegí P0, P1, P2 o P3.')
    parent = fields.get('Superior', '')
    if not REFERENCE.fullmatch(parent) and (parent != 'Ninguna' or kind == 'Subtarea'):
        yield finding('Superior', 'Falta una referencia válida.', 'Enlazá la tarea superior.')
    dependencies = fields.get('Dependencias', '')
    if dependencies != 'Ninguna' and not all(REFERENCE.fullmatch(ref.strip())
                                            for ref in dependencies.split(',')):
        yield finding('Dependencias', 'Lista de dependencias inválida.',
                      'Separá las referencias con comas o escribí Ninguna.')
    if roles['Revisa'] == roles['Implementa']:
        yield finding('Revisa', 'Falta independencia.', 'Asigná otra persona o agente para revisar.')


def readiness(issue):
    """Return findings without marking a checklist or persisting approval."""
    errors = [*issue.errors, *field_errors(issue)]
    for identifier in REQUIRED:
        if identifier not in issue.checked:
            errors.append(finding(identifier, 'Falta una casilla obligatoria.',
                                  f'Reponé {identifier} según la plantilla.'))
    for identifier, checked in issue.checked.items():
        if identifier.startswith('R') and not checked:
            errors.append(finding(identifier, 'Preparación pendiente.',
                                  'Comprobá el punto de Ready y marcá su casilla.'))
        if identifier.startswith('CA') and identifier not in issue.targets.values():
            errors.append(finding(identifier, 'Criterio sin prueba.', 'Vinculá un verificador con este CA.'))
    for verifier, target in issue.targets.items():
        if target not in issue.checked:
            errors.append(finding(verifier, 'El criterio indicado no existe.',
                                  'Corregí el enlace al criterio de aceptación.'))
    return errors


def checklist(issue):
    """Require every box, including extensions and explicit child rows, to be checked."""
    errors = readiness(issue)
    for identifier, checked in issue.checked.items():
        if not checked and not identifier.startswith('R'):
            errors.append(finding(identifier, 'Casilla pendiente.',
                                  f'Comprobá {identifier} y adjuntá su evidencia antes de marcarla.'))
    for position, (_, checked) in enumerate(issue.children, 1):
        if not checked:
            errors.append(finding(f'H{position:02}', 'Entrega hija pendiente.',
                                  'Verificá la entrega y actualizá la casilla de la hija.'))
    return errors
