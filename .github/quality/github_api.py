"""Use the caller's GitHub CLI authorization. Never print upstream text or headers."""
import json
import subprocess

from references import resolve

REQUEST_TIMEOUT = 20
PAGE_SIZE = 100
REPOSITORY_URL = 'https://api.github.com/repos/'
RELATIONS = (
    ('H', 'sub_issues_summary', 'total', 'sub_issues'),
    ('B', 'issue_dependencies_summary', 'total_blocked_by', 'dependencies/blocked_by'),
)


class GitHubError(Exception):
    """Keep classifications stable even if GitHub changes an error message."""

    def __init__(self, code, status=None):
        super().__init__(code)
        self.code = code
        self.status = status


def get(path):
    """Read a GitHub resource as data. Only a structured HTTP status informs the result."""
    return request('GET', path)


def request(method, path, payload=None):
    """Use a fixed method, endpoint and JSON payload. Transport errors never expose the payload."""
    command = ['gh', 'api', '--hostname', 'github.com', '--include', '--method', method, path]
    options = {'stdin': subprocess.DEVNULL}
    if payload is not None:
        command.extend(['--input', '-'])
        options = {'input': json.dumps(payload).encode()}
    try:
        result = subprocess.run(command, capture_output=True, timeout=REQUEST_TIMEOUT, **options)
    except subprocess.TimeoutExpired as error:
        raise GitHubError('timeout') from error
    except OSError as error:
        raise GitHubError('client') from error
    expected = 201 if method == 'POST' and path != 'graphql' else 200
    return response_data(result.stdout, result.returncode, expected=expected)


def response_data(output, exit_code, *, expected=200):
    """Separate transport errors from incomplete records, access failures and rate limits."""
    headers, _, body = output.replace(b'\r\n', b'\n').partition(b'\n\n')
    first = headers.partition(b'\n')[0].split()
    if len(first) < 2 or not first[0].startswith(b'HTTP/') or not first[1].isdigit() or len(first[1]) != 3:
        raise GitHubError('unavailable' if exit_code else 'incomplete')
    status = int(first[1])
    fields = {key.lower(): value.strip() for key, _, value in
              (line.partition(b':') for line in headers.splitlines()[1:])}
    if status == 429 or (status == 403 and (fields.get(b'x-ratelimit-remaining') == b'0'
                                           or b'retry-after' in fields)):
        raise GitHubError('limit', status)
    if status in (401, 403, 404, 410):
        raise GitHubError('access', status)
    if 400 <= status < 500:
        raise GitHubError('rejected', status)
    if exit_code or status != expected:
        raise GitHubError('unavailable', status)
    try:
        return json.loads(body)
    except (ValueError, RecursionError) as error:
        raise GitHubError('incomplete', status) from error


def identity(data):
    """Never credit a redirect or an inaccessible relation to the requested delivery."""
    url = data.get('repository_url') if isinstance(data, dict) else None
    if (not isinstance(url, str) or not url.startswith(REPOSITORY_URL)
            or type(data.get('number')) is not int or data['number'] <= 0):
        raise GitHubError('incomplete')
    target = resolve(f"{url.removeprefix(REPOSITORY_URL)}#{data['number']}", '')
    if not target:
        raise GitHubError('incomplete')
    return target


def relation_count(data, field, count):
    """Missing counts require reading all pages. A boolean is never a GitHub count."""
    summary = data.get(field)
    if summary is not None and not isinstance(summary, dict):
        raise GitHubError('incomplete')
    expected = (summary or {}).get(count)
    if expected is not None and (type(expected) is not int or expected < 0):
        raise GitHubError('incomplete')
    return expected


def relations(read, endpoint, data):
    """Keep known edges when one relation is inaccessible. Failures still prevent approval."""
    result = {'H': [], 'B': []}
    failures = {}
    for key, field, count, route in RELATIONS:
        try:
            expected = relation_count(data, field, count)
            if expected == 0:
                continue
            entries = page_entries(read, f'{endpoint}/{route}', expected, identity)
            result[key].extend(identifier for identifier, _ in entries)
        except GitHubError as error:
            failures[key] = error
    return result, failures


def numeric_id(item):
    key = item.get('id') if isinstance(item, dict) else None
    if type(key) is not int or key <= 0:
        raise GitHubError('incomplete')
    return key


def listing(read, endpoint, expected=None):
    return list(paged(read, endpoint, expected, numeric_id).values())


def paged(read, endpoint, expected, identify):
    """Require all pages and unique IDs for events, comments and other issue resources."""
    return dict(page_entries(read, endpoint, expected, identify))


def page_entries(read, endpoint, expected, identify):
    """Stream known identities. Partial results never count as a successful page."""
    if expected is not None and (type(expected) is not int or expected < 0):
        raise GitHubError('incomplete')
    seen = set()
    page = 1
    while True:
        batch = read(f'{endpoint}?per_page={PAGE_SIZE}&page={page}')
        if not isinstance(batch, list) or len(batch) > PAGE_SIZE:
            raise GitHubError('incomplete')
        incomplete = False
        for item in batch:
            try:
                key = identify(item)
            except GitHubError:
                incomplete = True
                continue
            if key in seen:
                incomplete = True
                continue
            seen.add(key)
            yield key, item
        if incomplete:
            raise GitHubError('incomplete')
        if len(batch) < PAGE_SIZE:
            break
        page += 1
    if expected is not None and len(seen) != expected:
        raise GitHubError('incomplete')
