"""Exercise change detection on the real event reconciler with an isolated HTTP adapter."""
import json
import unittest

from assertion_guidance import failure_for

from revisions import published, retain, versions
from test_closure import ACCOUNT, PATH
from test_completion import attest
from receipt_files import pack


class RevisionClosure(unittest.TestCase):
    failureException = failure_for(
        'El cierre de la revisión no corresponde a su versión.',
        'Una revisión nueva tiene que distinguir las pruebas vigentes de las sustituidas.',
        'Contrastá el historial y los comprobantes en .github/quality/receipts.py.')

    def test_current_approval_and_complete_immutable_history_are_required(self):
        for kind in ('commit', 'content'):
            for fault in ('untrusted', 'edited', 'missing', 'no_review', 'after', 'mismatch', 'changed_input'):
                with self.subTest(kind=kind, fault=fault):
                    previous, candidate, _ = versions(kind)
                    if fault == 'mismatch':
                        candidate['current']['runs']['read']['source']['snapshot'] = 'a' * 64
                    if fault == 'changed_input':
                        retain(previous, candidate, 'repeat')
                    archive = published(previous, attest(candidate))
                    prior = next(entry for entry in archive.comments if entry['id'] == 301)
                    if fault == 'untrusted':
                        prior['user']['id'] = ACCOUNT + 1
                    if fault == 'edited':
                        prior['updated_at'] = '2026-01-02T15:00:00Z'
                    if fault == 'missing':
                        archive.comments.remove(prior)
                        archive.item['comments'] -= 1
                    if fault == 'no_review':
                        next(entry for entry in archive.comments if entry['id'] == 99)['body'] = 'Sin dictamen.'
                    if fault == 'after':
                        prior.update(created_at='2026-01-03T15:00:00Z', updated_at='2026-01-03T15:00:00Z')
                    result = archive.run()
                    self.assertEqual(result['outcome'], 'reported')
                    self.assertTrue(result['errors'])
                    self.assertNotIn('github.com', json.dumps(result))
                    self.assertFalse(archive.writes)

    def test_current_and_recovered_records_work_for_both_closure_origins(self):
        for kind in ('commit', 'content'):
            for commit, origin in ((None, 'manual'), ('e' * 40, 'reference')):
                with self.subTest(kind=kind, origin=origin):
                    previous, candidate, _ = versions(kind)
                    archive = published(previous, candidate)
                    archive.history[0]['commit_id'] = commit
                    verified = archive.run(apply=True)
                    self.assertEqual(verified, {'errors': [], 'outcome': 'verified', 'origin': origin})
                    archive.denied.add(PATH + '/comments?per_page=100&page=1')
                    blocked = archive.run(apply=True)
                    self.assertEqual(blocked['outcome'], 'blocked')
                    self.assertIn('access', {error['code'] for error in blocked['errors']})
                    archive.denied.clear()
                    self.assertEqual(archive.run(apply=True), verified)
                    self.assertFalse(archive.writes)

    def test_relabeling_a_previous_link_cannot_replace_an_explicit_comparison(self):
        for kind in ('content', 'commit'):
            with self.subTest(kind=kind):
                previous, candidate, _ = versions(kind)
                for name, run in candidate['current']['runs'].items():
                    run.pop('source', None)
                    if name == 'repeat':
                        run['link'] = previous['current']['runs'][name]['link']
                result = published(previous, attest(candidate)).run()
                self.assertEqual(result['outcome'], 'reported')
                self.assertIn('CA03', {error['id'] for error in result['errors']})

    def test_a_link_from_any_earlier_delivery_never_authorizes_a_third_version(self):
        from revisions import third_version
        first, second, _ = versions()
        third = third_version(second)
        self.assertEqual(published(first, second, third).run()['outcome'], 'verified')
        for part, group in (('current', 'runs'), ('audit', 'replays'), ('audit', 'controls')):
            with self.subTest(group=group):
                third = third_version(second)
                third[part][group]['read']['link'] = first[part][group]['read']['link']
                result = published(first, second, attest(third)).run()
                self.assertEqual(result['outcome'], 'reported')
                self.assertIn('CA01', {error['id'] for error in result['errors']})

    def test_fresh_checks_also_cannot_relabel_older_links_across_generations(self):
        from revisions import third_version
        for intermediate_retained in (True, False):
            with self.subTest(intermediate_retained=intermediate_retained):
                first, second, _ = versions()
                if not intermediate_retained:
                    for trial in second['current']['runs'].values():
                        trial.pop('source', None)
                    attest(second)
                third = third_version(second)
                for trial in third['current']['runs'].values():
                    trial.pop('source', None)
                self.assertEqual(published(first, second, attest(third)).run()['outcome'], 'verified')
                third['audit']['replays']['read']['link'] = first['current']['runs']['read']['link']
                outcome = published(first, second, third).run()
                self.assertEqual(outcome['outcome'], 'reported')
                self.assertIn('CA01', {error['id'] for error in outcome['errors']})

    def test_intervening_attempt_or_repeat_cannot_erase_the_approved_source(self):
        from copy import deepcopy
        from test_closure import ATTESTATION
        for kind in ('commit', 'content'):
            for intermediate in ('incomplete', 'duplicate', 'unreadable'):
                for correction in (True, False):
                    with self.subTest(kind=kind, intermediate=intermediate, correction=correction):
                        first, latest, _ = versions(kind)
                        if not correction:
                            for run in latest['current']['runs'].values():
                                run.pop('source', None)
                            latest['current']['runs']['repeat']['link'] = first['current']['runs']['repeat']['link']
                            attest(latest)
                        archive = published(first, latest)
                        previous_try = deepcopy(latest)
                        if intermediate == 'incomplete':
                            del previous_try['evidence']['requirements']['CA02']
                        data = json.dumps(pack(previous_try)) if intermediate != 'unreadable' else '{'
                        entry = next(row for row in archive.comments if row['id'] == 302)
                        entry['id'] = 303
                        extra = archive.comment(ATTESTATION + '\n```json\n' + data + '\n```', identifier=302)
                        extra.update(created_at='2026-01-03T13:30:00Z', updated_at='2026-01-03T13:30:00Z')
                        result = archive.run()
                        self.assertEqual(result['outcome'], 'verified' if correction else 'reported')
                        if not correction:
                            self.assertIn('CA03', {error['id'] for error in result['errors']})
                        self.assertFalse(archive.writes)

    def test_a_previously_completed_version_cannot_disappear_from_the_receipts(self):
        from revisions import third_version
        for mode in ('rerun', 'old_source', 'old_link'):
            with self.subTest(mode=mode):
                first, second, _ = versions()
                final = third_version(second)
                for name, trial in final['current']['runs'].items():
                    trial.pop('source', None)
                    if mode == 'old_source' and name == 'read':
                        retain(first, final, name)
                if mode == 'old_link':
                    final['audit']['replays']['read']['link'] = second['audit']['replays']['read']['link']
                archive = published(first, second, attest(final))
                archive.comments[:] = [item for item in archive.comments if item['id'] != 302]
                archive.item['comments'] = len(archive.comments)
                outcome = archive.run()
                self.assertEqual(outcome['outcome'], 'reported')
                self.assertIn('Eventos', {item['id'] for item in outcome['errors']})

    def test_late_duplicate_keeps_the_effective_date_of_the_identical_approved_record(self):
        from revisions import third_version
        first, second, _ = versions()
        final = third_version(second)
        for identifier in (301, 302):
            with self.subTest(identifier=identifier):
                archive = published(first, second, final)
                latest = next(row for row in archive.comments if row['id'] == 303)
                latest['id'] = 304
                source = next(row for row in archive.comments if row['id'] == identifier)
                duplicate = archive.comment(source['body'], identifier=303)
                duplicate.update(created_at='2026-01-04T13:30:00Z', updated_at='2026-01-04T13:30:00Z')
                self.assertEqual(archive.run(apply=True)['outcome'], 'verified')
                self.assertFalse(archive.writes)

    def test_an_intermediate_record_without_a_real_review_cannot_shadow_the_approved_version(self):
        from revisions import insert_attempt, repeated
        for kind in ('content', 'commit'):
            with self.subTest(kind=kind):
                first, latest, _ = versions(kind)
                archive = published(first, latest)
                insert_attempt(archive, repeated(first))
                self.assertEqual(archive.run()['outcome'], 'verified')

    def test_unapproved_versions_reserve_links_without_becoming_required_approvals(self):
        from revisions import third_version
        for fault in ('no_review', 'no_evidence'):
            for reuse in (True, False):
                with self.subTest(reuse=reuse, fault=fault):
                    first, middle, _ = versions()
                    final = third_version(middle)
                    for row in final['current']['runs'].values():
                        row.pop('source', None)
                    events = final['current']['events']
                    events[:] = first['current']['events'] + middle['current']['events'][-7:-3] + events[-3:]
                    if reuse:
                        final['audit']['controls']['read']['link'] = middle['audit']['controls']['read']['link']
                    if fault == 'no_evidence':
                        del middle['evidence']['requirements']['CA02']
                    archive = published(first, middle, attest(final))
                    if fault == 'no_review':
                        next(row for row in archive.comments if row['id'] == 198)['body'] = 'Sin dictamen.'
                    answer = archive.run()
                    self.assertEqual(answer['outcome'], 'reported' if reuse else 'verified', answer)
                    if reuse:
                        self.assertIn('CA01', {row['id'] for row in answer['errors']})

    def test_each_repeated_record_reserves_original_links_for_later_deliveries(self):
        from revisions import insert_attempt, repeated
        for approved in (True, False):
            for reuse in (True, False):
                with self.subTest(approved=approved, reuse=reuse):
                    first, latest, _ = versions()
                    newer = repeated(first)
                    if approved:
                        latest['current']['events'][:len(newer['current']['events'])] = newer['current']['events']
                        for name in ('read', 'reject', 'preserve'):
                            retain(newer, latest, name)
                    if reuse:
                        source = first if approved else newer
                        latest['audit']['replays']['read']['link'] = source['audit']['replays']['read']['link']
                    archive = published(first, attest(latest))
                    insert_attempt(archive, newer, approved=approved)
                    answer = archive.run()
                    self.assertEqual(answer['outcome'], 'reported' if reuse else 'verified', answer)
                    if reuse:
                        self.assertIn('CA01', {row['id'] for row in answer['errors']})

    def test_a_change_in_the_contract_requires_authorization_before_running_every_test(self):
        from revisions import replacement
        from test_evidence import digest
        for fault in (None, 'missing', 'edited', 'foreign', 'late', 'tie', 'stale', 'removed',
                      'just_before', 'unfinished', 'invisible'):
            with self.subTest(fault=fault):
                first, latest, _ = versions()
                replacement(first, latest)
                if fault == 'removed':
                    latest['current'].pop('preparation')
                    attest(latest)
                archive = published(first, latest)
                contract = json.dumps(latest['current']['contract'], sort_keys=True,
                                      ensure_ascii=False, separators=(',', ':'))
                key = digest(contract) if fault != 'stale' else 'c' * 64
                marker = f"<!-- quality:preparation:{first['audit']['snapshot']}:{key} -->"
                if fault != 'missing':
                    detail = {'unfinished': '[Documento](<url-del-informe>)',
                              'invisible': '[Documento](T&#8203;ODO)'}.get(fault, 'Se aprobó el cambio de precisión.')
                    authorization = archive.comment(marker + '\n' + detail, identifier=250)
                    when = {'tie': '2026-01-03T10:00:00Z', 'late': '2026-01-03T11:00:00Z',
                            'just_before': '2026-01-03T09:59:59Z'}.get(fault, '2026-01-02T16:00:00Z')
                    authorization.update(created_at=when, updated_at=when)
                    if fault == 'edited':
                        authorization['updated_at'] = '2026-01-02T17:00:00Z'
                    if fault == 'foreign':
                        authorization['user']['id'] = ACCOUNT + 1
                result = archive.run()
                expected = 'verified' if fault in (None, 'just_before') else 'reported'
                self.assertEqual(result['outcome'], expected, result)
                self.assertFalse(archive.writes)

    def test_approval_must_follow_the_record_it_amends_and_have_its_own_proof(self):
        from revisions import replacement
        from test_evidence import digest
        for fault in ('earlier', 'check'):
            with self.subTest(fault=fault):
                first, latest, _ = versions()
                replacement(first, latest)
                if fault == 'check':
                    latest['current']['runs']['read']['link'] = latest['current']['preparation']['authorization']
                    attest(latest)
                archive = published(first, latest)
                contract = json.dumps(latest['current']['contract'], sort_keys=True,
                                      ensure_ascii=False, separators=(',', ':'))
                marker = f"<!-- quality:preparation:{first['audit']['snapshot']}:{digest(contract)} -->"
                authorization = archive.comment(marker + '\nSe aprobó el control de tiempo.', identifier=250)
                when = '2026-01-02T16:00:00Z' if fault == 'check' else '2026-01-01T11:00:00Z'
                authorization.update(created_at=when, updated_at=when)
                self.assertEqual(archive.run()['outcome'], 'reported')

    def test_only_attempts_already_recorded_may_disqualify_an_intermediate_approval(self):
        from revisions import insert_attempt, repeated, third_version
        for part, group in (('current', 'runs'), ('audit', 'controls'), ('audit', 'replays')):
            for order in ('before', 'after'):
                with self.subTest(order=order, group=group):
                    first, middle, _ = versions()
                    rejected = repeated(first)
                    del rejected['audit']['decisions']['CA02']
                    middle[part][group]['read']['link'] = rejected[part][group]['read']['link']
                    latest = third_version(attest(middle))
                    archive = published(first, middle, latest)
                    insert_attempt(archive, rejected)
                    if order == 'after':
                        attempt = next(item for item in archive.comments if item['id'] == 302)
                        next(item for item in archive.comments if item['id'] == 303)['id'] = 302
                        attempt.update(id=303, created_at='2026-01-03T15:00:00Z', updated_at='2026-01-03T15:00:00Z')
                    result = archive.run()
                    self.assertEqual(result['outcome'], 'reported' if order == 'before' else 'verified', result)
                    self.assertFalse(archive.writes)

    def test_an_attempt_rejected_against_its_origin_cannot_break_a_successful_correction(self):
        from copy import deepcopy
        from revisions import third_version
        from test_closure import ATTESTATION
        first, middle, _ = versions()
        rejected = deepcopy(middle)
        rejected['audit']['replays']['read']['link'] = first['audit']['replays']['read']['link']
        self.assertEqual(published(first, rejected).run()['outcome'], 'reported')
        for further in (False, True):
            with self.subTest(further=further):
                others = [third_version(middle)] if further else []
                archive = published(first, middle, *others)
                for item in archive.comments:
                    if item['id'] >= 302:
                        item['id'] += 1
                unsuccessful = archive.comment(ATTESTATION + '\n```json\n' + json.dumps(pack(rejected)) + '\n```',
                                               identifier=302)
                unsuccessful.update(created_at='2026-01-03T13:30:00Z', updated_at='2026-01-03T13:30:00Z')
                self.assertEqual(archive.run()['outcome'], 'verified')
                self.assertFalse(archive.writes)

    def test_a_review_can_be_corrected_after_an_unresolvable_reference_but_not_an_access_failure(self):
        from copy import deepcopy
        from test_closure import ATTESTATION, handle_closure
        from test_dependencies import GitHubError
        from test_evidence import REPOSITORY
        from test_completion import BASE
        for status in (404, 401, 403, 503):
            with self.subTest(status=status):
                first, middle, _ = versions('commit')
                archive = published(first, middle)
                wrong = deepcopy(first)
                link = BASE + '/pull/41#pullrequestreview-999'
                wrong['audit']['link'] = wrong['evidence']['review']['link'] = wrong['current']['events'][-2]['review'] = link
                attempt = archive.comment(ATTESTATION + '\n```json\n' + json.dumps(pack(attest(wrong))) + '\n```', identifier=300)
                attempt.update(created_at='2026-01-02T13:20:00Z', updated_at='2026-01-02T13:20:00Z')

                def read(path):
                    if path.endswith('/pulls/41/reviews/999'):
                        raise GitHubError('access' if status < 500 else 'unavailable', status)
                    return archive.read(path)

                result = handle_closure(archive.event, REPOSITORY, 'main', {ACCOUNT}, read=read, write=archive.write)
                self.assertEqual(result['outcome'], 'verified' if status == 404 else 'blocked', result)
                if status != 404:
                    self.assertEqual(result['errors'][0]['status'], status)
                self.assertFalse(archive.writes)

    def test_reapproval_cannot_change_the_contract_or_delivered_files_of_the_same_version(self):
        from revisions import ORIGINAL, TEXT, apply_files, repeated
        from test_completion import BASE
        from test_evidence import prepare
        for fault in (None, 'contract', 'files', 'delivery'):
            with self.subTest(fault=fault):
                first, _, _ = versions()
                updated = repeated(first)
                current = updated['current']
                link = BASE + '/issues/23#issuecomment-198'
                updated['audit']['link'] = updated['evidence']['review']['link'] = current['events'][-2]['review'] = link
                if fault == 'contract':
                    updated['issue'] = updated['issue'].replace('**CA02 · ', '**CA02 · Otra precisión. ')
                    current['contract'] = updated['audit']['contract'] = prepare(updated['issue']).copy()
                if fault == 'files':
                    apply_files(updated, dict(ORIGINAL, **{TEXT: 'Otra frase'}))
                if fault == 'delivery':
                    current['delivery'] = current['events'][-3]['change'] = BASE + '/issues/23#issuecomment-206'
                archive = published(first, attest(updated))
                result = archive.run()
                self.assertEqual(result['outcome'], 'reported' if fault else 'verified', result)
                self.assertFalse(archive.writes)
