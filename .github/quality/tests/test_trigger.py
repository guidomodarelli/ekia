"""Exercise the default-branch reader against workflow_run metadata and the actual pull checks."""
from copy import deepcopy
import json
import unittest

from assertion_guidance import failure_for

from test_evidence import REPOSITORY, REVISION
from test_pulls import PATH, Pull
from test_workflow import environment
from workflow import dispatch

BASE = '3' * 40
SOURCE = 'feature/ejemplo'
COMMITS = f'repos/{REPOSITORY}/commits/{REVISION}/pulls?per_page=100&page=1'


def trigger(pull):
    """Use GitHub's completed-run shape. No artifacts, branch commands or tokens are inputs."""
    target = deepcopy(pull.event['pull_request'])
    target['id'] = 142
    target['base']['repo'] = {'id': 16}
    target['head'].update(repo={'id': 28}, ref=SOURCE)
    return {'action': 'completed', 'workflow_run': {
        'id': 501, 'run_attempt': 1, 'event': 'pull_request', 'status': 'completed', 'conclusion': 'success',
        'path': '.github/workflows/quality.yml', 'repository': {'id': 16, 'full_name': REPOSITORY},
        'head_repository': {'id': 28}, 'head_branch': SOURCE, 'head_sha': REVISION, 'pull_requests': [target]}}


def settings():
    return environment() | {'GITHUB_EVENT_NAME': 'workflow_run', 'GITHUB_REPOSITORY_ID': '16',
                            'GITHUB_SHA': BASE, 'QUALITY_MODE': 'enforce'}


class TrustedReview(unittest.TestCase):
    failureException = failure_for(
        'La revisión del PR no corresponde a la ejecución de calidad.',
        'Una ejecución ajena o desactualizada no puede acreditar la rama.',
        'Compará la asociación y ambos SHA en .github/quality/pull_runs.py.')

    def review(self, pull, event, **changes):
        return dispatch(event, settings() | changes, read=pull.read, query=pull.query, writer=self.fail)

    def test_only_valid_attempts_can_identify_an_upstream_run(self):
        for attempt in (None, False, True, 0, -1, '1', 1.5, {}):
            with self.subTest(attempt=attempt):
                pull = Pull()
                event = trigger(pull)
                if attempt is None:
                    del event['workflow_run']['run_attempt']
                else:
                    event['workflow_run']['run_attempt'] = attempt
                report = self.review(pull, event)
                self.assertEqual(report['outcome'], 'blocked')
                self.assertNotIn('upstream', report)
                self.assertFalse(pull.calls)

    def test_invalid_branch_names_never_identify_a_pull_or_trigger_a_lookup(self):
        for side in ('head', 'base'):
            for name in ('   ', '\n', 'main ', 'main\x00', 'dos ramas', 'a..b', 'a/.b', 'a/', 'a.lock'):
                for conclusion in ('success', 'failure'):
                    with self.subTest(side=side, name=name, conclusion=conclusion):
                        pull = Pull()
                        event = trigger(pull)
                        run = event['workflow_run']
                        run['conclusion'] = conclusion
                        run['pull_requests'][0][side]['ref'] = name
                        if side == 'head':
                            run['head_branch'] = name
                        report = self.review(pull, event)
                        self.assertEqual(report['outcome'], 'blocked')
                        self.assertEqual(report['upstream'], {'run': 501, 'attempt': 1})
                        self.assertFalse(pull.calls)

    def test_each_attempt_traces_only_verified_metadata_even_when_approval_fails(self):
        pull = Pull()
        event = trigger(pull)
        run = event['workflow_run']
        target = run['pull_requests'].pop()
        trace = {'run': 501, 'attempt': 1}
        missing = self.review(pull, event)
        self.assertEqual(missing['upstream'], trace)
        self.assertEqual(missing['outcome'], 'blocked')
        run['pull_requests'] = [target | {'number': 'reservado'}]
        invalid = self.review(pull, event)
        self.assertEqual(invalid['upstream'], trace)
        self.assertNotIn('reservado', json.dumps(invalid))
        run['pull_requests'] = [target]
        trace.update(number=41, head=REVISION, base=BASE)
        run['conclusion'] = 'cancelled'
        cancelled = self.review(pull, event)
        self.assertEqual(cancelled['upstream'], trace)
        self.assertEqual(cancelled['outcome'], 'reported')
        self.assertFalse(pull.calls)
        run.update(conclusion='success', run_attempt=2)
        trace['attempt'] = 2
        pull.pr['body'] = 'Closes #23'
        for status, overrides in (('reported', {}), ('stale', {'GITHUB_SHA': '4' * 40})):
            report = self.review(pull, event, **overrides)
            self.assertEqual(report['outcome'], status)
            self.assertEqual(report['upstream'], trace)
            self.assertNotIn('pull', report)
        pull.pr['body'] = 'Seguimiento de #23'
        recovered = self.review(pull, event)
        self.assertEqual(recovered['outcome'], 'ready')
        self.assertEqual(recovered['upstream'], trace)

    def test_the_run_cannot_supply_an_approval_or_an_issue_writer(self):
        pull = Pull()
        event = trigger(pull)
        event.update(mode='reopen', outcome='ready', body='Seguimiento de #23', artifacts=['dato-reservado'])
        event['workflow_run'].update(outcome='ready', body='ejemplo')
        pull.pr['body'] = 'Closes #23'
        for mode in ('report', 'enforce'):
            result = self.review(pull, event, QUALITY_MODE=mode)
            self.assertEqual(result['outcome'], 'reported')
            self.assertEqual(result['errors'][0]['id'], 'D04')
            self.assertNotIn('dato-reservado', json.dumps(result))
        self.assertEqual(self.review(pull, event, QUALITY_MODE='reopen')['outcome'], 'blocked')
        pull.pr['body'] = 'Seguimiento de #23'
        self.assertEqual(self.review(pull, event)['outcome'], 'ready')
        self.assertFalse(any('/artifacts' in path for path in pull.calls))

    def test_reject_untrusted_or_incomplete_runs_before_loading_a_task(self):
        for path, value in ((('event',), 'push'), (('status',), 'in_progress'), (('id',), True),
                            (('path',), '.github/workflows/otra.yml'), (('head_sha',), '0' * 40),
                            (('head_repository', 'id'), '28'), (('repository', 'id'), 17),
                            (('repository', 'full_name'), 'ajeno/reservado'), (('head_branch',), ''),
                            (('pull_requests',), None), (('pull_requests', 0, 'head', 'sha'), '8' * 40),
                            (('pull_requests', 0, 'base', 'repo', 'id'), 17),
                            (('pull_requests', 0, 'head', 'repo', 'id'), 29),
                            (('pull_requests', 0, 'head', 'ref'), 'otra'),
                            (('pull_requests', 0, 'url'), 'https://example.invalid/ajeno')):
            with self.subTest(path=path):
                pull = Pull()
                event = trigger(pull)
                current = event['workflow_run']
                for field in path[:-1]:
                    current = current[field]
                current[path[-1]] = value
                result = self.review(pull, event)
                self.assertEqual(result['outcome'], 'blocked')
                self.assertNotIn('ajeno', json.dumps(result))
                self.assertFalse(pull.calls)
        for overrides in ({'GITHUB_REF': 'refs/heads/Main'}, {'GITHUB_ACTIONS': 'false'},
                          {'GITHUB_REPOSITORY_ID': ''}, {'GITHUB_SHA': '0' * 40}):
            pull = Pull()
            self.assertEqual(self.review(pull, trigger(pull), **overrides)['outcome'], 'blocked')
            self.assertFalse(pull.calls)

    def test_a_failed_or_cancelled_suite_cannot_accredit_the_pull(self):
        for conclusion in ('failure', 'cancelled', 'skipped', 'timed_out', 'startup_failure'):
            pull = Pull()
            event = trigger(pull)
            event['workflow_run']['conclusion'] = conclusion
            report = self.review(pull, event)
            self.assertEqual(report['outcome'], 'reported')
            self.assertEqual(report['errors'][0]['id'], 'V03')
            event['workflow_run']['conclusion'] = 'success'
            self.assertEqual(self.review(pull, event)['outcome'], 'ready')

    def test_branch_names_are_case_sensitive_and_a_changed_base_requires_another_run(self):
        pull = Pull()
        event = trigger(pull)
        self.assertEqual(self.review(pull, event, GITHUB_SHA='4' * 40)['outcome'], 'stale')
        target = event['workflow_run']['pull_requests'][0]
        target['base']['ref'] = pull.pr['base']['ref'] = 'Main'
        self.assertEqual(self.review(pull, event)['outcome'], 'deferred')
        self.assertNotIn(f'repos/{REPOSITORY}/issues/23', pull.calls)
        target['base']['ref'] = pull.pr['base']['ref'] = 'main'
        self.assertEqual(self.review(pull, event)['outcome'], 'ready')

    def test_a_freshly_discovered_pull_cannot_prove_the_original_base(self):
        pull = Pull()
        event = trigger(pull)
        current = event['workflow_run']['pull_requests'].pop()
        current['state'] = 'open'
        current['base']['sha'] = pull.pr['base']['sha'] = '4' * 40
        pull.links[COMMITS] = [current]
        report = self.review(pull, event, GITHUB_SHA='4' * 40)
        self.assertEqual(report['outcome'], 'blocked')
        self.assertEqual(report['errors'][0]['code'], 'incomplete')
        self.assertFalse(pull.calls)
        event['workflow_run']['pull_requests'] = [current]
        self.assertEqual(self.review(pull, event, GITHUB_SHA='4' * 40)['outcome'], 'ready')

    def test_a_fork_needs_a_unique_association_in_the_run_itself(self):
        pull = Pull()
        event = trigger(pull)
        target = event['workflow_run']['pull_requests'].pop()
        second = dict(target, number=42, id=143, url='https://api.github.com/' + PATH[:-2] + '42')
        for values in ([], [target, second], [dict(target, id=True)]):
            event['workflow_run']['pull_requests'] = values
            self.assertEqual(self.review(pull, event)['outcome'], 'blocked')
            self.assertFalse(pull.calls)
        event['workflow_run']['pull_requests'] = [target]
        self.assertEqual(self.review(pull, event)['outcome'], 'ready')

    def test_a_positive_summary_identifies_both_revisions_and_the_upstream_run(self):
        from contextlib import redirect_stdout
        from io import StringIO
        from pathlib import Path
        from tempfile import TemporaryDirectory
        from workflow import publish

        pull = Pull()
        event = trigger(pull)
        event['workflow_run']['display_title'] = 'instrucción de otra rama'
        report = self.review(pull, event)
        self.assertEqual(report.get('pull'), {'number': 41, 'run': 501, 'head': REVISION, 'base': BASE})
        with TemporaryDirectory() as folder, redirect_stdout(StringIO()) as output:
            summary = Path(folder) / 'summary'
            self.assertEqual(publish(report, settings() | {'GITHUB_STEP_SUMMARY': str(summary)}), 0)
            self.assertEqual(json.loads(output.getvalue())['pull'], report['pull'])
            text = summary.read_text()
            for value in ('#41', '501', 'Intento 1', REVISION, BASE):
                self.assertIn(value, text)
            self.assertNotIn('otra rama', text)
        pull.pr['body'] = ''
        self.assertNotIn('pull', self.review(pull, event))

    def test_missing_event_fields_and_malformed_associations_never_approve(self):
        for key in ('conclusion', 'repository', 'head_repository', 'head_branch', 'pull_requests'):
            pull = Pull()
            event = trigger(pull)
            del event['workflow_run'][key]
            self.assertEqual(self.review(pull, event)['outcome'], 'blocked')
            self.assertFalse(pull.calls)
        for item in (None, {}, {'id': True}, {'id': 71, 'head': None}, {'id': 71, 'head': {}}):
            pull = Pull()
            event = trigger(pull)
            event['workflow_run']['pull_requests'] = [item]
            self.assertEqual(self.review(pull, event)['outcome'], 'blocked')
            self.assertFalse(pull.calls)
