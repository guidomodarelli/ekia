"""Verify readiness, fulfillment, and the graph against independent synthetic cases."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

from assertion_guidance import failure_for

from test_templates import ROOT, evaluate, example

sys.path.insert(0, str(ROOT))
from dependencies import inspect
from github_api import GitHubError, response_data


def issue_data(number, *, dependencies='Ninguna', kind='issue', state='closed', reason='completed'):
    body = example(kind).replace('**Dependencias** · Ninguna', f'**Dependencias** · {dependencies}')
    return {'sub_issues_summary': {'total': 0}, 'issue_dependencies_summary': {'total_blocked_by': 0},
            'number': number, 'body': body.replace('[ ]', '[x]'), 'state': state, 'state_reason': reason}


class ChecklistTests(unittest.TestCase):
    failureException = failure_for(
        'Las casillas informadas difieren de las verificadas.',
        'Una casilla abierta podría perderse al entregar.',
        'Contrastá el cuerpo y los ID con make -s -C .github/quality verify-issue-checklist.')

    def test_checklist_rejects_open_criteria_and_accepts_a_complete_copy(self):
        for kind in ('epic', 'issue', 'subissue'):
            valid = issue_data(10, kind=kind)['body']
            for point in ('R02', 'I01', 'CA02', 'V03', 'D04'):
                with self.subTest(kind=kind, point=point):
                    invalid = valid.replace(f'[x] **{point}', f'[ ] **{point}')
                    for body, expected in ((valid, True), (invalid, False), (valid, True)):
                        completed = subprocess.run(
                            ['make', '-s', '-C', ROOT, 'verify-issue-checklist'], input=body,
                            text=True, capture_output=True, timeout=10)
                        self.assertTrue(completed.stdout, 'Falta el informe del control de casillas.')
                        report = json.loads(completed.stdout)
                        self.assertEqual((completed.returncode == 0, report['ok']), (expected, expected))
                        self.assertEqual(report['check'], 'verify-issue-checklist')
                        if not expected:
                            self.assertIn(point, [error['id'] for error in report['errors']])
                            self.assertTrue(all(error['correction'] for error in report['errors']))

    def test_a_closed_child_does_not_tick_its_parent_automatically(self):
        body = issue_data(1, kind='epic')['body'].replace('[x] #101', '[ ] #101')
        result = subprocess.run(['make', '-s', '-C', ROOT, 'verify-issue-checklist'],
                                input=body, text=True, capture_output=True, timeout=10)
        self.assertTrue(result.stdout, 'Falta el informe de las hijas obligatorias.')
        self.assertIn('H01', [item['id'] for item in json.loads(result.stdout)['errors']])


class DependencyCommandTests(unittest.TestCase):
    failureException = failure_for(
        'Cambió el resultado de la consulta de dependencias.',
        'Una entrada inválida o una consulta fallida debe bloquear la preparación.',
        'Revisá la entrada y la salida de make -s -C .github/quality verify-issue-dependencies.')

    def test_invalid_or_disallowed_references_cannot_leak_or_start_a_request(self):
        for reference, expected in (
                ('#0', 'reference'), ('../other#42', 'reference'),
                ('not-visible/restricted#23', 'forbidden'), ('a/b#10?token=hidden', 'reference'),
                ('https://github.com/a/b/issues/12/comments', 'reference'),
                ('https://example.org/a/b/issues/23', 'reference'), ('#4\n#5', 'reference')):
            with self.subTest(reference=reference):
                command = ['make', '-s', '-C', ROOT, 'verify-issue-dependencies']
                result = subprocess.run(command, input=reference, capture_output=True,
                                        text=True, timeout=10, env={'PATH': os.environ['PATH'], 'GITHUB_REPOSITORY': 'a/b'})
                self.assertTrue(result.stdout, 'Falta el resultado del control de dependencias.')
                report = json.loads(result.stdout)
                self.assertNotEqual(result.returncode, 0)
                self.assertEqual(report['check'], 'verify-issue-dependencies')
                self.assertFalse(report['ok'])
                self.assertEqual(report['errors'][0]['code'], expected)
                self.assertTrue(report['errors'][0]['correction'])
                for secret in ('not-visible', 'restricted', 'hidden', 'example.org'):
                    self.assertNotIn(secret, result.stdout + result.stderr)


def tree():
    """Use the published example plus two deliveries sharing an external dependency."""
    return {
        'team/editor#100': issue_data(100, kind='epic', state='open', reason=None),
        'team/editor#101': issue_data(101, dependencies='team/export#12'),
        'team/editor#102': issue_data(102, dependencies='https://github.com/team/export/issues/12'),
        'team/export#12': issue_data(12),
    }


class ReferenceTests(unittest.TestCase):
    failureException = failure_for(
        'La referencia de una tarea se resolvió de forma incorrecta.',
        'El control podría verificar otra tarea o un destino sin permiso.',
        'Comprobá el repositorio y el número en .github/quality/references.py.')

    def test_malformed_dependencies_are_rejected_before_network_access(self):
        for value in ('../repo#14', 'team/..#3', 'team/.#1', '-team/editor#2', 'team空/repo#12',
                      'team/editor#1١', '#1' + '0' * 5000, 'https://github.com/team/../issues/33'):
            with self.subTest(reference=value[:30]):
                report = evaluate(issue_data(1, dependencies=value)['body'])[1]
                self.assertIn('Dependencias', {error['id'] for error in report['errors']})

    def test_missing_github_client_blocks_the_query_without_traceback(self):
        with tempfile.TemporaryDirectory() as folder:
            (Path(folder) / 'python3').symlink_to(sys.executable)
            command = [shutil.which('make'), '-s', '-C', ROOT, 'verify-issue-dependencies']
            # The isolated PATH hides gh. Keep the same Python libraries as the caller.
            env = {'PATH': folder, 'GITHUB_REPOSITORY': 'a/b', 'PYTHONPATH': os.pathsep.join(sys.path)}
            result = subprocess.run(command, input='#42', capture_output=True, text=True, timeout=10, env=env)
            self.assertTrue(result.stdout, 'No se explicó cómo consultar las dependencias.')
            report = json.loads(result.stdout)
            self.assertFalse(report['ok'])
            self.assertEqual(report['errors'][0]['code'], 'client')
            self.assertNotIn('Traceback', result.stderr)


class IssueArchive:
    """Inject only the external HTTP boundary, with the same REST paths as the live run."""

    def __init__(self):
        self.items = tree()
        self.calls = []
        self.links = {}

    def read(self, path):
        self.calls.append(path)
        if path in self.links:
            return self.links[path]
        route, team, project, category, number = path.split('/')
        if route != 'repos' or category != 'issues':
            raise AssertionError(
                'ERROR: La consulta de dependencias apunta a una ruta inesperada. '
                'POR QUÉ: Consultar una ruta ajena al caso invalida el resultado. '
                'CÓMO: Contrastá la consulta con las relaciones de .github/quality/tests/test_dependencies.py.')
        key = f'{team}/{project}#{number}'
        if key not in self.items:
            raise GitHubError('access', 404)
        return dict(self.items[key], repository_url=f'https://api.github.com/repos/{team}/{project}')

    def inspect(self, allowed=('team/export',)):
        return inspect('#100', 'team/editor', allowed, read=self.read)


class DependencyGraphTests(unittest.TestCase):
    failureException = failure_for(
        'El estado calculado de las dependencias difiere del esperado.',
        'Un ciclo, una tarea abierta o una clausura indebida cambian la preparación.',
        'Seguí la relación indicada desde la raíz en .github/quality/dependencies.py.')

    def test_issue_numbers_in_the_graph_are_positive_integers(self):
        archive = IssueArchive()
        confirmed = archive.inspect()
        self.assertEqual(confirmed.errors, [])
        for value in ('102', 102.0, True, None, 0, -1):
            with self.subTest(value=value):
                archive.items['team/editor#102']['number'] = value
                errors = archive.inspect().errors
                self.assertIn(('H02', 'incomplete'), {(error['id'], error['code']) for error in errors})
                archive.items['team/editor#102']['number'] = 102
                self.assertEqual(archive.inspect(), confirmed)

    def test_shared_delivery_checked_once_then_rejected_and_recovered(self):
        archive = IssueArchive()
        original = archive.inspect()
        self.assertEqual(original.errors, [])
        self.assertEqual(set(original.issues), set(archive.items))
        self.assertEqual(len(archive.calls), 4)
        del archive.items['team/export#12']
        failed = archive.inspect()
        self.assertEqual([error['code'] for error in failed.errors], ['access'])
        self.assertEqual(failed.errors[0]['id'], 'H01/B01')
        self.assertEqual(failed.errors[0]['status'], 404)
        self.assertNotIn('team/export', json.dumps(failed.errors))
        archive.items['team/export#12'] = issue_data(12)
        self.assertEqual(archive.inspect(), original)

    def test_closed_is_not_enough_for_a_cancelled_or_unverified_child(self):
        for change, code in (({'state_reason': 'not_planned'}, 'discarded'),
                             ({'state_reason': 'duplicate'}, 'discarded'),
                             ({'state_reason': None}, 'unconfirmed'),
                             ({'state': 'open', 'state_reason': 'reopened'}, 'open')):
            with self.subTest(change=change):
                archive = IssueArchive()
                archive.items['team/editor#101'].update(change)
                result = archive.inspect()
                self.assertIn(('H01', code), {(item['id'], item['code']) for item in result.errors})

    def test_missing_evidence_box_in_a_completed_dependency_is_localized(self):
        archive = IssueArchive()
        dependency = archive.items['team/export#12']
        dependency['body'] = dependency['body'].replace('[x] **D02', '[ ] **D02')
        self.assertIn('H01/B01/D02', {item['id'] for item in archive.inspect().errors})

    def test_private_reference_is_not_requested_or_echoed_without_permission(self):
        archive = IssueArchive()
        graph = archive.inspect(allowed=())
        self.assertTrue(graph.errors)
        self.assertEqual({item['code'] for item in graph.errors}, {'forbidden'})
        self.assertNotIn('team/export', str(archive.calls))
        self.assertNotIn('team/export', json.dumps(graph.errors))
        self.assertEqual(len(archive.calls), 3)

    def test_cycles_and_self_references_are_reported_even_when_aliases_differ(self):
        for target in ('team/editor#100', 'TEAM/Editor#101', 'https://github.com/team/export/issues/12'):
            with self.subTest(target=target):
                archive = IssueArchive()
                archive.items['team/export#12'] = issue_data(12, dependencies=target)
                result = archive.inspect()
                self.assertIn('cycle', {item['code'] for item in result.errors})
                self.assertEqual(len(archive.calls), 4)

    def test_native_relations_cannot_hide_a_dependency_not_listed_in_markdown(self):
        archive = IssueArchive()
        archive.items['team/editor#100']['sub_issues_summary']['total'] = 2
        archive.links['repos/team/editor/issues/100/sub_issues?per_page=100&page=1'] = [
            {'repository_url': 'https://api.github.com/repos/team/editor', 'number': number}
            for number in (101, 102)]
        archive.items['team/editor#102']['issue_dependencies_summary']['total_blocked_by'] = 1
        archive.links['repos/team/editor/issues/102/dependencies/blocked_by?per_page=100&page=1'] = [
            {'repository_url': 'https://api.github.com/repos/team/editor', 'number': 103}]
        archive.items['team/editor#103'] = issue_data(103, reason='not_planned')
        result = archive.inspect()
        self.assertEqual([error['code'] for error in result.errors], ['discarded'])
        self.assertEqual(len(result.issues), 5)
        self.assertEqual(len(archive.calls), 7)

    def test_missing_relationships_cannot_be_reported_as_an_empty_success(self):
        for update in (
                {'sub_issues_summary': {'total': 1}},
                {'sub_issues_summary': {'total': 'unknown'}},
                {'issue_dependencies_summary': {'total_blocked_by': 2}},
                {'issue_dependencies_summary': 'restricted'}):
            with self.subTest(update=update):
                archive = IssueArchive()
                archive.items['team/editor#100'].update(update)
                for key in ('sub_issues', 'dependencies/blocked_by'):
                    archive.links[f'repos/team/editor/issues/100/{key}?per_page=100&page=1'] = []
                result = archive.inspect()
                self.assertIn('incomplete', [item['code'] for item in result.errors])

    def test_inaccessible_native_rows_are_not_echoed_or_dereferenced(self):
        for value in ({}, None, {'repository_url': None}, {'repository_url': 'other/secret', 'number': 12}):
            with self.subTest(value=value):
                archive = IssueArchive()
                archive.items['team/editor#100']['sub_issues_summary']['total'] = 1
                archive.links['repos/team/editor/issues/100/sub_issues?per_page=100&page=1'] = [value]
                result = archive.inspect()
                self.assertIn('incomplete', [item['code'] for item in result.errors])
                self.assertNotIn('other/secret', str(result.errors))

    def test_moved_or_incorrect_issue_does_not_supply_another_delivery(self):
        for override in ({'number': 55}, {'pull_request': {}}, {'repository_url': 'https://api.github.com/repos/a/b'}):
            with self.subTest(override=override):
                archive = IssueArchive()

                def get_issue(path):
                    data = archive.read(path)
                    if path == 'repos/team/editor/issues/102':
                        data.update(override)
                    return data

                result = inspect('#100', 'team/editor', ('team/export',), read=get_issue)
                expected = 'pull_request' if 'pull_request' in override else 'incomplete'
                self.assertIn(('H02', expected), {(item['id'], item['code']) for item in result.errors})

    def test_incomplete_graph_does_not_pass_when_mandatory_section_removed(self):
        for match, replacement, identifier in (
                ('**Dependencias** · Ninguna', '', 'Dependencias'),
                ('## Tareas de la épica', '## Notas', 'Hijas')):
            with self.subTest(match=match):
                archive = IssueArchive()
                root = archive.items['team/editor#100']
                root['body'] = root['body'].replace(match, replacement)
                result = archive.inspect()
                self.assertIn(identifier, [item['id'] for item in result.errors])

    def test_oversized_native_page_is_not_a_valid_list_even_if_the_total_matches(self):
        archive = IssueArchive()
        archive.items['team/editor#100']['sub_issues_summary']['total'] = 101
        path = 'repos/team/editor/issues/100/sub_issues?per_page=100&page='
        entries = [{'repository_url': 'https://api.github.com/repos/team/editor', 'number': number}
                   for number in range(101, 202)]
        for number in range(103, 202):
            archive.items[f'team/editor#{number}'] = issue_data(number)
        archive.links[path + '1'], archive.links[path + '2'] = entries, []
        rejected = archive.inspect()
        self.assertEqual([(item['id'], item['code']) for item in rejected.errors], [('Hijas', 'incomplete')])
        self.assertNotIn(path + '2', archive.calls)
        self.assertNotIn('repos/team/editor/issues/103', archive.calls)
        archive.links[path + '1'], archive.links[path + '2'] = entries[:100], entries[100:]
        self.assertEqual(archive.inspect().errors, [])

    def test_incomplete_native_children_preserve_declared_and_other_native_findings(self):
        for cause in ('incomplete', 'access'):
            with self.subTest(cause=cause):
                archive = IssueArchive()
                root = archive.items['team/editor#100']
                root['sub_issues_summary']['total'] = 2
                root['issue_dependencies_summary']['total_blocked_by'] = 1
                child_path = 'repos/team/editor/issues/100/sub_issues?per_page=100&page=1'
                blocker_path = 'repos/team/editor/issues/100/dependencies/blocked_by?per_page=100&page=1'
                repository = 'https://api.github.com/repos/team/editor'
                archive.links[child_path] = [{'repository_url': repository, 'number': number}
                                             for number in ('102', 103)]
                archive.links[blocker_path] = [{'repository_url': repository, 'number': 104}]
                for number in (102, 103, 104):
                    archive.items[f'team/editor#{number}'] = issue_data(number, reason='not_planned')

                def read(path):
                    if path == child_path and cause == 'access':
                        raise GitHubError('access', 404)
                    return archive.read(path)

                report = inspect('#100', 'team/editor', ('team/export',), read=read)
                findings = {(item['id'], item['code']) for item in report.errors}
                self.assertIn(('Hijas', cause), findings)
                self.assertIn(('H02', 'discarded'), findings)
                self.assertIn(('B01', 'discarded'), findings)
                if cause == 'incomplete':
                    self.assertIn(('H03', 'discarded'), findings)
                for number in (102, 103, 104):
                    archive.items[f'team/editor#{number}'] = issue_data(number)
                archive.links[child_path][0]['number'] = 102
                self.assertEqual(archive.inspect().errors, [])

    def test_native_pagination_must_advance_and_report_unreadable_second_page(self):
        archive = IssueArchive()
        archive.items['team/editor#100']['sub_issues_summary']['total'] = 101
        path = 'repos/team/editor/issues/100/sub_issues?per_page=100&page='
        archive.links[path + '1'] = [
            {'repository_url': 'https://api.github.com/repos/team/editor', 'number': number}
            for number in range(101, 201)]
        archive.links[path + '2'] = archive.links[path + '1']
        result = archive.inspect()
        self.assertIn('incomplete', [item['code'] for item in result.errors])
        self.assertNotIn(path + '3', archive.calls)

    def test_reject_unknown_state_before_considering_its_fields_successful(self):
        archive = IssueArchive()
        archive.items['team/editor#101']['state'] = None
        self.assertIn('unconfirmed', [item['code'] for item in archive.inspect().errors])


class GitHubBoundaryTests(unittest.TestCase):
    failureException = failure_for(
        'La respuesta de GitHub se interpretó de forma incorrecta.',
        'Una consulta incompleta no permite acreditar las relaciones.',
        'Revisá el estado y la paginación en .github/quality/github_api.py.')

    def test_status_precedes_body_and_transport_details_stay_private(self):
        for status, header, code in (
                (400, '', 'rejected'), (401, '', 'access'), (403, '', 'access'), (404, '', 'access'),
                (403, 'X-RateLimit-Remaining: 0', 'limit'), (429, '', 'limit'), (503, '', 'unavailable')):
            with self.subTest(status=status, header=header):
                raw = (f'HTTP/2.0 {status} Test\r\n{header}\r\n\r\n'
                       '{"message":"timeout private-detail", "token":"sample-secret"}').encode()
                with self.assertRaises(GitHubError) as caught:
                    response_data(raw, 1)
                self.assertEqual((caught.exception.code, caught.exception.status), (code, status))
                self.assertNotIn('private-detail', str(caught.exception))
                self.assertNotIn('sample-secret', str(caught.exception))

    def test_read_success_failure_without_http_status_and_invalid_json(self):
        content = b'HTTP/2.0 200 OK\r\nContent-Type: application/json\r\n\r\n'
        self.assertEqual(response_data(content + b'{"state":"open"}', 0), {'state': 'open'})
        for raw, exit_code, expected in ((content + b'{', 0, 'incomplete'),
                                         (b'', 1, 'unavailable'), (b'', 0, 'incomplete')):
            with self.subTest(exit_code=exit_code, expected=expected):
                with self.assertRaises(GitHubError) as caught:
                    response_data(raw, exit_code)
                self.assertEqual(caught.exception.code, expected)

    def test_incomplete_access_on_one_branch_preserves_other_results(self):
        for code in ('access', 'timeout', 'rejected', 'unavailable', 'limit', 'incomplete'):
            with self.subTest(code=code):
                archive = IssueArchive()

                def read(path):
                    if path == 'repos/team/editor/issues/101':
                        raise GitHubError(code)
                    return archive.read(path)

                result = inspect('#100', 'team/editor', ('team/export',), read=read)
                self.assertEqual([item['code'] for item in result.errors], [code])
                self.assertEqual(set(result.issues), set(archive.items) - {'team/editor#101'})
                self.assertTrue(result.errors[0]['correction'])

    def test_native_page_turn_and_omitted_counts(self):
        archive = IssueArchive()
        root = archive.items['team/editor#100']
        del root['sub_issues_summary']
        path = 'repos/team/editor/issues/100/sub_issues?per_page=100&page='
        items = [{'repository_url': 'https://api.github.com/repos/team/editor', 'number': index}
                 for index in range(101, 202)]
        archive.links[path + '1'], archive.links[path + '2'] = items[:100], items[100:]
        for number in range(103, 202):
            archive.items[f'team/editor#{number}'] = issue_data(number)
        result = archive.inspect()
        self.assertEqual(set(result.issues), set(archive.items))
        self.assertEqual(result.errors, [])
        self.assertEqual(len(archive.calls), len(archive.items) + 2)


class TraceabilityTests(unittest.TestCase):
    failureException = failure_for(
        'El control perdió la referencia o la causa del bloqueo.',
        'Sin una referencia precisa no es posible reparar la dependencia.',
        'Verificá la ruta de la relación y el ID informado en .github/quality/dependencies.py.')

    def test_code_indentation_cannot_prove_readiness_or_delivery(self):
        for indent, valid in (('', True), ('   ', True), ('    ', False), ('\t', False)):
            body = issue_data(1)['body'].replace('- [x] **R0', f'{indent}- [x] **R0')
            for check in ('readiness', 'checklist'):
                with self.subTest(indent=indent, check=check):
                    completed = subprocess.run(
                        ['make', '-s', '-C', ROOT, f'verify-issue-{check}'], input=body,
                        text=True, capture_output=True, timeout=10)
                    report = json.loads(completed.stdout)
                    self.assertEqual(report['ok'], valid)
                    if not valid:
                        self.assertTrue({'R01', 'R02', 'R03'} <= {error['id'] for error in report['errors']})

    def test_invalid_references_do_not_renumber_later_blockers(self):
        archive = IssueArchive()
        archive.items['team/editor#100'] = issue_data(100, dependencies='#0, #0, #101')
        archive.items['team/editor#101'] = issue_data(101, reason='not_planned')
        self.assertEqual([(item['id'], item['code']) for item in archive.inspect().errors],
                         [('B01', 'reference'), ('B02', 'reference'), ('B03', 'discarded')])

    def test_aliases_preserve_the_original_position_of_every_later_child(self):
        archive = IssueArchive()
        root = archive.items['team/editor#100']
        root['body'] = root['body'].replace('- [x] #102',
            '- [x] https://github.com/team/editor/issues/101 · Repetir el control.\n- [ ] #102')
        archive.items['team/editor#102']['state_reason'] = 'not_planned'
        result = archive.inspect()
        self.assertEqual([item['id'] for item in result.errors], ['H03'])
        self.assertEqual(len(archive.calls), 4)
        completed = subprocess.run(['make', '-s', '-C', ROOT, 'verify-issue-checklist'],
                                   input=root['body'], capture_output=True, text=True, timeout=10)
        self.assertIn('H03', [item['id'] for item in json.loads(completed.stdout)['errors']])

    def test_false_or_fractional_counts_cannot_suppress_native_relations(self):
        for key, label in [('sub_issues_summary', 'total'), ('issue_dependencies_summary', 'total_blocked_by')]:
            for count in (False, 0.0, -1, '0'):
                with self.subTest(key=key, count=count):
                    archive = IssueArchive()
                    archive.items['team/editor#100'] = issue_data(100)
                    archive.items['team/editor#100'][key] = {label: count}
                    route = 'sub_issues' if label == 'total' else 'dependencies/blocked_by'
                    archive.links[f'repos/team/editor/issues/100/{route}?per_page=100&page=1'] = [
                        {'repository_url': 'https://api.github.com/repos/team/editor', 'number': 101}]
                    archive.items['team/editor#101'] = issue_data(101, reason='not_planned')
                    result = archive.inspect()
                    self.assertEqual([error['code'] for error in result.errors], ['incomplete'])

    def test_invalid_child_row_preserves_later_positions(self):
        archive = IssueArchive()
        root = archive.items['team/editor#100']
        root['body'] = root['body'].replace('- [x] #101', '- [x] #0').replace('- [x] #102', '- [ ] #102')
        archive.items['team/editor#102']['state_reason'] = 'duplicate'
        self.assertIn(('H02', 'discarded'), {(item['id'], item['code']) for item in archive.inspect().errors})
        completed = subprocess.run(['make', '-s', '-C', ROOT, 'verify-issue-checklist'],
                                   input=root['body'], capture_output=True, text=True, timeout=10)
        self.assertIn('H02', {item['id'] for item in json.loads(completed.stdout)['errors']})

    def test_spaced_and_invalid_allowlist_entries(self):
        archive = IssueArchive()
        self.assertEqual(archive.inspect(allowed=('other/service', ' team/export ')).errors, [])
        calls = len(archive.calls)
        report = archive.inspect(allowed=('team/export', 'invalid'))
        self.assertEqual([item['code'] for item in report.errors], ['configuration'])
        self.assertEqual(calls, len(archive.calls))

    def test_missing_issue_description_requires_content(self):
        archive = IssueArchive()
        archive.items['team/editor#101']['body'] = None
        result = archive.inspect()
        self.assertIn('H01/Objetivo', [error['id'] for error in result.errors])
        self.assertIn('H01/Dependencias', [error['id'] for error in result.errors])

    def test_secondary_rate_limit_is_not_an_authorization_error(self):
        headers = b'HTTP/2.0 403 Forbidden\r\nRetry-After: 60\r\nX-RateLimit-Remaining: 4900\r\n\r\n'
        with self.assertRaises(GitHubError) as result:
            response_data(headers + b'{}', 1)
        self.assertEqual(result.exception.code, 'limit')

    def test_misindented_child_does_not_conceal_an_open_delivery_or_shift_rows(self):
        for number in (101, 102):
            with self.subTest(number=number):
                archive = IssueArchive()
                root = archive.items['team/editor#100']
                marker = f'- [x] #{number}'
                root['body'] = root['body'].replace(marker, '    ' + marker).replace('[x] #102', '[ ] #102')
                archive.items['team/editor#102'] = issue_data(102, state='open', reason='reopened')
                result = archive.inspect()
                errors = {(error['id'], error['code']) for error in result.errors}
                self.assertIn(('Hijas', 'invalid'), errors)
                self.assertIn(('H02', 'open'), errors)
                completed = subprocess.run(['make', '-s', '-C', ROOT, 'verify-issue-checklist'],
                                           input=root['body'], capture_output=True, text=True, timeout=10)
                self.assertIn('H02', {error['id'] for error in json.loads(completed.stdout)['errors']})

    def test_open_child_still_blocks_after_a_subheading_or_literal_comment(self):
        for before, after in (('\n### Segunda etapa\n', ''), (' <!-- nota', ' -->'), (' `<!--`', ' `-->`')):
            with self.subTest(before=before):
                archive = IssueArchive()
                reference = archive.items['team/editor#100']
                reference['body'] = reference['body'].replace('al guardar.', 'al guardar.' + before).replace(
                    'desde el editor.', 'desde el editor.' + after)
                archive.items['team/editor#102'] = issue_data(102, state='open', reason=None)
                self.assertIn(('H02', 'open'), {(item['id'], item['code']) for item in archive.inspect().errors})

    def test_malformed_rows_preserve_references_and_block_their_delivery(self):
        for marker in ('- [ ]', '- [] ', '- [✓] ', '- '):
            with self.subTest(marker=marker):
                archive = IssueArchive()
                root = archive.items['team/editor#100']
                root['body'] = root['body'].replace('- [x] #101', marker + '#101')
                archive.items['team/editor#101'] = issue_data(101, reason='not_planned')
                archive.items['team/editor#102'] = issue_data(102, state='open', reason=None)
                errors = {(item['id'], item['code']) for item in archive.inspect().errors}
                self.assertTrue({('H01', 'discarded'), ('H02', 'open'), ('Hijas', 'invalid')} <= errors)

    def test_extra_malformed_boxes_block_a_closed_dependency(self):
        for heading, item in (('## Implementación', 'I02'), ('## Preparación · Definition of Ready', 'R04')):
            with self.subTest(item=item):
                archive = IssueArchive()
                child = archive.items['team/editor#101']
                child['body'] = child['body'].replace(heading, heading + f'\n- [ ]**{item}** Verificar la salida.')
                self.assertIn('H01/' + item, {error['id'] for error in archive.inspect().errors})
