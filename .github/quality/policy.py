"""Read trusted account IDs from workflow configuration or a live repository response."""
import re
from functools import cache
from typing import NamedTuple

from github_api import GitHubError
from signatures import Signer, configured

ACCOUNT = re.compile(r'[1-9][0-9]{0,18}')


class Policy(NamedTuple):
    """Who may record a delivery and which workflow must have reviewed it."""
    branch: str
    accounts: set[int]
    signer: Signer | None = None


# The trusted checkout sets the scope. A fork or an issue cannot add a project.
PROJECTS = {'guidomodarelli/slate': 1472576595, 'guidomodarelli/ekia': 1476089220}


def peers(primary):
    return PROJECTS.keys() - {primary} if primary in PROJECTS else set()


def trusted_accounts(owner, additional):
    accounts = [owner]
    if additional:
        accounts.extend(value.strip() for value in additional.split(','))
    if not all(ACCOUNT.fullmatch(value) for value in accounts):
        raise GitHubError('configuration')
    return {int(value) for value in accounts}


def repository_policy(read, primary, additional):
    """Cache one policy per authorized repository. Additional signers apply to the primary only."""
    @cache
    def lookup(repository):
        data = read('repos/' + repository)
        if (not isinstance(data, dict) or str(data.get('full_name')).lower() != repository
                or not isinstance(data.get('default_branch'), str) or not data['default_branch'].strip()
                or not isinstance(data.get('owner'), dict) or type(data['owner'].get('id')) is not int):
            raise GitHubError('incomplete')
        accounts = trusted_accounts(str(data['owner']['id']), additional if repository == primary else '')
        signer = configured(repository, data['default_branch'])
        if repository in peers(primary):
            if data.get('id') != PROJECTS[repository] or data.get('visibility') != 'public':
                raise GitHubError('forbidden')
            if repository == 'guidomodarelli/slate' and signer is None:
                raise GitHubError('configuration')
        return Policy(data['default_branch'], accounts, signer)

    return lookup
