"""Check the repair instructions visible to operators, including a clean Python without packages."""
import json
from pathlib import Path
import subprocess
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
CHECK = 'verify-issue-readiness'
COMMAND = f'make -s -C .github/quality {CHECK}'


class DiagnosticTests(unittest.TestCase):
    def check_failure(self, process):
        self.assertNotEqual(process.returncode, 0)
        report = json.loads(process.stdout)
        self.assertFalse(report['ok'])
        self.assertEqual(report['check'], CHECK)
        self.assertTrue(report['errors'])
        for error in report['errors']:
            with self.subTest(identifier=error['id']):
                message = error.get('message', '')
                self.assertIn(f"ERROR: {error['id']} · {error['reason']}", message)
                self.assertIn(f"CÓMO: {error['correction']}", message)
                self.assertIn(COMMAND, message)
                impact = message.partition('POR QUÉ: ')[2].partition(' CÓMO:')[0]
                self.assertTrue(impact.strip())
                self.assertNotIn(impact, (error['reason'], error['correction']))
        return {error['id']: error.get('message', '') for error in report['errors']}

    def test_incomplete_issue_explains_the_consequence_and_next_command(self):
        process = subprocess.run(COMMAND.split(), cwd=ROOT.parents[1], input='**Tipo** · dato-reservado',
                                 capture_output=True, text=True, timeout=10)
        messages = self.check_failure(process)
        self.assertNotIn('dato-reservado', process.stdout + process.stderr)
        self.assertIn('resultado', messages['Objetivo'])
        self.assertIn('independiente', messages['Revisa'])
        self.assertIn('prueba', messages['V01'])

    def test_missing_parser_reports_why_and_how_to_install_it(self):
        process = subprocess.run([sys.executable, '-S', '-c', f'from runner import run; run("{CHECK}")'],
                                 cwd=ROOT, input='', capture_output=True, text=True, timeout=10)
        messages = self.check_failure(process)
        self.assertEqual(set(messages), {'Markdown'})
        self.assertIn('casillas', messages['Markdown'])
        self.assertIn('pip install --require-hashes', messages['Markdown'])

    def test_corrupt_utf8_cannot_validate_an_otherwise_complete_task(self):
        for kind in ('epic', 'issue', 'subissue'):
            body = (ROOT / 'examples' / f'{kind}.md').read_bytes()
            with self.subTest(kind=kind):
                corrupt = body.replace('**Objetivo** · '.encode(), '**Objetivo** · '.encode() + b'\xff', 1)
                process = subprocess.run(COMMAND.split(), cwd=ROOT.parents[1], input=corrupt,
                                         capture_output=True, timeout=10)
                self.assertNotEqual(process.returncode, 0)
                errors = json.loads(process.stdout)['errors']
                self.assertEqual([error['id'] for error in errors], ['Markdown'])
                self.assertIn('UTF-8', errors[0]['message'])
                self.assertNotIn(b'\xff', process.stdout + process.stderr)
                recovered = subprocess.run(COMMAND.split(), cwd=ROOT.parents[1], input=body,
                                           capture_output=True, timeout=10)
                self.assertEqual(recovered.returncode, 0)
                self.assertEqual(json.loads(recovered.stdout)['errors'], [])
