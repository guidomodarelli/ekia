"""Replay GitHub deliveries through an isolated HTTP boundary, including interrupted writes."""
import copy
import json
from pathlib import Path
import sys
import tempfile
import unittest

from assertion_guidance import failure_for

from test_completion import attest, content_delivery, delivery
from test_dependencies import IssueArchive, issue_data
from test_evidence import REPOSITORY, REVISION
from test_templates import ROOT

sys.path.insert(0, str(ROOT))
from closure import handle_closure
from receipt_files import pack
from github_api import GitHubError

SUBJECT = REPOSITORY + '#23'
PATH = f'repos/{REPOSITORY}/issues/23'
CLOSED = '2026-01-03T10:00:00Z'
ACCOUNT = 281
ATTESTATION = '<!-- quality:delivery -->'
CANCELLATION = '<!-- quality:cancellation -->'


class Archive(IssueArchive):
    """Expose only the REST endpoints used by a closed issue."""

    def __init__(self):
        super().__init__()
        self.item = self.items[SUBJECT] = issue_data(23)
        self.item.update(closed_at=CLOSED, comments=0)
        self.event = {'action': 'closed', 'issue': self.read(PATH)}
        self.history = [{'event': 'closed', 'id': 20, 'commit_id': None, 'created_at': CLOSED}]
        self.comments = []
        self.links[f'{PATH}/events?per_page=100&page=1'] = self.history
        self.links[f'{PATH}/comments?per_page=100&page=1'] = self.comments
        self.pull = {'merged': True, 'merged_at': '2026-01-01T10:00:00Z',
                     'head': {'sha': 'a' * 40}, 'merge_commit_sha': REVISION, 'number': 41,
                     'base': {'ref': 'main', 'repo': {'full_name': REPOSITORY}}}
        self.links[f'repos/{REPOSITORY}/pulls/41'] = self.pull
        self.writes = []
        self.interrupt = None
        self.denied = set()

    def read(self, path):
        if path in getattr(self, 'denied', ()):
            raise GitHubError('access', 403)
        return copy.deepcopy(super().read(path))

    def comment(self, body, *, author=ACCOUNT, identifier=None):
        value = {'id': identifier or (100 + len(self.comments)), 'body': body,
                 'issue_url': 'https://api.github.com/' + PATH,
                 'user': {'type': 'User', 'id': author, 'login': 'observer'},
                 'created_at': '2026-01-03T09:40:00Z', 'updated_at': '2026-01-03T09:40:00Z'}
        self.comments.append(value)
        self.item['comments'] = len(self.comments)
        return value

    def attest(self, document=None, author=ACCOUNT):
        request = copy.deepcopy(document or delivery())
        self.item['body'] = request['issue']
        review_marker = f"<!-- quality:review:approved:{request['audit']['snapshot']} -->"
        self.comment(review_marker + '\nSe contrastó la entrega con la versión acordada.', identifier=99)
        return self.comment(ATTESTATION + '\n```json\n' + json.dumps(pack(request)) + '\n```', author=author)

    def approve_pull(self, *, author=ACCOUNT, state='APPROVED', commit='a' * 40):
        request = delivery()
        link = f'https://github.com/{REPOSITORY}/pull/41#pullrequestreview-1000'
        request['audit']['link'] = request['evidence']['review']['link'] = link
        request['current']['events'][-2]['review'] = link
        self.attest(attest(request))
        path = f'repos/{REPOSITORY}/pulls/41/reviews/1000'
        self.links[path] = {'id': 1000, 'state': state, 'html_url': link, 'commit_id': commit,
                            'submitted_at': '2026-01-03T09:30:00Z', 'user': {'id': author}}
        return path

    def write(self, method, path, payload):
        if self.interrupt == 'denied':
            raise GitHubError('access', 403)
        self.writes.append((method, path, payload))
        if method == 'PATCH':
            if payload != {'state': 'open', 'state_reason': 'reopened'} or path != PATH:
                raise AssertionError(
                    'ERROR: La corrección solo puede reabrir la tarea indicada. '
                    'POR QUÉ: Una operación fuera de la tarea afectaría otro cierre. '
                    'CÓMO: Revisá la ruta, el método y los campos enviados en .github/quality/closure.py.')
            self.item.update(payload, closed_at=None)
            self.history.append({'event': 'reopened', 'id': 21, 'created_at': '2026-01-03T10:01:00Z'})
            response = self.read(PATH)
        elif method == 'POST' and path == PATH + '/comments':
            response = self.comment(payload['body'])
            response['user'] = {'type': 'Bot', 'id': 343, 'login': 'github-actions[bot]'}
        else:
            raise AssertionError(
                'ERROR: El control intentó una escritura fuera del alcance. '
                'POR QUÉ: La política limita las modificaciones permitidas. '
                'CÓMO: Revisá los permisos y la ruta en .github/quality/closure.py.')
        if self.interrupt == method:
            self.interrupt = None
            raise GitHubError('timeout')
        return response

    def run(self, *, apply=False):
        return handle_closure(self.event, REPOSITORY, 'main', {ACCOUNT}, read=self.read,
                              write=self.write if apply else None)


class ClosureTests(unittest.TestCase):
    failureException = failure_for(
        'El control del cierre produjo una decisión o escritura inesperada.',
        'Una tarea cerrada sin respaldo debe detectarse sin duplicar escrituras.',
        'Revisá el evento y su política en .github/quality/closure.py.')

    def test_only_the_two_public_projects_can_read_each_others_dependencies(self):
        for base, peer in (('slate', 'ekia'), ('ekia', 'slate'), ('fork', 'ekia'), ('slate', 'unrelated')):
            with self.subTest(base=base, peer=peer):
                primary, target = 'guidomodarelli/' + base, 'guidomodarelli/' + peer
                archive = Archive()
                archive.items[primary + '#23'] = archive.item
                archive.item['body'] = issue_data(23, dependencies=target + '#15')['body']
                for path, data in list(archive.links.items()):
                    archive.links[path.replace(REPOSITORY, primary)] = data
                event = {'action': 'closed', 'issue': archive.read(f'repos/{primary}/issues/23')}
                foreign = f'repos/{target}/issues/15'
                archive.links['repos/' + target] = {
                    'full_name': target, 'visibility': 'public', 'default_branch': 'main',
                    'id': 1472576595 if peer == 'slate' else 1476089220, 'owner': {'id': ACCOUNT}}
                result = handle_closure(event, primary, 'main', {ACCOUNT}, read=archive.read, write=archive.write)
                self.assertEqual(result['outcome'], 'blocked')
                self.assertFalse(archive.writes)
                allowed = {base, peer} == {'slate', 'ekia'}
                self.assertEqual(foreign in archive.calls, allowed)
                self.assertEqual(result['errors'][0]['code'], 'access' if allowed else 'forbidden')
                if allowed:
                    archive.items[target + '#15'] = dict(issue_data(15), closed_at=CLOSED, comments=0)
                    archive.links[foreign + '/events?per_page=100&page=1'] = archive.history
                    archive.links[foreign + '/comments?per_page=100&page=1'] = []
                    report = handle_closure(event, primary, 'main', {ACCOUNT}, read=archive.read)
                    self.assertEqual(report['outcome'], 'reported')
                    self.assertIn('B01/D02', [entry['id'] for entry in report['errors']])
                    self.assertFalse(archive.writes)

    def test_downloaded_review_must_match_the_exact_digest_on_windows_and_unix(self):
        from signatures import downloaded_bundle
        digest = 'a' * 64
        with tempfile.TemporaryDirectory() as temporary:
            folder = Path(temporary)
            (folder / f'sha256-{digest}0.jsonl').touch()
            (folder / ('sha256-' + 'b' * 64 + '.jsonl')).touch()
            with self.assertRaises(GitHubError):
                downloaded_bundle(folder, digest)
            bundle = folder / f'sha256-{digest}.jsonl'
            bundle.touch()
            self.assertEqual(downloaded_bundle(folder, digest), bundle)
            if sys.platform != 'win32':
                unix = folder / f'sha256:{digest}.jsonl'
                bundle.rename(unix)
                self.assertEqual(downloaded_bundle(folder, digest), unix)
                bundle.touch()
                with self.assertRaises(GitHubError):
                    downloaded_bundle(folder, digest)

    def test_peer_policy_uses_its_own_branch_owner_and_required_signature(self):
        from policy import repository_policy
        from dependencies import inspect
        archive = Archive()
        primary, target = 'guidomodarelli/ekia', 'guidomodarelli/slate'
        archive.items[primary + '#23'] = issue_data(23, dependencies=target + '#15')
        archive.items[target + '#15'] = issue_data(15)
        data = archive.links['repos/' + target] = {
            'full_name': target, 'visibility': 'public', 'default_branch': 'stable',
            'id': 1472576595, 'owner': {'id': ACCOUNT}}
        policy = repository_policy(archive.read, primary, '721')(target)
        self.assertEqual((policy.branch, policy.accounts), ('stable', {ACCOUNT}))
        self.assertEqual(policy.signer.repository, target)
        for field, value in [('id', 1), ('visibility', 'private'), ('full_name', 'another/fork')]:
            original = data[field]
            data[field] = value
            archive.calls.clear()
            graph = inspect('#23', primary, read=archive.read)
            self.assertTrue(graph.errors)
            self.assertNotIn(f'repos/{target}/issues/15', archive.calls)
            data[field] = original
        graph = inspect('#23', primary, read=archive.read)
        self.assertEqual(graph.errors, [])
        self.assertIn(target + '#15', graph.documents)

    def test_approval_covers_the_live_issue_and_integrated_pull(self):
        archive = Archive()
        archive.attest()
        self.assertEqual(archive.run(apply=True)['outcome'], 'verified')
        self.assertIn(f'repos/{REPOSITORY}/pulls/41', archive.calls)
        self.assertFalse(archive.writes)
        archive.item['body'] = archive.item['body'].replace('[x] **D05', '[ ] **D05')
        report = archive.run()
        self.assertEqual(report['outcome'], 'reported')
        self.assertIn('D05', {error['id'] for error in report['errors']})
        self.assertFalse(archive.writes)

    def test_manual_and_reference_closures_report_first_reopen_once_and_ignore_retries(self):
        for commit, origin in ((None, 'manual'), (REVISION, 'reference')):
            with self.subTest(origin=origin):
                archive = Archive()
                archive.history[0]['commit_id'] = commit
                original = archive.run()
                self.assertEqual(original['origin'], origin)
                self.assertEqual(original['outcome'], 'reported')
                self.assertIn('D02', {row['id'] for row in original['errors']})
                self.assertEqual(archive.run(), original)
                self.assertFalse(archive.writes)
                self.assertEqual(archive.run(apply=True)['outcome'], 'reopened')
                self.assertEqual(archive.run(apply=True)['outcome'], 'already_open')
                self.assertEqual([record[0] for record in archive.writes], ['POST', 'PATCH'])
                self.assertIn('D02', archive.writes[0][2]['body'])
                self.assertIn('quality:reopen:20', archive.writes[0][2]['body'])

    def test_discarded_work_never_becomes_a_delivery_or_a_reopen_loop(self):
        for reason in ('not_planned', 'duplicate'):
            archive = Archive()
            archive.item['state_reason'] = reason
            archive.event['issue']['state_reason'] = reason
            self.assertEqual(archive.run(apply=True)['outcome'], 'unexplained')
            archive.comment(CANCELLATION + '\n```json\n{"reason":"Se canceló el alcance."}\n```', author=99)
            self.assertEqual(archive.run(apply=True)['outcome'], 'unexplained')
            archive.comment(CANCELLATION + '\n```json\n{"reason":"Se documentó la cancelación."}\n```')
            self.assertEqual(archive.run(apply=True)['outcome'], 'cancelled')
            self.assertFalse(archive.writes)

    def test_issue_text_is_never_executed_or_echoed_in_the_notification(self):
        archive = Archive()
        with tempfile.TemporaryDirectory() as folder:
            marker = Path(folder) / 'side-effect'
            text = f'$(touch "{marker}") ::error::confidencial'
            archive.item['body'] += '\n\n' + text
            archive.comment(ATTESTATION + '\n' + text)
            archive.comment('<!-- quality:reopen:20 -->', author=99)
            result = archive.run(apply=True)
            self.assertEqual(result['outcome'], 'reopened')
            self.assertFalse(marker.exists())
            self.assertNotIn('confidencial', json.dumps([result, archive.writes]))
            self.assertEqual([record[0] for record in archive.writes], ['POST', 'PATCH'])

    def test_access_errors_block_changes_and_recovery_retries_the_actual_operation(self):
        for endpoint in (PATH, PATH + '/events?per_page=100&page=1', PATH + '/comments?per_page=100&page=1'):
            with self.subTest(endpoint=endpoint):
                archive = Archive()
                archive.denied.add(endpoint)
                result = archive.run(apply=True)
                self.assertEqual(result['outcome'], 'blocked')
                self.assertEqual(result['errors'][0]['code'], 'access')
                self.assertFalse(archive.writes)
                archive.denied.clear()
                archive.interrupt = 'denied'
                self.assertEqual(archive.run(apply=True)['outcome'], 'blocked')
                self.assertFalse(archive.writes)
                archive.interrupt = None
                self.assertEqual(archive.run(apply=True)['outcome'], 'reopened')

    def test_a_lost_response_does_not_duplicate_a_comment_or_a_reopening(self):
        for method in ('POST', 'PATCH'):
            archive = Archive()
            archive.interrupt = method
            result = archive.run(apply=True)
            self.assertEqual(result['outcome'], 'blocked')
            self.assertEqual(result['errors'][0]['code'], 'timeout')
            self.assertIn(archive.run(apply=True)['outcome'], ('reopened', 'already_open'))
            self.assertEqual(archive.item['state'], 'open')
            self.assertEqual([record[0] for record in archive.writes], ['POST', 'PATCH'])

    def test_an_untrusted_or_truncated_record_cannot_approve(self):
        for change in ('author', 'truncated', 'duplicate', 'wrong_issue', 'late'):
            with self.subTest(change=change):
                archive = Archive()
                comment = archive.attest()
                if change == 'author':
                    comment['user']['id'] = 902
                if change == 'truncated':
                    comment['body'] = comment['body'][:-15]
                if change == 'duplicate':
                    comment['body'] = comment['body'].replace('"result": "passed"',
                                                              '"result":"failed","result":"passed"', 1)
                if change == 'wrong_issue':
                    comment['issue_url'] += '9'
                if change == 'late':
                    comment['updated_at'] = '2026-01-03T11:00:00Z'
                self.assertIn(archive.run()['outcome'], ('blocked', 'reported'))
                self.assertFalse(archive.writes)

    def test_unmerged_or_mismatched_pull_cannot_approve_a_commit(self):
        for change in ({'merged': False}, {'number': 42}, {'merge_commit_sha': 'c' * 40},
                       {'base': {'ref': 'experimental', 'repo': {'full_name': REPOSITORY}}}):
            archive = Archive()
            archive.attest()
            archive.pull.update(change)
            result = archive.run()
            self.assertEqual(result['outcome'], 'reported')
            self.assertIn('D04', {row['id'] for row in result['errors']})

    def test_a_replayed_close_cannot_reopen_a_later_delivery(self):
        archive = Archive()
        archive.item['closed_at'] = '2026-01-04T10:00:00Z'
        self.assertEqual(archive.run(apply=True)['outcome'], 'stale')
        self.assertFalse(archive.writes)
        archive = Archive()
        archive.history.extend([{'event': 'reopened', 'id': 21, 'created_at': CLOSED},
                                {'event': 'closed', 'id': 22, 'created_at': CLOSED, 'commit_id': None}])
        self.assertEqual(archive.run(apply=True)['outcome'], 'blocked')
        self.assertFalse(archive.writes)

    def test_a_newer_invalid_record_cannot_fall_back_to_a_previous_approval(self):
        archive = Archive()
        archive.attest()
        archive.comment(ATTESTATION + '\n```json\n{}\n```')
        self.assertEqual(archive.run()['outcome'], 'reported')
        self.assertFalse(archive.writes)

    def test_an_unreadable_pull_or_private_dependency_is_not_a_definite_failure(self):
        archive = Archive()
        archive.attest()
        archive.denied.add(f'repos/{REPOSITORY}/pulls/41')
        self.assertEqual(archive.run(apply=True)['outcome'], 'blocked')
        self.assertFalse(archive.writes)
        archive = Archive()
        archive.item['body'] = archive.item['body'].replace('· Ninguna', '· another/project#15')
        result = archive.run(apply=True)
        self.assertEqual(result['outcome'], 'blocked')
        self.assertNotIn('another/project', json.dumps([archive.calls, result]))
        self.assertFalse(archive.writes)

    def test_other_repositories_pull_requests_and_stale_payloads_never_select_a_write_target(self):
        for change in ({'repository_url': 'https://api.github.com/repos/unrelated/project'},
                       {'number': '23/comments'}, {'number': True}, {'pull_request': {}},
                       {'closed_at': None}):
            with self.subTest(field=next(iter(change))):
                archive = Archive()
                archive.event['issue'].update(change)
                archive.calls.clear()
                result = archive.run(apply=True)
                self.assertEqual(result['outcome'], 'blocked')
                self.assertFalse(archive.writes)
                self.assertFalse(archive.calls)

    def test_a_receipt_for_another_issue_cannot_attest_the_current_delivery(self):
        archive = Archive()
        request = delivery()
        request['current']['subject'] = REPOSITORY + '#24'
        archive.attest(request)
        self.assertEqual(archive.run()['outcome'], 'reported')

    def test_a_real_reopen_and_later_close_refuse_the_old_evidence(self):
        archive = Archive()
        archive.attest()
        archive.item['closed_at'] = '2026-01-04T10:00:00Z'
        archive.event['issue']['closed_at'] = archive.item['closed_at']
        archive.history.extend([{'event': 'reopened', 'id': 21, 'created_at': '2026-01-03T12:00:00Z'},
                                {'event': 'closed', 'id': 22, 'created_at': archive.item['closed_at'],
                                 'commit_id': None}])
        self.assertEqual(archive.run()['outcome'], 'reported')
        self.assertFalse(archive.writes)

    def test_a_partial_comment_page_or_duplicate_event_id_blocks_correction(self):
        archive = Archive()
        archive.item['comments'] = 1
        self.assertEqual(archive.run(apply=True)['outcome'], 'blocked')
        self.assertFalse(archive.writes)
        archive.item['comments'] = 0
        archive.history.append(dict(archive.history[0]))
        self.assertEqual(archive.run(apply=True)['outcome'], 'blocked')
        self.assertFalse(archive.writes)

    def test_concurrent_change_during_verification_is_not_approved_or_reopened(self):
        for signed in (True, False):
            with self.subTest(signed=signed):
                archive = Archive()
                if signed:
                    archive.attest()
                visited = []

                def read(path):
                    if path == PATH:
                        visited.append(path)
                        if len(visited) == 2:
                            archive.item['body'] = archive.item['body'].replace('dos palabras', 'tres palabras') + '\n'
                    return archive.read(path)

                report = handle_closure(archive.event, REPOSITORY, 'main', {ACCOUNT},
                                        read=read, write=archive.write)
                self.assertEqual(report['outcome'], 'stale')
                self.assertFalse(archive.writes)

    def test_a_stale_or_missing_reviewer_comment_cannot_approve_the_result(self):
        for change in ({'id': 1000}, {'body': ''}, {'updated_at': '2026-01-04T11:00:00Z'}):
            archive = Archive()
            archive.attest()
            archive.comments[0].update(change)
            report = archive.run()
            self.assertEqual(report['outcome'], 'reported')
            self.assertIn('V04', {error['id'] for error in report['errors']})

    def test_a_review_in_a_pull_requires_the_actual_approval_and_the_right_pull(self):
        for state, expected in (('APPROVED', 'verified'), ('CHANGES_REQUESTED', 'reported'),
                                ('DISMISSED', 'reported')):
            with self.subTest(state=state):
                archive = Archive()
                path = archive.approve_pull(state=state)
                link = archive.links[path]['html_url']
                self.assertEqual(archive.run()['outcome'], expected)
                self.assertIn(path, archive.calls)
                archive.links[path]['html_url'] = link.replace('/41#', '/42#')
                self.assertNotEqual(archive.run()['outcome'], 'verified')

    def test_the_receipt_cannot_review_itself_or_credit_unrelated_discussion(self):
        for change in ('self', 'cancelled', 'different', 'unbound', 'empty'):
            with self.subTest(change=change):
                archive = Archive()
                entry = archive.attest()
                review = archive.comments[0]
                if change == 'self':
                    archive.comments.remove(review)
                    entry['id'] = 99
                    archive.item['comments'] = 1
                elif change == 'cancelled':
                    review['body'] = CANCELLATION + '\n```json\n{"reason":"Se descartó el trabajo."}\n```'
                elif change == 'different':
                    review['body'] = '<!-- quality:review:approved:' + '1' * 64 + ' -->\nSe revisó otra entrega.'
                elif change == 'empty':
                    review['body'] = review['body'].splitlines()[0]
                else:
                    review['body'] = 'Queda pendiente la revisión de la entrega.'
                report = archive.run()
                self.assertEqual(report['outcome'], 'reported')
                self.assertIn('V04', {error['id'] for error in report['errors']})

    def test_closed_delivery_cannot_credit_checks_or_reviews_produced_after_the_record(self):
        for field in ('review', 'controls', 'replays'):
            with self.subTest(field=field):
                archive = Archive()
                request = delivery()
                later = '2026-01-03T09:41:00Z'
                if field != 'review':
                    request['audit'][field]['inspection' if field == 'replays' else 'retry']['date'] = later
                archive.attest(request)
                if field == 'review':
                    archive.comments[0]['updated_at'] = later
                self.assertEqual(archive.run()['outcome'], 'reported')

    def test_a_review_before_the_last_push_cannot_approve_another_head(self):
        archive = Archive()
        archive.approve_pull(commit='c' * 40)
        self.assertEqual(archive.run()['outcome'], 'reported')
        archive.pull['head']['sha'] = 'c' * 40
        self.assertEqual(archive.run()['outcome'], 'verified')

    def test_only_authorized_reviewers_can_attest_an_issue_or_pr(self):
        for author in (909, True, None, str(ACCOUNT)):
            for via_pull in (True, False):
                with self.subTest(author=author, via_pull=via_pull):
                    archive = Archive()
                    if via_pull:
                        archive.approve_pull(author=author)
                    else:
                        archive.attest()
                        archive.comments[0]['user']['id'] = author
                    report = archive.run()
                    if author == 909:
                        self.assertEqual(report['outcome'], 'reported')
                        self.assertIn('V04', {error['id'] for error in report['errors']})
                    else:
                        self.assertEqual(report['outcome'], 'blocked')
                        self.assertEqual(report['errors'][0]['code'], 'incomplete')
                        self.assertEqual(archive.run(apply=True)['outcome'], 'blocked')
                        self.assertFalse(archive.writes)

    def test_both_merge_and_publication_must_precede_the_integration_run(self):
        for kind in ('commit', 'content'):
            archive = Archive()
            if kind == 'commit':
                archive.attest()
            else:
                note = archive.comment('<!-- quality:content:v3 -->\nDuración revisada.', identifier=205)
                archive.attest(content_delivery())
            for time in ('10:59:59', '11:00:00', '11:00:00.000', '11:00:01', '10:59:59'):
                with self.subTest(kind=kind, time=time):
                    date = f'2026-01-01T{time}Z'
                    if kind == 'commit':
                        archive.pull['merged_at'] = date
                    else:
                        note.update(created_at=date, updated_at=date)
                    result = archive.run()
                    self.assertEqual(result['outcome'], 'verified' if time == '10:59:59' else 'reported')
                    if time != '10:59:59':
                        self.assertIn('D04', {item['id'] for item in result['errors']})
                    self.assertFalse(archive.writes)

    def test_a_late_or_undated_merge_cannot_certify_an_earlier_integration_test(self):
        for timestamp in (None, '2026-01-04T11:00:00Z', '2026-01-01T11:00:01Z',
                          '2026-01-01T11:00:00Z', 'yesterday'):
            with self.subTest(timestamp=timestamp):
                archive = Archive()
                archive.attest()
                archive.pull['merged_at'] = timestamp
                report = archive.run()
                if timestamp in (None, 'yesterday'):
                    self.assertEqual(report['outcome'], 'blocked')
                    self.assertEqual(report['errors'][0]['code'], 'incomplete')
                    self.assertEqual(archive.run(apply=True)['outcome'], 'blocked')
                    self.assertFalse(archive.writes)
                else:
                    self.assertEqual(report['outcome'], 'reported')
                    self.assertIn('D04', {error['id'] for error in report['errors']})
                archive.pull['merged_at'] = '2026-01-01T10:59:59Z'
                self.assertEqual(archive.run()['outcome'], 'verified')

    def test_a_content_delivery_requires_the_reviewed_version_and_visible_text(self):
        archive = Archive()
        marker = '<!-- quality:content:v3 -->\n'
        comment = archive.comment(marker + 'Conservá las dos marcas de tiempo.', identifier=205)
        comment.update(created_at='2026-01-01T10:00:00Z', updated_at='2026-01-01T10:00:00Z')
        archive.attest(content_delivery())
        original = comment['body']
        self.assertEqual(archive.run()['outcome'], 'verified')
        for body in ('TODO', '<!-- Comentario vacío -->', marker, marker + 'TODO',
                     marker + '<!-- Comentario vacío -->', original.replace('v3', 'v2')):
            with self.subTest(content=body):
                comment['body'] = body
                result = archive.run()
                self.assertEqual(result['outcome'], 'reported')
                self.assertIn('D04', {error['id'] for error in result['errors']})
        comment['body'] = original
        comment['updated_at'] = '2026-01-03T09:39:00Z'
        self.assertEqual(archive.run()['outcome'], 'reported')

    def test_a_native_child_with_all_boxes_but_without_evidence_blocks_the_parent(self):
        archive = Archive()
        archive.attest()
        archive.item['sub_issues_summary']['total'] = 1
        child = issue_data(24)
        child.update(closed_at='2026-01-01T10:00:00Z', comments=0)
        archive.items[REPOSITORY + '#24'] = child
        root = f'repos/{REPOSITORY}/issues/24'
        archive.links[PATH + '/sub_issues?per_page=100&page=1'] = [archive.read(root)]
        archive.links[root + '/events?per_page=100&page=1'] = [
            {'event': 'closed', 'id': 11, 'created_at': child['closed_at']}]
        archive.links[root + '/comments?per_page=100&page=1'] = []
        report = archive.run()
        self.assertEqual(report['outcome'], 'reported')
        self.assertIn('H01/D02', {error['id'] for error in report['errors']})
        archive.denied.add(root + '/comments?per_page=100&page=1')
        self.assertEqual(archive.run(apply=True)['outcome'], 'blocked')
        self.assertFalse(archive.writes)

    def test_a_different_authorized_account_cannot_sign_for_the_assigned_reviewer(self):
        archive = Archive()
        archive.attest()
        archive.comments[0]['user']['id'] = 145
        result = handle_closure(archive.event, REPOSITORY, 'main', {ACCOUNT, 145}, read=archive.read)
        self.assertEqual(result['outcome'], 'reported')
        self.assertIn('V04', {error['id'] for error in result['errors']})

    def test_list_and_heading_syntax_cannot_disguise_an_empty_review_or_piece(self):
        for kind in ('review', 'content'):
            archive = Archive()
            if kind == 'review':
                archive.attest()
                item = archive.comments[0]
                marker = item['body'].splitlines()[0] + '\n'
                point = 'V04'
            else:
                marker = '<!-- quality:content:v3 -->\n'
                item = archive.comment(marker, identifier=205)
                item.update(created_at='2026-01-01T10:00:00Z', updated_at='2026-01-01T10:00:00Z')
                archive.attest(content_delivery())
                point = 'D04'
            for sample in ('- TODO', '1. TODO', '- [ ] Pendiente', '- Completar', '# TODO', '- [x] **TODO**',
                           '- ~~Descartado~~', '### Revisión\n\n- TODO', '1. [ ] Revisar la entrega',
                           '[Archivo](Pendiente.)', '[Informe](TODO)', '[Archivo]()', '[Archivo](...)',
                           '[Archivo](completar)', '[Informe][id]\n\n[id]: TODO', '[Archivo](%54ODO)',
                           '[Informe](<url-del-informe>)', '[Evidencia](<pegar-enlace-aquí>)',
                           '[Evidencia](T&#8203;ODO)', '[Evidencia](%E2%80%8BTODO)',
                           '[Informe][r]\n\n[r]: <url-del-informe>', 'Contenido ![Ver](<archivo-pendiente>)',
                           '[TODO](./prueba.json)', 'Ver la [pieza](TODO) adjunta.'):
                with self.subTest(kind=kind, sample=sample):
                    item['body'] = marker + sample
                    result = archive.run()
                    self.assertEqual(result['outcome'], 'reported')
                    self.assertIn(point, {error['id'] for error in result['errors']})
            for sample in ('- Conservá los tiempos.\n- Revisá ambas marcas.', '1. Se comprobaron las dos marcas.',
                           '- [x] Se verificó la duración.', '## Versión final\n\nSe recuperaron ambas palabras.',
                           '[Informe](<./url-del-informe>)', '[Ficha](nombre "[x](<nombre>)")',
                           '`[x](<nombre>)` y [Ficha](nombre)', '[Informe](<./informe.pdf>)',
                           '[Archivo](./TODO)', '[Informe](https://github.com/example/editor/issues/23)',
                           '[Pieza][destino]\n\n[destino]: ./pieza.json'):
                with self.subTest(kind=kind, sample=sample):
                    item['body'] = marker + sample
                    self.assertEqual(archive.run()['outcome'], 'verified')

    def test_incomplete_pull_metadata_never_authorizes_a_correction(self):
        for field in ('merged', 'merged_at', 'merge_commit_sha', 'head', 'number', 'base'):
            with self.subTest(field=field):
                archive = Archive()
                archive.attest()
                del archive.pull[field]
                result = archive.run(apply=True)
                self.assertEqual(result['outcome'], 'blocked')
                self.assertEqual(result['errors'][0]['code'], 'incomplete')
                self.assertFalse(archive.writes)

    def test_missing_review_fields_block_the_writer_until_a_complete_approval_is_available(self):
        for field in ('id', 'submitted_at', 'user', 'html_url', 'commit_id', 'state'):
            with self.subTest(field=field):
                archive = Archive()
                path = archive.approve_pull()
                value = archive.links[path].pop(field)
                result = archive.run(apply=True)
                self.assertEqual(result['outcome'], 'blocked')
                self.assertEqual(result['errors'][0]['code'], 'incomplete')
                self.assertFalse(archive.writes)
                archive.links[path][field] = value
                self.assertEqual(archive.run(apply=True)['outcome'], 'verified')
                self.assertFalse(archive.writes)

    def test_a_truncated_conversation_cannot_disprove_a_current_report(self):
        for field in ('id', 'user', 'updated_at', 'created_at', 'issue_url', 'body'):
            for index in (0, 1):
                with self.subTest(field=field, comment=index):
                    archive = Archive()
                    archive.attest()
                    del archive.comments[index][field]
                    self.assertEqual(archive.run(apply=True)['outcome'], 'blocked')
                    self.assertFalse(archive.writes)
        archive = Archive()
        del archive.item['comments']
        self.assertEqual(archive.run(apply=True)['outcome'], 'blocked')
        self.assertFalse(archive.writes)

    def test_a_later_record_without_issuer_metadata_must_not_revive_the_previous_approval(self):
        archive = Archive()
        archive.attest()
        latest = archive.comment(ATTESTATION + '\n```json\n{}\n```')
        self.assertEqual(archive.run()['outcome'], 'reported')
        del latest['user']['id']
        self.assertEqual(archive.run(apply=True)['outcome'], 'blocked')
        self.assertFalse(archive.writes)
