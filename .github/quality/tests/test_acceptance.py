"""A fresh acceptance can only be used in a subsequent integration."""
import json
import unittest
from assertion_guidance import failure_for

from delivery_graph import LEFT, SHARED, Roadmap, moment, subject
from artifacts import snapshot


def renewal(archive, number, day):
    item = archive.items[subject(number)]
    event = archive.events(number)[-1]
    item.update(closed_at=moment(1, 8), comments=3)
    event['created_at'] = item['closed_at']
    comments = archive.comments(number)
    proof = comments[-1]
    proof['body'] = proof['body'].replace('quality:delivery', f"quality:reassessment:{event['id']}")
    acceptance = dict(event=event['id'], receipt=proof['id'], document=snapshot(archive.documents[number]))
    comments.append(dict(proof, id=101, created_at=moment(day, 16), updated_at=moment(day, 16),
                         body='<!-- quality:accepted -->\n```json\n' + json.dumps(acceptance) + '\n```'))


class AcceptanceTests(unittest.TestCase):
    failureException = failure_for(
        "La aceptación posterior produjo una decisión incorrecta.",
        "Una prueba ajena al evento o anterior al dictamen podría acreditar una dependencia.",
        "Contrastá las fechas, el evento y la entrega en .github/quality/deliveries.py.")

    def test_slate_consumer_can_use_a_renewed_ekia_dependency_but_not_rewrite_its_close(self):
        from deliveries import Assessment, check_node
        from dependencies import Graph
        from policy import repository_policy
        from test_completion import attest
        from test_evidence import REPOSITORY

        archive = Roadmap()
        project = 'guidomodarelli/ekia'
        task = f'{project}#{SHARED}'
        # Use the same public project and receipt layout as a Slate integration.
        document = json.loads(json.dumps(archive.documents[SHARED]).replace(REPOSITORY, project))
        archive.documents[SHARED] = attest(document)
        archive.sign(SHARED, 1)
        renewal(archive, SHARED, 1)
        archive.links, archive.items = json.loads(json.dumps([archive.links, archive.items]).replace(REPOSITORY, project))
        archive.links['repos/' + project].update(id=1476089220, visibility='public')
        for root, accepted in [('guidomodarelli/slate#154', True), (task, False), ('other/repo#1', False)]:
            graph = Graph(root)
            graph.documents[task] = archive.items[task]
            graph.paths[task] = 'B01' if root != task else ''
            result = Assessment([])
            policy = repository_policy(archive.read, root.partition('#')[0], '')
            check_node(graph, result, task, policy, archive.read, None)
            self.assertEqual(task in result.receipts, accepted, result.errors)

    def test_only_a_future_consumer_can_use_the_new_review(self):
        archive = Roadmap()
        renewal(archive, SHARED, 1)
        self.assertEqual(archive.closure(SHARED)['outcome'], 'reported')
        self.assertEqual(archive.closure()['outcome'], 'verified')
        renewal(archive, LEFT, 2)
        self.assertEqual(archive.closure()['outcome'], 'verified')
        self.assertEqual(archive.closure(LEFT)['outcome'], 'reported')
        for key in ('created_at', 'updated_at'):
            archive.comments(SHARED)[-1][key] = moment(2, 11)
        result = archive.closure()
        self.assertIn('H01/B01/D01', {e['id'] for e in result['errors']})
        self.assertIn('H02/B01/D01', {e['id'] for e in result['errors']})

    def test_only_a_new_verdict_after_the_controls_can_accept(self):
        for start, end in ((7, 14), (9, 9), (12, 12), (13, 14)):
            archive = Roadmap()
            renewal(archive, SHARED, 1)
            archive.comments(SHARED)[0].update(created_at=moment(1, start), updated_at=moment(1, end))
            with self.subTest(start=start, end=end):
                self.assertEqual(archive.closure()['outcome'], 'verified' if start == 13 else 'reported')

    def test_an_acceptance_does_not_replace_proof_or_independent_review(self):
        for defect in ('edited', 'wrong_event', 'unknown', 'review', 'digest', 'late', 'old', 'missing', 'superseded'):
            with self.subTest(defect=defect):
                archive = Roadmap()
                renewal(archive, SHARED, 1)
                review, proof, accepted = archive.comments(SHARED)
                if defect == 'edited':
                    accepted['updated_at'] = moment(1, 17)
                if defect == 'wrong_event':
                    archive.events(SHARED)[-1]['id'] += 1
                if defect == 'unknown':
                    accepted['user'] = {'id': 777777}
                if defect == 'review':
                    review['body'] = 'Aprobado'
                if defect == 'digest':
                    accepted['body'] = accepted['body'].replace('"document": "', '"document": "a')
                if defect == 'late':
                    proof.update(created_at=moment(1, 16), updated_at=moment(1, 16))
                if defect == 'old':
                    archive.events(SHARED)[-1]['created_at'] = moment(1, 11)
                    archive.items[subject(SHARED)]['closed_at'] = moment(1, 11)
                if defect == 'missing':
                    accepted['body'] = 'Listo'
                if defect == 'superseded':
                    archive.comments(SHARED).append(dict(proof, id=102))
                    archive.items[subject(SHARED)]['comments'] += 1
                self.assertEqual(archive.closure()['outcome'], 'reported')
