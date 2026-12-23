"""The CI splits the tests between jobs: every file runs, and only once."""
import importlib.util
from pathlib import Path
import subprocess
import sys
import unittest

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / ".github" / "tool_test_shards.py"

specification = importlib.util.spec_from_file_location("tool_test_shards", SCRIPT)
tool_test_shards = importlib.util.module_from_spec(specification)
specification.loader.exec_module(tool_test_shards)


def run(*arguments):
    return subprocess.run([sys.executable, str(SCRIPT), *map(str, arguments)], capture_output=True, text=True, encoding="utf-8")


class ShardTests(unittest.TestCase):
    def test_every_file_runs_in_exactly_one_job(self):
        collected = subprocess.run([sys.executable, "-m", "pytest", "--collect-only", "-q", "-n", "0"], cwd=ROOT / "tools",
                                   capture_output=True, text=True, encoding="utf-8").stdout
        expected = sorted({line.split("::")[0] for line in collected.splitlines() if "::" in line})
        for total in (1, 2, 3, 5):
            with self.subTest(total=total):
                listed = [file for kind in ((), ("--render",)) for index in range(total)
                          for file in run(*kind, index, total).stdout.split()]
                self.assertEqual(sorted(set(listed)), sorted(listed), "ERROR: un archivo quedó en dos jobs. POR QUÉ: se corre dos veces. "
                                 "CÓMO: revisá shards en .github/tool_test_shards.py.")
                self.assertLessEqual(set(expected), set(listed),   # a file without tests may be listed too
                                 "ERROR: los jobs no suman todos los tests. POR QUÉ: un archivo que falta deja de probarse y el CI queda "
                                 "en verde. CÓMO: revisá discovered y shards en .github/tool_test_shards.py.")

    def test_the_slowest_files_do_not_end_up_together(self):
        slowest = sorted(tool_test_shards.SECONDS, key=tool_test_shards.SECONDS.get)[-3:]
        lists = tool_test_shards.shards(tool_test_shards.SECONDS, 3)
        self.assertEqual([sum(file in slowest for file in files) for files in lists], [1, 1, 1],
                         "ERROR: dos de los archivos más lentos caen en el mismo job. POR QUÉ: el CI tarda lo que el job más lento. "
                         "CÓMO: revisá shards en .github/tool_test_shards.py.")

    def test_a_job_without_tests_fails(self):
        self.assertEqual(run(199, 200).returncode, 1,
                         "ERROR: un job sin archivos no falló. POR QUÉ: pasaría en verde sin probar nada. "
                         "CÓMO: revisá main en .github/tool_test_shards.py.")
        for arguments in ((), (3, 3), ("uno", 3)):
            with self.subTest(arguments):
                self.assertEqual(run(*arguments).returncode, 2,
                                 "ERROR: se aceptó un shard que no existe. POR QUÉ: sus tests no correrían. "
                                 "CÓMO: revisá los argumentos en .github/tool_test_shards.py.")


if __name__ == "__main__":
    unittest.main()
