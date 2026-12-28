"""Bind a delayed GitHub event to a single closure, including read-only rechecks."""
import unittest

from assertion_guidance import failure_for
from test_closure import ACCOUNT, CLOSED, Archive, PATH
from test_evidence import REPOSITORY, REVISION
from test_workflow import environment
from workflow import dispatch

LOGGED = '2026-01-03T10:00:01Z'
EARLIER = '2026-01-03T09:59:59Z'
ENDPOINT = f'repos/{REPOSITORY}/issues/events/20'


def recorded_close(commit=None):
    """A complete REST boundary with a distinct issue clock and event clock."""
    archive = Archive()
    archive.attest()
    archive.item.update(id=23, node_id='issue-23', updated_at=LOGGED, closed_by={'id': ACCOUNT})
    archive.history[0].update(node_id='closed-event', actor={'id': ACCOUNT}, created_at=LOGGED, commit_id=commit)
    archive.links[ENDPOINT] = dict(archive.history[0], issue=archive.read(PATH))
    return archive


def retry(archive, event='20', **settings):
    config = environment() | {'GITHUB_EVENT_NAME': 'workflow_dispatch'} | settings
    return dispatch({'inputs': {'closure_event': event}}, config, read=archive.read, writer=archive.write)


class ClosureIdentityTests(unittest.TestCase):
    failureException = failure_for(
        'El evento comprobado no corresponde al cierre vigente.',
        'Un evento ajeno o incompleto no puede acreditar la entrega ni autorizar escrituras.',
        'Compará el evento con la tarea en .github/quality/deliveries.py.')

    def test_delayed_manual_and_reference_events_match_the_same_close(self):
        for commit, origin in ((None, 'manual'), (REVISION, 'reference')):
            with self.subTest(origin=origin):
                archive = recorded_close(commit)
                for result in (archive.run(), retry(archive), retry(archive)):
                    self.assertEqual(result['outcome'], 'verified', result)
                    self.assertEqual(result['origin'], origin)
                self.assertEqual(result['closure_event'], 20)
                self.assertEqual(result['issue'], 23)
                self.assertFalse(archive.writes)
                self.assertIn(ENDPOINT, archive.calls)

    def test_conflicting_identity_or_incomplete_event_cannot_authorize_a_write(self):
        for change in ({'id': 19}, {'actor': {'id': True}}, {'actor': {'id': ACCOUNT + 1}},
                       {'commit_id': REVISION}, {'event': 'reopened'}, {'node_id': 'other'},
                       {'created_at': CLOSED}, {'issue': None}):
            with self.subTest(change=change):
                archive = recorded_close()
                archive.links[ENDPOINT].update(change)
                self.assertEqual(archive.run(apply=True)['outcome'], 'blocked')
                self.assertFalse(archive.writes)
        for change in ({'closed_by': None}, {'closed_by': {'id': ACCOUNT + 1}}, {'updated_at': EARLIER},
                       {'id': 24}, {'id': False}):
            with self.subTest(issue=change):
                archive = recorded_close()
                archive.item.update(change)
                self.assertEqual(archive.run(apply=True)['outcome'], 'blocked')
                self.assertFalse(archive.writes)
        for node in (None, '', ' ', True):
            with self.subTest(node=node):
                archive = recorded_close()
                archive.item['node_id'] = archive.links[ENDPOINT]['issue']['node_id'] = node
                self.assertEqual(retry(archive)['outcome'], 'blocked')
                self.assertFalse(archive.writes)
        for key, value in (('actor', {}), ('commit_id', False), ('node_id', ''), ('created_at', 'invalid')):
            archive = recorded_close()
            archive.history[0][key] = value
            self.assertEqual(archive.run(apply=True)['outcome'], 'blocked')
            self.assertFalse(archive.writes)
        archive = recorded_close()
        archive.denied.add(ENDPOINT)
        self.assertEqual(archive.run(apply=True)['outcome'], 'blocked')
        self.assertFalse(archive.writes)

    def test_a_close_logged_after_the_last_update_is_reopened_once(self):
        # GitHub can log the event after stamping both the close and the last update.
        archive = recorded_close()
        archive.item['updated_at'] = CLOSED
        self.assertEqual(retry(archive)['outcome'], 'verified')
        archive.item['body'] = archive.item['body'].replace('[x] **D05', '[ ] **D05')
        self.assertEqual(archive.run()['outcome'], 'reported')
        self.assertFalse(archive.writes)
        self.assertEqual(archive.run(apply=True)['outcome'], 'reopened')
        written = list(archive.writes)
        self.assertEqual(archive.run(apply=True)['outcome'], 'already_open')
        self.assertEqual(archive.writes, written)

    def test_an_event_logged_long_after_the_last_update_stays_blocked(self):
        for logged, outcome in (('2026-01-03T10:00:05Z', 'verified'), ('2026-01-03T10:00:06Z', 'blocked')):
            with self.subTest(logged=logged):
                archive = recorded_close()
                archive.item['updated_at'] = CLOSED
                archive.history[0]['created_at'] = archive.links[ENDPOINT]['created_at'] = logged
                self.assertEqual(retry(archive)['outcome'], outcome)
                self.assertFalse(archive.writes)
        # A later update proves that the issue was read after the event, whatever the delay.
        archive.item['updated_at'] = logged
        self.assertEqual(retry(archive)['outcome'], 'verified')

    def test_delayed_event_does_not_extend_the_cutoff_or_merge_two_cycles(self):
        # Never let a reordered cycle move the cutoff back before the evidence.
        first = {'id': 16, 'event': 'closed', 'created_at': '2026-01-01T08:00:00Z'}
        second = {'id': 17, 'event': 'reopened', 'created_at': '2026-01-01T09:00:00Z'}
        third = {'id': 18, 'event': 'closed', 'created_at': '2026-01-02T09:00:00Z'}
        fourth = {'id': 19, 'event': 'reopened', 'created_at': '2026-01-03T09:00:00Z'}
        for prior, outcome in (((first, second), 'verified'),
                               ((first, second, third, fourth), 'reported'),
                               ((first, fourth, third, second), 'blocked'),
                               ((first,), 'blocked'), ((first, second, fourth), 'blocked')):
            with self.subTest(prior=prior):
                archive = recorded_close()
                archive.history[:0] = prior
                result = retry(archive)
                self.assertEqual(result['outcome'], outcome, result)
                if outcome == 'reported':
                    self.assertIn('V04', {finding['id'] for finding in result['errors']})
                self.assertFalse(archive.writes)
        # A missing initial close cannot authorize approval or a corrective write.
        archive = recorded_close()
        archive.history.insert(0, second)
        self.assertEqual(retry(archive)['outcome'], 'blocked')
        archive.item['body'] = archive.item['body'].replace('[x] **D05', '[ ] **D05')
        self.assertEqual(archive.run(apply=True)['outcome'], 'blocked')
        self.assertFalse(archive.writes)
        for when in (CLOSED, LOGGED, None):
            with self.subTest(reopened=when):
                archive = recorded_close()
                archive.history[:0] = [first, dict(second, created_at=when)]
                self.assertEqual(archive.run(apply=True)['outcome'], 'blocked')
                self.assertFalse(archive.writes)
        archive = recorded_close()
        archive.comments[-1].update(created_at=LOGGED, updated_at=LOGGED)
        self.assertEqual(archive.run()['outcome'], 'reported')
        self.assertFalse(archive.writes)

    def test_exact_manual_rechecks_bind_the_event_and_reject_incomplete_proof(self):
        archive = recorded_close()
        archive.history[0]['created_at'] = CLOSED
        event = archive.links[ENDPOINT]
        event['created_at'] = CLOSED
        self.assertEqual(retry(archive)['outcome'], 'verified')
        event['node_id'] = 'wrong-node'
        self.assertEqual(retry(archive)['outcome'], 'blocked')
        event['node_id'] = 'closed-event'
        archive.item['body'] = archive.item['body'].replace('[x] **D05', '[ ] **D05')
        result = retry(archive)
        self.assertEqual(result['outcome'], 'reported')
        self.assertIn('D05', {finding['id'] for finding in result['errors']})
        self.assertFalse(archive.writes)

    def test_rechecking_a_historical_event_cannot_credit_the_current_issue(self):
        archive = recorded_close()
        archive.history[:] = [dict(archive.history[0], id=21, node_id='other', created_at=CLOSED)]
        # The nested issue on the old event reflects today's closure, even for old IDs.
        self.assertEqual(retry(archive)['outcome'], 'blocked')
        self.assertFalse(archive.writes)
        for value in (None, True, 20, '0', '020', '-1', '20/other', '2'*40):
            with self.subTest(event=value):
                archive = recorded_close()
                self.assertEqual(retry(archive, value)['outcome'], 'blocked')
                self.assertNotIn(ENDPOINT, archive.calls)
                self.assertFalse(archive.writes)
        for change in ({'QUALITY_MODE': 'reopen'}, {'GITHUB_REF': 'refs/heads/feature'},
                       {'GITHUB_ACTIONS': 'false'}):
            archive = recorded_close()
            self.assertEqual(retry(archive, **change)['outcome'], 'blocked')
            self.assertFalse(archive.writes)
