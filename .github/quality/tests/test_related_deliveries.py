"""Verify actual close order, including nested dependencies and interrupted presentations."""
import unittest

from assertion_guidance import failure_for

from delivery_graph import EPIC, LEFT, RIGHT, SHARED, Roadmap, moment
from test_closure import Archive


class RelatedDeliveries(unittest.TestCase):
    failureException = failure_for(
        'El orden de las entregas relacionadas produjo una decisión incorrecta.',
        'La prueba integrada tiene que ser posterior al cierre de cada hija.',
        'Contrastá las fechas y los comprobantes de .github/quality/deliveries.py.')

    def test_a_late_close_cannot_repair_an_earlier_premature_closure(self):
        archive = Roadmap()
        self.assertEqual(archive.closure()['outcome'], 'verified')
        archive.add(SHARED, 4)
        result = archive.closure()
        self.assertEqual(result['outcome'], 'reported')
        self.assertTrue({'H01/B01/D01', 'H02/B01/D01'} <= {error['id'] for error in result['errors']})
        archive.add(LEFT, 5, blockers=(SHARED,))
        archive.add(RIGHT, 5, blockers=(SHARED,))
        self.assertEqual(archive.closure()['outcome'], 'reported')
        archive.add(EPIC, 6, children=(LEFT, RIGHT))
        self.assertEqual(archive.closure()['outcome'], 'verified')

    def test_integration_has_to_follow_the_completion_of_its_components(self):
        archive = Roadmap()
        archive.add(EPIC, 2, children=(LEFT, RIGHT))
        report = archive.closure()
        self.assertEqual(report['outcome'], 'reported')
        self.assertIn('H01/D01', {error['id'] for error in report['errors']})

    def test_republishing_the_previous_record_after_reopening_is_not_a_new_review(self):
        for review in ('comment', 'pull'):
            with self.subTest(review=review):
                archive = Archive()
                if review == 'pull':
                    archive.approve_pull()
                else:
                    archive.attest()
                    archive.comments[0].update(created_at='2026-01-03T09:30:00Z', updated_at='2026-01-03T09:30:00Z')
                archive.history[:0] = [{'event': 'closed', 'created_at': moment(3, 8), 'id': 18},
                                       {'event': 'reopened', 'created_at': '2026-01-03T09:39:00Z', 'id': 19}]
                result = archive.run()
                self.assertEqual(result['outcome'], 'reported')
                self.assertIn('V04', {error['id'] for error in result['errors']})

    def test_reopening_requires_another_integration_and_independent_replay(self):
        archive = Archive()
        archive.attest()
        archive.history[:0] = [{'event': 'closed', 'created_at': moment(3, 8), 'id': 18},
                               {'event': 'reopened', 'created_at': moment(3, 9), 'id': 19}]
        self.assertEqual(archive.run()['outcome'], 'reported')
        archive.history[0]['created_at'] = moment(1, 8)
        archive.history[1]['created_at'] = moment(1, 9)
        self.assertEqual(archive.run()['outcome'], 'verified')

    def test_revision_snapshot_and_closure_of_each_component_are_required(self):
        from delivery_graph import subject
        for field, change in (('version', 'f' * 40), ('snapshot', '1' * 64), ('event', 803),
                              ('event', True), ('event', 603.0)):
            with self.subTest(field=field):
                archive = Roadmap()
                archive.documents[RIGHT]['current']['inputs'][subject(SHARED)][field] = change
                archive.sign(RIGHT, 2)
                result = archive.closure()
                self.assertEqual(result['outcome'], 'reported')
                self.assertIn('H02/B01/D02', {error['id'] for error in result['errors']})
                archive.add(RIGHT, 2, blockers=(SHARED,))
                self.assertEqual(archive.closure()['outcome'], 'verified')

    def test_a_missing_or_unknown_delivery_cannot_replace_a_real_input(self):
        for manifest in (None, [], {}, {'other/project#23': {}}):
            archive = Roadmap()
            archive.documents[EPIC]['current']['inputs'] = manifest
            archive.sign(EPIC, 3)
            report = archive.closure()
            self.assertEqual(report['outcome'], 'reported')
            self.assertIn('D02', {error['id'] for error in report['errors']})
            self.assertNotIn('other/project', str(report))

    def test_current_tests_cannot_renew_a_review_from_before_the_last_reopening(self):
        for kind in ('comment', 'pull'):
            with self.subTest(kind=kind):
                archive = Archive()
                if kind == 'pull':
                    item = archive.links[archive.approve_pull()]
                    date_field = 'submitted_at'
                else:
                    archive.attest()
                    item = archive.comments[0]
                    item['created_at'] = moment(1, 7)
                    date_field = 'updated_at'
                archive.history[:0] = [{'event': 'closed', 'created_at': moment(1, 6), 'id': 18},
                                       {'event': 'reopened', 'created_at': moment(1, 8), 'id': 19}]
                item[date_field] = moment(1, 7)
                report = archive.run()
                self.assertEqual(report['outcome'], 'reported')
                self.assertEqual([error['id'] for error in report['errors']], ['V04'])
                item[date_field] = moment(3, 9)
                self.assertEqual(archive.run()['outcome'], 'verified')
