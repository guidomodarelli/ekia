"""Exercise the CI entry point with real discovery, worker processes and exit codes."""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

from assertion_guidance import failure_for

RUNNER = Path(__file__).resolve().parents[1] / 'parallel_tests.py'
REPAIR = ('ERROR: El resultado del trabajo no coincide con las pruebas ejecutadas. '
          'POR QUÉ: Una ejecución parcial podría aprobar la entrega. '
          'CÓMO: Revisá los grupos con python3 .github/quality/parallel_tests.py.')
PASSING = '''import unittest
class Example(unittest.TestCase):
    def test_complete(self):
        self.assertEqual(2 + 2, 4)
'''


class ParallelTests(unittest.TestCase):
    failureException = failure_for(
        'La prueba de reparto devolvió un resultado inesperado.',
        'El trabajo podría acreditar un grupo incompleto.',
        'Repetí python3 -m unittest discover -s .github/quality/tests -p test_parallel.py -v.')

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.tests = self.root / 'tests'
        self.tests.mkdir()
        shutil.copy(RUNNER, self.root)

    def execute(self, index=0, total=1):
        environment = dict(os.environ, QUALITY_SHARD_INDEX=str(index), QUALITY_SHARD_TOTAL=str(total))
        return subprocess.run([sys.executable, '-IB', RUNNER.name], cwd=self.root, env=environment, text=True,
                              stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=25)

    def test_four_shards_cover_all_modules_once_including_a_new_file(self):
        names = [f'test_module_{index}' for index in range(9)]
        for module in names:
            (self.tests / f'{module}.py').write_text(PASSING, encoding='utf-8')
        custom = PASSING + '''
def load_tests(loader, tests, pattern):
    return unittest.BaseTestSuite(tests)
'''
        (self.tests / f'{names[-1]}.py').write_text(custom, encoding='utf-8')
        reports = []
        for index in range(4):
            result = self.execute(index, 4)
            self.assertEqual(result.returncode, 0, result.stdout)
            self.assertIn(f'Grupo {index + 1}/4', result.stdout, REPAIR)
            self.assertIn('de 9 pruebas', result.stdout, REPAIR)
            reports.append(result.stdout)
        for module in names:
            self.assertEqual(''.join(reports).count(f'{module}.Example.test_complete'), 1, REPAIR)

    def test_repeated_identifiers_block_all_shards_before_execution(self):
        first = self.tests / 'test_first.py'
        second = self.tests / 'test_second.py'
        first.write_text(PASSING, encoding='utf-8')
        for source in ('from test_first import Example\n', PASSING + '\nAlias = Example\n'):
            second.write_text(source, encoding='utf-8')
            for index in range(2):
                with self.subTest(source=source, index=index):
                    failed = self.execute(index, 2)
                    self.assertNotEqual(failed.returncode, 0, REPAIR)
                    self.assertIn('identificador repetido', failed.stdout, REPAIR)
                    self.assertNotIn(' ... ok', failed.stdout, REPAIR)
        second.write_text(PASSING, encoding='utf-8')
        for index in range(2):
            recovered = self.execute(index, 2)
            self.assertEqual(recovered.returncode, 0, recovered.stdout)
            self.assertIn('1 de 2 pruebas', recovered.stdout, REPAIR)

    def test_another_case_cannot_replace_a_missing_execution_or_result(self):
        path = self.tests / 'test_pair.py'
        source = PASSING + '''
    def test_next(self):
        self.assertTrue(True)
'''
        for action in (
            'return Example("test_complete").run(result)',
            'result.startTest(self)\n        result.stopTest(self)',
            'result.startTest(self)\n        result.addSuccess(self)',
            'result.startTest(self)\n        result.addSuccess(Example("test_complete"))\n        result.stopTest(self)',
            'result.startTest(self)\n        result.addSuccess(self)\n        result.stopTest(Example("test_complete"))',
        ):
            with self.subTest(action=action):
                path.write_text(source + f'''
    def run(self, result):
        if self._testMethodName == "test_complete":
            return super().run(result)
        {action}
''', encoding='utf-8')
                failed = self.execute()
                self.assertNotEqual(failed.returncode, 0, REPAIR)
                self.assertIn('test_pair.Example.test_next', failed.stdout, REPAIR)
        path.write_text(source, encoding='utf-8')
        recovered = self.execute()
        self.assertEqual(recovered.returncode, 0, recovered.stdout)
        self.assertIn('2 descubiertas, 2 ejecutadas', recovered.stdout, REPAIR)

    def test_invalid_or_empty_partitions_fail_before_running_any_cases(self):
        (self.tests / 'test_first.py').write_text(PASSING, encoding='utf-8')
        for index, total in ((-1, 1), (1, 1), (0, 0), (0, 2), ('x', 1), (0, '')):
            with self.subTest(index=index, total=total):
                result = self.execute(index, total)
                self.assertNotEqual(result.returncode, 0, REPAIR)
                self.assertNotIn('test_first.Example.test_complete', result.stdout, REPAIR)

    def test_a_failed_group_and_its_siblings_are_reported_then_recover(self):
        (self.tests / 'test_first.py').write_text(PASSING, encoding='utf-8')
        second = self.tests / 'test_second.py'
        second.write_text(PASSING.replace('2 + 2', '2 + 3'), encoding='utf-8')
        failed = self.execute()
        self.assertNotEqual(failed.returncode, 0, REPAIR)
        self.assertIn('5 != 4', failed.stdout, REPAIR)
        self.assertIn('test_first.Example.test_complete', failed.stdout, REPAIR)
        second.write_text(PASSING, encoding='utf-8')
        recovered = self.execute()
        self.assertEqual(recovered.returncode, 0, recovered.stdout)
        self.assertIn('2 descubiertas, 2 ejecutadas', recovered.stdout, REPAIR)
        for module in ('test_first', 'test_second'):
            self.assertEqual(recovered.stdout.count(f'{module}.Example.test_complete'), 1, REPAIR)

    def test_module_setup_runs_once_even_when_other_modules_run_concurrently(self):
        (self.tests / 'test_first.py').write_text(PASSING, encoding='utf-8')
        shared = PASSING + '''
    def test_second(self):
        self.assertEqual(4 - 2, 2)

def setUpModule():
    with open('setup', 'x', encoding='utf-8') as marker:
        marker.write('preparado')
'''
        (self.tests / 'test_shared.py').write_text(shared, encoding='utf-8')
        result = self.execute()
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertIn('3 descubiertas, 3 ejecutadas', result.stdout, REPAIR)
        self.assertEqual((self.root / 'setup').read_text(encoding='utf-8'), 'preparado', REPAIR)

    def test_empty_broken_or_incomplete_runs_fail(self):
        self.assertNotEqual(self.execute().returncode, 0, REPAIR)
        (self.tests / 'test_first.py').write_text(PASSING, encoding='utf-8')

        def override_run(action):
            return PASSING.replace('def test_complete', f'def run(self, result):\n        {action}\n    def test_complete')

        for kind, source in (
            ('abrupt import', 'import os\nos._exit(0)'),
            ('import', 'raise ImportError("falta una entrada")'),
            ('skip', PASSING.replace('def test_complete', '@unittest.skip("sin ejecutar")\n    def test_complete')),
            ('expected failure', PASSING.replace('def test_complete', '@unittest.expectedFailure\n    def test_complete')
                                        .replace('2 + 2', '2 + 3')),
            ('worker exit', PASSING.replace('self.assertEqual(2 + 2, 4)', 'import os\n        os._exit(0)')),
            ('discovery exit', PASSING + '\ndef load_tests(loader, tests, pattern):\n    raise SystemExit(0)\n'),
            ('suite exit', override_run('raise SystemExit(0)')),
            ('partial', override_run('return result')),
        ):
            with self.subTest(kind=kind):
                (self.tests / 'test_second.py').write_text(source, encoding='utf-8')
                self.assertNotEqual(self.execute().returncode, 0, REPAIR)
