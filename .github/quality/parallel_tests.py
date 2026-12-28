"""Run unittest discovery groups in parallel without splitting module or class fixtures."""
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor
from concurrent.futures.process import BrokenProcessPool
from io import StringIO
import multiprocessing
import os
from pathlib import Path
import sys
import unittest

WORKERS = 2
PROCESSES = multiprocessing.get_context('spawn')
DIRECTORY = Path(__file__).resolve().parent / 'tests'
REPAIR = ('ERROR: Quedaron pruebas pendientes o fallidas. '
          'POR QUÉ: La entrega requiere una ejecución completa. '
          'CÓMO: Revisá el informe y repetí python3 -m unittest discover -s .github/quality/tests -v.')


class RecordedResult(unittest.TextTestResult):
    """Keep the lifecycle of each method separate from unittest's aggregate counters."""

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.events = defaultdict(list)

    def startTest(self, test):
        self.events[test.id()].append('start')
        super().startTest(test)

    def addSuccess(self, test):
        self.events[test.id()].append('pass')
        super().addSuccess(test)

    def stopTest(self, test):
        self.events[test.id()].append('stop')
        super().stopTest(test)


def identifiers(group):
    """Read the discovery tree before unittest consumes its cases."""
    for item in group:
        if isinstance(item, unittest.BaseTestSuite):
            yield from identifiers(item)
        else:
            yield item.id()


def run_group(group):
    """Keep each module's diagnostics together, including failures and omitted cases."""
    output = StringIO()
    result = unittest.TextTestRunner(stream=output, verbosity=2, resultclass=RecordedResult).run(group)
    passed = result.wasSuccessful() and not result.skipped and not result.expectedFailures
    return result.testsRun, passed, output.getvalue(), dict(result.events)


def matches_group(group, events):
    """Compare worker results with the original group still held by the supervisor."""
    expected = set(identifiers(group))
    invalid = expected.symmetric_difference(events)
    invalid.update(name for name, steps in events.items() if steps != ['start', 'pass', 'stop'])
    if invalid:
        print('ERROR: Falta confirmar una única ejecución exitosa de', ', '.join(sorted(invalid)), file=sys.stderr)
    return not invalid


def partition(suite, index, total):
    """Assign whole modules to the least populated shard. Ties keep discovery order."""
    groups = [group for group in suite if group.countTestCases()]
    if not 0 <= index < total <= len(groups):
        raise ValueError('Cada grupo necesita un índice válido y al menos un módulo con pruebas.')
    shards = [unittest.TestSuite() for _ in range(total)]
    for group in sorted(groups, key=lambda item: item.countTestCases(), reverse=True):
        min(shards, key=lambda shard: shard.countTestCases()).addTest(group)
    return shards[index]


def main():
    loader = unittest.TestLoader()
    suite = loader.discover(str(DIRECTORY))
    if loader.errors or not suite.countTestCases():
        print(*loader.errors, REPAIR, sep='\n', file=sys.stderr)
        return 1
    # Importing a TestCase in another test module can duplicate it across shards.
    counts = Counter(identifiers(suite))
    for name, repetitions in counts.items():
        if repetitions > 1:
            print(f'ERROR: Hay un identificador repetido en la suite, {name}. '
                  'POR QUÉ: Dos ejecuciones podrían acreditar la misma prueba. '
                  'CÓMO: Revisá las clases y los imports de los módulos de prueba.', file=sys.stderr)
            return 1
    try:
        index = int(os.environ['QUALITY_SHARD_INDEX'])
        shards = int(os.environ['QUALITY_SHARD_TOTAL'])
        groups = partition(suite, index, shards)
    except (KeyError, ValueError) as error:
        raise ValueError('ERROR: Reparto de pruebas inválido. POR QUÉ: Podrían quedar grupos sin ejecutar. '
                         'CÓMO: Revisá QUALITY_SHARD_INDEX y QUALITY_SHARD_TOTAL en .github/workflows/quality.yml.') from error

    expected = groups.countTestCases()
    print(f'Grupo {index + 1}/{shards} · {expected} de {suite.countTestCases()} pruebas.', file=sys.stderr)
    total = 0
    complete = True
    with ProcessPoolExecutor(max_workers=WORKERS, mp_context=PROCESSES) as pool:
        for group, (count, passed, details, events) in zip(groups, pool.map(run_group, groups), strict=True):
            print(details, end='', file=sys.stderr, flush=True)
            total += count
            if not matches_group(group, events) or not passed or count != group.countTestCases():
                complete = False

    print(f'Pruebas de calidad · {expected} descubiertas, {total} ejecutadas.', file=sys.stderr)
    if not complete or total != expected:
        print(REPAIR, file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    # Even an abrupt exit with code zero at import time must leave CI without a passing result.
    try:
        with ProcessPoolExecutor(max_workers=1, mp_context=PROCESSES) as supervisor:
            status = supervisor.submit(main).result()
    except (SystemExit, BrokenProcessPool) as error:
        raise RuntimeError(REPAIR) from error
    sys.exit(status)
