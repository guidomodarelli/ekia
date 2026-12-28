"""Synthetic GitHub responses for two deliveries sharing a dependency."""
import copy
import json
import sys

from test_closure import ACCOUNT, ATTESTATION
from test_completion import attest, delivery
from test_dependencies import IssueArchive, issue_data
from test_evidence import REPOSITORY, REVISION, prepare
from test_templates import ROOT

sys.path.insert(0, str(ROOT))
from closure import handle_closure
from receipt_files import pack
from github_api import GitHubError

HOME = f'repos/{REPOSITORY}'
EPIC = 100
LEFT = 101
RIGHT = 102
SHARED = 103


def subject(number):
    return REPOSITORY + '#' + str(number)


def endpoint(number):
    return f'{HOME}/issues/{number}'


def moment(day, hour):
    return f'2026-01-{day:02}T{hour:02}:00:00Z'


def package(number, body, day, inputs):
    """Bind the test observations to the precise issue, version and integrated components."""
    encoded = json.dumps(delivery()).replace(subject(23), subject(number))
    encoded = encoded.replace('/issues/23', '/issues/' + str(number)).replace('/pull/41', f'/pull/{number + 400}')
    document = json.loads(encoded.replace(REVISION, f'{number:040x}'))
    document['issue'] = body
    current, audit, evidence = document['current'], document['audit'], document['evidence']
    current['inputs'] = inputs
    current['contract'] = audit['contract'] = prepare(body).copy()
    if number == EPIC:
        evidence['review']['by'] = audit['by'] = 'Equipo de integración'
    for point in (name for name in current['contract'] if name.startswith('H') and name[1:].isdigit()):
        evidence['review']['verdicts'][point] = 'approved'
        evidence['requirements'][point] = dict(evidence['requirements']['CA03'], runs=['retry'])
        audit['decisions'][point] = {'decision': 'approved', 'observation': 'Se repitió la integración de ' + point}
        for runs in (current['runs'], audit['replays']):
            runs['retry']['covers'].append(point)
    for hour, observations in ((11, current['runs']), (12, audit['replays']), (13, audit['controls'])):
        for index, (name, run) in enumerate(observations.items(), 1):
            run['date'] = moment(day, hour)
            run['link'] = f'https://github.com/{REPOSITORY}/actions/runs/{number}{hour}{index}'
    current['events'][-1]['integration'] = current['runs']['retry']['link']
    return attest(document)


class Roadmap(IssueArchive):
    """Only the network is substituted. The issue and receipt readers are production code."""

    def __init__(self):
        super().__init__()
        self.items = {}
        self.denied = set()
        self.links[HOME] = {'full_name': REPOSITORY, 'default_branch': 'main', 'owner': {'id': ACCOUNT}}
        self.proofs = {}
        self.documents = {}
        self.add(SHARED, 1)
        self.add(LEFT, 2, blockers=(SHARED,))
        self.add(RIGHT, 2, blockers=(SHARED,))
        self.add(EPIC, 3, children=(LEFT, RIGHT))

    def add(self, number, day, *, blockers=(), children=(), close_id=None):
        base = endpoint(number)
        dependencies = ', '.join('#' + str(child) for child in blockers) or 'Ninguna'
        issue = issue_data(number, kind='epic' if number == EPIC else 'issue', dependencies=dependencies)
        issue.update(repository_url='https://api.github.com/' + HOME, closed_at=moment(day, 16), comments=2)
        self.items[subject(number)] = issue
        issue['sub_issues_summary']['total'] = len(children)
        issue['issue_dependencies_summary']['total_blocked_by'] = len(blockers)
        for route, targets in (('sub_issues', children), ('dependencies/blocked_by', blockers)):
            self.links[base + '/' + route + '?per_page=100&page=1'] = [self.items[subject(key)] for key in targets]
        history = self.links[base + '/events?per_page=100&page=1'] = []
        history.append({'event': 'closed', 'created_at': issue['closed_at'], 'id': close_id or number + 500})
        inputs = {subject(target): copy.deepcopy(self.proofs[target]) for target in (*children, *blockers)}
        self.documents[number] = package(number, issue['body'], day, inputs)
        self.sign(number, day)
        self.links[f'{HOME}/pulls/{number + 400}'] = {
            'number': number + 400, 'merged': True, 'merged_at': moment(day, 10),
            'head': {'sha': 'a' * 40}, 'merge_commit_sha': self.proofs[number]['version'],
            'base': {'repo': {'full_name': REPOSITORY}, 'ref': 'main'}}

    def sign(self, number, day):
        document = copy.deepcopy(attest(self.documents[number]))
        digest = document['audit']['snapshot']
        self.proofs[number] = {'version': document['current']['version'], 'snapshot': digest,
                               'event': self.events(number)[-1]['id']}
        review = f'<!-- quality:review:approved:{digest} -->\nSe comprobó la versión integrada.'
        receipt = ATTESTATION + '\n```json\n' + json.dumps(pack(document)) + '\n```'
        self.links[endpoint(number) + '/comments?per_page=100&page=1'] = [
            {'id': index, 'created_at': moment(day, hour), 'updated_at': moment(day, hour),
             'body': body, 'user': {'id': ACCOUNT}, 'issue_url': 'https://api.github.com/' + endpoint(number)}
            for index, hour, body in ((99, 14, review), (100, 15, receipt))]

    def events(self, number):
        return self.links[endpoint(number) + '/events?per_page=100&page=1']

    def comments(self, number):
        return self.links[endpoint(number) + '/comments?per_page=100&page=1']

    def reopen(self, number, day):
        issue = self.items[subject(number)]
        issue.update(state='open', state_reason='reopened', closed_at=None)
        self.events(number).append({'event': 'reopened', 'id': number + 600, 'created_at': moment(day, 8)})

    def read(self, path):
        if path in self.denied:
            raise GitHubError('access', 403)
        return copy.deepcopy(super().read(path))

    def closure(self, number=EPIC):
        payload = {'action': 'closed', 'issue': self.read(endpoint(number))}
        return handle_closure(payload, REPOSITORY, 'main', {ACCOUNT}, read=self.read)
