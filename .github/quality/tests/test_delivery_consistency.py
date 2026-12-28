"""Require consistent decisions at the local, publication and live GitHub boundaries."""
from copy import deepcopy
import unittest

from assertion_guidance import failure_for

from delivery_graph import EPIC, RIGHT, SHARED, Roadmap, subject
from test_closure import Archive
from test_completion import DONE, attest, content_delivery, delivery
from test_evidence import REPOSITORY, execute
from test_publication import prepare_receipt
from test_pulls import Pull
from test_dependencies import issue_data
from pulls import handle_pull


class DeliveryConsistency(unittest.TestCase):
    failureException = failure_for(
        'Los controles de la misma entrega discrepan.',
        'El cierre en GitHub debe exigir la misma evidencia que la validación local.',
        'Repetí el caso en .github/quality/tests/test_delivery_consistency.py y compará las decisiones.')

    def assert_not_approved(self, record, result, point):
        for name, (status, report) in (
                ('cierre local', execute(DONE, record)),
                ('publicación', prepare_receipt(record, subject=record['current']['subject']))):
            with self.subTest(check=name):
                self.assertEqual(status, 2)
                self.assertFalse(report['ok'])
                self.assertFalse(report['verified'])
                self.assertNotIn('receipt', report)
                if point:
                    self.assertIn(point, {error['id'] for error in report['errors']})
        self.assertEqual(result['outcome'], 'reported')
        if point:
            self.assertIn(point, {error['id'] for error in result['errors']})

    def test_local_notes_cannot_appear_in_a_recomputed_receipt(self):
        for section, key, value in (('audit', 'history', []), ('current', 'attempts', [{}]),
                                    ('events', 'reason', 'Anotación local'), ('runs', 'private', True),
                                    ('runs', 'source', {'version': 'older', 'snapshot': '1' * 64}),
                                    ('current', 'preparation', {'snapshot': '1' * 64}),
                                    ('runs', 'uses', {'files': []})):
            with self.subTest(section=section, key=key):
                record = delivery()
                containers = {'events': record['current']['events'][-1], 'runs': record['current']['runs']['read']}
                containers.get(section, record.get(section))[key] = value
                archive = Archive()
                archive.attest(attest(record))
                point = None if key in ('source', 'preparation', 'uses') else 'D02'
                self.assert_not_approved(record, archive.run(), point)
                self.assertFalse(archive.writes)

    def test_child_inputs_and_joint_run_are_required_at_every_gate(self):
        for change, expected in (('integration', 'H02/V03'), ('missing', 'D02'), ('event', 'H02/D02')):
            with self.subTest(change=change):
                archive = Roadmap()
                document = archive.documents[EPIC]
                self.assertEqual(archive.closure()['outcome'], 'verified')
                if change == 'integration':
                    for section in (document['current']['runs'], document['audit']['replays']):
                        section['retry']['covers'].remove('H02')
                        section['inspection']['covers'].append('H02')
                    document['evidence']['requirements']['H02']['runs'] = ['inspection']
                elif change == 'missing':
                    del document['current']['inputs']
                else:
                    document['current']['inputs'][subject(RIGHT)]['event'] = True
                archive.sign(EPIC, 3)
                self.assert_not_approved(document, archive.closure(), expected)

    def test_comment_creation_cannot_follow_an_edit_or_the_delivery(self):
        for kind in ('content', 'review'):
            with self.subTest(kind=kind):
                archive = Archive()
                if kind == 'content':
                    item = archive.comment('<!-- quality:content:v3 -->\nEntrega de ejemplo.', identifier=205)
                    item.update(created_at='2026-01-01T10:00:00Z', updated_at='2026-01-01T10:00:00Z')
                    archive.attest(content_delivery())
                else:
                    archive.attest()
                    item = next(row for row in archive.comments if row['id'] == 99)
                self.assertEqual(archive.run()['outcome'], 'verified')
                original = item['created_at']
                item['created_at'] = '2026-01-04T12:00:00Z'
                result = archive.run(apply=True)
                self.assertEqual(result['outcome'], 'blocked')
                self.assertEqual(result['errors'][0]['code'], 'incomplete')
                self.assertFalse(archive.writes)
                item['created_at'] = original
                self.assertEqual(archive.run()['outcome'], 'verified')

    def test_even_matching_zero_commit_ids_cannot_accredit_the_pr(self):
        archive = Archive()
        path = archive.approve_pull()
        self.assertEqual(archive.run()['outcome'], 'verified')
        archive.pull['head']['sha'] = archive.links[path]['commit_id'] = '0' * 40
        result = archive.run(apply=True)
        self.assertEqual(result['outcome'], 'blocked')
        self.assertEqual(result['errors'][0]['code'], 'incomplete')
        self.assertFalse(archive.writes)
        archive.pull['head']['sha'] = archive.links[path]['commit_id'] = 'a' * 40
        self.assertEqual(archive.run()['outcome'], 'verified')

    def test_textual_issue_numbers_do_not_authorize_a_shared_delivery(self):
        archive = Roadmap()
        item = archive.items[subject(SHARED)]
        self.assertEqual(archive.closure()['outcome'], 'verified')
        item['number'] = str(SHARED)
        self.assertEqual(archive.closure()['outcome'], 'blocked')
        item['number'] = SHARED
        self.assertEqual(archive.closure()['outcome'], 'verified')

    def test_an_open_issue_with_a_close_time_is_not_ready(self):
        pull = Pull()
        pull.issue['closed_at'] = '2026-01-04T12:00:00Z'
        self.assertEqual(pull.run()['outcome'], 'blocked')
        pull.issue['closed_at'] = None
        self.assertEqual(pull.run()['outcome'], 'ready')

    def test_boolean_totals_in_a_fresh_read_block_the_pr(self):
        for key, field, route in (('sub_issues_summary', 'total', 'sub_issues'),
                                  ('issue_dependencies_summary', 'total_blocked_by', 'dependencies/blocked_by')):
            for count in (0, 1):
                with self.subTest(field=field, count=count):
                    pull = Pull()
                    root = f'repos/{REPOSITORY}/issues/23'
                    if count:
                        pull.issue[key][field] = count
                        pull.items[REPOSITORY + '#24'] = issue_data(24)
                        pull.links[f'{root}/{route}?per_page=100&page=1'] = [
                            dict(issue_data(24), repository_url='https://api.github.com/repos/' + REPOSITORY)]
                    self.assertEqual(pull.run()['outcome'], 'ready')
                    reads = []

                    def read(path):
                        request = deepcopy(pull.read(path))
                        if path == root:
                            reads.append(request)
                            if len(reads) == 2:
                                request[key][field] = bool(count)
                        return request

                    outcome = handle_pull(pull.event, REPOSITORY, 'main', read=read, query=pull.query)
                    self.assertEqual(len(reads), 2)
                    self.assertEqual(outcome['outcome'], 'blocked')
                    self.assertEqual(outcome['errors'][0]['code'], 'incomplete')
                    self.assertEqual(pull.run()['outcome'], 'ready')

    def test_a_review_on_a_pr_requires_consistent_comment_dates(self):
        for anchor, path in (('issuecomment-', 'issues/comments/'), ('discussion_r', 'pulls/comments/')):
            with self.subTest(anchor=anchor):
                archive = Archive()
                record = delivery()
                address = f'https://github.com/{REPOSITORY}/pull/41#{anchor}302'
                record['audit']['link'] = record['evidence']['review']['link'] = address
                record['current']['events'][-2]['review'] = address
                archive.attest(attest(record))
                item = deepcopy(archive.comments[0])
                item.update(id=302, html_url=address)
                archive.links[f'repos/{REPOSITORY}/{path}302'] = item
                self.assertEqual(archive.run()['outcome'], 'verified')
                original = item['created_at']
                for date in (None, '2026-01-04T12:00:00Z', False):
                    item['created_at'] = date
                    self.assertEqual(archive.run(apply=True)['outcome'], 'blocked')
                    self.assertFalse(archive.writes)
                item['created_at'] = original
                self.assertEqual(archive.run()['outcome'], 'verified')
