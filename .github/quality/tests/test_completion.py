"""Check the combined delivery contract over the public Make interface."""
import copy
import json
import unittest

from assertion_guidance import failure_for

from test_evidence import EARLIER, REPOSITORY, REVISION, bind_snapshot, execute
from test_review import trial
from test_templates import ROOT

DONE = 'verify-definition-of-done'
BASE = 'https://github.com/' + REPOSITORY


def attest(request):
    bind_snapshot(request)
    request['audit']['snapshot'] = request['evidence']['snapshot']
    return request


def delivery():
    """A synthetic independent review after integration on the default branch."""
    request = trial()
    current = request['current']
    events = json.loads((ROOT / 'examples' / 'transitions.json').read_text())
    for event in events[-3:]:
        event['version'] = current['version']
    events[-2]['review'] = request['audit']['link']
    events[-1]['integration'] = current['runs']['retry']['link']
    current['events'] = events
    current['reviewer_id'] = 281
    current['delivery'] = BASE + '/commit/' + REVISION
    return attest(request)


def content_delivery():
    request = delivery()
    current = request['current']
    current.update(kind='content', version='v3', delivery=BASE + '/issues/23#issuecomment-205')
    for event in current['events'][-3:]:
        event['version'] = 'v3'
    current['events'][-3]['change'] = current['delivery']
    for record in [request['evidence'], request['evidence']['review'], request['audit'],
                   *current['runs'].values(), *request['audit']['replays'].values(),
                   *request['audit']['controls'].values()]:
        record['version'] = 'v3'
    return attest(request)


class CompletionTests(unittest.TestCase):
    failureException = failure_for(
        'El resultado del cierre difiere del esperado.',
        'La tarea necesita cumplir todos sus requisitos a la vez.',
        'Repetí make -s -C .github/quality verify-definition-of-done con el caso indicado.')

    def assert_blocked(self, request, point):
        code, response = execute(DONE, request)
        self.assertEqual(code, 2)
        self.assertFalse(response['ok'])
        self.assertEqual(response['verified'], [])
        self.assertIn(point, {error['id'] for error in response['errors']})
        self.assertTrue(all(error['reason'] and error['correction'] for error in response['errors']))

    def test_complete_incomplete_and_recovered_reports(self):
        request = delivery()
        before = copy.deepcopy(request)
        code, result = execute(DONE, request)
        self.assertEqual(code, 0)
        self.assertEqual(set(result['verified']), set(request['audit']['decisions']))
        for field, point in (('audit', 'V04'), ('evidence', 'D02'), ('current', 'D02')):
            with self.subTest(field=field):
                broken = copy.deepcopy(request)
                del broken[field]
                self.assert_blocked(broken, point)
        self.assertEqual(execute(DONE, request), (code, result))
        self.assertEqual(request, before)

    def test_a_finished_board_state_does_not_replace_a_criterion_or_an_inspection(self):
        request = delivery()
        request['issue'] = request['issue'].replace('[x] **CA02', '[ ] **CA02')
        self.assert_blocked(request, 'CA02')
        request = delivery()
        request['audit']['controls']['reject']['result'] = 'passed'
        self.assert_blocked(request, 'CA02')
        request = delivery()
        request['evidence']['review']['verdicts']['D04'] = 'changes_requested'
        self.assert_blocked(request, 'D04')

    def test_integration_has_to_cover_the_actual_version_and_its_review(self):
        for index, key, value, point in (
                (-1, 'integration', BASE + '/actions/runs/666', 'D04'),
                (-2, 'review', BASE + '/issues/23#issuecomment-666', 'V04'),
                (-3, 'change', BASE + '/issues/23', 'D04'),
                (-3, 'change', 'https://github.com/example/other/pull/41', 'D04')):
            with self.subTest(field=key, value=value):
                request = delivery()
                request['current']['events'][index][key] = value
                self.assert_blocked(attest(request), point)
        for link in (BASE + '/commit/' + EARLIER, BASE + '/commit/main', '', None):
            request = delivery()
            request['current']['delivery'] = link
            self.assert_blocked(attest(request), 'D04')

    def test_only_a_complete_history_with_the_same_version_can_be_used(self):
        request = delivery()
        request['current']['events'].pop()
        self.assert_blocked(attest(request), 'D01')
        request = delivery()
        for event in request['current']['events'][-3:]:
            event['version'] = EARLIER
        self.assert_blocked(attest(request), 'D02')

    def test_a_content_delivery_is_verified_without_inventing_a_code_commit(self):
        request = content_delivery()
        current = request['current']
        self.assertEqual(execute(DONE, attest(request))[0], 0)
        current['delivery'] = BASE + '/issues/23#issuecomment-206'
        self.assert_blocked(attest(request), 'D04')

    def test_scope_and_integration_receipt_are_not_interchangeable(self):
        for index, field, url, expected in ((0, 'scope', BASE + '/issues/400', 'D02'),
                                            (-1, 'integration', BASE + '/actions/runs/2', 'D04')):
            request = delivery()
            request['current']['events'][index][field] = url
            self.assert_blocked(attest(request), expected)

    def test_invalid_or_incomplete_payloads_never_substitute_for_a_delivery(self):
        for data in ('{}', '[]', 'null', 'false', '{"issue":', '[]\n{}'):
            with self.subTest(data=data):
                self.assert_blocked(data, 'D02')
        request = delivery()
        del request['current']['events']
        self.assert_blocked(attest(request), 'Eventos')

    def test_issuer_of_the_verdict_must_have_a_numeric_account_in_the_snapshot(self):
        for value in (None, True, '281', 0, -1):
            request = delivery()
            request['current']['reviewer_id'] = value
            self.assert_blocked(attest(request), 'V04')
