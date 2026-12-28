"""Exercise version changes and real access failures at the public Make boundary."""
from copy import deepcopy
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

from assertion_guidance import failure_for

from revisions import ROOT_VARIABLE, SECOND, TEXT, TIMINGS, plan, retain, store, versions
from test_completion import BASE, DONE, attest
from test_evidence import digest, prepare
from test_templates import ROOT

PLAN = 'plan-delivery-checks'
CHANGES = 'verify-delivery-changes'
PRIVATE = 'reserva-local'
EARLY_GATES = ('verify-acceptance-criteria', 'verify-issue-evidence', 'verify-independent-review')


def run(target, value, root=None):
    config = {'PATH': os.environ['PATH']}
    if root is not None:
        config[ROOT_VARIABLE] = str(root)
    document = value if isinstance(value, str) else json.dumps(value, ensure_ascii=False)
    result = subprocess.run(['make', '-s', '-C', ROOT, target], env=config, capture_output=True,
                            input=document, text=True, timeout=15)
    if not result.stdout or 'Traceback' in result.stderr:
        raise AssertionError(
            f'ERROR: Falta un informe válido de {target}. '
            'POR QUÉ: Sin respuesta no se distinguen los casos afectados. '
            'CÓMO: Revisá la salida de .github/quality/changes.py.')
    if any(detail in result.stdout + result.stderr for detail in
           (PRIVATE, str(root) if root else 'una ruta local', TEXT, SECOND, 'github.com', 'example/editor')):
        raise AssertionError(
            'ERROR: El informe contiene datos reservados. '
            'POR QUÉ: La salida de las pruebas puede publicarse en CI. '
            'CÓMO: Inspeccioná el filtrado de datos en .github/quality/changes.py.')
    return result.returncode, json.loads(result.stdout)


class DeliveryChanges(unittest.TestCase):
    failureException = failure_for(
        'La selección de pruebas no refleja los cambios de la entrega.',
        'Una prueba afectada puede quedar sin repetir.',
        'Revisá las versiones y los archivos en .github/quality/changes.py.')

    def setUp(self):
        area = tempfile.TemporaryDirectory()
        self.addCleanup(area.cleanup)
        self.root = Path(area.name)
        self.previous, self.candidate, self.files = versions()
        store(self.root, self.previous, self.files)

    def assert_blocked(self, target, data, point, *, grant=True, folder=None):
        status, result = run(target, data, (folder or self.root) if grant else None)
        self.assertEqual(status, 2)
        self.assertFalse(result['ok'])
        self.assertEqual(result['verified'], [])
        self.assertIn(point, {error['id'] for error in result['errors']})
        self.assertTrue(all(error['correction'] for error in result['errors']))
        return result

    def test_preserve_timing_results_and_recheck_text_in_both_kinds_of_delivery(self):
        for kind in ('content', 'commit'):
            with self.subTest(kind=kind), tempfile.TemporaryDirectory() as folder:
                previous, candidate, files = versions(kind)
                root = Path(folder)
                store(root, previous, files)
                status, draft = run(PLAN, plan(candidate), root)
                self.assertEqual(status, 0, draft)
                self.assertEqual(draft['verified'], [])
                self.assertEqual(draft['preserved'], [1, 2, 3])
                self.assertEqual(draft['affected'], [4, 5, 6])
                self.assertEqual(draft['pending'], ['CA03', 'D01', 'D02', 'D03', 'D04', 'D05',
                                                    'I01', 'R01', 'R02', 'R03', 'V03', 'V04'])
                code, final = run(CHANGES, candidate, root)
                self.assertEqual(code, 0, final)
                self.assertEqual(final['preserved'], draft['preserved'])
                self.assertEqual(final['affected'], draft['affected'])
                self.assertEqual(final['pending'], [])
                self.assertEqual(set(final['verified']), set(candidate['audit']['decisions']))
                self.assertEqual(run(DONE, candidate, root)[0], 0)
                self.assertEqual(run(CHANGES, candidate, root), (code, final))
                self.assertEqual(json.loads((root / 'previous.json').read_text()), previous)
                for path, value in files.items():
                    self.assertEqual((root / 'files' / path).read_text(), value)

    def test_missing_permission_previous_record_or_data_is_explicit_and_recoverable(self):
        before = run(CHANGES, self.candidate, self.root)
        self.assertEqual(before[0], 0)
        for target in (PLAN, CHANGES, DONE):
            data = plan(self.candidate) if target == PLAN else self.candidate
            self.assert_blocked(target, data, 'Acceso', grant=False)
            for path in (self.root / 'previous.json', self.root / 'files' / TEXT):
                with self.subTest(target=target, path=path.name):
                    hidden = self.root / PRIVATE
                    path.rename(hidden)
                    try:
                        result = self.assert_blocked(target, data, 'Acceso')
                        if target != DONE:
                            self.assertEqual((result['preserved'], result['affected']), ([], []))
                    finally:
                        hidden.rename(path)
            self.assertEqual(run(CHANGES, self.candidate, self.root), before)

    def test_links_special_files_missing_and_undeclared_bytes_cannot_be_credited(self):
        root = self.root
        for path in (root / 'files' / TEXT, root / 'files' / 'texto', root / 'previous.json'):
            hidden = root / PRIVATE
            path.rename(hidden)
            try:
                path.symlink_to(hidden, target_is_directory=hidden.is_dir())
                self.assert_blocked(CHANGES, self.candidate, 'Acceso')
            finally:
                path.unlink(missing_ok=True)
                hidden.rename(path)
        extra = root / 'files' / PRIVATE
        extra.write_text(PRIVATE)
        self.assert_blocked(CHANGES, self.candidate, 'Archivos')
        extra.unlink()
        if hasattr(os, 'mkfifo'):
            os.mkfifo(extra)
            self.assert_blocked(CHANGES, self.candidate, 'Acceso')
            extra.unlink()
        (root / 'files' / TIMINGS).write_text('[0.1,0.7]')
        self.assert_blocked(CHANGES, self.candidate, 'Archivos')
        store(root, self.previous, self.files)
        self.assertEqual(run(CHANGES, self.candidate, root)[0], 0)

    def test_damaged_or_unapproved_baseline_never_authorizes_reuse(self):
        for fault in ('failed', 'audit', 'closure', 'duplicate', 'invalid'):
            with self.subTest(fault=fault):
                previous = deepcopy(self.previous)
                if fault == 'failed':
                    previous['current']['runs']['reject']['result'] = 'failed'
                    attest(previous)
                if fault == 'audit':
                    del previous['audit']['controls']['read']
                if fault == 'closure':
                    previous['current']['events'].pop()
                    attest(previous)
                store(self.root, previous, self.files)
                if fault in ('duplicate', 'invalid'):
                    (self.root / 'previous.json').write_bytes(
                        b'{"previous":null,"previous":1}' if fault == 'duplicate' else b'\xff')
                self.assert_blocked(CHANGES, self.candidate, 'Anterior')
        store(self.root, self.previous, self.files)
        self.assertEqual(run(CHANGES, self.candidate, self.root)[0], 0)

    def test_changed_steps_expected_result_and_inputs_invalidate_matching_rows(self):
        for field, value in (('command', 'otra comprobación'), ('expected', 'otra precisión'),
                             ('covers', ['CA01', 'V01', 'R01'])):
            with self.subTest(field=field):
                data = plan(self.candidate)
                data['current']['runs']['read'][field] = value
                status, result = run(PLAN, data, self.root)
                self.assertEqual(status, 0)
                self.assertEqual(result['preserved'], [2, 3])
                self.assertEqual(result['affected'], [1, 4, 5, 6])
                self.assertIn('CA01', result['pending'])
        data = plan(self.candidate)
        files = dict(self.files, **{TIMINGS: '[0.1,0.7]'})
        store(self.root, self.previous, files)
        for record in [data['current'], *data['current']['runs'].values()]:
            if TIMINGS in record['files']:
                record['files'][TIMINGS] = digest(files[TIMINGS])
        status, result = run(PLAN, data, self.root)
        self.assertEqual(status, 0)
        self.assertEqual(result['preserved'], [])
        self.assertEqual(result['affected'], list(range(1, 7)))

    def test_weakened_scope_forgotten_checks_and_foreign_tasks_are_not_candidates(self):
        for fault, point in (('scope', 'Alcance'), ('specification', 'CA02'), ('omission', 'Pruebas'),
                             ('other', 'Entrega'), ('version', 'Entrega'), ('kind', 'Entrega'),
                             ('missing_file', 'Archivos'), ('partial', 'Pruebas')):
            with self.subTest(fault=fault):
                data = plan(self.candidate)
                current = data['current']
                if fault == 'scope':
                    data['issue'] = data['issue'].replace('**Alcance** · ', '**Alcance** · Otro propósito. ')
                    current['contract'] = prepare(data['issue'])
                if fault == 'specification':
                    data['issue'] = data['issue'].replace('**CA02 · ', '**CA02 · Variante. ')
                    current['contract'] = prepare(data['issue'])
                if fault == 'omission':
                    del current['runs']['reject']
                if fault == 'other':
                    current['subject'] = PRIVATE + '/other#1'
                if fault == 'version':
                    current['version'] = self.previous['current']['version']
                if fault == 'kind':
                    current.update(kind='commit', version='d' * 40)
                if fault == 'missing_file':
                    del current['files'][TIMINGS]
                if fault == 'partial':
                    del current['runs']['read']['expected']
                report = self.assert_blocked(PLAN, data, point)
                self.assertFalse(report['preserved'])

    def test_affected_runs_integration_and_inspection_cannot_be_carried_over(self):
        for name, point in (('repeat', 'CA03'), ('retry', 'CA03'), ('inspection', 'V04')):
            with self.subTest(name=name):
                request = deepcopy(self.candidate)
                retain(self.previous, request, name)
                self.assert_blocked(CHANGES, attest(request), point)
                self.assert_blocked(DONE, request, point)
        self.assertEqual(run(CHANGES, self.candidate, self.root)[0], 0)

    def test_provenance_requires_the_actual_snapshot_version_date_and_link(self):
        for key, value in (('snapshot', 'c' * 64), ('date', '2025-12-01T00:00:00Z'),
                           ('version', 'v2'), ('link', BASE + '/actions/runs/44')):
            with self.subTest(key=key):
                request = deepcopy(self.candidate)
                request['current']['runs']['read']['source'][key] = value
                self.assert_blocked(CHANGES, attest(request), 'CA01')

    def test_a_retained_result_still_needs_a_new_real_replay_control_and_review(self):
        for fault, point in (('replay', 'CA01'), ('reused_replay', 'CA01'), ('copied', 'CA01'),
                             ('control', 'CA01'), ('reused_control', 'CA01'), ('verdict', 'V04'),
                             ('changed_link', 'CA03'), ('date', 'CA03'), ('missing', 'CA02')):
            with self.subTest(fault=fault):
                request = deepcopy(self.candidate)
                current, audit = request['current'], request['audit']
                old = self.previous['audit']
                if fault == 'replay':
                    del audit['replays']['read']
                if fault == 'reused_replay':
                    audit['replays']['read']['link'] = old['replays']['read']['link']
                if fault == 'copied':
                    audit['replays']['read']['source'] = current['runs']['read']['source']
                if fault == 'control':
                    del audit['controls']['read']
                if fault == 'reused_control':
                    audit['controls']['read']['link'] = old['controls']['read']['link']
                if fault == 'verdict':
                    audit['link'] = request['evidence']['review']['link'] = old['link']
                    current['events'][-2]['review'] = old['link']
                if fault == 'changed_link':
                    current['runs']['repeat']['link'] = self.previous['current']['runs']['repeat']['link']
                if fault == 'date':
                    current['runs']['repeat']['date'] = '2025-12-01T00:00:00Z'
                if fault == 'missing':
                    del request['evidence']['requirements']['CA02']
                self.assert_blocked(CHANGES, attest(request), point)
        self.assertEqual(run(CHANGES, self.candidate, self.root)[0], 0)

    def test_a_reused_proof_cannot_skip_the_check_by_selecting_an_earlier_gate(self):
        for target in EARLY_GATES:
            with self.subTest(target=target):
                self.assertEqual(run(target, self.candidate, self.root)[0], 0)
                self.assert_blocked(target, self.candidate, 'Acceso', grant=False)
                trial = deepcopy(self.candidate)
                retain(self.previous, trial, 'repeat')
                self.assert_blocked(target, attest(trial), 'CA03')

    def test_new_independent_checks_cannot_be_inherited_even_on_a_first_delivery(self):
        for section in ('controls', 'replays'):
            with self.subTest(section=section):
                request = deepcopy(self.previous)
                request['audit'][section]['read']['source'] = self.candidate['current']['runs']['read']['source']
                self.assert_blocked(DONE, request, 'CA01', grant=False)

    def test_invalid_or_ambiguous_input_cannot_approve_or_leak_details(self):
        for target in (PLAN, CHANGES):
            for raw in ('{}', 'false', 'null', '{"current":', '{"issue": "reserva-local","issue": 1}'):
                with self.subTest(target=target, raw=raw):
                    self.assert_blocked(target, raw, 'Entrega')
        for key, invalid in (('files', []), ('inputs', []), ('contract', None),
                             ('subject', []), ('version', {}), ('runs', {'bad': None})):
            with self.subTest(key=key):
                data = plan(self.candidate)
                data['current'][key] = invalid
                code, result = run(PLAN, data, self.root)
                self.assertEqual(code, 2)
                self.assertFalse(result['verified'] or result['preserved'])
        for part, invalid in (('case', []), ('covers', 'CA01'), ('covers', ['CA01', PRIVATE]),
                              ('files', {'../' + PRIVATE: 'a' * 64}), ('command', '<pendiente>'),
                              ('expected', '')):
            with self.subTest(part=part):
                data = plan(self.candidate)
                data['current']['runs']['read'][part] = invalid
                code, result = run(PLAN, data, self.root)
                self.assertEqual(code, 2)
                self.assertFalse(result['verified'] or result['preserved'])

    def test_a_plan_cannot_omit_a_required_test_family_or_report_a_result(self):
        data = plan(self.candidate)
        for mode in ('inspection', 'regression'):
            data['current']['runs']['read']['case'] = mode
            self.assert_blocked(PLAN, data, 'Pruebas')
        data['current']['runs']['extra'] = dict(data['current']['runs']['read'], case='positive')
        status, report = run(PLAN, data, self.root)
        self.assertEqual(status, 0)
        self.assertEqual(report['preserved'], [2, 3])
        self.assertEqual(report['affected'], [1, 4, 5, 6, 7])
        self.assert_blocked(PLAN, self.candidate, 'Pruebas')
        self.assert_blocked(CHANGES, plan(self.candidate), 'D02')

    def test_current_record_retains_prior_history_and_permission_recovery(self):
        request = deepcopy(self.candidate)
        previous = self.previous['current']['events']
        events = request['current']['events']
        self.assertEqual(events[:len(previous)], previous)
        without_block = [*previous[:-3], *events[-3:]]
        request['current']['events'] = without_block
        self.assert_blocked(CHANGES, attest(request), 'Eventos')
        self.assertEqual(run(CHANGES, self.candidate, self.root)[0], 0)

    def test_a_changed_component_only_invalidates_checks_that_use_it(self):
        first, second = 'example/editor#11', 'example/editor#12'
        inputs = {first: {'version': 'v2', 'event': 503, 'snapshot': 'b' * 64},
                  second: {'version': 'v1', 'event': 504, 'snapshot': 'c' * 64}}
        for document in (self.previous, self.candidate):
            document['issue'] = document['issue'].replace('**Dependencias** · Ninguna',
                                                          '**Dependencias** · #11, #12')
            current, audit = document['current'], document['audit']
            current['contract'] = audit['contract'] = prepare(document['issue']).copy()
            current['inputs'] = deepcopy(inputs)
            for group in (current['runs'], audit['replays']):
                group['read']['uses'] = [first]
                group['reject']['uses'] = []
                group['preserve']['uses'] = [second]
            attest(document)
        store(self.root, self.previous, self.files)
        current = self.candidate['current']
        current['inputs'][second]['event'] += 10
        draft = plan(self.candidate)
        status, report = run(PLAN, draft, self.root)
        self.assertEqual(status, 0, report)
        self.assertEqual(report['preserved'], [1, 2])
        self.assertEqual(report['affected'], [3, 4, 5, 6])
        for name in ('read', 'reject', 'preserve'):
            retain(self.previous, self.candidate, name)
        self.assert_blocked(CHANGES, attest(self.candidate), 'CA02')
        del current['runs']['preserve']['source']
        self.assertEqual(run(CHANGES, attest(self.candidate), self.root)[0], 0)
        self.candidate['audit']['replays']['read']['uses'] = [second]
        self.assert_blocked(CHANGES, self.candidate, 'CA01')

    def test_undeclared_or_malformed_dependency_scopes_do_not_authorize_reuse(self):
        for value in ([PRIVATE], {}, [None], 1, ['a/b#1', 'a/b#1']):
            with self.subTest(value=value):
                request = deepcopy(self.previous)
                for group in (request['current']['runs'], request['audit']['replays']):
                    group['read']['uses'] = value
                self.assert_blocked(DONE, attest(request), 'CA01')

    def test_an_unverified_source_in_the_base_cannot_support_a_later_record(self):
        for name in ('read', 'retry', 'inspection'):
            for kind in ('content', 'commit'):
                with self.subTest(name=name, kind=kind):
                    folder = self.root / (kind + '-' + name)
                    folder.mkdir()
                    previous, candidate, files = versions(kind)
                    previous['current']['runs'][name]['source'] = {'invalid': PRIVATE}
                    attest(previous)
                    for retained in ('read', 'reject', 'preserve'):
                        retain(previous, candidate, retained)
                    store(folder, previous, files)
                    self.assert_blocked(PLAN, plan(candidate), 'Anterior', folder=folder)
                    self.assert_blocked(CHANGES, attest(candidate), 'Anterior', folder=folder)
                    self.assert_blocked(DONE, candidate, 'Anterior', folder=folder)

    def test_every_generation_must_be_supported_and_cannot_repeat_an_older_proof(self):
        from revisions import third_version
        third = third_version(self.candidate)
        store(self.root, self.candidate, self.files)
        self.assert_blocked(CHANGES, third, 'Anterior')
        history = dict(self.candidate, history=[self.previous])
        store(self.root, history, self.files)
        status, result = run(CHANGES, third, self.root)
        self.assertEqual(status, 0, result)
        self.assertEqual(result['preserved'], [1, 2, 3, 5])
        self.assertEqual(result['affected'], [4, 6])
        for part, group in (('current', 'runs'), ('audit', 'replays'), ('audit', 'controls')):
            with self.subTest(group=group):
                forged = deepcopy(third)
                forged[part][group]['read']['link'] = self.previous[part][group]['read']['link']
                self.assert_blocked(CHANGES, attest(forged), 'CA01')
        for malformed in ([], None, [None], [self.candidate], [self.previous, self.previous]):
            with self.subTest(ancestors=type(malformed).__name__):
                store(self.root, dict(self.candidate, history=malformed), self.files)
                self.assert_blocked(CHANGES, third, 'Anterior')
        store(self.root, history, self.files)
        self.assertEqual(run(CHANGES, third, self.root), (status, result))

    def test_a_previous_completed_version_still_requires_comparison_for_all_new_runs(self):
        request = deepcopy(self.candidate)
        for trial in request['current']['runs'].values():
            trial.pop('source', None)
        attest(request)
        self.assertEqual(run(DONE, request, self.root)[0], 0)
        self.assert_blocked(DONE, request, 'Acceso', grant=False)
        request['current']['runs']['read']['link'] = self.previous['current']['runs']['read']['link']
        self.assert_blocked(DONE, attest(request), 'CA01')

    def test_a_gap_in_completed_versions_cannot_hide_checks_in_the_missing_version(self):
        from revisions import third_version
        for mode in ('rerun', 'old_source', 'old_link'):
            with self.subTest(mode=mode):
                final = third_version(self.candidate)
                for name, trial in final['current']['runs'].items():
                    trial.pop('source', None)
                    if mode == 'old_source' and name == 'read':
                        retain(self.previous, final, name)
                if mode == 'old_link':
                    final['audit']['replays']['read']['link'] = self.candidate['audit']['replays']['read']['link']
                for gate in (*EARLY_GATES, DONE, CHANGES):
                    with self.subTest(gate=gate):
                        self.assert_blocked(gate, attest(final), 'Eventos')

    def test_an_earlier_done_on_the_last_line_still_requires_authorized_comparison(self):
        request = deepcopy(self.candidate)
        request['current']['events'] = deepcopy(self.previous['current']['events'])
        for row in request['current']['runs'].values():
            row.pop('source', None)
        request['current']['runs']['read']['link'] = self.previous['current']['runs']['read']['link']
        for gate in EARLY_GATES:
            with self.subTest(gate=gate):
                self.assert_blocked(gate, attest(request), 'Acceso', grant=False)
                self.assert_blocked(gate, request, 'CA01')

    def test_only_a_new_preparation_and_every_fresh_check_can_cover_an_amendment(self):
        from revisions import replacement
        updated = replacement(self.previous, self.candidate)
        draft = plan(updated)
        draft['current']['preparation'] = updated['current']['preparation']
        for target, data in ((PLAN, draft), (CHANGES, updated), (DONE, updated)):
            with self.subTest(target=target):
                code, result = run(target, data, self.root)
                self.assertEqual(code, 0, result)
                self.assertFalse(result['preserved'])
                self.assertEqual(result['affected'], list(range(1, 7)))
        for invalid in ({}, None, {'snapshot': self.previous['audit']['snapshot']},
                        {'authorization': BASE + '/issues/2#issuecomment-1', 'snapshot': 'b' * 64}):
            with self.subTest(preparation=invalid):
                trial = deepcopy(updated)
                trial['current']['preparation'] = invalid
                self.assert_blocked(CHANGES, attest(trial), 'CA02')
        retain(self.previous, updated, 'read')
        self.assert_blocked(CHANGES, attest(updated), 'CA01')

    def test_reserve_every_earlier_proof_even_when_the_same_version_was_reviewed_twice(self):
        from revisions import repeated
        earlier = repeated(self.previous)
        store(self.root, dict(earlier, history=[self.previous]), self.files)
        self.candidate['current']['events'][:len(earlier['current']['events'])] = earlier['current']['events']
        for name in ('read', 'reject', 'preserve'):
            retain(earlier, self.candidate, name)
        status, result = run(CHANGES, attest(self.candidate), self.root)
        self.assertEqual(status, 0, result)
        self.candidate['audit']['replays']['read']['link'] = self.previous['audit']['replays']['read']['link']
        self.assert_blocked(CHANGES, self.candidate, 'CA01')

    def test_an_unapproved_attempt_reserves_its_links_but_never_authorizes_a_source(self):
        from revisions import repeated
        attempt = repeated(self.previous)
        del attempt['audit']['decisions']['CA02']
        store(self.root, dict(self.previous, attempts=[{'after': self.previous['audit']['snapshot'],
                                                        'record': attempt}]), self.files)
        self.assertEqual(run(CHANGES, self.candidate, self.root)[0], 0)
        for use in ('source', 'link'):
            trial = deepcopy(self.candidate)
            with self.subTest(use=use):
                if use == 'source':
                    retain(attempt, trial, 'read')
                else:
                    trial['audit']['replays']['read']['link'] = attempt['audit']['replays']['read']['link']
                self.assert_blocked(CHANGES, attest(trial), 'CA01')

    def test_an_older_failed_attempt_must_be_checked_at_every_later_approval(self):
        from revisions import repeated, third_version
        attempt = repeated(self.previous)
        del attempt['audit']['decisions']['CA02']
        for part, group in (('current', 'runs'), ('audit', 'controls'), ('audit', 'replays')):
            with self.subTest(group=group):
                middle = deepcopy(self.candidate)
                middle[part][group]['read']['link'] = attempt[part][group]['read']['link']
                latest = third_version(attest(middle))
                for after, status in ((self.previous, 2), (middle, 0)):
                    branch = dict(middle, history=[self.previous],
                                  attempts=[{'after': after['audit']['snapshot'], 'record': attempt}])
                    store(self.root, branch, self.files)
                    code, result = run(CHANGES, latest, self.root)
                    self.assertEqual(code, status, result)
                    if code:
                        self.assertFalse(result['verified'])
                        self.assertIn('Anterior', {row['id'] for row in result['errors']})

    def test_an_ambiguous_attempt_history_does_not_authorize_any_check(self):
        for entries in ([self.previous], [{'after': 'a' * 64, 'record': self.previous}], [None],
                        [{'record': self.previous}], [{'after': [], 'record': self.candidate}], None):
            with self.subTest(entries=type(entries).__name__):
                store(self.root, dict(self.previous, attempts=entries), self.files)
                self.assert_blocked(CHANGES, self.candidate, 'Anterior')

    def test_only_published_sections_may_appear_in_the_document_for_closure(self):
        for field in ('history', 'attempts', 'local_data'):
            for original in (self.previous, self.candidate):
                with self.subTest(field=field, version=original['current']['version']):
                    trial = dict(original, **{field: [PRIVATE]})
                    self.assert_blocked(DONE, trial, 'D02')

    def test_explicit_workspace_cannot_be_ignored_by_omitting_all_previous_events_and_sources(self):
        previous = self.previous['current']
        current = self.candidate['current']
        current['events'] = deepcopy(previous['events'][:-3]) + current['events'][-3:]
        for row in current['runs'].values():
            row.pop('source', None)
        current['runs']['read']['link'] = previous['runs']['read']['link']
        for target in (*EARLY_GATES, DONE, CHANGES):
            with self.subTest(target=target):
                self.assert_blocked(target, attest(self.candidate), 'Eventos')

    def test_repeated_identical_event_does_not_erase_the_approved_history(self):
        events = self.candidate['current']['events']
        events.insert(4, deepcopy(events[3]))
        final = attest(self.candidate)
        status, result = run(CHANGES, final, self.root)
        self.assertEqual(status, 0, result)
        events[4]['resolution'] = BASE + '/issues/23#issuecomment-60001'
        self.assert_blocked('verify-issue-evidence', attest(final), 'Eventos')
