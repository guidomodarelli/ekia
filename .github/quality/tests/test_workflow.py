"""Validate the actual workflow entry point and isolate only its GitHub transport."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

from assertion_guidance import failure_for

from test_closure import ACCOUNT, Archive
from test_evidence import REPOSITORY
from test_pulls import Pull
from test_templates import ROOT

sys.path.insert(0, str(ROOT))
from workflow import dispatch


def environment():
    return {'GITHUB_REPOSITORY': REPOSITORY, 'GITHUB_EVENT_NAME': 'issues',
            'GITHUB_REPOSITORY_OWNER_ID': str(ACCOUNT), 'GITHUB_ACTIONS': 'true',
            'GITHUB_REF': 'refs/heads/main', 'QUALITY_DEFAULT_BRANCH': 'main'}


class PolicyTests(unittest.TestCase):
    failureException = failure_for(
        'La política de entrega produjo un resultado o permiso inesperado.',
        'La corrección automática debe respetar el modo y los permisos vigentes.',
        'Revisá el evento y la configuración de .github/quality/workflow.py.')

    def test_issue_content_cannot_enable_a_writer(self):
        archive = Archive()
        archive.event.update(QUALITY_MODE='reopen', mode='reopen', trusted=[55])
        settings = environment()
        self.assertEqual(dispatch(archive.event, settings, read=archive.read, writer=archive.write)['outcome'], 'reported')
        self.assertFalse(archive.writes)
        settings['QUALITY_MODE'] = 'reopen'
        self.assertEqual(dispatch(archive.event, settings, read=archive.read, writer=archive.write)['outcome'], 'reopened')
        self.assertEqual(len(archive.writes), 2)

    def test_an_unknown_mode_ref_or_caller_has_no_effect(self):
        for key, value in (('GITHUB_REPOSITORY', ''), ('QUALITY_DEFAULT_BRANCH', ''), ('QUALITY_MODE', 'yes'),
                           ('GITHUB_REF', 'refs/pull/41/merge'), ('GITHUB_ACTIONS', 'false'),
                           ('GITHUB_REPOSITORY_OWNER_ID', 'gotcha'), ('QUALITY_ATTESTORS', '55; 66'),
                           ('GITHUB_EVENT_NAME', 'issue_comment')):
            with self.subTest(key=key):
                archive = Archive()
                settings = environment() | {'QUALITY_MODE': 'reopen', key: value}
                result = dispatch(archive.event, settings, read=archive.read, writer=archive.write)
                self.assertEqual(result['outcome'], 'blocked')
                self.assertFalse(archive.writes)
                self.assertFalse(archive.calls[1:])

    def test_an_explicit_issuer_can_attest_and_a_wrong_one_cannot(self):
        archive = Archive()
        archive.attest(author=721)
        settings = environment()
        self.assertEqual(dispatch(archive.event, settings, read=archive.read)['outcome'], 'reported')
        settings['QUALITY_ATTESTORS'] = ' 70, 721'
        self.assertEqual(dispatch(archive.event, settings, read=archive.read)['outcome'], 'verified')
        self.assertFalse(archive.writes)

    def test_no_pull_event_can_authorize_a_write(self):
        for event in ('pull_request', 'pull_request_target'):
            for mode in ('report', 'enforce', 'reopen'):
                with self.subTest(event=event, mode=mode):
                    pull = Pull()
                    settings = environment() | {'GITHUB_EVENT_NAME': event, 'QUALITY_MODE': mode}
                    report = dispatch(pull.event, settings, read=pull.read, writer=self.fail)
                    self.assertEqual(report['outcome'], 'blocked')
                    self.assertFalse(pull.calls)

    def test_pull_metadata_check_is_read_only_even_with_an_issue_closing_keyword(self):
        pull = Pull()
        pull.pr['body'] = 'Fixes #23'
        self.assertEqual(pull.run()['outcome'], 'reported')
        self.assertFalse(any('/issues/23' in path for path in pull.calls))

    def test_runner_fails_safely_without_printing_untrusted_payloads(self):
        for data in ('{"issue": null}', '{"number":1,"number":2}', '["confidencial"]',
                     '{"issue": "confidencial\\ud800"}'):
            with self.subTest(case=data), tempfile.TemporaryDirectory() as folder:
                output = Path(folder) / 'outputs'
                summary = Path(folder) / 'summary'
                settings = environment() | {'PATH': os.environ['PATH'], 'GITHUB_OUTPUT': str(output),
                                             'GITHUB_STEP_SUMMARY': str(summary)}
                run = subprocess.run([sys.executable, ROOT / 'workflow.py'], input=data, text=True, env=settings,
                                     capture_output=True, timeout=10)
                self.assertEqual(run.returncode, 1)
                self.assertEqual(json.loads(run.stdout)['outcome'], 'blocked')
                self.assertEqual(output.read_text(), 'outcome=blocked\n')
                self.assertIn('GitHub', summary.read_text())
                self.assertNotIn('confidencial', summary.read_text() + run.stderr + run.stdout)

    def test_an_issue_reopened_by_the_job_cannot_trigger_another_reopen(self):
        archive = Archive()
        archive.event['action'] = 'reopened'
        report = dispatch(archive.event, environment() | {'QUALITY_MODE': 'reopen'},
                          read=archive.read, writer=archive.write)
        self.assertEqual(report['outcome'], 'blocked')
        self.assertFalse(archive.writes)

    def test_an_informational_report_and_an_enforced_check_have_different_exit_codes(self):
        from contextlib import redirect_stdout
        from io import StringIO
        from workflow import publish
        pull = Pull()
        pull.pr['body'] = 'Fixes #23\n::error::confidencial'
        for mode, expected in (('report', 0), ('enforce', 1)):
            with self.subTest(mode=mode), tempfile.TemporaryDirectory() as folder:
                output, summary = Path(folder) / 'outputs', Path(folder) / 'summary'
                settings = environment() | {'GITHUB_EVENT_NAME': 'pull_request', 'QUALITY_MODE': mode,
                                             'GITHUB_OUTPUT': str(output), 'GITHUB_STEP_SUMMARY': str(summary)}
                result = pull.run()
                with redirect_stdout(StringIO()) as terminal:
                    self.assertEqual(publish(result, settings), expected)
                self.assertEqual(json.loads(terminal.getvalue()), result)
                self.assertEqual(output.read_text(), 'outcome=reported\n')
                self.assertIn('D04', summary.read_text())
                self.assertNotIn('confidencial', terminal.getvalue() + output.read_text() + summary.read_text())

    def test_enforcement_rejects_unlinked_pulls_without_failing_informational_runs(self):
        from contextlib import redirect_stdout
        from io import StringIO
        from workflow import publish
        pull = Pull()
        pull.pr['body'] = None
        for mode, expected in (('report', 0), ('enforce', 1)):
            settings = environment() | {'GITHUB_EVENT_NAME': 'pull_request', 'QUALITY_MODE': mode}
            result = pull.run()
            self.assertEqual(result['outcome'], 'unlinked')
            with redirect_stdout(StringIO()):
                self.assertEqual(publish(result, settings), expected)

    def test_action_summary_and_safely_reopened_issue_explain_the_failed_control(self):
        from contextlib import redirect_stdout
        from io import StringIO
        from workflow import publish
        archive = Archive()
        result = dispatch(archive.event, environment() | {'QUALITY_MODE': 'reopen'},
                          read=archive.read, writer=archive.write)
        self.assertEqual(result['outcome'], 'reopened')
        with tempfile.TemporaryDirectory() as folder:
            summary = Path(folder) / 'summary'
            settings = environment() | {'GITHUB_STEP_SUMMARY': str(summary)}
            with redirect_stdout(StringIO()) as terminal:
                self.assertEqual(publish(result, settings), 0)
            report = json.loads(terminal.getvalue())
            texts = [summary.read_text(), archive.writes[0][2]['body'], report['errors'][0].get('message', '')]
            for message in texts:
                self.assertRegex(message, 'ERROR: D02 .+ POR QUÉ: .+ CÓMO: .+')
                self.assertIn('.github/workflows/completion.yml', message)

    def test_unlinked_or_stale_pull_reports_the_next_action_without_leaking_input(self):
        for field, outcome in (('body', 'unlinked'), ('state', 'stale')):
            with self.subTest(field=field):
                pull = Pull()
                pull.pr[field] = 'reserva-de-prueba' if field == 'body' else 'closed'
                report = pull.run()
                self.assertEqual(report['outcome'], outcome)
                self.assertTrue(report['errors'])
                self.assertRegex(report['errors'][0]['message'], r'ERROR: .+ POR QUÉ: .+ CÓMO: .+')
                self.assertNotIn('reserva-de-prueba', json.dumps(report))

    def test_malformed_references_are_reported_without_approving_or_looking_up_a_partial_list(self):
        from contextlib import redirect_stdout
        from io import StringIO
        from workflow import publish
        for line in ('Seguimiento de #23 y #99', 'Seguimiento de\u00a0#99', 'Seguimiento de: #99',
                     ' Seguimiento de #99', '- Seguimiento de #99', '1. Seguimiento de #99',
                     'Seguimiento de la migración en otra etapa.', 'Seguimiento de#99'):
            with self.subTest(line=line):
                pull = Pull()
                pull.pr['body'] += '\n' + line
                report = pull.run()
                self.assertEqual(report['outcome'], 'reported')
                self.assertEqual(report['errors'][0]['code'], 'reference')
                self.assertIn('Seguimiento de #23', report['errors'][0]['correction'])
                self.assertNotIn('99', json.dumps(report))
                self.assertFalse(any('/issues/' in path for path in pull.calls))
                with redirect_stdout(StringIO()):
                    self.assertEqual(publish(report, {'QUALITY_MODE': 'report'}), 0)
                    self.assertEqual(publish(report, {'QUALITY_MODE': 'enforce'}), 1)
                pull.pr['body'] = 'Seguimiento de #23'
                self.assertEqual(pull.run()['outcome'], 'ready')

    def test_a_pull_summary_identifies_the_read_only_workflow_in_every_failure_mode(self):
        from contextlib import redirect_stdout
        from io import StringIO
        from workflow import publish
        for failure, outcome in (('keyword', 'reported'), ('reference', 'reported'), ('body', 'unlinked'),
                                 ('head', 'stale'), ('access', 'blocked')):
            with self.subTest(failure=failure), tempfile.TemporaryDirectory() as folder:
                pull = Pull()
                if failure == 'head':
                    pull.event['pull_request']['head']['sha'] = '6' * 40
                elif failure == 'access':
                    pull.graph['errors'] = [{'message': 'dato-reservado'}]
                else:
                    pull.pr['body'] = {'keyword': 'Closes #23', 'reference': 'Seguimiento de #0', 'body': None}[failure]
                report = pull.run()
                self.assertEqual(report['outcome'], outcome)
                summary = Path(folder) / 'summary'
                with redirect_stdout(StringIO()) as output:
                    status = publish(report, {'GITHUB_STEP_SUMMARY': str(summary), 'QUALITY_MODE': 'report'})
                self.assertEqual(status, int(failure == 'access'))
                for text in (summary.read_text(), output.getvalue()):
                    self.assertIn('.github/workflows/pull-review.yml', text)
                    self.assertNotIn('completion.yml', text)
                    self.assertNotIn('dato-reservado', text)
