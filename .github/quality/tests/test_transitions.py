"""Exercise the public transition checker with the documented project example."""
import copy
import json
import os
import subprocess
import unittest

from assertion_guidance import failure_for

from test_templates import ROOT, example


def history():
    return json.loads((ROOT / 'examples/transitions.json').read_text(encoding='utf-8'))


def evaluate(events, body=None):
    if body is None:
        body = example().replace('[ ]', '[x]')
    return read_transition(json.dumps({'issue': body, 'events': events}))


def read_transition(request, encoding=None):
    command = ['make', '-s', '-C', ROOT, 'verify-issue-transition']
    payload = request.encode() if isinstance(request, str) else request
    environment = dict(os.environ, PYTHONIOENCODING=encoding) if encoding else None
    result = subprocess.run(command, input=payload, capture_output=True, timeout=10, env=environment)
    if not result.stdout:
        raise AssertionError(
            'ERROR: Falta el informe de la transición y su responsable. '
            'POR QUÉ: Una etapa sin responsable impide reconstruir el historial. '
            'CÓMO: Revisá la salida de .github/quality/transitions.py.')
    return result.returncode, json.loads(result.stdout)


class TransitionTests(unittest.TestCase):
    failureException = failure_for(
        'La transición no coincide con la etapa o el responsable esperados.',
        'El historial debe preservar las causas y pruebas de cada cambio.',
        'Revisá el evento indicado en .github/quality/transitions.py.')

    def test_each_stage_has_a_next_action_and_responsible_role(self):
        events = history()
        for index, event in enumerate(events):
            with self.subTest(index=index):
                code, report = evaluate(events[:index+1])
                self.assertEqual(code, 0)
                self.assertTrue(report['ok'])
                self.assertEqual(report['state'], event['state'])
                self.assertTrue(report['action'])
                expected = 'Revisa' if event['state'] in ('In Review', 'In Verification') else 'Implementa'
                self.assertEqual(report['responsible'], expected)

    def test_each_stage_requires_its_evidence(self):
        for index, event in enumerate(history()):
            for key in event:
                if key == 'state':
                    continue
                with self.subTest(index=index, key=key):
                    events = history()[:index+1]
                    del events[-1][key]
                    code, report = evaluate(events)
                    self.assertNotEqual(code, 0)
                    self.assertFalse(report['ok'])
                    self.assertEqual(report['errors'][0]['id'], f'T{index+1:02}')
                    self.assertTrue(report['errors'][0]['correction'])

    def test_ambiguous_json_cannot_approve_a_transition(self):
        request = json.dumps({'issue': example().replace('[ ]', '[x]'), 'events': history()})
        accepted = read_transition(request)
        self.assertEqual(accepted[0], 0)
        self.assertEqual(accepted[1]['state'], 'Done')
        for encoding in ('utf-8:strict', 'utf-8:replace', 'latin-1', 'ascii'):
            with self.subTest(encoding=encoding):
                damaged = b'{"confidencial":"\xff",' + request.encode()[1:]
                code, report = read_transition(damaged, encoding)
                self.assertEqual(code, 2)
                self.assertFalse(report['ok'])
                self.assertEqual(report['errors'][0]['id'], 'Tarea')
                self.assertIn('JSON', report['errors'][0]['reason'])
                self.assertNotIn('confidencial', str(report))
                self.assertIsNone(report['state'])
                self.assertEqual(read_transition(request, encoding), accepted)
        for original, prefix in (
            ('"actor": "Revisa"', '"actor": "Implementa"'),
            ('"state": "Done"', '"state": "Blocked"'),
            ('"events": [', '"events": []'),
            ('"state": "Done"', '"reason": NaN'),
            ('"state": "Done"', '"reason": -Infinity'),
            ('"state": "Done"', r'"reason": "confidencial\ud800"'),
        ):
            with self.subTest(prefix=prefix):
                damaged = request.replace(original, prefix + ', ' + original, 1)
                code, report = read_transition(damaged)
                self.assertEqual(code, 2)
                self.assertFalse(report['ok'])
                self.assertIsNone(report['state'])
                self.assertIn('JSON', report['errors'][0]['reason'])
                self.assertIn('claves únicas', report['errors'][0]['correction'])
                self.assertNotIn('confidencial', str(report))
                self.assertEqual(report['errors'][0]['id'], 'Tarea')
                self.assertEqual(read_transition(request), accepted)

    def test_receipts_keep_their_purpose_across_stages(self):
        for index, key, prior, source in (
            (2, 'block', 1, 'dependencies'), (6, 'finding', 5, 'tests'),
            (7, 'plan', 6, 'finding'), (3, 'readiness', 2, 'block'),
            (1, 'readiness', 0, 'scope'), (5, 'change', 2, 'block'),
        ):
            with self.subTest(key=key, source=source):
                events = history()
                events[index][key] = events[prior][source].replace('/issues/', '/pull/')
                code, report = evaluate(events)
                self.assertEqual(code, 2)
                self.assertFalse(report['ok'])
                self.assertEqual(report['state'], events[index - 1]['state'])
                self.assertEqual(report['errors'][0]['id'], f'T{index+1:02}')
                self.assertIn(key, report['errors'][0]['correction'])
                self.assertIn(source, report['errors'][0]['correction'])
                if key == 'change':
                    self.assertIn('D04', {error['id'] for error in report['errors']})

    def test_block_markers_do_not_explain_a_suspension(self):
        repair = ('ERROR: Se aceptó un bloqueo sin motivo comprobable. '
                  'POR QUÉ: Una casilla o cita pendiente no justifica detener la tarea. '
                  'CÓMO: Revisá reason en T03 y repetí make -s -C .github/quality verify-issue-transition.')
        baseline = evaluate(history())
        self.assertEqual((baseline[0], baseline[1]['state']), (0, 'Done'), repair)
        for reason in ('> Pendiente', '1. TODO', '- [ ]TODO', '> TODO\n> Completar',
                      '1. TODO\n2. Ejemplo de tarea'):
            with self.subTest(reason=reason):
                events = history()
                events[2]['reason'] = reason
                code, report = evaluate(events)
                self.assertEqual((code, report['state'], report['errors'][0]['id'] if report['errors'] else None),
                                 (2, 'Ready', 'T03'), repair)
                self.assertEqual(evaluate(history()), baseline, repair)

    def test_invisible_block_reasons_do_not_justify_a_suspension(self):
        original = evaluate(history())
        self.assertEqual((original[0], original[1]['state']), (0, 'Done'))
        for reason in ('&nbsp;', '[](https://example.org)'):
            with self.subTest(reason=reason):
                events = history()
                events[2]['reason'] = reason
                code, report = evaluate(events)
                self.assertEqual(code, 2)
                self.assertEqual(report['state'], 'Ready')
                self.assertEqual(report['errors'][0]['id'], 'T03')
                self.assertIn('motivo', report['errors'][0]['correction'])
                self.assertFalse(report['ok'])
                self.assertIsNone(report['blocker'])
                self.assertEqual(evaluate(history()), original)

    def test_invisible_characters_cannot_disguise_a_placeholder_or_a_self_review(self):
        repair = ('ERROR: El historial aceptó un motivo pendiente o una revisión propia. '
                  'POR QUÉ: Los caracteres invisibles pueden simular una entrega válida. '
                  'CÓMO: Revisá .github/quality/prompts.py y repetí '
                  'make -s -C .github/quality verify-issue-transition con el historial corregido.')
        valid = evaluate(history())
        self.assertEqual((valid[0], valid[1]['state']), (0, 'Done'), repair)
        completed = example().replace('[ ]', '[x]')
        for filler in ('\u115f', '\u1160', '\u3164', '\uffa0', '\u2800', '\u0001'):
            with self.subTest(filler=ascii(filler), field='reason'):
                events = history()
                events[2]['reason'] = f'TO{filler}DO'
                code, report = evaluate(events)
                self.assertEqual((code, report['ok'], report['state']), (2, False, 'Ready'), repair)
                self.assertEqual([error['id'] for error in report['errors']], ['T03'], repair)
                self.assertEqual(evaluate(history()), valid, repair)
            with self.subTest(filler=ascii(filler), field='Revisa'):
                body = completed.replace('Equipo de control editorial', f'Equipo de trans{filler}cripción')
                code, report = evaluate(history(), body)
                self.assertEqual((code, report['ok'], report['state']), (2, False, 'In Verification'), repair)
                self.assertEqual([error['id'] for error in report['errors']], ['Revisa'], repair)
                self.assertEqual(evaluate(history(), completed), valid, repair)

    def test_blocked_is_not_done_and_resolution_is_required_to_resume(self):
        events = history()
        blocked = events[:3]
        original = copy.deepcopy(blocked)
        for invalid in (blocked + [events[-1]], blocked + [events[1]], blocked + [events[4]]):
            code, report = evaluate(invalid)
            self.assertNotEqual(code, 0)
            self.assertEqual(report['state'], 'Blocked')
            self.assertEqual(report['blocker'], {'cause': 'dependency', 'id': 'T03'})
            self.assertNotIn('guardado', json.dumps(report))
        self.assertEqual(blocked, original)
        valid = evaluate(events)
        self.assertEqual(valid[0], 0)
        self.assertEqual(valid, evaluate(events))
        self.assertEqual(valid[1]['blocks'], [{'cause': 'dependency', 'id': 'T03'}])
        self.assertIsNone(valid[1]['blocker'])

    def test_a_retry_has_no_side_effect_and_conflicting_duplicates_fail(self):
        events = history()
        for position in range(len(events)):
            with self.subTest(index=position):
                retry = events[:position+1] + events[position:]
                self.assertEqual(evaluate(retry), evaluate(events))
        self.assertNotEqual(evaluate([events[0], dict(events[0], scope=events[1]['readiness'])])[0], 0)

    def test_done_rejects_incomplete_checklists_and_preserves_the_verification_step(self):
        completed = example().replace('[ ]', '[x]')
        for field in ('I01', 'CA02', 'V02', 'D04'):
            with self.subTest(field=field):
                body = completed.replace(f'[x] **{field}', f'[ ] **{field}')
                code, report = evaluate(history(), body)
                self.assertNotEqual(code, 0)
                self.assertEqual(report['state'], 'In Verification')
                self.assertIn(field, [error['id'] for error in report['errors']])

    def test_rejects_stale_reused_or_incomplete_review_evidence(self):
        for position, change in (
                (8, {'version': 'v1'}), (9, {'version': 'v1'}), (10, {'version': 'v1'}),
                (9, {'actor': 'Implementa'}), (6, {'criterion': 'CA99'}),
                (9, {'review': 'https://github.com/example/editor/pull/..'}),
                (9, {'review': 'https://github.com/example/editor/issues/invalid'}),
                (10, {'done': 'https://github.com/example/editor/issues/23#issuecomment-9'}),
                (10, {'done': 'https://github.com/example/editor/issues/23?token=sample'})):
            with self.subTest(change=change):
                events = history()[:position+1]
                events[-1].update(change)
                code, report = evaluate(events)
                self.assertNotEqual(code, 0)
                self.assertFalse(report['ok'])
                self.assertNotIn('sample', json.dumps(report))

    def test_malformed_json_values_are_never_interpreted_as_assignments(self):
        for position, change in ((6, {'criterion': []}), (2, {'cause': {}}),
                                 (10, {'version': 2}), (4, {'state': {}})):
            with self.subTest(change=change):
                events = history()[:position+1]
                events[-1].update(change)
                code, report = evaluate(events)
                self.assertNotEqual(code, 0)
                self.assertFalse(report['ok'])
                self.assertEqual(report['state'], events[-2]['state'])

    def test_reopening_a_delivery_requires_a_new_review_before_next_close(self):
        events = history()
        observation = dict(events[6], version='v2', finding='https://github.com/example/editor/issues/23#issuecomment-11')
        self.assertEqual(evaluate(events + [observation])[1]['state'], 'Changes Requested')
        self.assertNotEqual(evaluate(events + [observation, events[-1]])[0], 0)
        self.assertNotEqual(evaluate(events + [observation, events[7], events[8]])[0], 0)

    def test_new_information_cannot_erase_a_current_block_or_a_reopening(self):
        events = history()
        pending = example().replace('[x] **R02', '[ ] **R02')
        code, report = evaluate(events[:3], pending)
        self.assertEqual(code, 0)
        self.assertEqual(report['state'], 'Blocked')
        self.assertEqual(report['blocker'], {'cause': 'dependency', 'id': 'T03'})
        self.assertNotEqual(evaluate(events[:4], pending)[0], 0)
        observation = dict(events[6], version='v2')
        code, report = evaluate(events + [observation], example())
        self.assertEqual(code, 0)
        self.assertEqual(report['state'], 'Changes Requested')
        self.assertFalse(evaluate(events, example())[1]['ok'])

    def test_supplementing_proof_on_the_same_delivery_requires_new_review(self):
        events = history()
        events[6]['scope'] = 'evidence'
        update = dict(events[5], tests='https://github.com/example/editor/actions/runs/155')
        self.assertNotEqual(evaluate(events[:8] + [events[5]])[0], 0)
        code, report = evaluate(events[:8] + [update])
        self.assertEqual(code, 0)
        self.assertEqual(report['state'], 'In Review')
        self.assertNotEqual(evaluate(events[:8] + [update, dict(events[-1], version='v1')])[0], 0)

    def test_repeating_a_previous_rejected_delivery_is_not_a_new_revision(self):
        events = history()
        retry = events + [dict(events[6], version='v2'), events[7], events[5]]
        code, report = evaluate(retry)
        self.assertNotEqual(code, 0)
        self.assertEqual(report['state'], 'In Progress')

    def test_a_resumed_review_cannot_swap_the_change_behind_the_same_version(self):
        events = history()
        blocked = events[:6] + [events[2]]
        stale = dict(events[5], resolution=events[3]['resolution'])
        self.assertEqual(evaluate(blocked + [stale])[0], 2)
        resume = dict(events[5], resolution='https://github.com/example/editor/issues/23#issuecomment-54')
        self.assertEqual(evaluate(blocked + [resume])[0], 0)
        for key, value in (('change', 'https://github.com/example/editor/pull/58'), ('version', 'v3')):
            with self.subTest(field=key):
                code, report = evaluate(blocked + [dict(resume, **{key: value})])
                self.assertNotEqual(code, 0)
                self.assertEqual(report['state'], 'Blocked')

    def test_a_new_version_cannot_reuse_a_previous_test_or_approval(self):
        events = history()
        reopened = events + [dict(events[6], version='v2'), events[7]]
        updated = dict(events[8], version='v3', tests='https://github.com/example/editor/actions/runs/157')
        review = dict(events[9], version='v3', review='https://github.com/example/editor/pull/41#pullrequestreview-145')
        self.assertEqual(evaluate(reopened + [updated, review])[0], 0)
        for proof in ('tests', 'review'):
            with self.subTest(proof=proof):
                if proof == 'tests':
                    stale = [dict(updated, tests=events[8]['tests'])]
                else:
                    stale = [updated, dict(review, review=events[9]['review'])]
                code, report = evaluate(reopened + stale)
                self.assertNotEqual(code, 0)
                self.assertFalse(report['ok'])

    def test_a_second_closure_needs_fresh_final_controls(self):
        events = history()
        reopened = events + [dict(events[6], version='v2'), events[7]]
        updated = dict(events[8], version='v3', tests='https://github.com/example/editor/actions/runs/157')
        review = dict(events[9], version='v3', review='https://github.com/example/editor/pull/41#pullrequestreview-145')
        base = reopened + [updated, review]
        proofs = {'acceptance': 'https://github.com/example/editor/issues/23#issuecomment-15',
                  'integration': 'https://github.com/example/editor/actions/runs/160',
                  'done': 'https://github.com/example/editor/issues/23#issuecomment-16'}
        final = dict(events[10], version='v3', **proofs)
        self.assertEqual(evaluate(base + [final])[0], 0)
        for key in proofs:
            with self.subTest(key=key):
                code, report = evaluate(base + [dict(final, **{key: events[10][key]})])
                self.assertNotEqual(code, 0)
                self.assertEqual(report['state'], 'In Verification')

    def test_a_resumed_correction_cannot_change_the_original_finding_or_scope(self):
        events = history()
        blocked = events[:7] + [events[2]]
        stale = dict(events[6], resolution=events[3]['resolution'])
        self.assertEqual(evaluate(blocked + [stale])[0], 2)
        resume = dict(events[6], resolution='https://github.com/example/editor/issues/23#issuecomment-54')
        self.assertEqual(evaluate(blocked + [resume])[0], 0)
        for key, value in (('criterion', 'CA01'), ('scope', 'evidence'), ('finding', events[2]['block'])):
            with self.subTest(field=key):
                code, report = evaluate(blocked + [dict(resume, **{key: value})])
                self.assertNotEqual(code, 0)
                self.assertEqual(report['state'], 'Blocked')

    def test_resolution_must_be_new_evidence_not_the_block_or_previous_preparation(self):
        events = history()
        for proof in (events[2]['block'], events[1]['dependencies'], events[0]['scope']):
            for spelling in (proof, proof.replace('example/editor', 'EXAMPLE/Editor')):
                with self.subTest(proof=spelling):
                    changed = history()
                    changed[3]['resolution'] = spelling
                    code, report = evaluate(changed)
                    self.assertNotEqual(code, 0)
                    self.assertEqual(report['blocker'], {'cause': 'dependency', 'id': 'T03'})
                    self.assertEqual(report['errors'][0]['id'], 'T04')

    def test_repository_case_cannot_disguise_reuse_of_checks_or_links(self):
        for index, key, previous, source in ((8, 'tests', 5, 'tests'), (10, 'done', 10, 'acceptance'),
                                             (10, 'done', 9, 'review'), (10, 'integration', 8, 'tests')):
            with self.subTest(key=key, source=source):
                events = history()
                events[index][key] = events[previous][source].replace('example/editor', 'EXAMPLE/Editor')
                code, report = evaluate(events)
                self.assertNotEqual(code, 0)
                self.assertEqual(report['errors'][0]['id'], f'T{index+1:02}')

    def test_correction_scope_distinguishes_proof_only_from_a_new_delivery(self):
        for scope in ([], 'evidence', None, 'other'):
            with self.subTest(scope=scope):
                events = history()
                events[6]['scope'] = scope
                code, report = evaluate(events)
                self.assertNotEqual(code, 0)
                self.assertEqual(report['errors'][0]['id'], 'T09' if scope == 'evidence' else 'T07')

    def test_github_proof_anchors_must_match_the_resource(self):
        for path in ('issues/23#pullrequestreview-45', 'actions/runs/150#issuecomment-2',
                     'commit/' + 'a' * 40 + '#discussion_r2'):
            with self.subTest(path=path):
                events = history()
                events[9]['review'] = 'https://github.com/example/editor/' + path
                code, report = evaluate(events)
                self.assertNotEqual(code, 0)
                self.assertEqual(report['errors'][0]['id'], 'T10')

    def test_ready_after_a_dependency_block_requires_a_fresh_dependency_check(self):
        events = history()
        events[3]['dependencies'] = events[1]['dependencies']
        code, report = evaluate(events)
        self.assertNotEqual(code, 0)
        self.assertEqual(report['state'], 'Blocked')
        self.assertEqual(report['errors'][0]['id'], 'T04')

    def test_git_sha_case_is_not_a_fresh_version_but_content_labels_can_differ(self):
        for revision, expected in (('abcdef' * 6 + '1234', 2), ('release-a', 0)):
            with self.subTest(revision=revision):
                events = history()
                for index in (5, 6, 8, 9, 10):
                    events[index]['version'] = revision if index < 8 else revision.upper()
                code, report = evaluate(events)
                self.assertEqual(code, expected)
                if expected:
                    self.assertEqual(report['errors'][0]['id'], 'T09')

    def test_an_earlier_finding_is_not_a_new_approval(self):
        events = history()
        events[10]['done'] = events[6]['finding']
        code, report = evaluate(events)
        self.assertEqual(code, 2)
        self.assertEqual(report['errors'][0]['id'], 'T11')

    def test_epic_corrections_can_identify_an_existing_child(self):
        for criterion, expected in (('H01', 0), ('H02', 0), ('H03', 2)):
            with self.subTest(criterion=criterion):
                events = history()[:7]
                events[6]['criterion'] = criterion
                code, report = evaluate(events, example('epic'))
                self.assertEqual(code, expected)
                self.assertEqual(report['state'], 'In Review' if expected else 'Changes Requested')

    def test_blocked_assigns_the_actor_who_can_restore_each_stage(self):
        for index in (0, 1, 4, 5, 6, 9):
            events = history()
            with self.subTest(stage=events[index]['state']):
                block = dict(events[2], block='https://github.com/example/editor/issues/23#issuecomment-40')
                blocked = events[:index+1] + [block]
                code, report = evaluate(blocked)
                self.assertEqual(code, 0)
                self.assertEqual(report['state'], 'Blocked')
                actor = report['responsible']
                self.assertEqual(actor, events[index]['actor'])
                resume = dict(events[index], actor=actor,
                              resolution='https://github.com/example/editor/issues/23#issuecomment-41')
                if index == 1:
                    resume['dependencies'] = 'https://github.com/example/editor/issues/23#issuecomment-42'
                code, report = evaluate(blocked + [resume])
                self.assertEqual(code, 0)
                self.assertEqual(report['state'], events[index]['state'])

    def test_pull_and_issue_routes_cannot_present_the_same_receipt_twice(self):
        for index, key, previous, source in ((3, 'resolution', 2, 'block'), (3, 'dependencies', 1, 'dependencies'),
                                             (10, 'done', 10, 'acceptance'), (10, 'acceptance', 9, 'review')):
            with self.subTest(key=key):
                events = history()
                if previous == 9:
                    events[9]['review'] = 'https://github.com/example/editor/pull/41#issuecomment-47'
                    events[index][key] = events[9]['review'].replace('/pull/', '/issues/')
                else:
                    events[index][key] = events[previous][source].replace('/issues/', '/pull/')
                code, report = evaluate(events)
                self.assertEqual(code, 2)
                self.assertEqual(report['errors'][0]['id'], f'T{index+1:02}')
        events = history()
        events[3]['resolution'] = 'https://github.com/example/pull/issues/23#issuecomment-34'
        events[3]['readiness'] = 'https://github.com/example/issues/issues/23#issuecomment-34'
        self.assertEqual(evaluate(events)[0], 0)
