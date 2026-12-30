"""Report GitHub checks. Only the dedicated issues workflow can supply a writer."""
import json
import os
import re
from pathlib import Path

from closure import handle_closure, recheck
from github_api import GitHubError, get, request
from policy import trusted_accounts
from pull_runs import review_run
from pulls import closing_links
from references import REPOSITORY
from runner import read_request
from signatures import configured
from workflow_results import CLOSURE, PULL_REVIEW, blocked

REPORT = 'report'
ENFORCE = 'enforce'
REOPEN = 'reopen'
OUTCOMES = {
    'ready': 'La tarea referenciada está preparada. La entrega sigue pendiente.',
    'verified': 'La evidencia corresponde al cierre y a la entrega comprobada.',
    'unlinked': 'No se pudo asociar el PR a una tarea.',
    'deferred': 'Se revisará el cierre cuando el PR apunte a la rama predeterminada.',
    'stale': 'La verificación del evento perdió vigencia.',
    'already_open': 'La tarea ya está abierta. Se conserva la explicación previa.',
    'cancelled': 'Cancelación justificada. No acredita una entrega.',
    'unexplained': 'La cancelación quedó sin justificar.',
    'reported': 'Hay requisitos pendientes. Corregilos antes de cerrar.',
    'reopened': 'Se registró el motivo y se reabrió la tarea.',
    'blocked': 'No se pudo verificar el estado de GitHub. Repetí la consulta cuando se resuelva la causa.',
}


def dispatch(payload, environment, *, read=get, writer=request, query=closing_links):
    """Trust workflow configuration only, never the event's requested mode, actors or repository."""
    repository = environment.get('GITHUB_REPOSITORY', '')
    branch = environment.get('QUALITY_DEFAULT_BRANCH', '')
    event = environment.get('GITHUB_EVENT_NAME')
    mode = environment.get('QUALITY_MODE', REPORT)
    workflow = PULL_REVIEW if event == 'workflow_run' else CLOSURE
    if not REPOSITORY.fullmatch(repository) or not branch or mode not in (REPORT, ENFORCE, REOPEN):
        return blocked(workflow, GitHubError('configuration'))
    if event == 'workflow_run':
        if mode == REOPEN:
            return blocked(PULL_REVIEW, GitHubError('configuration'))
        return review_run(payload, environment, read, query)
    manual = event == 'workflow_dispatch'
    if event not in ('issues', 'workflow_dispatch') or (manual and mode != REPORT):
        return blocked(CLOSURE, GitHubError('configuration'))
    if (manual or mode == REOPEN) and (environment.get('GITHUB_ACTIONS') != 'true'
                                       or environment.get('GITHUB_REF') != 'refs/heads/' + branch):
        return blocked(CLOSURE, GitHubError('configuration'))
    try:
        accounts = trusted_accounts(environment.get('GITHUB_REPOSITORY_OWNER_ID', ''),
                                    environment.get('QUALITY_ATTESTORS', ''))
        signer = configured(repository, branch)
    except GitHubError as error:
        return blocked(CLOSURE, error)
    if manual:
        inputs = payload.get('inputs') if isinstance(payload, dict) else None
        identifier = inputs.get('closure_event') if isinstance(inputs, dict) else None
        if not isinstance(identifier, str) or not re.fullmatch('[1-9][0-9]{0,18}', identifier):
            return blocked(CLOSURE, GitHubError('configuration'))
        return recheck(int(identifier), repository, branch, accounts, read, signer=signer)
    return handle_closure(payload, repository, branch, accounts,
                          read=read, write=writer if mode == REOPEN else None, signer=signer)


def publish(result, environment):
    """Emit only owned text, never GitHub input, in the step output and job summary."""
    outcome = result['outcome']
    output = environment.get('GITHUB_OUTPUT')
    if output:
        with Path(output).open('a', encoding='utf-8') as stream:
            print('outcome=' + outcome, file=stream)
    summary = environment.get('GITHUB_STEP_SUMMARY')
    if summary:
        with Path(summary).open('a', encoding='utf-8') as stream:
            print('## Comprobación de entrega en GitHub\n', file=stream)
            print(OUTCOMES[outcome] + '\n', file=stream)
            if 'upstream' in result:
                source = result['upstream']
                print(f"Pruebas {source['run']} · Intento {source['attempt']}\n", file=stream)
                if 'number' in source:
                    print(f"PR #{source['number']} · Entrega `{source['head']}` · "
                          f"Base `{source['base']}`\n", file=stream)
            for error in result['errors'][:30]:
                print(f"- {error['message']}", file=stream)
            if len(result['errors']) > 30:
                print('El informe JSON incluye las demás observaciones.', file=stream)
    print(json.dumps(result, ensure_ascii=False))
    return int(outcome == 'blocked' or
               (environment.get('GITHUB_EVENT_NAME') == 'workflow_dispatch' and outcome != 'verified') or
               (environment.get('QUALITY_MODE') == ENFORCE and outcome in ('reported', 'unexplained', 'unlinked', 'stale')))


if __name__ == '__main__':
    raise SystemExit(publish(dispatch(read_request(), os.environ), os.environ))
