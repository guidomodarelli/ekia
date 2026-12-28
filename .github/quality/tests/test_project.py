"""Check an exported GitHub Project schema through the public Make target."""
import copy
import json
import os
import subprocess
import unittest

from assertion_guidance import failure_for

from test_templates import ROOT

STATES = ('Backlog', 'Ready', 'In Progress', 'In Review', 'In Verification',
          'Changes Requested', 'Blocked', 'Done')


def connection(nodes):
    return {'nodes': nodes, 'pageInfo': {'hasNextPage': False}}


def board():
    selectors = {
        'Etapa': STATES,
        'Prioridad': ('P0', 'P1', 'P2', 'P3'),
        'Dependencia': ('Ninguna', 'Abierta', 'Resuelta'),
        'Épica': ('Edición',),
    }
    fields = [{'name': 'Title', 'dataType': 'TITLE'}]
    for name, options in selectors.items():
        fields.append({'name': name, 'dataType': 'SINGLE_SELECT',
                       'options': [{'name': option} for option in options]})
    fields.extend({'name': name, 'dataType': 'TEXT'}
                  for name in ('Responsable', 'Acción siguiente', 'Evidencia', 'Bloqueo'))
    for index, field in enumerate(fields):
        field['id'] = f'F{index}'
    visible = [{'id': field['id']} for field in fields]
    views = [{'name': 'Por ' + fields[index]['name'].lower(), 'layout': 'TABLE_LAYOUT',
              'groupByFields': connection([visible[index]]), 'fields': connection(visible),
              'filter': 'is:issue'} for index in (2, 3, 4)]
    return {'public': False, 'closed': False, 'fields': connection(fields), 'views': connection(views)}


def result(response):
    return read_project(json.dumps(response))


def read_project(request, encoding=None):
    command = ['make', '-s', '-C', ROOT, 'verify-issue-project']
    payload = request.encode() if isinstance(request, str) else request
    environment = dict(os.environ, PYTHONIOENCODING=encoding) if encoding else None
    process = subprocess.run(command, input=payload, capture_output=True, timeout=10, env=environment)
    if not process.stdout:
        raise AssertionError(
            'ERROR: Falta el informe sobre los campos y las vistas del tablero. '
            'POR QUÉ: No se puede contrastar la tarea con su fila. '
            'CÓMO: Revisá la salida del tablero en .github/quality/project.py.')
    return process.returncode, json.loads(process.stdout)


def verify(project):
    return result({'data': {'viewer': {'projectV2': project}}})


class ProjectTests(unittest.TestCase):
    failureException = failure_for(
        'La fila del tablero difiere de la tarea o de su historial.',
        'Una etapa incorrecta puede ocultar un bloqueo.',
        'Contrastá los campos y las vistas con .github/quality/project.py.')

    def assert_rejected(self, project, identifier):
        code, report = verify(project)
        self.assertNotEqual(code, 0)
        self.assertFalse(report['ok'])
        self.assertIn(identifier, [error['id'] for error in report['errors']])
        self.assertTrue(all(error['correction'] for error in report['errors']))
        self.assertNotIn('confidencial', json.dumps(report))

    def test_three_grouped_views_on_the_active_private_project(self):
        project = board()
        original = copy.deepcopy(project)
        expected = {'check': 'verify-issue-project', 'ok': True, 'errors': []}
        self.assertEqual(verify(project), (0, expected))
        self.assert_rejected(dict(project, public=True), 'Proyecto')
        self.assert_rejected(dict(project, closed=True), 'Proyecto')
        self.assertEqual(verify(project), (0, expected))
        self.assertEqual(project, original)

    def test_partial_read_or_unauthorized_response_never_approves(self):
        for payload in (None, [], {}, {'data': {'viewer': {'projectV2': board()}},
                                      'errors': [{'message': 'confidencial'}]}):
            with self.subTest(payload_type=type(payload).__name__):
                code, report = result(payload)
                self.assertNotEqual(code, 0)
                self.assertEqual(report['errors'][0]['id'], 'Proyecto')
                self.assertNotIn('confidencial', str(report))
        for attribute in ('views', 'fields'):
            with self.subTest(attribute=attribute):
                project = board()
                project[attribute]['pageInfo']['hasNextPage'] = True
                self.assert_rejected(project, 'Proyecto')

    def test_ambiguous_json_cannot_hide_public_or_partial_project_data(self):
        request = json.dumps({'data': {'viewer': {'projectV2': board()}}}, ensure_ascii=False)
        accepted = read_project(request)
        self.assertEqual(accepted[0], 0)
        for encoding in ('utf-8:strict', 'utf-8:replace', 'latin-1', 'ascii'):
            with self.subTest(encoding=encoding):
                damaged = b'{"confidencial":"\xff",' + request.encode()[1:]
                code, report = read_project(damaged, encoding)
                self.assertEqual(code, 2)
                self.assertFalse(report['ok'])
                self.assertEqual(report['errors'][0]['id'], 'Proyecto')
                self.assertIn('JSON', report['errors'][0]['reason'])
                self.assertNotIn('confidencial', str(report))
                self.assertEqual(read_project(request, encoding), accepted)
        for original, prefix in (
            ('"public": false', r'"confidencial": "\ud800"'),
            ('"public": false', '"public": true'),
            ('"public": false', r'"\u0070ublic": true'),
            ('"closed": false', '"closed": true'),
            ('"hasNextPage": false', '"hasNextPage": true'),
            ('"id": "F0"', '"id": "F0"'),
            ('"id": "F0"', '"other": 1e999'),
        ):
            with self.subTest(prefix=prefix):
                damaged = request.replace(original, prefix + ', ' + original, 1)
                code, report = read_project(damaged)
                self.assertEqual(code, 2)
                self.assertFalse(report['ok'])
                self.assertIn('JSON', report['errors'][0]['reason'])
                self.assertIn('claves únicas', report['errors'][0]['correction'])
                self.assertNotIn('confidencial', str(report))
                self.assertEqual(report['errors'][0]['id'], 'Proyecto')
                self.assertEqual(read_project(request), accepted)

    def test_missing_states_and_misconfigured_fields_are_reported_by_name(self):
        for state in STATES:
            with self.subTest(state=state):
                project = board()
                project['fields']['nodes'][1]['options'].remove({'name': state})
                self.assert_rejected(project, 'Etapa')
        for index in range(1, 9):
            with self.subTest(index=index):
                project = board()
                field = project['fields']['nodes'][index]
                field['dataType'] = 'NUMBER'
                self.assert_rejected(project, field['name'])

    def test_ambiguous_or_incomplete_options_do_not_count(self):
        for index, option in ((1, 'confidencial'), (2, 'P1'), (3, 'Abierta'), (4, 'Edición')):
            with self.subTest(index=index):
                project = board()
                field = project['fields']['nodes'][index]
                if index == 1:
                    field['options'].append({'name': option})
                else:
                    field['options'].remove({'name': option})
                self.assert_rejected(project, field['name'])

    def test_epic_options_need_distinct_visible_names(self):
        repair = ('ERROR: Las opciones de Épica no se distinguen por su nombre visible. '
                  'POR QUÉ: Un relleno puede ocultar una opción vacía o duplicada. '
                  'CÓMO: Revisá los nombres en Épica y repetí make -s -C .github/quality verify-issue-project.')
        expected = (0, {'check': 'verify-issue-project', 'ok': True, 'errors': []})
        for names in (('\u2800',), ('\x01',), ('\u3164',), ('Edición', 'Edici\u2800ón'),
                      ('Edición', 'Edición\x01'), ('Edición', ' Edicio\u0301n ')):
            with self.subTest(names=ascii(names)):
                project = board()
                field = next(item for item in project['fields']['nodes'] if item['name'] == 'Épica')
                field['options'] = [{'name': name} for name in names]
                self.assert_rejected(project, 'Épica')
                field['options'] = [{'name': 'Edición'}, {'name': 'Edición 2'}, {'name': '한글'}]
                self.assertEqual(verify(project), expected, repair)

    def test_required_names_are_literal_and_visually_unique(self):
        for group, name in (('fields', 'Épica'), ('fields', 'Responsable'), ('views', 'Por épica')):
            for suffix in ('\u2800', '\x01', '\ufe0f', '\u3164', '\u200b'):
                with self.subTest(group=group, name=name, suffix=ascii(suffix)):
                    project = board()
                    rows = project[group]['nodes']
                    original = next(item for item in rows if item['name'] == name)
                    rows.append(dict(original, id='confidencial', name=name + suffix))
                    self.assert_rejected(project, name)
                    rows.remove(original)
                    self.assert_rejected(project, name)
                    rows[-1] = original
                    self.assertEqual(verify(project), (0, {'check': 'verify-issue-project', 'ok': True, 'errors': []}),
                                     'ERROR: El nombre restaurado sigue rechazado. POR QUÉ: El tablero debe recuperar '
                                     'una sola coincidencia. CÓMO: Repetí make -s -C .github/quality verify-issue-project.')

    def test_each_view_needs_its_own_group_and_visible_tracking_columns(self):
        for index in range(3):
            for problem in ('missing', 'group', 'hidden', 'partial', 'filter', 'layout', 'duplicate'):
                with self.subTest(index=index, problem=problem):
                    project = board()
                    views = project['views']['nodes']
                    view = views[index]
                    name = view['name']
                    if problem == 'missing':
                        views.pop(index)
                    if problem == 'group':
                        view['groupByFields'] = views[(index + 1) % 3]['groupByFields']
                    if problem == 'hidden':
                        view['fields']['nodes'].pop()
                    if problem == 'partial':
                        view['fields']['pageInfo']['hasNextPage'] = True
                    if problem == 'filter':
                        view['filter'] = 'status:Done'
                    if problem == 'layout':
                        view['layout'] = 'BOARD_LAYOUT'
                    if problem == 'duplicate':
                        views.append(copy.deepcopy(view))
                    self.assert_rejected(project, name)

    def test_omitted_view_filter_cannot_certify_visibility(self):
        for index in range(3):
            with self.subTest(index=index):
                project = board()
                view = project['views']['nodes'][index]
                view['filter'] = None
                self.assertEqual(verify(project)[0], 0)
                del view['filter']
                self.assert_rejected(project, view['name'])

    def test_partial_or_empty_nodes_block_validation(self):
        for connection_name in ('fields', 'views', 'visible'):
            with self.subTest(connection=connection_name):
                project = board()
                if connection_name == 'visible':
                    project['views']['nodes'][0]['fields']['nodes'].append({})
                    identifier = 'Por prioridad'
                else:
                    project[connection_name]['nodes'].append({})
                    identifier = 'Proyecto'
                self.assert_rejected(project, identifier)

    def test_priorities_must_keep_the_order_of_attention(self):
        project = board()
        project['fields']['nodes'][2]['options'].reverse()
        self.assert_rejected(project, 'Prioridad')
