"""Validate the actual workflow entry point and isolate only its GitHub transport."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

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
        pull = Pull()
        pull.pr['body'] = 'Fixes #23'
        settings = environment() | {'GITHUB_EVENT_NAME': 'pull_request_target'}
        for mode, outcome in (('report', 'reported'), ('enforce', 'reported'), ('reopen', 'blocked')):
            settings['QUALITY_MODE'] = mode
            report = dispatch(pull.event, settings, read=pull.read, query=pull.query, writer=self.fail)
            self.assertEqual(report['outcome'], outcome)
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
                settings = environment() | {'GITHUB_EVENT_NAME': 'pull_request_target', 'QUALITY_MODE': mode,
                                             'GITHUB_OUTPUT': str(output), 'GITHUB_STEP_SUMMARY': str(summary)}
                result = dispatch(pull.event, settings, read=pull.read, query=pull.query, writer=self.fail)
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
            settings = environment() | {'GITHUB_EVENT_NAME': 'pull_request_target', 'QUALITY_MODE': mode}
            result = dispatch(pull.event, settings, read=pull.read, query=pull.query, writer=self.fail)
            self.assertEqual(result['outcome'], 'unlinked')
            with redirect_stdout(StringIO()):
                self.assertEqual(publish(result, settings), expected)
