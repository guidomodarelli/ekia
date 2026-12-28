"""Recompute progress on the real dependency graph, including failures and recovery."""
import json
import os
import subprocess
import unittest

from assertion_guidance import failure_for

from delivery_graph import EPIC, LEFT, RIGHT, SHARED, Roadmap, endpoint, moment, subject
from test_evidence import REPOSITORY
from test_templates import ROOT


def evaluate(archive, reference='#100', **settings):
    from epics import evaluate as check
    return check(reference, REPOSITORY, read=archive.read, **settings)


class EpicCompletion(unittest.TestCase):
    failureException = failure_for(
        'La verificación de la épica no coincide con sus entregas.',
        'Una hija pendiente o modificada invalida la aprobación conjunta.',
        'Seguí la relación indicada en .github/quality/epics.py.')

    def test_an_incomplete_review_link_invalidates_only_the_affected_branches(self):
        for number, completed in ((EPIC, 3), (LEFT, 2), (SHARED, 0)):
            archive = Roadmap()
            note = archive.comments(number)[0]
            original = note['body']
            marker = original.splitlines()[0]
            for target in ('<url-del-informe>', '%E2%80%8BTODO'):
                with self.subTest(number=number, target=target):
                    note['body'] = marker + f'\n[Informe]({target})'
                    report = evaluate(archive)
                    self.assertEqual(report['progress']['completed'], completed)
                    self.assertFalse(report['ready'])
                    self.assertEqual(archive.closure()['outcome'], 'reported')
                    note['body'] = original
                    self.assertEqual(evaluate(archive)['progress']['completed'], 4)
                    self.assertEqual(archive.closure()['outcome'], 'verified')

    def test_simultaneous_closes_or_merge_cannot_prove_integration_order(self):
        for number, day, partial, point in ((LEFT, 3, 3, 'D01'), (SHARED, 2, 1, 'D01'), (SHARED, 1, 0, 'D04')):
            archive = Roadmap()
            for time in ('10:59:59', '11:00:00', '11:00:01', '10:59:59'):
                with self.subTest(number=number, point=point, time=time):
                    date = f'2026-01-0{day}T{time}Z'
                    if point == 'D04':
                        archive.links[f'repos/{REPOSITORY}/pulls/{number + 400}']['merged_at'] = date
                    else:
                        archive.events(number)[-1]['created_at'] = date
                        archive.items[subject(number)]['closed_at'] = date
                    report = evaluate(archive)
                    ready = time == '10:59:59'
                    self.assertEqual(report['progress']['completed'], 4 if ready else partial)
                    self.assertEqual(report['ready'], ready)
                    result = archive.closure()
                    self.assertEqual(result['outcome'], 'verified' if ready else 'reported')
                    if not ready:
                        self.assertIn(point, {entry['id'].rsplit('/', 1)[-1] for entry in result['errors']})

    def test_a_checked_parent_still_needs_an_integrated_manifest(self):
        archive = Roadmap()
        self.assertEqual(archive.closure()['outcome'], 'verified')
        archive.documents[EPIC]['current']['inputs'] = {}
        archive.sign(EPIC, 3)
        result = archive.closure()
        self.assertEqual(result['outcome'], 'reported')
        self.assertIn('D02', {error['id'] for error in result['errors']})

    def test_one_shared_child_is_counted_once_across_both_branches(self):
        archive = Roadmap()
        original = evaluate(archive)
        self.assertEqual(original['errors'], [])
        progress = original['progress']
        self.assertEqual((progress['total'], progress['completed']), (4, 4))
        self.assertEqual(progress['terminals'], {'total': 3, 'completed': 3})
        self.assertTrue(progress['scope_complete'])
        self.assertEqual(progress['levels'], [
            {'depth': 0, 'total': 1, 'completed': 1, 'pending': []},
            {'depth': 1, 'total': 2, 'completed': 2, 'pending': []},
            {'depth': 2, 'total': 1, 'completed': 1, 'pending': []}])
        for number in (EPIC, LEFT, RIGHT, SHARED):
            self.assertEqual(archive.calls.count(endpoint(number) + '/comments?per_page=100&page=1'), 1)
        self.assertEqual(evaluate(archive), original)

    def test_a_broken_joint_run_blocks_only_the_parent(self):
        archive = Roadmap()
        original = evaluate(archive)
        trial = archive.documents[EPIC]['current']['runs']['retry']
        trial['result'] = 'failed'
        archive.sign(EPIC, 3)
        report = evaluate(archive)
        self.assertIn('CA03', {error['id'] for error in report['errors']})
        self.assertEqual(report['progress']['completed'], 3)
        self.assertEqual(report['progress']['levels'][0]['pending'], ['Raíz'])
        self.assertEqual(archive.closure()['outcome'], 'reported')
        trial['result'] = 'passed'
        archive.sign(EPIC, 3)
        self.assertEqual(evaluate(archive), original)
        self.assertEqual(archive.closure()['outcome'], 'verified')

    def test_a_changed_child_invalidates_only_its_ancestors(self):
        archive = Roadmap()
        receipt = archive.documents[LEFT]['current']
        receipt['events'][4]['plan'] = f'https://github.com/{REPOSITORY}/issues/101#issuecomment-745'
        archive.sign(LEFT, 2)
        report = evaluate(archive)
        self.assertEqual(report['progress']['completed'], 3)
        self.assertIn('H01/D02', {error['id'] for error in report['errors']})
        archive.add(EPIC, 3, children=(LEFT, RIGHT))
        self.assertEqual(evaluate(archive)['errors'], [])

    def test_reopening_and_reclosing_a_shared_dependency_needs_new_integrations(self):
        archive = Roadmap()
        original = evaluate(archive)
        archive.reopen(SHARED, 4)
        result = evaluate(archive)
        progress = result['progress']
        self.assertEqual(progress['completed'], 0)
        self.assertEqual(progress['levels'][1]['pending'], ['H01', 'H02'])
        self.assertEqual(progress['levels'][2]['pending'], ['H01/B01'])
        self.assertIn('H01/B01', {error['id'] for error in result['errors']})
        self.assertEqual(archive.closure()['outcome'], 'reported')
        history = archive.events(SHARED).copy()
        archive.add(SHARED, 4, close_id=1234)
        archive.events(SHARED)[:0] = history
        self.assertEqual(evaluate(archive)['progress']['completed'], 1)
        archive.add(LEFT, 5, blockers=(SHARED,))
        self.assertEqual(evaluate(archive)['progress']['completed'], 2)
        archive.add(RIGHT, 5, blockers=(SHARED,))
        self.assertEqual(evaluate(archive)['progress']['completed'], 3)
        archive.add(EPIC, 6, children=(LEFT, RIGHT))
        self.assertEqual(evaluate(archive), original)
        self.assertEqual(archive.closure()['outcome'], 'verified')

    def test_a_missing_permission_cannot_erase_a_branch_or_disclose_it(self):
        archive = Roadmap()
        baseline = evaluate(archive)
        for path in (endpoint(LEFT), endpoint(LEFT) + '/comments?per_page=100&page=1'):
            with self.subTest(path=path):
                archive.denied.add(path)
                result = evaluate(archive)
                self.assertIn('access', {error.get('code') for error in result['errors']})
                self.assertEqual(result['progress']['completed'], 2)
                self.assertEqual(result['progress']['total'], 4)
                self.assertNotIn(REPOSITORY, json.dumps(result))
                self.assertEqual(archive.closure()['outcome'], 'blocked')
                archive.denied.clear()
                self.assertEqual(evaluate(archive), baseline)

    def test_completed_inputs_must_match_even_if_the_version_label_is_unchanged(self):
        for field, changed in (('version', 'c' * 40), ('snapshot', 'b' * 64), ('event', 9), ('event', True)):
            with self.subTest(field=field):
                archive = Roadmap()
                archive.documents[RIGHT]['current']['inputs'][subject(SHARED)][field] = changed
                archive.sign(RIGHT, 2)
                report = evaluate(archive)
                self.assertIn('H02/B01/D02', {error['id'] for error in report['errors']})
                self.assertEqual(report['progress']['completed'], 2)
                self.assertEqual(archive.closure()['outcome'], 'reported')

    def test_extra_edges_cycles_and_discarded_deliveries_are_not_silently_accepted(self):
        for fault in ('cycle', 'discarded', 'extra'):
            with self.subTest(fault=fault):
                archive = Roadmap()
                if fault == 'cycle':
                    archive.add(SHARED, 1, blockers=(EPIC,))
                elif fault == 'discarded':
                    archive.items[subject(SHARED)]['state_reason'] = 'not_planned'
                else:
                    archive.documents[LEFT]['current']['inputs'][subject(105)] = archive.proofs[SHARED]
                    archive.sign(LEFT, 2)
                report = evaluate(archive)
                self.assertTrue(report['errors'])
                self.assertEqual(report['progress']['completed'], 2 if fault == 'extra' else 0)
                self.assertEqual(archive.closure()['outcome'], 'reported')

    def test_unclosed_root_can_pass_preflight_without_counting_as_a_completed_delivery(self):
        archive = Roadmap()
        archive.items[subject(EPIC)].update(state='open', closed_at=None, state_reason=None)
        prior_close = archive.events(EPIC).pop()
        result = evaluate(archive)
        self.assertEqual(result['errors'], [])
        self.assertEqual(result['progress']['completed'], 3)
        self.assertEqual(result['progress']['levels'][0]['pending'], ['Raíz'])
        self.assertTrue(result['ready'])
        archive.events(EPIC).append({'event': 'reopened', 'created_at': moment(4, 15), 'id': 803})
        archive.items[subject(EPIC)]['state_reason'] = 'reopened'
        partial = evaluate(archive)
        self.assertFalse(partial['ready'])
        self.assertEqual([(error['id'], error['code']) for error in partial['errors']], [('Raíz', 'incomplete')])
        archive.events(EPIC).insert(0, prior_close)
        report = evaluate(archive)
        self.assertFalse(report['ready'])
        self.assertIn('D02', {error['id'] for error in report['errors']})
        self.assertEqual(report['progress']['completed'], 3)

    def test_an_individual_check_is_not_a_joint_test_of_the_deliveries(self):
        archive = Roadmap()
        document = archive.documents[EPIC]
        for section in (document['current']['runs'], document['audit']['replays']):
            section['retry']['covers'].remove('H02')
            section['inspection']['covers'].append('H02')
        document['evidence']['requirements']['H02']['runs'] = ['inspection']
        archive.sign(EPIC, 3)
        report = evaluate(archive)
        self.assertIn('H02/V03', {error['id'] for error in report['errors']})
        self.assertEqual(report['progress']['completed'], 3)
        self.assertEqual(archive.closure()['outcome'], 'reported')

    def test_command_rejects_invalid_and_unauthorized_roots_without_fetching_them(self):
        for value, code in (('#0', 'reference'), ('private/other#12', 'forbidden'), ('#4\n#5', 'reference')):
            run = subprocess.run(['make', '-s', '-C', ROOT, 'verify-epic-completion'], text=True, input=value,
                                 env={'GITHUB_REPOSITORY': REPOSITORY, 'PATH': os.environ['PATH']},
                                 capture_output=True, timeout=10)
            self.assertEqual(run.returncode, 2)
            self.assertTrue(run.stdout)
            report = json.loads(run.stdout)
            self.assertFalse(report['ok'])
            self.assertFalse(report['ready'])
            self.assertIn(code, {error.get('code') for error in report['errors']})
            self.assertNotIn('private', run.stdout + run.stderr)

    def test_a_dependency_does_not_turn_a_terminal_task_into_an_epic(self):
        archive = Roadmap()
        archive.reopen(LEFT, 4)
        progress = evaluate(archive)['progress']
        self.assertEqual(progress['terminals'], {'total': 3, 'completed': 2})
        self.assertEqual(progress['completed'], 2)
        self.assertEqual(progress['levels'][1]['pending'], ['H01'])

    def test_a_task_cannot_pass_for_an_epic_and_a_discard_is_not_an_integration(self):
        archive = Roadmap()
        report = evaluate(archive, '#101')
        self.assertFalse(report['ready'])
        self.assertIn('Tipo', {error['id'] for error in report['errors']})
        archive.items[subject(EPIC)]['state_reason'] = 'not_planned'
        report = evaluate(archive)
        self.assertFalse(report['ready'])
        self.assertIn('Estado', {error['id'] for error in report['errors']})
        self.assertEqual(report['progress']['completed'], 3)

    def test_a_native_child_reachable_at_two_depths_uses_the_closest_level_once(self):
        archive = Roadmap()
        archive.add(EPIC, 3, children=(LEFT, RIGHT, SHARED))
        original = evaluate(archive)
        self.assertTrue(original['ready'])
        self.assertEqual(original['progress']['total'], 4)
        archive.reopen(SHARED, 4)
        levels = evaluate(archive)['progress']['levels']
        self.assertEqual(len(levels), 2)
        self.assertEqual(levels[1], {'depth': 1, 'completed': 0, 'total': 3, 'pending': ['H01', 'H02', 'H03']})

    def test_separate_integration_runs_cannot_masquerade_as_one_crossing(self):
        archive = Roadmap()
        document = archive.documents[EPIC]
        for section in (document['current']['runs'], document['audit']['replays']):
            trial = section['retry']
            trial['covers'].remove('H02')
            section['other'] = dict(trial, covers=['CA03', 'H02'])
        records = document['evidence']['requirements']
        records['H02']['runs'] = ['other']
        records['CA03']['runs'].append('other')
        controls = document['audit']['controls']
        controls['other'] = controls['retry'].copy()
        archive.sign(EPIC, 3)
        report = evaluate(archive)
        self.assertFalse(report['ready'])
        self.assertIn('V03', {error['id'] for error in report['errors']})
        self.assertEqual(report['progress']['completed'], 3)

    def test_denied_scope_and_malformed_authorization_do_not_disclose_or_request_external_data(self):
        archive = Roadmap()
        result = evaluate(archive, 'private/other#12')
        self.assertFalse(result['ready'])
        self.assertFalse(result['progress']['scope_complete'])
        self.assertNotIn('private', json.dumps(result))
        self.assertFalse(archive.calls)
        settings = evaluate(archive, attestors='not-an-account')
        self.assertFalse(settings['ready'])
        self.assertEqual(settings['progress']['completed'], 0)
        self.assertNotIn('not-an-account', json.dumps(settings))
        self.assertEqual(evaluate(archive)['progress']['completed'], 4)

    def test_an_interrupted_read_is_retried_from_scratch(self):
        archive = Roadmap()
        reference = evaluate(archive)
        archive.denied.add(endpoint(SHARED) + '/events?per_page=100&page=1')
        failed = evaluate(archive)
        self.assertEqual(failed['progress']['completed'], 0)
        self.assertIn('access', {error.get('code') for error in failed['errors']})
        self.assertIn('H01/B01', {error.get('id') for error in failed['errors']})
        archive.denied.clear()
        self.assertEqual(evaluate(archive), reference)

    def test_partial_native_relations_keep_known_work_without_approving_the_incomplete_parent(self):
        for route in ('sub_issues', 'dependencies/blocked_by'):
            for cause in ('access', 'count'):
                with self.subTest(route=route, cause=cause):
                    archive = Roadmap()
                    baseline = evaluate(archive)
                    path = endpoint(EPIC) + '/' + route + '?per_page=100&page=1'
                    if route.startswith('dependencies'):
                        archive.items[subject(EPIC)]['issue_dependencies_summary']['total_blocked_by'] = 1
                    if cause == 'access':
                        archive.denied.add(path)
                    elif route == 'sub_issues':
                        archive.links[path].pop()
                    report = evaluate(archive)
                    self.assertFalse(report['ready'])
                    progress = report['progress']
                    self.assertFalse(progress['scope_complete'])
                    self.assertEqual((progress['total'], progress['completed']), (4, 3))
                    self.assertEqual(progress['levels'][0]['pending'], ['Raíz'])
                    self.assertEqual(archive.closure()['outcome'], 'blocked')
                    archive.denied.clear()
                    archive.add(EPIC, 3, children=(LEFT, RIGHT))
                    self.assertEqual(evaluate(archive), baseline)

    def test_an_incomplete_relation_blocks_only_the_affected_ancestors(self):
        archive = Roadmap()
        archive.denied.add(endpoint(LEFT) + '/dependencies/blocked_by?per_page=100&page=1')
        report = evaluate(archive)
        self.assertFalse(report['ready'])
        self.assertFalse(report['progress']['scope_complete'])
        self.assertEqual(report['progress']['completed'], 2)
        self.assertEqual(report['progress']['levels'][1]['pending'], ['H01'])
        self.assertEqual(report['progress']['terminals'], {'total': 3, 'completed': 2})

    def test_native_only_links_are_preserved_when_the_other_list_or_a_neighbor_is_incomplete(self):
        for problem in ('count', 'denied', 'bad_row'):
            with self.subTest(problem=problem):
                archive = Roadmap()
                archive.add(104, 1)
                archive.add(EPIC, 3, children=(LEFT, RIGHT, 104))
                parent = archive.items[subject(EPIC)]
                if problem == 'denied':
                    parent['issue_dependencies_summary']['total_blocked_by'] = 1
                    archive.denied.add(endpoint(EPIC) + '/dependencies/blocked_by?per_page=100&page=1')
                elif problem == 'bad_row':
                    archive.links[endpoint(EPIC) + '/sub_issues?per_page=100&page=1'][0] = {}
                else:
                    parent['sub_issues_summary']['total'] += 1
                report = evaluate(archive)
                progress = report['progress']
                self.assertFalse(report['ready'])
                self.assertFalse(progress['scope_complete'])
                self.assertEqual((progress['total'], progress['completed']), (5, 4))
                self.assertEqual(progress['terminals']['completed'], 4)

    def test_done_checks_a_joint_delivery_before_publishing_its_record(self):
        from test_completion import DONE
        from test_evidence import execute
        archive = Roadmap()
        document = archive.documents[EPIC]
        self.assertEqual(execute(DONE, document)[0], 0)
        for section in (document['current']['runs'], document['audit']['replays']):
            section['retry']['covers'].remove('H02')
            section['inspection']['covers'].append('H02')
        document['evidence']['requirements']['H02']['runs'] = ['inspection']
        archive.sign(EPIC, 3)
        code, report = execute(DONE, document)
        self.assertEqual(code, 2)
        self.assertIn('H02/V03', {error['id'] for error in report['errors']})
        self.assertEqual(report['verified'], [])

    def test_changed_relations_during_the_final_read_invalidate_the_scope(self):
        from epics import evaluate as check
        archive = Roadmap()
        reads = []

        def read(path):
            if path == endpoint(EPIC):
                reads.append(path)
                if len(reads) == 2:
                    archive.items[subject(EPIC)]['sub_issues_summary']['total'] = 3
            return archive.read(path)

        result = check('#100', REPOSITORY, read=read)
        self.assertFalse(result['ready'])
        self.assertIn('incomplete', {error.get('code') for error in result['errors']})
        self.assertFalse(result['progress']['scope_complete'])
        self.assertEqual(result['progress']['completed'], 3)

    def test_local_check_catches_missing_or_malformed_declared_inputs(self):
        from test_completion import DONE
        from test_evidence import execute
        for number in (EPIC, LEFT):
            for change in ('missing', 'wrong_type', 'invalid_event', 'bad_snapshot', 'incomplete'):
                with self.subTest(number=number, change=change):
                    archive = Roadmap()
                    document = archive.documents[number]
                    inputs = document['current']['inputs']
                    proof = next(iter(inputs.values()))
                    if change == 'missing':
                        del document['current']['inputs']
                    elif change == 'wrong_type':
                        document['current']['inputs'] = [True]
                    elif change == 'invalid_event':
                        proof['event'] = False
                    elif change == 'bad_snapshot':
                        proof['snapshot'] = 'pending'
                    else:
                        del proof['version']
                    archive.sign(number, 3 if number == EPIC else 2)
                    code, report = execute(DONE, document)
                    self.assertEqual(code, 2)
                    self.assertTrue(any(error['id'].endswith('D02') for error in report['errors']))
                    self.assertEqual(report['verified'], [])

    def assert_invalidated(self, archive, read, mode, completed, close_result='blocked'):
        from closure import handle_closure
        from epics import evaluate as check
        from test_closure import ACCOUNT
        if mode == 'report':
            result = check('#100', REPOSITORY, read=read)
            self.assertFalse(result['ready'])
            self.assertFalse(result['progress']['scope_complete'])
            self.assertEqual(result['progress']['completed'], completed)
            self.assertIn('incomplete', {item.get('code') for item in result['errors']})
        else:
            writes = []
            event = {'action': 'closed', 'issue': archive.read(endpoint(EPIC))}
            outcome = handle_closure(event, REPOSITORY, 'main', {ACCOUNT}, read=read,
                                     write=lambda *request: writes.append(request))
            self.assertEqual(outcome['outcome'], close_result)
            self.assertEqual(writes, [])

    def test_same_count_replacement_requires_a_fresh_read_for_preflight_and_closure(self):
        for number, route, completed in ((EPIC, 'sub_issues', 3), (LEFT, 'dependencies/blocked_by', 2)):
            for mode in ('report', 'close'):
                with self.subTest(number=number, mode=mode):
                    archive = Roadmap()
                    archive.add(104, 1)
                    changed = endpoint(number) + '/' + route + '?per_page=100&page=1'

                    def read(path):
                        response = archive.read(path)
                        if path == changed:
                            archive.links[path][0] = archive.items[subject(104)]
                        return response

                    self.assert_invalidated(archive, read, mode, completed)
                    self.assertFalse(evaluate(archive)['ready'])

    def test_an_invalid_child_declaration_cannot_make_a_task_terminal(self):
        archive = Roadmap()
        task = archive.items[subject(LEFT)]
        original = task['body']
        for reference in ('#abc', '#0', 'other/private#-1'):
            with self.subTest(reference=reference):
                task['body'] = original + f'\n\n## Tareas de la épica\n\n- [x] {reference} · Primer control\n'
                report = evaluate(archive)
                self.assertFalse(report['ready'])
                self.assertFalse(report['progress']['scope_complete'])
                self.assertEqual(report['progress']['terminals'], {'total': 2, 'completed': 2})
                self.assertNotIn(reference, json.dumps(report))
        task['body'] = original
        self.assertEqual(evaluate(archive)['progress']['terminals'], {'total': 3, 'completed': 3})

    def test_interrupted_second_relation_read_preserves_the_other_branch(self):
        from epics import evaluate as check
        archive = Roadmap()
        route = endpoint(LEFT) + '/dependencies/blocked_by?per_page=100&page=1'

        def read(path):
            response = archive.read(path)
            if path == route:
                archive.denied.add(path)
            return response

        report = check('#100', REPOSITORY, read=read)
        self.assertFalse(report['ready'])
        self.assertFalse(report['progress']['scope_complete'])
        self.assertEqual(report['progress']['completed'], 2)
        self.assertIn('access', {item.get('code') for item in report['errors']})
        archive.denied.clear()
        self.assertTrue(evaluate(archive)['ready'])

    def test_ancestors_are_reconfirmed_after_every_shared_child_and_their_own_relations(self):
        for parent, route in ((EPIC, endpoint(LEFT)), (EPIC, endpoint(SHARED)),
                              (LEFT, endpoint(SHARED)), (RIGHT, endpoint(SHARED)),
                              (EPIC, endpoint(LEFT) + '/dependencies/blocked_by?per_page=100&page=1'),
                              (EPIC, endpoint(EPIC) + '/sub_issues?per_page=100&page=1')):
            for mode in ('report', 'close'):
                with self.subTest(parent=parent, route=route, mode=mode):
                    archive = Roadmap()
                    visits = []

                    def read(path):
                        response = archive.read(path)
                        if path == route:
                            visits.append(path)
                            if len(visits) == 2:
                                archive.reopen(parent, 5)
                        return response

                    completed = 3 if parent == EPIC else 2
                    self.assert_invalidated(archive, read, mode, completed, 'stale' if parent == EPIC else 'blocked')
                    self.assertEqual(len(visits), 2)
                    self.assertEqual(evaluate(archive)['progress']['completed'], completed)

    def test_partial_first_read_cannot_be_repaired_by_one_later_matching_page(self):
        from epics import evaluate as check
        archive = Roadmap()
        route = endpoint(LEFT) + '/dependencies/blocked_by?per_page=100&page=1'
        reads = []

        def read(path):
            response = archive.read(path)
            if path == route:
                reads.append(path)
                if len(reads) == 1:
                    return response + response
            return response

        report = check('#100', REPOSITORY, read=read)
        self.assertEqual(len(reads), 2)
        self.assertFalse(report['ready'])
        self.assertFalse(report['progress']['scope_complete'])
        self.assertEqual(report['progress']['completed'], 2)
        self.assertEqual(report['progress']['levels'][1]['pending'], ['H01'])
        self.assertEqual(evaluate(archive)['progress']['completed'], 4)

    def test_an_invalid_shared_input_invalidates_all_reissued_parent_receipts(self):
        archive = Roadmap()
        original = evaluate(archive)
        self.assertEqual(original['progress']['completed'], 4)
        shared = archive.documents[SHARED]['current']['inputs']

        def reissue():
            archive.sign(SHARED, 1)
            for parent in (LEFT, RIGHT):
                archive.documents[parent]['current']['inputs'][subject(SHARED)] = archive.proofs[SHARED].copy()
                archive.sign(parent, 2)
                archive.documents[EPIC]['current']['inputs'][subject(parent)] = archive.proofs[parent].copy()
            archive.sign(EPIC, 3)

        shared[subject(EPIC)] = dict(archive.proofs[EPIC], event=True)
        reissue()
        rejected = evaluate(archive)
        self.assertEqual(rejected['progress']['completed'], 0)
        self.assertEqual(rejected['progress']['total'], 4)
        self.assertTrue(any(error['id'].endswith('/D02') for error in rejected['errors']))
        self.assertEqual(archive.closure()['outcome'], 'reported')
        shared.clear()
        reissue()
        self.assertEqual(evaluate(archive), original)
        self.assertEqual(archive.closure()['outcome'], 'verified')
