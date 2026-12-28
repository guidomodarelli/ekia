"""Keep blocking conditions and repair instructions consistent across both workflows."""
from dependencies import GUIDANCE
from diagnostics import diagnostic
from issue import finding

CLOSURE = 'completion.yml'
PULL_REVIEW = 'pull-review.yml'
UNCERTAIN = {'configuration', 'forbidden', 'client', 'timeout', 'access', 'limit', 'rejected',
             'unavailable', 'incomplete'}
ACTION_NEEDED = {
    'unlinked': ('Tarea', 'El PR no identifica la tarea.', 'Agregá Seguimiento de #23 con el número real.'),
    'stale': ('Estado', 'El evento ya no corresponde al estado actual.',
              'Comprobá la versión vigente y usá su evento más reciente.'),
    'unexplained': ('D02', 'Falta justificar la cancelación.',
                    'Documentá el motivo de la cancelación en la tarea.'),
}


def explain(workflow, error):
    return diagnostic(error, f'el flujo de .github/workflows/{workflow}.')


def result(workflow, outcome, errors=(), origin=None):
    """Only expose controlled messages, local checklist IDs and classifications."""
    if not errors and outcome in ACTION_NEEDED:
        errors = [finding(*ACTION_NEEDED[outcome])]
    return {'outcome': outcome, 'origin': origin, 'errors': [explain(workflow, error) for error in errors]}


def blocked(workflow, error):
    cause = finding('GitHub', *GUIDANCE[error.code])
    cause['code'] = error.code
    if error.status:
        cause['status'] = error.status
    return result(workflow, 'blocked', [cause])
