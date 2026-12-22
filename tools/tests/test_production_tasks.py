"""Every kind of request the app can send has its instructions for Claude."""
import os
import re
import sys
import unittest

TOOLS_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, TOOLS_DIR)

import production_jobs  # noqa: E402

KINDS_FILE = os.path.join(TOOLS_DIR, "..", "reloop", "web", "src", "comun", "production", "constants", "jobs.ts")


class ProductionTasksTest(unittest.TestCase):
    def test_every_kind_has_instructions(self):
        with open(KINDS_FILE, encoding="utf-8") as source:
            names = re.search(r"taskNames = \{(.*?)\n\}", source.read(), re.S).group(1)
        kinds = set(re.findall(r"^\s*(\w+):", names, re.M))
        self.assertEqual(kinds, set(production_jobs.TASKS),
                         "ERROR: la app y Claude atento no conocen los mismos pedidos. POR QUÉ: un tipo sin instrucciones "
                         "corta el pedido al tomarlo. CÓMO: igualá taskNames (constants/jobs.ts) y TASKS (production_jobs.py).")


if __name__ == "__main__":
    unittest.main()
