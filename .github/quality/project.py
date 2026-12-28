"""Check fields and grouped views in a read-only ProjectV2 response."""
from issue import finding
from prompts import visible_literal
from transitions import REQUIREMENTS

PRIORITIES = ('P0', 'P1', 'P2', 'P3')
SELECTORS = {
    'Etapa': set(REQUIREMENTS),
    'Prioridad': set(PRIORITIES),
    'Dependencia': {'Ninguna', 'Abierta', 'Resuelta'},
    'Épica': set(),
}
COLUMNS = ('Responsable', 'Acción siguiente', 'Evidencia', 'Bloqueo')
GROUPS = ('Prioridad', 'Dependencia', 'Épica')


def nodes(connection, *keys):
    """Avoid crediting a partial response or a page that needs a cursor."""
    if not isinstance(connection, dict):
        return None
    page = connection.get('pageInfo')
    rows = connection.get('nodes')
    if (isinstance(page, dict) and page.get('hasNextPage') is False
            and isinstance(rows, list) and all(isinstance(item, dict) and all(
                isinstance(item.get(key), str) and item[key].strip() for key in keys) for item in rows)):
        return rows
    return None


def named_rows(rows, name):
    """Reject lookalikes alongside a required name without accepting them as substitutes."""
    matches = [row for row in rows if visible_literal(row['name']) == name]
    return matches if len(matches) == 1 and matches[0]['name'] == name else []


def field_matches(name, field):
    if name in COLUMNS:
        return field.get('dataType') == 'TEXT'
    options = field.get('options')
    if field.get('dataType') != 'SINGLE_SELECT' or not isinstance(options, list) or not options:
        return False
    values = set()
    for option in options:
        value = option.get('name') if isinstance(option, dict) else None
        # Epic labels are free text. Other selectors require the exact documented spelling.
        if name == 'Épica' and isinstance(value, str):
            value = visible_literal(value)
        if not isinstance(value, str) or not value.strip() or value in values:
            return False
        values.add(value)
    if name == 'Prioridad':
        return tuple(option['name'] for option in options) == PRIORITIES
    return name == 'Épica' or values == SELECTORS[name]


def view_matches(view, group, required):
    """The layout must expose blockers and all rows, including unfinished deliveries."""
    grouped, visible = nodes(view.get('groupByFields'), 'id'), nodes(view.get('fields'), 'id')
    if not grouped or not visible or view.get('layout') != 'TABLE_LAYOUT':
        return False
    return ('filter' in view and view['filter'] in (None, '', 'is:issue')
            and [item.get('id') for item in grouped] == [group]
            and required <= {item['id'] for item in visible})


def verify(response):
    """Report only contract names. Never emit user-defined options or API errors."""
    data = response.get('data') if isinstance(response, dict) and not response.get('errors') else None
    viewer = data.get('viewer') if isinstance(data, dict) else None
    project = viewer.get('projectV2') if isinstance(viewer, dict) else None
    if not isinstance(project, dict) or project.get('public') is not False or project.get('closed') is not False:
        return [finding('Proyecto', 'Falta un proyecto privado activo.',
                        'Comprobá el número, la privacidad y el permiso de lectura de Projects.')]
    fields = nodes(project.get('fields'), 'id', 'name', 'dataType')
    views = nodes(project.get('views'), 'name', 'layout')
    if fields is None or views is None:
        return [finding('Proyecto', 'Respuesta incompleta.', 'Obtené todas las páginas de campos y vistas.')]
    errors = []
    identifiers = {}
    for name in (*SELECTORS, *COLUMNS, 'Título'):
        if name == 'Título':
            matches = [item for item in fields if item.get('dataType') == 'TITLE']
        else:
            matches = named_rows(fields, name)
        identifier = matches[0].get('id') if len(matches) == 1 else None
        if (not isinstance(identifier, str) or not identifier or identifier in identifiers.values()
                or (name != 'Título' and not field_matches(name, matches[0]))):
            errors.append(finding(name, 'Campo ausente, ambiguo o con opciones inválidas.',
                                  f'Comprobá el tipo y los valores de {name} según la guía del tablero.'))
        else:
            identifiers[name] = identifier
    for group in GROUPS:
        name = 'Por ' + group.lower()
        matches = named_rows(views, name)
        if (len(matches) != 1 or group not in identifiers
                or not view_matches(matches[0], identifiers[group], set(identifiers.values()))):
            errors.append(finding(name, 'Vista incompleta o con agrupación incorrecta.',
                                  f'Mostrá todas las tareas y sus columnas en una tabla agrupada por {group}.'))
    return errors
