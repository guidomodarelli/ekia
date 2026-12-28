"""Replay two complete tasks through Make and the isolated GitHub transport."""
from copy import deepcopy
import json
from pathlib import Path
import tempfile
import unittest

from assertion_guidance import failure_for

from revisions import TEXT, TIMINGS, plan, published, store, versions
from test_changes import CHANGES, PLAN, run
from test_completion import DONE
from test_evidence import execute

GATES = ('verify-acceptance-criteria', 'verify-issue-evidence', 'verify-independent-review', DONE)
TRANSITION = 'verify-issue-transition'


class DeliveryJourney(unittest.TestCase):
    failureException = failure_for(
        'El recorrido completo de entrega perdió una garantía.',
        'Una corrección debe recuperar el estado sin heredar pruebas obsoletas.',
        'Repetí el escenario de .github/quality/tests/test_journey.py con ambas versiones.')

    def test_preparation_rework_verification_publication_and_recovery(self):
        for kind in ('commit', 'content'):
            with self.subTest(kind=kind), tempfile.TemporaryDirectory() as area:
                root = Path(area)
                previous, candidate, files = versions(kind)
                store(root, previous, files)
                draft = plan(candidate)
                self.assertEqual(execute('verify-issue-readiness', draft['issue'])[0], 0)
                self.assertEqual(execute('verify-issue-readiness', draft['issue'].replace('[x]', '[ ]', 1))[0], 2)
                self.assertEqual(execute('issue-contract', draft['issue'])[1]['contract'], previous['current']['contract'])
                self.assertEqual(execute('verify-issue-checklist', draft['issue'])[0], 2)
                for gate in GATES:
                    self.assertEqual(run(gate, previous)[0], 0)
                events = candidate['current']['events']
                for count, stage in ((1, 'Backlog'), (2, 'Ready'), (5, 'In Progress'), (6, 'In Review'),
                                     (7, 'Changes Requested'), (10, 'In Verification'), (11, 'Done'),
                                     (14, 'Blocked'), (15, 'In Progress'), (18, 'Done')):
                    issue = candidate['issue'] if stage == 'Done' else draft['issue']
                    status, result = execute(TRANSITION, {'issue': issue, 'events': events[:count]})
                    self.assertEqual((status, result['state']), (0, stage))
                    if stage == 'Blocked':
                        self.assertEqual(result['blocker']['cause'], 'permission')
                retry = events[:14] + events[13:]
                code, final = execute(TRANSITION, {'issue': candidate['issue'], 'events': retry})
                self.assertEqual((code, final['state']), (0, 'Done'))
                self.assertEqual([block['cause'] for block in final['blocks']], ['dependency', 'permission'])
                self.assertEqual(run(PLAN, draft)[0], 2)
                expected = run(PLAN, draft, root)
                self.assertEqual(expected[0], 0)
                self.assertFalse(expected[1]['verified'])
                self.assertEqual(expected[1]['preserved'], [1, 2, 3])
                missing = deepcopy(candidate)
                del missing['evidence']['requirements']['CA02']
                for gate in (*GATES, CHANGES):
                    failure, feedback = run(gate, missing, root)
                    self.assertEqual(failure, 2)
                    self.assertIn('CA02', {row['id'] for row in feedback['errors']})
                    self.assertEqual(run(gate, candidate, root)[0], 0)
                good = run(CHANGES, candidate, root)
                self.assertEqual(set(good[1]['verified']), set(candidate['audit']['decisions']))
                self.assertEqual(execute('verify-issue-checklist', candidate['issue'])[0], 0)
                self.assertEqual(execute('issue-snapshot', candidate['current'])[1]['snapshot'],
                                 candidate['audit']['snapshot'])
                self.assertEqual(published(previous, candidate).run()['outcome'], 'verified')
                self.assertEqual(run(PLAN, draft, root), expected)
                self.assertEqual(run(CHANGES, candidate, root), good)

    def test_missing_evidence_cannot_authorize_either_closure_and_retries_do_not_duplicate_writes(self):
        for kind in ('commit', 'content'):
            for origin in ('manual', 'reference'):
                with self.subTest(kind=kind, origin=origin):
                    previous, candidate, _ = versions(kind)
                    missing = deepcopy(candidate)
                    del missing['evidence']['requirements']['CA02']
                    archive = published(previous, missing)
                    if origin == 'reference':
                        archive.history[0]['commit_id'] = 'b' * 40
                    result = archive.run()
                    self.assertEqual((result['origin'], result['outcome']), (origin, 'reported'))
                    self.assertIn('CA02', {item['id'] for item in result['errors']})
                    self.assertFalse(archive.writes)
                    self.assertEqual(archive.run(apply=True)['outcome'], 'reopened')
                    self.assertEqual(archive.run(apply=True)['outcome'], 'already_open')
                    self.assertEqual([operation for operation, _, _ in archive.writes], ['POST', 'PATCH'])
                    self.assertEqual(published(previous, candidate).run()['outcome'], 'verified')

    def test_replacing_just_the_text_cannot_credit_a_stale_file_or_change_the_times(self):
        with tempfile.TemporaryDirectory() as area:
            root = Path(area)
            previous, candidate, files = versions()
            store(root, previous, files)
            timings = root / 'files' / TIMINGS
            saved = timings.read_bytes()
            self.assertEqual(json.loads(saved), [0.1, 0.6])
            phrase = root / 'files' / TEXT
            self.assertEqual(phrase.read_text(), candidate['current']['runs']['repeat']['expected'])
            original = run(CHANGES, candidate, root)
            self.assertEqual(original[0], 0)
            phrase.write_text(previous['current']['runs']['repeat']['expected'])
            code, report = run(CHANGES, candidate, root)
            self.assertEqual(code, 2)
            self.assertIn('Archivos', {row['id'] for row in report['errors']})
            self.assertFalse(report['verified'])
            phrase.write_text(files[TEXT])
            self.assertEqual(run(CHANGES, candidate, root), original)
            self.assertEqual(timings.read_bytes(), saved)
