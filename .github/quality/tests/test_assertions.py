"""Exercise failure messages from actual checks, including tests predating the guidance."""
from pathlib import Path
import unittest

from assertion_guidance import failure_for


def suites(cases):
    for case in cases:
        if isinstance(case, unittest.TestSuite):
            yield from suites(case)
        else:
            yield case


class AssertionDiagnostics(unittest.TestCase):
    failureException = failure_for(
        'Falta la guía de reparación de una aserción.',
        'Sin la comparación original no se puede localizar la diferencia.',
        'Revisá el mensaje de la clase en .github/quality/tests/assertion_guidance.py.')

    def test_every_check_explains_a_mismatch_and_preserves_the_original_comparison(self):
        cases = unittest.TestLoader().discover(str(Path(__file__).parent))
        types = {type(case) for case in suites(cases)}
        requirement = ('ERROR: Falta un diagnóstico de aserción o se perdió la comparación. '
                       'POR QUÉ: Es necesario identificar el dato incorrecto y qué revisar. '
                       'CÓMO: Revisá .github/quality/tests/assertion_guidance.py y la clase indicada.')
        self.assertTrue(types, requirement)
        for case_type in sorted(types, key=lambda case: case.__name__):
            with self.subTest(check=case_type.__name__):
                case = case_type()
                with self.assertRaises(AssertionError, msg=requirement) as failure:
                    case.assertEqual(17, 23)
                message = str(failure.exception)
                self.assertRegex(message, r'ERROR: .+ POR QUÉ: .+ CÓMO: .+\.github/quality(?:/| (?:verify-|prepare-))\S+', requirement)
                self.assertIn('17 != 23', message, requirement)
