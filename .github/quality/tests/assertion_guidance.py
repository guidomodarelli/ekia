"""Keep unittest's actual comparison alongside repair advice for each quality check."""


def failure_for(problem, impact, repair):
    """Provide a TestCase.failureException without modifying the test runner or its assertions."""
    class CheckFailure(AssertionError):
        def __str__(self):
            comparison = super().__str__()
            if all(label in comparison for label in ('ERROR:', 'POR QUÉ:', 'CÓMO:')):
                return comparison
            return f'ERROR: {problem} POR QUÉ: {impact} CÓMO: {repair}\n{comparison}'

    return CheckFailure
