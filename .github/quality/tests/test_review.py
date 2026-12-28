"""Review a delivery with independently repeated checks and discriminating counterexamples."""
import copy
import json
import subprocess
import unittest

from assertion_guidance import failure_for

from test_evidence import EVIDENCE, OTHER, REPOSITORY, bind_snapshot, execute, sample
from test_templates import ROOT, example

REVIEW = 'verify-independent-review'
CONTRASTS = {
    'read': ('Redondear los dos tiempos.', '0 y 1 segundos'),
    'reject': ('Aceptar un valor negativo.', 'Se guardó el valor negativo'),
    'preserve': ('Escribir antes de validar.', 'Se sobrescribió el archivo previo'),
    'retry': ('Omitir la marca final al reabrir.', 'Se recuperó una sola palabra'),
    'repeat': ('Anexar la misma marca otra vez.', 'La repetición produjo tres palabras'),
}


def trial():
    request = sample()
    current = request['current']
    review = request['evidence']['review']
    audit = request['audit'] = {
        'subject': current['subject'], 'version': current['version'], 'by': review['by'],
        'link': review['link'], 'snapshot': review['snapshot'], 'contract': current['contract'].copy(),
        'files': current['files'].copy(),
        'changes': 'Se inspeccionó la validación antes de la escritura del archivo.',
        'interface': 'Se guardó y reabrió el documento por la ruta de uso habitual.',
        'risk': 'Se contrastó el resultado contra la pérdida de los decimales.',
        'replays': {}, 'controls': {},
        'decisions': {point: {'decision': verdict, 'observation': 'Comprobación directa de ' + point}
                      for point, verdict in review['verdicts'].items()},
    }
    for index, (key, original) in enumerate(current['runs'].items(), 1):
        replay = copy.deepcopy(original)
        replay.update(date='2026-01-02T12:00:00Z', link=f'https://github.com/{REPOSITORY}/actions/runs/9{index}')
        audit['replays'][key] = replay
        if original['case'] != 'inspection':
            change, failure = CONTRASTS[key]
            audit['controls'][key] = {
                'change': change, 'expected_failure': failure,
                'expected': original['expected'], 'observed': failure,
                'result': 'failed', 'command': original['command'], 'version': original['version'],
                'date': '2026-01-02T12:01:00Z', 'link': f'https://github.com/{REPOSITORY}/actions/runs/8{index}',
            }
    return request


class IndependentReviewTests(unittest.TestCase):
    failureException = failure_for(
        'El dictamen difiere de las pruebas repetidas.',
        'La aprobación requiere un contraste independiente de la misma entrega.',
        'Comprobá la huella y cada repetición en .github/quality/review.py.')

    def test_invisible_fillers_cannot_prove_independence_or_complete_an_observation(self):
        valid = trial()
        baseline = execute(REVIEW, valid)
        self.assertEqual(baseline[0], 0, 'ERROR: falló la muestra válida. POR QUÉ: falta una base de comparación. '
                         'CÓMO: comprobá la entrega y el dictamen de ejemplo.')
        for filler in ('\x01', '\u2800'):
            for point in ('Revisa', 'CA02'):
                with self.subTest(point=point, filler=repr(filler)):
                    request = copy.deepcopy(valid)
                    if point == 'Revisa':
                        actor = f'Equipo de transcrip{filler}ción'
                        request['issue'] = request['issue'].replace(request['audit']['by'], actor)
                        request['audit']['by'] = request['evidence']['review']['by'] = actor
                        # If preparation accepts the duplicate, avoid rejection for a stale contract.
                        status, report = execute('issue-contract', request['issue'])
                        if status == 0:
                            request['current']['contract'] = request['audit']['contract'] = report['contract']
                            bind_snapshot(request)
                            request['audit']['snapshot'] = request['evidence']['snapshot']
                    else:
                        request['audit']['decisions'][point]['observation'] = f'TO{filler}DO'
                    code, report = execute(REVIEW, request)
                    self.assertEqual((code, report['ok'], report['verified'], {row['id'] for row in report['errors']}),
                                     (2, False, [], {point}),
                                     f'ERROR: rechazo incorrecto en {point}. POR QUÉ: un carácter invisible puede '
                                     'ocultar al mismo responsable o una observación pendiente. '
                                     'CÓMO: compará los nombres y el texto visibles antes de aprobar.')
                    self.assertEqual(execute(REVIEW, valid), baseline,
                                     f'ERROR: cambió la revisión tras {point}. POR QUÉ: el rechazo afectó la entrega '
                                     'válida. CÓMO: repetí la revisión con los datos originales.')

    def test_block_markers_do_not_complete_a_review_observation(self):
        original = trial()
        repair = ('ERROR: Una observación pendiente recibió aprobación. '
                  'POR QUÉ: Una cita o lista no acredita la comprobación del criterio. '
                  'CÓMO: Revisá el texto de CA02 y repetí make -s -C .github/quality verify-independent-review.')
        baseline = execute(REVIEW, original)
        self.assertEqual(baseline[0], 0, repair)
        linked = copy.deepcopy(original)
        linked['audit']['decisions']['CA02']['observation'] = (
            '- [Ejemplo de entrada](./data.md)\n- [Ejemplo de control](./check.md)')
        self.assertEqual(execute(REVIEW, linked), baseline, repair)
        for value in ('> TODO', '- TO\x01DO', '## Pendiente ##', '> - [x]**TODO**', '1. TODO\n2. Completar',
                      '1. TODO\n2. Ejemplo de tarea', '- [ ] TODO\n- [ ] Ejemplo de datos',
                      '- TODO\n- Ejemplo de tarea [Ficha](./datos.md)'):
            with self.subTest(observation=ascii(value)):
                request = copy.deepcopy(original)
                request['audit']['decisions']['CA02']['observation'] = value
                code, report = execute(REVIEW, request)
                self.assertEqual((code, report['verified'], [error['id'] for error in report['errors']]),
                                 (2, [], ['CA02']), repair)
                self.assertEqual(execute(REVIEW, original), baseline, repair)

    def assert_rejected(self, request, point):
        code, output = execute(REVIEW, request)
        self.assertEqual(code, 2)
        self.assertFalse(output['ok'])
        self.assertEqual(output['verified'], [])
        self.assertIn(point, {error['id'] for error in output['errors']})
        self.assertTrue(all(error['correction'] and error['reason'] for error in output['errors']))
        self.assertNotIn(OTHER, json.dumps(output))

    def test_direct_audit_or_no_approval(self):
        request = trial()
        before = copy.deepcopy(request)
        code, output = execute(REVIEW, request)
        self.assertEqual(code, 0)
        self.assertEqual(output['check'], REVIEW)
        self.assertEqual(set(output['verified']), set(request['audit']['decisions']))
        for field in ('changes', 'interface', 'risk', 'by', 'link', 'subject', 'version', 'files', 'contract'):
            with self.subTest(field=field):
                invalid = copy.deepcopy(request)
                del invalid['audit'][field]
                self.assert_rejected(invalid, 'V04')
        self.assertEqual(execute(REVIEW, request), (code, output))
        self.assertEqual(request, before)

    def test_a_green_suite_with_no_observable_behavior_cannot_approve(self):
        approved = trial()
        original = execute(EVIDENCE, approved)
        self.assertEqual(original[0], 0)
        ineffective = copy.deepcopy(approved)
        control = ineffective['audit']['controls']['reject']
        control.update(observed=control['expected'], result='passed')
        self.assertEqual(execute(EVIDENCE, ineffective), original)
        self.assert_rejected(ineffective, 'CA02')
        self.assert_rejected(ineffective, 'V02')
        self.assertEqual(execute(REVIEW, approved)[0], 0)

    def test_actual_public_interface_distinguishes_an_omitted_check_from_a_healthy_input(self):
        valid = example()
        broken = valid.replace('[x] **R02', '[ ] **R02')
        self.assertNotEqual(broken, valid)
        command = ['make', '-s', '-C', ROOT, 'verify-issue-readiness']
        baseline = subprocess.run(command, input=valid, text=True, capture_output=True, timeout=10)
        negative = subprocess.run(command, input=broken, text=True, capture_output=True, timeout=10)
        self.assertEqual(baseline.returncode, 0)
        self.assertEqual(negative.returncode, 2)
        observed = json.loads(negative.stdout)
        self.assertIn('R02', {error['id'] for error in observed['errors']})
        request = trial()
        command_text = 'make -s -C .github/quality verify-issue-readiness'
        for source in (request['current']['runs'], request['audit']['replays']):
            source['read'].update(command=command_text, expected=baseline.stdout, observed=baseline.stdout)
        request['audit']['controls']['read'].update(
            change='Quitar R02 del ejemplo preparado.', command=command_text,
            expected=baseline.stdout, expected_failure=negative.stdout, observed=negative.stdout)
        bind_snapshot(request)
        request['audit']['snapshot'] = request['evidence']['review']['snapshot']
        self.assertEqual(execute(REVIEW, request)[0], 0)
        # An ineffective probe compares only the name of the control, unchanged in both outputs.
        for source in (request['current']['runs'], request['audit']['replays']):
            source['read'].update(expected=json.loads(baseline.stdout)['check'], observed=json.loads(baseline.stdout)['check'])
        request['audit']['controls']['read'].update(
            expected=json.loads(baseline.stdout)['check'], observed=observed['check'], result='passed')
        bind_snapshot(request)
        request['audit']['snapshot'] = request['evidence']['review']['snapshot']
        self.assertEqual(execute(EVIDENCE, request)[0], 0)
        self.assert_rejected(request, 'CA01')

    def test_decisions_reference_each_requirement_and_explain_changes_without_leaking_them(self):
        for point in ('R01', 'I01', 'CA01', 'V03', 'V04', 'D05'):
            with self.subTest(point=point):
                request = trial()
                del request['audit']['decisions'][point]
                self.assert_rejected(request, point)
                request = trial()
                request['audit']['decisions'][point] = {'decision': 'changes_requested',
                                                         'observation': OTHER, 'correction': OTHER}
                self.assert_rejected(request, point)

    def test_author_test_receipt_is_not_an_independent_repetition(self):
        for field, value in (('link', f'https://github.com/{REPOSITORY}/actions/runs/1'),
                             ('link', f'https://github.com/{REPOSITORY.upper()}/actions/runs/2'),
                             ('result', 'failed'), ('observed', OTHER), ('date', '2025-04-03T00:00:00Z'),
                             ('case', 'edge'), ('command', ''), ('version', 'abc'), ('files', {}),
                             ('covers', ['CA02']), ('link', ''), ('expected', 'sin contrastar')):
            with self.subTest(field=field, value=value):
                request = trial()
                request['audit']['replays']['read'][field] = value
                self.assert_rejected(request, 'V01')
                self.assert_rejected(request, 'CA01')

    def test_replay_and_control_inventory_cannot_omit_or_add_checks(self):
        for field, key, point in (('replays', 'inspection', 'V04'), ('replays', 'preserve', 'CA02'),
                                  ('controls', 'retry', 'CA03'), ('replays', 'repeat', 'V03')):
            with self.subTest(section=field, check=key):
                request = trial()
                del request['audit'][field][key]
                self.assert_rejected(request, point)
        for field in ('decisions', 'controls', 'replays'):
            with self.subTest(field=field):
                request = trial()
                request['audit'][field][OTHER] = {'result': 'failed'}
                self.assert_rejected(request, 'V04')

    def test_a_failing_command_on_a_different_case_is_not_a_contrast(self):
        for field, value in (('command', 'python3 -m unittest other'), ('expected', OTHER), ('observed', ''),
                             ('change', ''), ('version', 'other'), ('date', '2020-01-01T10:00:00Z'),
                             ('link', f'https://github.com/{REPOSITORY}/actions/runs/91'), ('link', None)):
            with self.subTest(field=field, value=value):
                request = trial()
                request['audit']['controls']['read'][field] = value
                self.assert_rejected(request, 'CA01')

    def test_authorship_snapshot_and_structural_integrity_of_audit(self):
        for key, value in (('by', 'Equipo de transcripción'), ('by', None), ('snapshot', 'old'),
                           ('changes', '<completar>'), ('interface', '...'), ('risk', ''),
                           ('link', f'https://github.com/{REPOSITORY}/issues/23#issuecomment-234'),
                           ('contract', {}), ('files', []), ('replays', []), ('controls', None),
                           ('decisions', True)):
            with self.subTest(key=key):
                request = trial()
                request['audit'][key] = value
                self.assert_rejected(request, 'V04')

    def test_malformed_run_entries_have_a_stable_identifier_and_no_traceback(self):
        for group, key in (('controls', 'read'), ('replays', 'read'), ('decisions', 'CA01')):
            for invalid in ('missing', {}, None):
                with self.subTest(group=group, entry=invalid):
                    request = trial()
                    request['audit'][group][key] = invalid
                    self.assert_rejected(request, 'CA01')

    def test_delivery_errors_are_preserved_in_the_audit_result(self):
        request = trial()
        request['current']['runs']['reject']['observed'] = OTHER
        self.assert_rejected(request, 'CA02')
        self.assert_rejected(request, 'V02')

    def test_matching_fake_commands_are_not_a_replay_of_the_original_test(self):
        request = trial()
        for section in ('replays', 'controls'):
            request['audit'][section]['reject']['command'] = 'python3 -m unittest unrelated'
        self.assert_rejected(request, 'CA02')
        self.assert_rejected(request, 'V02')

    def test_a_contrast_requires_an_observable_change_and_a_separate_result(self):
        for section in ('controls', 'replays'):
            with self.subTest(section=section):
                request = trial()
                request['audit'][section]['read']['link'] = request['audit']['link']
                self.assert_rejected(request, 'CA01')
        request = trial()
        control = request['audit']['controls']['read']
        control['observed'] = '  ' + control['expected'] + '\n'
        self.assert_rejected(request, 'CA01')

    def test_a_veto_in_either_record_survives_the_other_green_checks(self):
        request = trial()
        request['evidence']['review']['verdicts']['CA03'] = 'changes_requested'
        self.assert_rejected(request, 'CA03')
        request = trial()
        request['audit']['decisions']['CA03'].update(decision='changes_requested', observation=OTHER)
        self.assert_rejected(request, 'CA03')

    def test_a_failure_unrelated_to_the_intended_contrast_cannot_supply_an_approval(self):
        for field, value in (('observed', 'Falta el ejecutable necesario para correr el caso.'),
                             ('expected_failure', ''), ('expected_failure', 'Se omitió la lectura.')):
            with self.subTest(field=field):
                request = trial()
                request['audit']['controls']['read'][field] = value
                self.assert_rejected(request, 'CA01')

    def test_encoded_paths_do_not_make_an_author_receipt_independent(self):
        for group in ('controls', 'replays'):
            for alias in ('%72esult.txt', 'result%2Etxt', '%72esult%2etxt'):
                with self.subTest(group=group, alias=alias):
                    request = trial()
                    base = f"https://github.com/{REPOSITORY}/blob/{request['current']['version']}/"
                    request['current']['runs']['read']['link'] = base + 'result.txt'
                    request['audit'][group]['read']['link'] = base + alias
                    bind_snapshot(request)
                    request['audit']['snapshot'] = request['evidence']['review']['snapshot']
                    self.assert_rejected(request, 'CA01')
        request = trial()
        base = f"https://github.com/{REPOSITORY}/blob/{request['current']['version']}/"
        request['audit']['replays']['read']['link'] = base + 'report.txt'
        request['audit']['controls']['read']['link'] = base + '%72eport.txt'
        self.assert_rejected(request, 'CA01')

    def test_coverage_is_an_unordered_set_without_duplicates(self):
        request = trial()
        request['audit']['replays']['read']['covers'].reverse()
        self.assertEqual(execute(REVIEW, request)[0], 0)
        for covers in (['CA01', 'V01', 'V01'], ['V01'], [1, 'CA01'], [[]], {}, None):
            with self.subTest(covers=covers):
                request['audit']['replays']['read']['covers'] = covers
                self.assert_rejected(request, 'V01')

    def test_a_contrast_needs_a_visible_difference_and_preserves_literal_output(self):
        request = trial()
        original = execute(REVIEW, request)
        self.assertEqual(original[0], 0)
        expected = request['audit']['controls']['reject']['expected']
        for invisible in ('\ufe0f', '\u200b', '\u2060', '\U000e0100', '\u034f', '\x00', '\x1b', '\x7f',
                          '\uffa0', '\u3164', '\u115f', '\u1160', '\u2800', '\u180b', '\u180c', '\u180d',
                          '\u180f', '\u17b4', '\u17b5', '\u2065', '\ufff0', '\U000e0fff',
                          '\x1c', '\x1d', '\x1e', '\x1f'):
            for difference in (invisible, '...' + invisible, expected + invisible,
                               expected[:3] + invisible + expected[3:]):
                with self.subTest(difference=repr(difference)):
                    invalid = copy.deepcopy(request)
                    control = invalid['audit']['controls']['reject']
                    control.update(observed=difference, expected_failure=difference)
                    code, report = execute(REVIEW, invalid)
                    self.assertEqual(code, 2)
                    self.assertFalse(report['ok'])
                    self.assertEqual(report['verified'], [])
                    self.assertEqual({error['id'] for error in report['errors']}, {'CA02', 'V02'})
                    self.assertTrue(all(error['correction'] and error['reason'] for error in report['errors']))
        for distinction in (expected + '!', expected + '_', expected + ' 0', 'Se guardó el valor negativo'):
            with self.subTest(distinction=distinction):
                changed = copy.deepcopy(request)
                changed['audit']['controls']['reject'].update(observed=distinction, expected_failure=distinction)
                self.assertEqual(execute(REVIEW, changed), original)
        self.assertEqual(execute(REVIEW, request), original)

    def test_spacing_that_looks_the_same_cannot_prove_a_contrast(self):
        request = trial()
        original = execute(REVIEW, request)
        self.assertEqual(original[0], 0)
        expected = request['audit']['controls']['reject']['expected']
        for space in ('\u00a0', '\u1680', '\u2000', '\u2009', '\u202f', '\u205f', '\u3000', '\u2028', '\u2029',
                      '  ', '\t', '\n', '\r\n', ' \u00a0', '\u200b \u200b'):
            for difference in (expected.replace(' ', space, 1), expected.replace(' ', space), expected + space):
                with self.subTest(difference=repr(difference)):
                    invalid = copy.deepcopy(request)
                    invalid['audit']['controls']['reject'].update(observed=difference, expected_failure=difference)
                    code, report = execute(REVIEW, invalid)
                    self.assertEqual((code, report['ok'], report['verified']), (2, False, []),
                                     'ERROR: un espacio acreditó el contraste. POR QUÉ: el resultado se ve igual al '
                                     'esperado y no demuestra ninguna falla. CÓMO: compará las palabras visibles.')
                    self.assertEqual(execute(REVIEW, request), original)
        # Joining or splitting words is visible and remains a real difference.
        for difference in (expected.replace(' ', '', 1), expected[:1] + ' ' + expected[1:]):
            with self.subTest(visible=difference):
                valid = copy.deepcopy(request)
                valid['audit']['controls']['reject'].update(observed=difference, expected_failure=difference)
                self.assertEqual(execute(REVIEW, valid)[0], 0)

    def test_a_blank_character_cannot_stand_in_for_a_space(self):
        request = trial()
        original = execute(REVIEW, request)
        self.assertEqual(original[0], 0)
        expected = request['audit']['controls']['reject']['expected']
        def result(difference):
            changed = copy.deepcopy(request)
            changed['audit']['controls']['reject'].update(observed=difference, expected_failure=difference)
            return execute(REVIEW, changed)
        for blank in ('\u2800', '\u3164', '\uffa0', '\u115f', '\u1160', '\x0b', '\x0c', '\x85', '\u200b',
                      '\U0001d159', '\U00016fe4'):
            spaced = expected.replace(' ', blank, 1)
            # A second filler of another width must not make the pair look different.
            for difference in (spaced, spaced[:-2] + '\u200b' + spaced[-2:], spaced[:-2] + '\x01' + spaced[-2:]):
                with self.subTest(difference=repr(difference)):
                    code, report = result(difference)
                    self.assertEqual((code, report['ok'], report['verified']), (2, False, []),
                                     'ERROR: un carácter en blanco acreditó el contraste. POR QUÉ: ocupa el lugar de '
                                     'un espacio y el resultado se ve igual. CÓMO: compará solo los caracteres visibles.')
                    self.assertEqual(execute(REVIEW, request), original)
            with self.subTest(visible=repr(blank)):
                self.assertEqual(result(spaced + ' 0')[0], 0)
        self.assertEqual(result('\x1b[31mEl dato negativo se acepta\x1b[0m')[0], 0)

    def test_missing_contrast_prediction_is_actionable(self):
        request = trial()
        del request['audit']['controls']['read']['expected_failure']
        code, report = execute(REVIEW, request)
        self.assertEqual(code, 2)
        self.assertTrue(any(row['id'] == 'CA01' and 'expected_failure' in row['correction']
                            for row in report['errors']))

    def test_distinct_case_sensitive_blob_paths_can_record_independent_observations(self):
        request = trial()
        base = f"https://github.com/{REPOSITORY}/blob/{request['current']['version']}/"
        request['audit']['replays']['read']['link'] = base + 'Report.txt'
        request['audit']['controls']['read']['link'] = base + 'report.txt'
        self.assertEqual(execute(REVIEW, request)[0], 0)
