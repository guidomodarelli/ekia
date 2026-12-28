"""Read the base repository's pull metadata and all potential closing references."""
import copy
import json
import sys
import unittest

from assertion_guidance import failure_for

from test_dependencies import IssueArchive, issue_data
from test_evidence import REPOSITORY, REVISION
from test_templates import ROOT

sys.path.insert(0, str(ROOT))
from github_api import GitHubError, response_data
from pulls import handle_pull

PATH = f'repos/{REPOSITORY}/pulls/41'


class Pull(IssueArchive):
    def __init__(self):
        super().__init__()
        self.event = {'action': 'opened', 'number': 41, 'pull_request': {
            'number': 41, 'url': 'https://api.github.com/' + PATH, 'head': {'sha': REVISION},
            'base': {'ref': 'main', 'sha': '3' * 40}}}
        self.issue = self.items[REPOSITORY + '#23'] = issue_data(23, state='open', reason=None)
        self.pr = self.links[PATH] = {
            'number': 41, 'state': 'open', 'commits': 1, 'body': 'Seguimiento de #23.',
            'base': {'ref': 'main', 'sha': '3' * 40, 'repo': {'full_name': REPOSITORY}}, 'head': {'sha': REVISION}}
        self.commit = {'sha': REVISION, 'commit': {'message': 'Corregí la lectura de los tiempos.'}}
        self.links[PATH + '/commits?per_page=100&page=1'] = [self.commit]
        self.connection = {'totalCount': 0, 'pageInfo': {'hasNextPage': False}, 'nodes': []}
        self.graph = {'data': {'repository': {
            'nameWithOwner': REPOSITORY, 'pullRequest': {'number': 41, 'headRefOid': REVISION,
                                                         'closingIssuesReferences': self.connection}}}}

    def query(self, repository, number):
        if repository != REPOSITORY or number != 41:
            raise AssertionError(
                'ERROR: Destino distinto del PR original. '
                'POR QUÉ: La revisión debe quedar ligada al PR consultado. '
                'CÓMO: Comprobá el destino de las consultas en .github/quality/pulls.py.')
        return copy.deepcopy(self.graph)

    def run(self):
        return handle_pull(self.event, REPOSITORY, 'main', read=self.read, query=self.query)


class PullChecks(unittest.TestCase):
    failureException = failure_for(
        'La decisión sobre las tareas del PR difiere de la esperada.',
        'Una referencia errónea puede acreditar otra entrega.',
        'Contrastá las tareas y los commits de origen y destino en .github/quality/pulls.py.')

    def test_an_event_for_a_different_base_cannot_approve_the_current_pull(self):
        for field, value, outcome in (('sha', '4' * 40, 'stale'), ('ref', 'next', 'stale'),
                                       ('sha', '0' * 40, 'blocked'), ('sha', None, 'blocked'),
                                       ('ref', None, 'blocked')):
            with self.subTest(field=field, value=value):
                pull = Pull()
                original = pull.event['pull_request']['base'].copy()
                pull.event['pull_request']['base'][field] = value
                self.assertEqual(pull.run()['outcome'], outcome)
                self.assertFalse(any('/issues/' in path for path in pull.calls))
                pull.event['pull_request']['base'] = original
                self.assertEqual(pull.run()['outcome'], 'ready')

    def test_a_distinct_branch_with_the_same_letters_defers_the_check(self):
        pull = Pull()
        pull.event['pull_request']['base']['ref'] = pull.pr['base']['ref'] = 'Main'
        self.assertEqual(pull.run()['outcome'], 'deferred')
        self.assertEqual(pull.calls, [PATH])

    def test_hidden_examples_cannot_accredit_a_linked_pull(self):
        for body in ('<!--\nSeguimiento de #23\n-->', '~~~\nSeguimiento de #23\n~~~',
                     '    Seguimiento de #23', 'Ejemplo con `\nSeguimiento de #23\n` en una línea.',
                     'Texto <!--\nSeguimiento de #23\n--> final'):
            with self.subTest(body=body):
                pull = Pull()
                pull.pr['body'] = body
                self.assertEqual(pull.run()['outcome'], 'unlinked')
                self.assertFalse(any('/issues/' in path for path in pull.calls))
                pull.pr['body'] = body + '\n\nSeguimiento de #23'
                self.assertEqual(pull.run()['outcome'], 'ready')
                pull.connection.update(totalCount=1, nodes=[{'number': 23, 'repository': {'nameWithOwner': REPOSITORY}}])
                self.assertEqual(pull.run()['outcome'], 'reported')

    def test_a_normal_reference_checks_readiness_and_current_dependencies(self):
        pull = Pull()
        self.assertEqual(pull.run()['outcome'], 'ready')
        self.assertIn(f'repos/{REPOSITORY}/issues/23', pull.calls)
        pull.issue['body'] = pull.issue['body'].replace('[x] **R03', '[ ] **R03')
        report = pull.run()
        self.assertEqual(report['outcome'], 'reported')
        self.assertIn('R03', {error['id'] for error in report['errors']})
        pull.issue.update(issue_data(23, state='open', reason=None, dependencies='#24'))
        pull.items[REPOSITORY + '#24'] = issue_data(24, state='open', reason=None)
        report = pull.run()
        self.assertIn('B01', {error['id'] for error in report['errors']})
        pull.items[REPOSITORY + '#24'] = issue_data(24)
        self.assertEqual(pull.run()['outcome'], 'ready')

    def test_closing_links_from_github_body_and_commit_are_not_approvals(self):
        for keyword in ('Closes: #23', 'FIXES example/editor#23', 'resolve #23',
                        'Resolved https://github.com/example/editor/issues/23', 'Closed #23, fixes #24'):
            for field in ('body', 'commit'):
                with self.subTest(keyword=keyword, field=field):
                    pull = Pull()
                    if field == 'body':
                        pull.pr['body'] = keyword
                    else:
                        pull.commit['commit']['message'] = keyword
                    report = pull.run()
                    self.assertEqual(report['outcome'], 'reported')
                    self.assertIn('D04', {row['id'] for row in report['errors']})
        pull = Pull()
        pull.connection.update(totalCount=1, nodes=[{'number': 23, 'repository': {'nameWithOwner': REPOSITORY}}])
        self.assertEqual(pull.run()['outcome'], 'reported')

    def test_foreign_closes_do_not_start_a_foreign_request_or_disclose_the_reference(self):
        pull = Pull()
        pull.commit['commit']['message'] = 'Fixes private/project#23'
        report = pull.run()
        self.assertEqual(report['outcome'], 'blocked')
        self.assertNotIn('private', json.dumps([report, pull.calls]))

    def test_a_normal_unlinked_pr_and_non_default_base_do_not_claim_completion(self):
        pull = Pull()
        pull.pr['body'] = None
        self.assertEqual(pull.run()['outcome'], 'unlinked')
        pull.event['pull_request']['base']['ref'] = pull.pr['base']['ref'] = 'development'
        pull.pr['body'] = 'Closes #23'
        self.assertEqual(pull.run()['outcome'], 'deferred')

    def test_edited_commit_or_incomplete_paginated_listing_is_never_an_empty_result(self):
        for failure in ('commit', 'count', 'stale', 'graphql', 'page', 'partial'):
            with self.subTest(failure=failure):
                pull = Pull()
                if failure == 'commit':
                    pull.commit['commit']['message'] = None
                elif failure == 'count':
                    pull.pr['commits'] = 2
                elif failure == 'stale':
                    pull.graph['data']['repository']['pullRequest']['headRefOid'] = 'e' * 40
                elif failure == 'graphql':
                    pull.graph['errors'] = [{'message': 'confidencial'}]
                elif failure == 'page':
                    pull.connection['pageInfo']['hasNextPage'] = True
                else:
                    pull.connection['totalCount'] = 1
                result = pull.run()
                self.assertEqual(result['outcome'], 'blocked')
                self.assertNotIn('confidencial', json.dumps(result))

    def test_malformed_or_mismatched_payloads_cannot_select_a_network_target(self):
        floating = copy.deepcopy(Pull().event)
        floating['pull_request']['number'] = 41.0
        for bad in (None, {}, floating, {'action': 'opened', 'number': '../target'},
                    {'action': 'opened', 'number': 41, 'pull_request': {'number': 41, 'url': 'other'}}):
            pull = Pull()
            pull.event = bad
            self.assertEqual(pull.run()['outcome'], 'blocked')
            self.assertEqual(pull.calls, [])

    def test_only_a_successful_creation_can_acknowledge_the_explanation(self):
        self.assertEqual(response_data(b'HTTP/2 201 Created\r\n\r\n{"id":71}', 0, expected=201), {'id': 71})
        for response in (b'HTTP/2 201 Created\n\n', b'HTTP/2 200 OK\n\n{}', b'HTTP/2 403 Forbidden\n\n{}'):
            with self.assertRaises(GitHubError):
                response_data(response, 0, expected=201)

    def test_formatted_tracking_cannot_hide_a_second_task(self):
        for row in ('**Seguimiento de** #0', '**Seguimiento de #24**', 'Seguimiento **de** #24',
                    '[Seguimiento de](./nota) #24', '~~Seguimiento de #24~~', '_Seguimiento_ de #24',
                    'Seguimien<!-- nota -->to de #24', 'Segui\u200bmiento de #24', 'Seguimiento de **#24**',
                    '<strong>Seguimiento de</strong> #24', '**Seguimiento de #23**',
                    'Seguimiento `de` #24', '`Seguimiento` de #24', 'Seguimien`to` de #24',
                    '`Seguimiento de` #24'):
            with self.subTest(row=row):
                pull = Pull()
                pull.pr['body'] = 'Seguimiento de #23\n' + row
                report = pull.run()
                self.assertEqual(report['outcome'], 'reported')
                self.assertEqual(report['errors'][0]['code'], 'reference')
                self.assertFalse(any('/issues/' in path for path in pull.calls))
                pull.pr['body'] = 'Seguimiento de #23\n\n`Seguimiento de #24`'
                self.assertEqual(pull.run()['outcome'], 'ready')
                pull.pr['body'] = 'Seguimiento de #23\nSeguimiento de #24'
                pull.items[REPOSITORY + '#24'] = issue_data(24, state='open', reason=None)
                self.assertEqual(pull.run()['outcome'], 'ready')
                self.assertIn(f'repos/{REPOSITORY}/issues/24', pull.calls)

    def test_one_valid_tracking_line_cannot_hide_an_incomplete_second_reference(self):
        for reference in ('#0', '#23, #24', 'İmagen/editor#24', 'Kit/editor#24', 'línea de prueba', '', '#24 extra'):
            with self.subTest(reference=reference):
                pull = Pull()
                pull.pr['body'] += '\nSeguimiento de ' + reference
                result = pull.run()
                self.assertEqual(result['outcome'], 'reported')
                self.assertIn('reference', {error['code'] for error in result['errors']})
                self.assertFalse(any('/issues/' in path for path in pull.calls))
                self.assertNotIn('editor', json.dumps(result))
                pull.pr['body'] = 'Seguimiento de #23.'
                self.assertEqual(pull.run()['outcome'], 'ready')

    def test_complete_tracking_lines_allow_full_urls_and_aliases_across_line_endings(self):
        pull = Pull()
        pull.pr['body'] = ('Seguimiento de #23.\r\nSeguimiento de https://github.com/Example/Editor/issues/23\r\n'
                           'SEGUIMIENTO DE EXAMPLE/EDITOR#23.  ')
        self.assertEqual(pull.run()['outcome'], 'ready')
        self.assertEqual(pull.calls.count(f'repos/{REPOSITORY}/issues/23'), 2)

    def test_missing_or_null_revision_cannot_establish_a_stable_base_or_head(self):
        for part in ('base', 'head'):
            for missing in (True, False):
                for position in (1, 2):
                    with self.subTest(part=part, missing=missing, position=position):
                        pull = Pull()

                        def read(path):
                            value = copy.deepcopy(pull.read(path))
                            if path == PATH and pull.calls.count(PATH) == position:
                                if missing:
                                    del value[part]['sha']
                                else:
                                    value[part]['sha'] = '0' * 40
                            return value

                        result = handle_pull(pull.event, REPOSITORY, 'main', read=read, query=pull.query)
                        self.assertEqual(result['outcome'], 'blocked')
                        self.assertEqual(result['errors'][0]['code'], 'incomplete')
                        self.assertEqual(pull.run()['outcome'], 'ready')

    def test_a_closed_or_discarded_task_cannot_be_marked_ready(self):
        for reason in ('not_planned', 'duplicate', 'completed', None):
            with self.subTest(reason=reason):
                pull = Pull()
                pull.issue.update(state='closed', state_reason=reason)
                result = pull.run()
                self.assertEqual(result['outcome'], 'reported')
                self.assertIn('Estado', {error['id'] for error in result['errors']})
                pull.issue.update(state='open', state_reason='not_planned')
                self.assertEqual(pull.run()['outcome'], 'reported')
                pull.issue.update(state='open', state_reason='reopened')
                self.assertEqual(pull.run()['outcome'], 'ready')


class ConcurrentChanges(unittest.TestCase):
    failureException = failure_for(
        'La segunda lectura del PR no confirmó los datos vigentes.',
        'Un cambio concurrente puede invalidar la preparación.',
        'Revisá qué cambió entre las dos lecturas en .github/quality/pulls.py.')

    def test_an_edit_during_dependency_lookup_cannot_yield_ready(self):
        for field in ('head', 'body', 'base', 'base_sha', 'link', 'state', 'issue', 'dependency', 'native'):
            with self.subTest(field=field):
                pull = Pull()
                pull.issue.update(issue_data(23, dependencies='#24', state='open', reason=None))
                pull.items[REPOSITORY + '#24'] = issue_data(24)
                before = copy.deepcopy((pull.pr, pull.issue, pull.items[REPOSITORY + '#24'], pull.connection))
                self.assertEqual(pull.run()['outcome'], 'ready')
                changed = []

                def read(path):
                    response = copy.deepcopy(pull.read(path))
                    if path.endswith('/issues/24') and not changed:
                        changed.append(field)
                        if field == 'head':
                            pull.pr['head']['sha'] = 'c' * 40
                        elif field == 'body':
                            pull.pr['body'] = 'Closes #23'
                        elif field == 'base':
                            pull.pr['base']['ref'] = 'next'
                        elif field == 'base_sha':
                            pull.pr['base']['sha'] = '4' * 40
                        elif field == 'link':
                            pull.connection.update(totalCount=1,
                                                   nodes=[{'number': 23, 'repository': {'nameWithOwner': REPOSITORY}}])
                        elif field == 'state':
                            pull.pr['state'] = 'closed'
                        elif field == 'issue':
                            pull.issue['state'] = 'closed'
                        elif field == 'dependency':
                            pull.items[REPOSITORY + '#24'].update(state='open', state_reason='reopened')
                        else:
                            pull.issue['issue_dependencies_summary']['total_blocked_by'] = 1
                    return response

                answer = handle_pull(pull.event, REPOSITORY, 'main', read=read, query=pull.query)
                self.assertEqual(changed, [field])
                self.assertIn(answer['outcome'], ('stale', 'blocked'), answer)
                self.assertNotIn(REPOSITORY, json.dumps(answer))
                for item, old in zip((pull.pr, pull.issue, pull.items[REPOSITORY + '#24'], pull.connection), before):
                    item.clear()
                    item.update(old)
                self.assertEqual(pull.run()['outcome'], 'ready')

    def test_every_pass_reads_shared_dependencies_once_even_for_multiple_explicit_references(self):
        pull = Pull()
        pull.issue.update(issue_data(23, dependencies='#25', state='open', reason=None))
        pull.items[REPOSITORY + '#24'] = issue_data(24, dependencies='#25', state='open', reason=None)
        pull.items[REPOSITORY + '#25'] = issue_data(25)
        pull.pr['body'] += '\nSeguimiento de #24.'
        self.assertEqual(pull.run()['outcome'], 'ready')
        for route in (PATH, *(f'repos/{REPOSITORY}/issues/{index}' for index in (23, 24, 25))):
            self.assertEqual(pull.calls.count(route), 2)
        self.assertEqual(pull.calls.count(PATH + '/commits?per_page=100&page=1'), 1)

    def test_a_lost_permission_on_the_last_read_blocks_without_reporting_private_details(self):
        for route in (PATH, f'repos/{REPOSITORY}/issues/23', 'graphql'):
            with self.subTest(route=route):
                pull = Pull()
                observations = []

                def confirm(path):
                    observations.append(path)
                    if path == route and observations.count(path) == 2:
                        raise GitHubError('access', 403)

                def read(path):
                    confirm(path)
                    return pull.read(path)

                def query(repository, number):
                    confirm('graphql')
                    return pull.query(repository, number)

                result = handle_pull(pull.event, REPOSITORY, 'main', read=read, query=query)
                self.assertEqual(result['outcome'], 'blocked')
                self.assertEqual(result['errors'][0]['status'], 403)
                self.assertNotIn(REPOSITORY, json.dumps(result))
                self.assertEqual(pull.run()['outcome'], 'ready')

    def test_a_second_reference_cannot_hide_an_edit_to_the_first_one_or_its_native_links(self):
        for target in ('task', 'links'):
            with self.subTest(target=target):
                pull = Pull()
                pull.pr['body'] += '\nSeguimiento de #25.'
                pull.issue['issue_dependencies_summary']['total_blocked_by'] = 1
                pull.items[REPOSITORY + '#24'] = issue_data(24)
                pull.items[REPOSITORY + '#25'] = issue_data(25, state='open', reason=None)
                route = f'repos/{REPOSITORY}/issues/23/dependencies/blocked_by?per_page=100&page=1'
                pull.links[route] = [pull.read(f'repos/{REPOSITORY}/issues/24')]
                self.assertEqual(pull.run()['outcome'], 'ready')

                def read(path):
                    response = copy.deepcopy(pull.read(path))
                    if path.endswith('/issues/25'):
                        if target == 'links':
                            pull.links[route] = [response]
                        else:
                            pull.issue['body'] = pull.issue['body'].replace('[x] **R02', '[ ] **R02')
                    return response

                answer = handle_pull(pull.event, REPOSITORY, 'main', read=read, query=pull.query)
                self.assertEqual(answer['outcome'], 'blocked')
                self.assertEqual(answer['errors'][0]['code'], 'incomplete')
                self.assertNotIn(REPOSITORY, json.dumps(answer))

    def test_graphql_requires_integer_counts_and_numbers_on_both_reads(self):
        for position in (1, 2):
            for key, value in (('totalCount', False), ('totalCount', 0.0), ('number', 41.0)):
                with self.subTest(key=key, value=value, position=position):
                    pull = Pull()
                    queries = []

                    def query(repository, number):
                        queries.append(number)
                        response = pull.query(repository, number)
                        if len(queries) == position:
                            record = response['data']['repository']['pullRequest']
                            field = record['closingIssuesReferences'] if key == 'totalCount' else record
                            field[key] = value
                        return response

                    report = handle_pull(pull.event, REPOSITORY, 'main', read=pull.read, query=query)
                    self.assertEqual(report['outcome'], 'blocked')
                    self.assertEqual(report['errors'][0]['code'], 'incomplete')
                    self.assertEqual(pull.run()['outcome'], 'ready')
