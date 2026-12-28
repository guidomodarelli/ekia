"""Check evidence from independently supplied delivery data, including negative controls."""
import copy
from functools import cache
import hashlib
import json
import subprocess
import unittest

from test_templates import ROOT, example

ACCEPTANCE = 'verify-acceptance-criteria'
EVIDENCE = 'verify-issue-evidence'
REPOSITORY = 'example/editor'
REVISION = 'b' * 40
EARLIER = 'a' * 40
SOURCE = 'src/timing.py'
TEST = 'tests/test_timing.py'
REVIEWER = 'Equipo de control editorial'
OTHER = 'confidencial'
CHECKS = {
    'read': ('positive', ['CA01', 'V01'], '0,1 y 0,6 segundos'),
    'reject': ('negative', ['CA02', 'V02'], 'El dato negativo se rechaza'),
    'preserve': ('edge', ['CA02', 'V02'], 'El archivo conserva sus bytes'),
    'retry': ('integration', ['CA03', 'V03'], 'Se recuperan dos palabras'),
    'repeat': ('regression', ['CA03', 'V03'], 'La repetición conserva dos palabras'),
    'inspection': ('inspection', ['R01', 'R02', 'R03', 'I01', 'V04', 'D01', 'D02', 'D03', 'D04', 'D05'],
                   'Archivo, reglas, integración y cobertura comprobados'),
}


def digest(data):
    return hashlib.sha256(data.encode()).hexdigest()


@cache
def prepare(body):
    status, report = execute('issue-contract', body)
    if status:
        raise AssertionError('El caso sintético no cumplió las condiciones de preparación.')
    return report['contract']


def bind_snapshot(request):
    """Record two synthetic attestations before mutating the independent data in a test."""
    checksum = digest(json.dumps(request['current'], sort_keys=True, ensure_ascii=False, separators=(',', ':')))
    request['evidence']['snapshot'] = checksum
    request['evidence']['review']['snapshot'] = checksum
    return request


def sample():
    """Represent a synthetic bundle, never a real assertion of approval."""
    body = example().replace('[ ]', '[x]')
    files = {SOURCE: digest('Lectura de tiempos'), TEST: digest('Pruebas de precisión')}
    address = f'https://github.com/{REPOSITORY}'
    runs, records, verdicts = {}, {}, {}
    for index, (name, (case, covers, value)) in enumerate(CHECKS.items(), 1):
        runs[name] = {'case': case, 'covers': list(covers),
                      'command': 'python3 -m unittest tests.test_timing.TestSave.test_' + name,
                      'date': '2026-01-01T11:00:00Z', 'expected': value, 'observed': value,
                      'result': 'passed', 'version': REVISION, 'files': files.copy(),
                      'link': f'{address}/actions/runs/{index}'}
        for point in covers:
            row = records.setdefault(point, {'implementation': 'Guardado con comprobación de tiempos',
                                              'files': [SOURCE, TEST], 'runs': []})
            row['runs'].append(name)
            verdicts[point] = 'approved'
    review = {'by': REVIEWER, 'version': REVISION, 'link': f'{address}/issues/23#issuecomment-99',
              'verdicts': verdicts}
    target = {'version': REVISION, 'subject': REPOSITORY + '#23'}
    current = {**target, 'kind': 'commit', 'runs': runs, 'files': files, 'contract': prepare(body).copy()}
    evidence = {**target, 'requirements': records, 'review': review}
    return bind_snapshot({'issue': body, 'current': current, 'evidence': evidence})


def execute(target, request):
    data = request if isinstance(request, str) else json.dumps(request, ensure_ascii=False)
    process = subprocess.run(['make', '-s', '-C', ROOT, target], input=data, text=True,
                             capture_output=True, timeout=15)
    if not process.stdout:
        raise AssertionError(f'Falta el informe de {target}.')
    return process.returncode, json.loads(process.stdout)


class EvidenceTests(unittest.TestCase):
    def assert_rejected(self, request, identifier, target=EVIDENCE):
        code, response = execute(target, request)
        self.assertEqual(code, 2)
        self.assertEqual(response['check'], target)
        self.assertFalse(response['ok'])
        self.assertIn(identifier, {row['id'] for row in response['errors']})
        self.assertTrue(all(row['reason'] and row['correction'] for row in response['errors']))
        self.assertNotIn(OTHER, json.dumps(response))

    def test_verified_omission_and_recovery_per_criterion_and_verifier(self):
        valid = sample()
        for target in (ACCEPTANCE, EVIDENCE):
            with self.subTest(target=target):
                code, report = execute(target, valid)
                self.assertEqual(code, 0)
                self.assertEqual(report['errors'], [])
                self.assertTrue(report['ok'])
                self.assertEqual(report['check'], target)
                self.assertIn('CA02', report['verified'])
                for point in ('CA01', 'CA02', 'CA03', 'V01', 'V02', 'V03'):
                    invalid = copy.deepcopy(valid)
                    del invalid['evidence']['requirements'][point]
                    self.assert_rejected(invalid, point, target)
                self.assertEqual(execute(target, valid), (code, report))
        self.assertEqual(valid, sample())

    def test_empty_link_stale_capture_and_omitted_failure_do_not_pass(self):
        for target in (ACCEPTANCE, EVIDENCE):
            for fault in ('link', 'version', 'failure'):
                with self.subTest(target=target, fault=fault):
                    request = sample()
                    runs = request['current']['runs']
                    if fault == 'link':
                        runs['reject']['link'] = ''
                    elif fault == 'version':
                        runs['reject'].update(version=EARLIER,
                                              link=f'https://github.com/{REPOSITORY}/blob/{EARLIER}/capture.png')
                    else:
                        runs['extra'] = dict(runs['reject'], result='failed', observed=OTHER,
                                             link=f'https://github.com/{REPOSITORY}/actions/runs/800')
                    self.assert_rejected(request, 'CA02', target)

    def test_an_unreported_failure_cannot_disappear_by_removing_its_row(self):
        request = sample()
        request['current']['runs']['preserve']['result'] = 'failed'
        for point in ('CA02', 'V02'):
            request['evidence']['requirements'][point]['runs'].remove('preserve')
        self.assert_rejected(request, 'CA02')

    def test_all_requirements_have_evidence_even_outside_acceptance(self):
        for point in ('R01', 'I01', 'V04', 'D05'):
            with self.subTest(point=point):
                request = sample()
                del request['evidence']['requirements'][point]
                self.assertEqual(execute(ACCEPTANCE, request)[0], 0)
                self.assert_rejected(request, point)

    def test_no_point_can_be_approved_without_its_implementation_files_tests_and_verdict(self):
        for key, value in (('implementation', ''), ('implementation', '<completar>'),
                           ('files', []), ('files', ['untracked.py']), ('files', [SOURCE, SOURCE]),
                           ('files', [SOURCE]), ('runs', ['read', 'read'])):
            with self.subTest(key=key, value=value):
                request = sample()
                request['evidence']['requirements']['CA01'][key] = value
                self.assert_rejected(request, 'CA01')
        for value in ('changes_requested', 'pending', True, ''):
            with self.subTest(verdict=value):
                request = sample()
                request['evidence']['review']['verdicts']['I01'] = value
                self.assert_rejected(request, 'I01')

    def test_a_review_must_match_the_assigned_person_and_version(self):
        for key, value in (('version', EARLIER), ('by', 'Equipo de transcripción'),
                           ('by', OTHER), ('by', ''), ('link', ''),
                           ('link', 'https://github.com/example/editor/issues/400#issuecomment-1')):
            with self.subTest(key=key, value=value):
                request = sample()
                request['evidence']['review'][key] = value
                self.assert_rejected(request, 'Revisa')

    def test_the_delivered_subject_and_revision_are_independently_compared(self):
        for field, value in (('version', 'main'), ('version', EARLIER), ('subject', 'example/editor#35')):
            with self.subTest(field=field):
                request = sample()
                request['evidence'][field] = value
                self.assert_rejected(request, 'Entrega', ACCEPTANCE)
        for version in ('main', 'a123450', '', '0' * 40):
            with self.subTest(version=version):
                request = sample()
                self.update_version(request, version)
                self.assert_rejected(request, 'Entrega')

    @staticmethod
    def update_version(request, version):
        request['current']['version'] = request['evidence']['version'] = version
        request['evidence']['review']['version'] = version
        for run in request['current']['runs'].values():
            run['version'] = version
        bind_snapshot(request)

    def test_content_version_is_also_bound_to_the_delivered_bytes(self):
        request = sample()
        request['current']['kind'] = 'content'
        self.update_version(request, 'v3')
        self.assertEqual(execute(EVIDENCE, request)[0], 0)
        request['current']['files'][SOURCE] = digest('Entrega distinta bajo el mismo nombre')
        self.assert_rejected(request, 'CA01')

    def test_missing_or_misleading_test_output_is_never_a_pass(self):
        for key, value in (('command', ''), ('date', 'ayer'), ('date', '2026-02-30T00:00:00Z'),
                           ('date', '2026-02-11'), ('date', '2999-01-01T00:00:00Z'),
                           ('result', True), ('expected', ''), ('observed', 'otro resultado'),
                           ('files', {SOURCE: digest('Otra entrega')}), ('case', 'unknown')):
            with self.subTest(key=key):
                request = sample()
                request['current']['runs']['reject'][key] = value
                self.assert_rejected(request, 'CA02', ACCEPTANCE)

    def test_external_unversioned_or_mismatched_artifacts_are_rejected(self):
        base = f'https://github.com/{REPOSITORY}'
        for link in (' ', 'file:///local.png', 'https://other.example.org/runs/1', 'http://github.com/',
                     base + '/blob/main/capture.png', base + '/blob/' + EARLIER + '/capture.png',
                     base + '/actions/runs/1?key=' + OTHER, base + '/issues/24#issuecomment-2',
                     base + '/blob/' + REVISION + '/../file', base + '/actions/runs/0'):
            with self.subTest(link=link):
                request = sample()
                request['current']['runs']['preserve']['link'] = link
                self.assert_rejected(request, 'CA02')
        valid = sample()
        valid['current']['runs']['preserve']['link'] = base + '/blob/' + REVISION + '/samples/capture.png'
        bind_snapshot(valid)
        self.assertEqual(execute(EVIDENCE, valid)[0], 0)

    def test_each_verifier_has_to_exercise_the_criterion_it_claims(self):
        request = sample()
        request['current']['runs']['read']['covers'].remove('V01')
        request['current']['runs']['retry']['covers'].append('V01')
        request['evidence']['requirements']['V01']['runs'] = ['retry']
        self.assert_rejected(request, 'V01', ACCEPTANCE)

    def test_each_required_test_family_must_be_observed(self):
        for name in ('read', 'reject', 'preserve', 'retry', 'repeat'):
            with self.subTest(case=name):
                request = sample()
                request['current']['runs'][name]['case'] = 'inspection'
                self.assert_rejected(request, 'Pruebas')

    def test_an_unmapped_failure_or_a_foreign_point_cannot_be_ignored(self):
        for covers in ([], ['CA99'], [OTHER], ['CA01', 'CA01']):
            with self.subTest(covers=covers):
                request = sample()
                request['current']['runs']['unused'] = dict(request['current']['runs']['read'],
                                                            result='failed', covers=covers)
                self.assert_rejected(request, 'Pruebas')

    def test_ambiguous_duplicate_fields_and_invalid_json_never_hide_a_failure(self):
        data = json.dumps(sample())
        duplicate = data.replace('"result": "passed"', '"result": "failed", "result": "passed"', 1)
        for value in (duplicate, '{', '{}', 'null', '[]', '', '{"issue":NaN}', '[' * 2000):
            with self.subTest(prefix=value[:20]):
                self.assert_rejected(value, 'Informe')

    def test_missing_or_wrong_document_sections_fail_with_a_safe_correction(self):
        for section, key in ((None, 'current'), (None, 'evidence'), (None, 'issue'), ('current', 'runs'),
                             ('evidence', 'review'), ('evidence', 'requirements'), ('review', 'verdicts')):
            for bad in (None, [OTHER]):
                with self.subTest(section=section, key=key, value=bad):
                    request = sample()
                    parent = request if section is None else request[section] if section != 'review' else request['evidence']['review']
                    parent[key] = bad
                    self.assert_rejected(request, 'Informe')

    def test_all_record_and_verdict_identifiers_belong_to_the_current_task(self):
        for location in ('requirements', 'verdicts'):
            with self.subTest(location=location):
                request = sample()
                evidence = request['evidence']
                rows = evidence['requirements'] if location == 'requirements' else evidence['review']['verdicts']
                rows[OTHER] = rows['CA01']
                self.assert_rejected(request, 'Informe')

    def test_run_name_and_shape_must_be_unambiguous_without_leaking_values(self):
        for value in (None, [OTHER], 12, OTHER):
            with self.subTest(value=value):
                request = sample()
                request['current']['runs']['read'] = value
                self.assert_rejected(request, 'Pruebas')
        request = sample()
        request['current']['runs'][''] = request['current']['runs'].pop('read')
        for point in ('CA01', 'V01'):
            request['evidence']['requirements'][point]['runs'] = ['']
        self.assert_rejected(request, 'Pruebas')

    def test_unchecked_input_files_cannot_be_absent_from_the_entire_report(self):
        request = sample()
        request['current']['files']['another.py'] = digest('Cambio nuevo sin revisar')
        self.assert_rejected(request, 'Archivos')

    def test_context_and_headers_may_not_supply_credentials_as_artifact_urls(self):
        for link in ('https://github.com/login/editor/actions/runs/1',
                     'https://github.com@example.com/editor/actions/runs/1',
                     'https://github.com/example/editor/blob/' + REVISION + '/%2e%2e/file',
                     'https://github.com/example/editor/blob/' + REVISION + '/capture.png%0A',
                     'https://github.com/example/editor/blob/' + REVISION + '/capture%3Ftoken=' + OTHER):
            with self.subTest(link=link):
                request = sample()
                request['current']['runs']['read']['link'] = link
                self.assert_rejected(request, 'CA01')

    def test_one_verified_commit_can_cover_a_closed_epic_with_visible_children(self):
        request = sample()
        request['issue'] = example('epic').replace('[ ]', '[x]')
        request['current']['contract'] = prepare(request['issue']).copy()
        review = request['evidence']['review']
        review['by'] = next(line.split(' · ', 1)[1] for line in request['issue'].splitlines()
                            if line.startswith('**Revisa**'))
        self.assert_rejected(request, 'H01')
        for child in ('H01', 'H02'):
            request['current']['runs']['inspection']['covers'].append(child)
            request['evidence']['requirements'][child] = copy.deepcopy(request['evidence']['requirements']['I01'])
            review['verdicts'][child] = 'approved'
        bind_snapshot(request)
        code, report = execute(EVIDENCE, request)
        self.assertEqual(code, 0)
        self.assertIn('H02', report['verified'])

    def test_the_same_identifier_cannot_hide_a_different_requirement_or_scope(self):
        for original, replacement, expected in (
                ('Un tiempo negativo', 'Un tiempo posterior al final', 'CA02'),
                ('Validar los tiempos antes', 'Verificar las palabras antes', 'I01'),
                ('Enviar −1', 'Enviar −400', 'V02'),
                ('Guardado y lectura local', 'Guardado y lectura remota', 'Alcance')):
            with self.subTest(point=expected):
                request = sample()
                self.assertIn(original, request['issue'])
                request['issue'] = request['issue'].replace(original, replacement)
                self.assert_rejected(request, expected)
        request = sample()
        request['issue'] = request['issue'].replace('[x] **CA01', '[ ] **CA01')
        self.assertEqual(execute(EVIDENCE, request)[0], 0)

    def test_a_failed_run_is_visible_even_if_it_was_not_classified_as_acceptance(self):
        request = sample()
        request['current']['runs']['inspection']['result'] = 'failed'
        self.assert_rejected(request, 'Pruebas', ACCEPTANCE)

    def assert_reused_receipt_rejected(self, request):
        code, report = execute(EVIDENCE, bind_snapshot(request))
        self.assertEqual(code, 2)
        self.assertEqual(report['verified'], [])
        self.assertEqual([(row['id'], row['reason']) for row in report['errors']],
                         [('Revisa', 'El dictamen repite la prueba de la implementación.')])

    def test_the_review_link_is_independent_of_the_authors_test_artifact(self):
        request = sample()
        request['current']['runs']['read']['link'] = request['evidence']['review']['link']
        self.assert_reused_receipt_rejected(request)

    def test_a_result_for_an_unrelated_row_cannot_supply_a_missing_test_category(self):
        request = sample()
        runs = request['current']['runs']
        runs['read']['case'], runs['inspection']['case'] = 'inspection', 'positive'
        self.assert_rejected(request, 'CA01')

    def test_contract_records_fields_and_rows_without_revealing_private_text(self):
        body = example().replace('una transcripción', OTHER)
        code, report = execute('issue-contract', body)
        self.assertEqual(code, 0)
        self.assertTrue(report['ok'])
        self.assertNotIn(OTHER, json.dumps(report))
        self.assertEqual(report['contract']['CA02'], digest(next(line[6:] for line in body.splitlines()
                                                                 if line.startswith('- [ ] **CA02'))))
        self.assertEqual(report['contract']['Prioridad'], digest('P0'))
        self.assertEqual(execute('issue-contract', body.replace('[ ]', '[x]')), (code, report))
        self.assert_rejected(body.replace('[x] **R03', '[ ] **R03'), 'R03', 'issue-contract')

    def test_review_cannot_alias_its_own_test_receipt_under_the_pull_route(self):
        request = sample()
        proof = request['evidence']['review']['link']
        request['current']['runs']['read']['link'] = proof
        request['evidence']['review']['link'] = proof.replace('/issues/', '/pull/')
        self.assert_reused_receipt_rejected(request)

    def test_a_missing_extreme_case_is_not_replaced_by_an_unrelated_inspection(self):
        request = sample()
        runs = request['current']['runs']
        runs['preserve']['case'] = 'negative'
        runs['inspection']['case'] = 'edge'
        self.assert_rejected(request, 'Pruebas')

    def test_extra_json_fields_cannot_hide_malformed_numeric_data(self):
        request = json.dumps(sample())
        for token in ('NaN', 'Infinity', '-Infinity'):
            with self.subTest(token=token):
                self.assert_rejected('{"count":' + token + ', ' + request[1:], 'Informe')

    def test_inspection_alone_cannot_connect_a_verifier_to_an_unrelated_run(self):
        request = sample()
        runs = request['current']['runs']
        records = request['evidence']['requirements']
        runs['read']['covers'].remove('V01')
        runs['inspection']['covers'].extend(['CA01', 'V01'])
        records['V01']['runs'] = ['inspection']
        records['CA01']['runs'].append('inspection')
        self.assert_rejected(request, 'V01', ACCEPTANCE)

    def test_a_review_cannot_claim_a_receipt_bound_to_another_delivery_repo(self):
        request = sample()
        request['evidence']['review']['link'] = 'https://github.com/another/editor/issues/23#issuecomment-7'
        self.assert_rejected(request, 'Revisa')

    def test_a_second_json_document_never_replaces_or_hides_an_execution(self):
        valid = sample()
        invalid = copy.deepcopy(valid)
        invalid['current']['runs']['read']['result'] = 'failed'
        for first, second in ((valid, invalid), (invalid, valid)):
            for target in (ACCEPTANCE, EVIDENCE):
                with self.subTest(target=target):
                    self.assert_rejected(json.dumps(first) + '\n' + json.dumps(second), 'Informe', target)

    def test_invalid_unicode_in_input_never_leaves_a_traceback(self):
        body = json.dumps(sample()).replace('CA02 ', 'CA02 ' + r'\ud800', 1)
        for target in (ACCEPTANCE, EVIDENCE):
            with self.subTest(target=target):
                self.assert_rejected(body, 'Informe', target)

    def test_file_references_and_versions_must_be_pinned(self):
        for version in ('main', 'LATEST', 'HEAD', 'develop', 'stable', 'trunk', 'next'):
            with self.subTest(version=version):
                request = sample()
                request['current']['kind'] = 'content'
                self.update_version(request, version)
                self.assert_rejected(request, 'Entrega')
        request = sample()
        request['current']['files'][SOURCE] = '0' * 64
        for run in request['current']['runs'].values():
            run['files'][SOURCE] = '0' * 64
        self.assert_rejected(request, 'Archivos')

    def test_blob_paths_require_valid_escapes_and_utf8(self):
        for suffix in ('%ZZ', '%FF', 'photo%'):
            with self.subTest(suffix=suffix):
                request = sample()
                request['current']['runs']['read']['link'] = (
                    f'https://github.com/{REPOSITORY}/blob/{REVISION}/sample/{suffix}.png')
                self.assert_rejected(request, 'CA01')

    def test_reusing_an_old_report_and_review_with_new_files_contract_or_runs_never_passes(self):
        for change in ('files', 'contract', 'runs'):
            with self.subTest(change=change):
                request = sample()
                request['current']['kind'] = 'content'
                self.update_version(request, 'v3')
                self.assertEqual(execute(EVIDENCE, request)[0], 0)
                original = copy.deepcopy(request['evidence'])
                if change == 'files':
                    value = digest('Otra implementación de tiempos')
                    request['current']['files'][SOURCE] = value
                    for run in request['current']['runs'].values():
                        run['files'][SOURCE] = value
                elif change == 'contract':
                    request['issue'] = request['issue'].replace('Un tiempo negativo', 'Un tiempo cero')
                    request['current']['contract'] = prepare(request['issue']).copy()
                else:
                    request['current']['runs']['read']['command'] = 'python3 -m unittest tests.test_another'
                self.assertEqual(request['evidence'], original)
                self.assert_rejected(request, 'Entrega')
                self.assert_rejected(request, 'Revisa', ACCEPTANCE)

    def test_an_independent_hash_of_the_snapshot_is_available_before_review(self):
        current = sample()['current']
        code, report = execute('issue-snapshot', current)
        self.assertEqual(code, 0)
        self.assertEqual(report['snapshot'], digest(json.dumps(current, sort_keys=True, ensure_ascii=False,
                                                             separators=(',', ':'))))
        self.assertEqual(execute('issue-snapshot', dict(reversed(list(current.items())))), (code, report))
        self.assert_rejected('{"files":{}, "files":{}}', 'Informe', 'issue-snapshot')

    def test_literal_commands_and_outputs_are_not_template_prose(self):
        for command, outcome in (('python3 check.py < issue.md > salida.json', '[]'),
                                  ('python3 check.py <issue.md', '<b>Hola</b>'),
                                  ('cat <<EOF | python3 check.py\nDatos\nEOF', '{}'),
                                  ("gh api x --template '{{.body}}'", '0')):
            with self.subTest(command=command):
                request = sample()
                request['current']['runs']['read'].update(command=command, expected=outcome, observed=outcome)
                bind_snapshot(request)
                self.assertEqual(execute(EVIDENCE, request)[0], 0)
        for blank in (' ', '\n', '<completar>', '...', '\u200b'):
            for field in ('command', 'expected'):
                with self.subTest(field=field, value=blank):
                    request = sample()
                    run = request['current']['runs']['read']
                    run[field] = blank
                    run['observed'] = run['expected']
                    self.assert_rejected(bind_snapshot(request), 'CA01')

    def test_only_commit_versions_ignore_hex_letter_case(self):
        for key in ('current', 'evidence', 'review', 'run'):
            with self.subTest(key=key):
                request = sample()
                sections = dict(request, review=request['evidence']['review'], run=request['current']['runs']['read'])
                sections[key]['version'] = REVISION.upper()
                self.assertEqual(execute(EVIDENCE, bind_snapshot(request))[0], 0)
        request = sample()
        request['current']['kind'] = 'content'
        self.update_version(request, 'v3')
        request['evidence']['review']['version'] = 'V3'
        self.assert_rejected(request, 'Revisa')
        self.update_version(request, REVISION)
        request['evidence']['version'] = REVISION.upper()
        self.assert_rejected(request, 'Entrega')

    def test_wrong_version_types_produce_an_actionable_error(self):
        for key, point in (('current', 'Entrega'), ('evidence', 'Entrega'), ('review', 'Revisa'), ('run', 'CA01')):
            with self.subTest(key=key):
                request = sample()
                sections = dict(request, review=request['evidence']['review'], run=request['current']['runs']['read'])
                sections[key]['version'] = []
                self.assert_rejected(bind_snapshot(request), point)

    def test_corrupted_utf8_is_reported_at_every_markdown_entry_point(self):
        invalid = example().encode().replace(b'Un tiempo negativo', b'Un tiempo \xffnegativo')
        self.assertIn(b'\xff', invalid)
        for target in ('issue-contract', 'verify-issue-readiness', 'verify-issue-checklist'):
            with self.subTest(target=target):
                run = subprocess.run(['make', '-s', '-C', ROOT, target], input=invalid, capture_output=True, timeout=10)
                self.assertEqual(run.returncode, 2)
                self.assertNotIn(b'Traceback', run.stderr)
                result = json.loads(run.stdout)
                self.assertFalse(result['ok'])
                self.assertEqual(result['errors'][0]['id'], 'Markdown')
                self.assertNotIn(b'negativo', run.stdout)
                if target == 'issue-contract':
                    self.assertEqual(result['contract'], {})

    def test_executable_steps_cannot_be_a_bare_template_marker(self):
        for marker in ('TODO', 'pendiente', 'TBD', 'completar', 'N/A', '[pendiente]', '-',
                       '<comando exacto>', '<completar comando>', '(pendiente)', '{{command}}'):
            with self.subTest(marker=marker):
                request = sample()
                request['current']['runs']['read']['command'] = marker
                self.assert_rejected(bind_snapshot(request), 'CA01')
        for outcome in ('-', 'N/A', 'pendiente'):
            with self.subTest(outcome=outcome):
                request = sample()
                request['current']['runs']['read'].update(expected=outcome, observed=outcome)
                self.assertEqual(execute(EVIDENCE, bind_snapshot(request))[0], 0)

    def test_a_marker_as_data_or_an_initial_redirection_do_not_change_the_command(self):
        for action in ('git grep -n FIXME', '<entrada.json python3 -m unittest',
                       'test ! -e out.XXX', 'Buscar por definir en la guía', 'grep -rn TBD src',
                       'Buscar la etiqueta [pendiente] en el editor'):
            with self.subTest(command=action):
                request = sample()
                request['current']['runs']['reject']['command'] = action
                self.assertEqual(execute(EVIDENCE, bind_snapshot(request))[0], 0)

    def test_redirecting_a_placeholder_does_not_turn_it_into_a_command(self):
        for action in ('TODO < entrada.md', 'TODO > salida.md', 'completar > salida.md',
                       '[pendiente] < ejemplo.md > reporte.json', '<completar> >> registro'):
            with self.subTest(command=action):
                request = sample()
                request['current']['runs']['reject']['command'] = action
                self.assert_rejected(bind_snapshot(request), 'CA02')

    def test_both_sides_of_the_command_may_contain_redirects_but_not_replace_the_action(self):
        for action in ('< entrada.md TODO', '> salida.md completar', '< entrada.md', '> salida.md',
                       'TODO 2> salida.md', 'Pendiente.', 'TODO.', ' 2>>"error log" [pendiente]. ',
                       "<'my file' 2>logs TODO > report", '2>&1', '0<input >>output',
                       '< data <completar orden>', '0< "entrada de prueba" TODO. 1>salida',
                       '<ejemplo> 2>log', '1>output.XXX 2>errors', 'TODO 2>&1 | cat'):
            with self.subTest(command=action):
                request = sample()
                request['current']['runs']['read']['command'] = action
                self.assert_rejected(bind_snapshot(request), 'CA01')
        for action in ('< entrada.md python3 comprobar.py', '2> "archivos de error" python3 -m unittest',
                       'git grep -n TODO 2>&1', 'Probar el texto "pendiente." y comprobar el rechazo',
                       'test ! -e out.XXX', 'python3 -m unittest < data >log', "0<'my file' cat > output"):
            with self.subTest(command=action):
                request = sample()
                request['current']['runs']['read']['command'] = action
                self.assertEqual(execute(EVIDENCE, bind_snapshot(request))[0], 0)
