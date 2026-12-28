"""Read trusted account IDs from workflow configuration or a live repository response."""
import re
from functools import cache

from github_api import GitHubError

ACCOUNT = re.compile(r'[1-9][0-9]{0,18}')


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
        return data['default_branch'], accounts

    return lookup
