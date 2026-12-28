"""Bind an upstream run to one pull without reading artifacts or executing its code."""
from github_api import GitHubError, numeric_id
from issue import finding
from pulls import branch_name, check_target, commit_id, target_identity
from references import valid_commit
from workflow_results import PULL_REVIEW, blocked, result

QUALITY_PATH = '.github/workflows/quality.yml'


def run_target(run):
    """A lookup by head commit could return a new base. Require the run's original association."""
    revision = run.get('head_sha')
    source = run.get('head_branch')
    source_id = numeric_id(run.get('head_repository'))
    targets = run.get('pull_requests')
    if (not valid_commit(revision) or not branch_name(source)
            or not isinstance(targets, list) or len(targets) != 1):
        raise GitHubError('incomplete')
    target = targets[0]
    numeric_id(target)
    head = target.get('head')
    base = target.get('base')
    if (commit_id(head) != revision.lower() or head.get('ref') != source
            or numeric_id(head.get('repo')) != source_id or not isinstance(base, dict)
            or numeric_id(base.get('repo')) != numeric_id(run['repository'])):
        raise GitHubError('incomplete')
    return target


def review_run(payload, environment, read, query):
    """Only accept the default branch's reader and a completed quality run for this repository."""
    repository = environment['GITHUB_REPOSITORY'].lower()
    branch = environment['QUALITY_DEFAULT_BRANCH']
    trusted = environment.get('GITHUB_SHA')
    if (environment.get('GITHUB_ACTIONS') != 'true' or environment.get('GITHUB_REF') != 'refs/heads/' + branch
            or not valid_commit(trusted)):
        return blocked(PULL_REVIEW, GitHubError('configuration'))
    try:
        run = payload.get('workflow_run') if isinstance(payload, dict) else None
        numeric_id(run)
        project = run.get('repository')
        if (payload.get('action') != 'completed' or run.get('status') != 'completed'
                or run.get('event') != 'pull_request' or run.get('path') != QUALITY_PATH
                or str(numeric_id(project)) != environment.get('GITHUB_REPOSITORY_ID')
                or str(project.get('full_name')).lower() != repository
                or not isinstance(run.get('conclusion'), str) or not run['conclusion']):
            raise GitHubError('incomplete')
        attempt = run.get('run_attempt')
        if type(attempt) is not int or attempt < 1:
            raise GitHubError('incomplete')
    except GitHubError as error:
        return blocked(PULL_REVIEW, error)

    upstream = {'run': run['id'], 'attempt': attempt}
    try:
        if run.get('pull_requests') == []:
            error = finding('V03', 'La ejecución no identifica la base original del PR.',
                            'Comprobá el origen y la base del PR y obtené una nueva ejecución que identifique ambos SHA.')
            report = result(PULL_REVIEW, 'blocked', [dict(error, code='incomplete')])
        else:
            target = run_target(run)
            number, _, base, head = target_identity(target, repository)
            upstream.update(number=number, head=head, base=base)
            if run['conclusion'] != 'success':
                error = finding('V03', 'Las pruebas del PR quedaron sin aprobar.',
                                'Revisá el resultado de calidad de tareas y repetí las pruebas para la versión vigente.')
                report = result(PULL_REVIEW, 'reported', [error])
            else:
                report = check_target(target, repository, branch, read, query, trusted=trusted.lower())
                if report['outcome'] == 'ready':
                    report['pull'] = {'number': number, 'run': run['id'], 'head': head, 'base': base}
    except GitHubError as error:
        report = blocked(PULL_REVIEW, error)
    return report | {'upstream': upstream}
