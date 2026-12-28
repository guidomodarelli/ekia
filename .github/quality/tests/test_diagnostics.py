"""Check the repair instructions visible to operators, including a clean Python without packages."""
import json
from pathlib import Path
import subprocess
import sys
import unittest

from assertion_guidance import failure_for

ROOT = Path(__file__).resolve().parents[1]
CHECK = 'verify-issue-readiness'
COMMAND = f'make -s -C .github/quality {CHECK}'


class DiagnosticTests(unittest.TestCase):
    failureException = failure_for(
        'El control devolvió un diagnóstico incompleto o incorrecto.',
        'El responsable necesita el motivo y el siguiente paso sin revelar datos.',
        'Revisá el identificador y su corrección en .github/quality/diagnostics.py.')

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

    def test_a_checklist_rejects_damaged_text_and_recovers_after_repair(self):
        valid = (ROOT / 'examples' / 'issue.md').read_bytes().replace(b'[ ]', b'[x]')
        command = ['make', '-s', '-C', ROOT, 'verify-issue-checklist']
        for value in (b'\xff', b'\xc3', b'\xed\xa0\x80'):
            with self.subTest(sequence=value):
                process = subprocess.run(command, input=valid + value, capture_output=True, timeout=10)
                self.assertNotEqual(process.returncode, 0)
                error, = json.loads(process.stdout)['errors']
                self.assertEqual(error['id'], 'Markdown')
                self.assertIn('UTF-8', error['message'])
                self.assertIn('make -s -C .github/quality verify-issue-checklist', error['message'])
                fixed = subprocess.run(command, input=valid, capture_output=True, timeout=10)
                self.assertEqual(fixed.returncode, 0)
                self.assertTrue(json.loads(fixed.stdout)['ok'])

    def test_an_inaccessible_relation_explains_its_impact_without_disclosing_the_source(self):
        import os
        check = 'verify-issue-dependencies'
        process = subprocess.run(['make', '-s', '-C', ROOT, check], input='reservado/interno#23',
                                 capture_output=True, text=True, timeout=10,
                                 env={'GITHUB_REPOSITORY': 'example/tasks', 'PATH': os.environ['PATH']})
        self.assertNotEqual(process.returncode, 0)
        error, = json.loads(process.stdout)['errors']
        self.assertEqual(error['code'], 'forbidden')
        self.assertNotIn('reservado', process.stdout + process.stderr)
        self.assertRegex(error.get('message', ''), r'ERROR: Raíz .+ POR QUÉ: .*dependencias.* CÓMO: .+')
        self.assertIn('make -s -C .github/quality ' + check, error['message'])

    def test_rejected_repository_configuration_explains_the_authorization_boundary(self):
        import os
        process = subprocess.run(['make', '-s', '-C', ROOT, 'verify-issue-dependencies'],
                                 input='#23', capture_output=True, text=True, timeout=10,
                                 env={'GITHUB_REPOSITORY': 'example/tasks', 'PATH': os.environ['PATH'],
                                      'QUALITY_REPOSITORIES': 'dato-reservado'})
        self.assertNotEqual(process.returncode, 0)
        report = json.loads(process.stdout)
        self.assertEqual(report['visited'], 0)
        error, = report['errors']
        self.assertEqual(error['id'], 'Repositorios')
        self.assertRegex(error['message'], r'POR QUÉ: .*repositorios autorizados.* CÓMO:')
        self.assertNotIn('dato-reservado', process.stdout + process.stderr)

    def test_missing_board_fields_and_views_explain_the_impact_on_planning(self):
        from test_project import board, connection, result
        project = board()
        project.update(fields=connection([]), views=connection([]))
        code, report = result({'data': {'viewer': {'projectV2': project}}})
        self.assertNotEqual(code, 0)
        messages = {row['id']: row['message'].partition('POR QUÉ: ')[2].partition(' CÓMO:')[0]
                    for row in report['errors']}
        self.assertEqual(len(messages), 12)
        for group in ('prioridad', 'dependencia', 'épica'):
            self.assertIn('agrupar', messages['Por ' + group])
        self.assertIn('etapa', messages['Etapa'])
        self.assertIn('reanudar', messages['Bloqueo'])
        self.assertEqual(len(set(messages.values())), 12)
