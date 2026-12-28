"""Restrict GitHub paths to a repository and one positive issue number."""
import re
from urllib.parse import unquote

OWNER = r'[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,37}[a-zA-Z0-9])?'
NAME = r'(?!\.{1,2}(?:#|/|$))[a-zA-Z0-9._-]{1,100}'
REPOSITORY = re.compile(f'{OWNER}/{NAME}')
REFERENCE = re.compile(
    rf'(?:(?P<short>{REPOSITORY.pattern})?#|https://github\.com/(?P<link>{REPOSITORY.pattern})/issues/)'
    r'(?P<number>[1-9][0-9]{0,18})')
VERSION = re.compile(r'[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}')
COMMIT = re.compile(r'[a-fA-F0-9]{40}')


def valid_commit(value):
    """The all-zero Git ID marks an absent revision, never a measured delivery."""
    return isinstance(value, str) and bool(COMMIT.fullmatch(value)) and value != '0' * 40


def canonical_version(version):
    """Only Git object identifiers are case insensitive."""
    return version.lower() if COMMIT.fullmatch(version) else version


def resolve(value, repository):
    """Normalize aliases for cycle checks and the repository allowlist."""
    match = REFERENCE.fullmatch(value)
    if not match:
        return None
    owner = match['short'] or match['link'] or repository
    if not REPOSITORY.fullmatch(owner):
        return None
    return f"{owner.lower()}#{match['number']}"


def proof_identity(link):
    """GitHub exposes a pull request through both the issues and pull routes."""
    # URL escapes are presentation. Only the repository name and commit ignore case.
    parts = link.split('/', 7)
    if len(parts) == 8 and parts[5] == 'blob' and COMMIT.fullmatch(parts[6]):
        return '/'.join(parts[:7]).lower() + '/' + unquote(parts[7])
    return re.sub(r'^(https://github\.com/[^/]+/[^/]+)/pull/', r'\1/issues/', link.lower())
