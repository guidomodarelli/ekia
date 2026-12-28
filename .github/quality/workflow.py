"""Dispatch trusted GitHub events. Only the dedicated issues job can supply a writer."""
import json
import os
from pathlib import Path
import re

from closure import blocked, handle_closure
from github_api import GitHubError, get, request
from pulls import closing_links, handle_pull
from references import REPOSITORY
from runner import read_request

REPORT = 'report'
ENFORCE = 'enforce'
REOPEN = 'reopen'
ACCOUNT = re.compile(r'[1-9][0-9]{0,18}')
OUTCOMES = {
    'ready': 'La tarea referenciada está preparada. La entrega sigue pendiente.',
    'verified': 'La evidencia corresponde al cierre y a la entrega comprobada.',
    'unlinked': 'Falta la tarea del PR. Agregá Seguimiento de #23 con el número real.',
    'deferred': 'Se revisará el cierre cuando el PR apunte a la rama predeterminada.',
    'stale': 'El estado cambió. Comprobá la versión más reciente.',
    'already_open': 'La tarea ya está abierta. Se conserva la explicación previa.',
    'cancelled': 'Cancelación justificada. No acredita una entrega.',
    'unexplained': 'Documentá el motivo de la cancelación en la tarea.',
    'reported': 'Hay requisitos pendientes. Corregilos antes de cerrar.',
    'reopened': 'Se registró el motivo y se reabrió la tarea.',
    'blocked': 'No se pudo verificar el estado de GitHub. Repetí la consulta cuando se resuelva la causa.',
}


def dispatch(payload, environment, *, read=get, query=closing_links, writer=request):
    """Trust workflow configuration only, never the event's requested mode, actors or repository."""
    repository = environment.get('GITHUB_REPOSITORY', '')
    branch = environment.get('QUALITY_DEFAULT_BRANCH', '')
    event = environment.get('GITHUB_EVENT_NAME')
    mode = environment.get('QUALITY_MODE', REPORT)
    if not REPOSITORY.fullmatch(repository) or not branch or mode not in (REPORT, ENFORCE, REOPEN):
        return blocked(GitHubError('configuration'))
    if event == 'pull_request_target' and mode != REOPEN:
        return handle_pull(payload, repository, branch, read=read, query=query)
    if event != 'issues' or (mode == REOPEN and (environment.get('GITHUB_ACTIONS') != 'true'
                                                or environment.get('GITHUB_REF') != 'refs/heads/' + branch)):
        return blocked(GitHubError('configuration'))
    accounts = [environment.get('GITHUB_REPOSITORY_OWNER_ID', '')]
    additional = environment.get('QUALITY_ATTESTORS', '')
    if additional:
        accounts.extend(value.strip() for value in additional.split(','))
    if not all(ACCOUNT.fullmatch(value) for value in accounts):
        return blocked(GitHubError('configuration'))
    return handle_closure(payload, repository, branch, {int(value) for value in accounts},
                          read=read, write=writer if mode == REOPEN else None)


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
            for error in result['errors'][:30]:
                print(f"- **{error['id']}** · {error['reason']} {error['correction']}", file=stream)
            if len(result['errors']) > 30:
                print('El informe JSON incluye las demás observaciones.', file=stream)
    print(json.dumps(result, ensure_ascii=False))
    return int(outcome == 'blocked' or
               (environment.get('QUALITY_MODE') == ENFORCE and outcome in ('reported', 'unexplained', 'unlinked', 'stale')))


if __name__ == '__main__':
    raise SystemExit(publish(dispatch(read_request(), os.environ), os.environ))
