"""Prepare the authorized issue comment through the same input used by local verification."""
from copy import deepcopy
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

from assertion_guidance import failure_for

from revisions import ROOT_VARIABLE, published, store, versions
from test_closure import ATTESTATION, SUBJECT
from test_completion import attest, content_delivery, delivery
from test_evidence import digest
from test_templates import ROOT

PUBLISH = 'prepare-delivery-receipt'
LOCAL = 'solo-para-el-operador'


def expand(text):
    """Reconstruct the original independently, without calling the production decoder."""
    data = json.loads(text.split('\n', 2)[2][:-4])
    groups = data.pop('file_sets')
    for row in (data['current'], data['audit'], *data['current']['runs'].values(),
                *data['audit']['replays'].values(), *data['evidence']['requirements'].values()):
        row['files'] = groups[row['files']]
    return data


def prepare_receipt(data, *, subject=SUBJECT, root=None, repo=None):
    environment = {'PATH': os.environ['PATH'], 'QUALITY_DELIVERY_SUBJECT': subject}
    if repo is not None:
        environment['GITHUB_REPOSITORY'] = repo
    if root is not None:
        environment[ROOT_VARIABLE] = str(root)
    result = subprocess.run(['make', '-s', '-C', ROOT, PUBLISH], text=True, env=environment,
                            input=json.dumps(data), capture_output=True, timeout=15)
    if not result.stdout or 'Traceback' in result.stderr or LOCAL in result.stderr + result.stdout:
        raise AssertionError(
            'ERROR: Falta una respuesta segura y explícita del generador. '
            'POR QUÉ: Una entrega incompleta podría publicarse o exponer datos. '
            'CÓMO: Verificá la salida de .github/quality/publication.py.')
    return result.returncode, json.loads(result.stdout)


class PrepareReceipt(unittest.TestCase):
    failureException = failure_for(
        'El comprobante de entrega no refleja los datos verificados.',
        'Publicar datos parciales impide reconstruir la entrega.',
        'Compará el documento con la salida de make -s -C .github/quality prepare-delivery-receipt.')

    def assert_rejected(self, request, point, **options):
        status, report = prepare_receipt(request, **options)
        self.assertEqual(status, 2)
        self.assertFalse(report['ok'])
        self.assertFalse(report.get('receipt') or report['verified'])
        self.assertNotIn('github.com', json.dumps(report))
        self.assertIn(point, {row['id'] for row in report['errors']})

    def test_block_markers_cannot_authorize_the_author_to_review_their_own_work(self):
        repair = ('ERROR: Cambió la decisión de cierre por el formato del nombre. '
                  'POR QUÉ: Un agente no puede aprobar su propio trabajo. '
                  'CÓMO: Compará Implementa y Revisa y repetí make -s -C .github/quality prepare-delivery-receipt.')
        original = delivery()
        baseline = prepare_receipt(original)
        self.assertEqual(baseline[0], 0, repair)
        author = 'Equipo de transcripción'
        markers = ('  ', '\t', '&nbsp;', ' x ', '\u2800', '&NewLine;', 'x&#10;', '&#x0A;x', ' **X** ')
        names = [f'- [{marker}] {author}' for marker in markers]
        names.extend(author.replace(' ', blank) for blank in ('\u2800', '\u3164', '\uffa0'))
        names.extend(('Equipo [x] de transcripción', 'Equipo de [ ] transcripción',
                      'Equipo - [x] de transcripción', 'Equipo + [x] de transcripción', 'Equipo [x]# de transcripción'))
        names.extend(f'{author} {suffix}' for suffix in (
            '[x]', '-&nbsp;[x]', '-\u2009[x]', '- [x] ##', '&nbsp;##', '[x]&nbsp;☑', '## ##', '[x]#', '✓#',
            '•', '◦', '→', '+'))
        for name in names:
            with self.subTest(name=ascii(name)):
                request = deepcopy(original)
                request['issue'] = request['issue'].replace(request['audit']['by'], name)
                request['audit']['by'] = request['evidence']['review']['by'] = name
                # Keep the contract and snapshots consistent. An outdated digest would mask a role error.
                request['audit']['contract']['Revisa'] = request['current']['contract']['Revisa'] = digest(name)
                self.assert_rejected(attest(request), 'Revisa')
        self.assertEqual(prepare_receipt(original), baseline, repair)

    def test_the_first_code_and_content_receipts_work_without_a_prior_version(self):
        from test_closure import Archive
        for sample in (delivery, content_delivery):
            with self.subTest(kind=sample.__name__):
                document = sample()
                status, response = prepare_receipt(document)
                self.assertEqual(status, 0, response)
                text = response['receipt']
                self.assertEqual(expand(text), document)
                archive = Archive()
                if document['current']['kind'] == 'content':
                    piece = archive.comment('<!-- quality:content:v3 -->\nVerificá ambos tiempos.', identifier=205)
                    piece.update(created_at='2026-01-01T10:00:00Z', updated_at='2026-01-01T10:00:00Z')
                entry = archive.attest(document)
                entry['body'] = text
                self.assertEqual(archive.run()['outcome'], 'verified')
                approved = archive.item['body']
                archive.item['body'] = approved.replace('[x] **D03', '[ ] **D03')
                result = archive.run()
                self.assertEqual(result['outcome'], 'reported')
                self.assertIn('D03', {error['id'] for error in result['errors']})
                archive.item['body'] = approved
                self.assertEqual(archive.run()['outcome'], 'verified')
                self.assertFalse(archive.writes)

    def test_only_the_verified_delivery_of_the_selected_task_reaches_the_comment(self):
        for kind in ('content', 'commit'):
            with self.subTest(kind=kind), tempfile.TemporaryDirectory() as area:
                original, latest, files = versions(kind)
                root = Path(area)
                store(root, original, files)
                self.assert_rejected(latest, 'Acceso')
                status, response = prepare_receipt(latest, root=root)
                self.assertEqual(status, 0, response)
                self.assertEqual(response['check'], PUBLISH)
                self.assertEqual(set(response['verified']), set(latest['audit']['decisions']))
                text = response['receipt']
                self.assertTrue(text.startswith(ATTESTATION + '\n```json\n') and text.endswith('\n```'))
                self.assertEqual(expand(text), latest)
                archive = published(original, latest)
                next(item for item in archive.comments if item['id'] == 302)['body'] = text
                self.assertEqual(archive.run()['outcome'], 'verified')
                self.assertEqual(prepare_receipt(latest, root=root), (status, response))
                self.assertFalse(archive.writes)

    def test_missing_or_inconsistent_destination_never_prints_the_body(self):
        request = versions()[0]
        request['issue'] += '\n\n' + LOCAL
        for target in ('', 'example/editor#24', 'example/other#23', '#23', 'example/editor#23 '):
            with self.subTest(target=target):
                self.assert_rejected(request, 'Destino', subject=target)
        self.assert_rejected(request, 'Destino', repo='example/other')

    def test_rejected_or_local_only_documents_never_generate_a_comment(self):
        original = versions()[0]
        for path in ((), ('current',), ('audit',), ('evidence',), ('current', 'runs', 'read')):
            for field in ('attempts', 'history'):
                with self.subTest(path=path, field=field):
                    request = deepcopy(original)
                    group = request
                    for key in path:
                        group = group[key]
                    group[field] = [LOCAL]
                    self.assert_rejected(attest(request), 'D02')
        del original['evidence']['requirements']['CA02']
        self.assert_rejected(original, 'CA02')

    def test_non_applicable_event_fields_cannot_carry_local_details_into_the_comment(self):
        for key in ('scope', 'cause', 'reason', 'criterion', 'resolution'):
            with self.subTest(key=key):
                request = versions()[0]
                request['current']['events'][-1][key] = LOCAL
                self.assert_rejected(attest(request), 'D02')

    def test_an_identical_retry_resolving_a_block_needs_no_second_resolution(self):
        document = versions()[0]
        events = document['current']['events']
        events.insert(4, deepcopy(events[3]))
        status, result = prepare_receipt(attest(document))
        self.assertEqual(status, 0, result)
        self.assertEqual(expand(result['receipt']), document)

    def test_repeated_inventory_of_a_large_delivery_fits_and_survives_the_entire_closure(self):
        from test_evidence import digest
        document = versions('commit')[0]
        paths = {f'componentes/transcripcion/controles/prueba-{index:03}.py': digest(str(index))
                 for index in range(80)}
        document['current']['files'] = paths.copy()
        document['audit']['files'] = dict(reversed(list(paths.items())))
        for group in (document['current']['runs'], document['audit']['replays']):
            for row in group.values():
                row['files'] = paths.copy()
        for entry in document['evidence']['requirements'].values():
            entry['files'] = sorted(paths)
        attest(document)
        self.assertGreater(len(json.dumps(document)), 65536)
        code, result = prepare_receipt(document)
        self.assertEqual(code, 0)
        text = result['receipt']
        self.assertLessEqual(len(text), 65536)
        self.assertEqual(expand(text), document)
        from test_closure import Archive
        archive = Archive()
        archive.attest(document)['body'] = text
        self.assertEqual(archive.run()['outcome'], 'verified')
        self.assertFalse(archive.writes)

    def test_a_comment_too_large_even_after_sharing_files_is_refused_before_copying(self):
        document = versions()[0]
        document['audit']['risk'] = LOCAL + 'a' * 65536
        self.assert_rejected(document, 'Tamaño')

    def test_missing_ambiguous_and_damaged_references_cannot_authorize_a_closure(self):
        from test_closure import Archive
        document = versions('commit')[0]
        text = prepare_receipt(document)[1]['receipt']
        for fault in ('none', 'foreign', 'duplicate', 'empty', 'boolean', 'negative', 'range', 'digest'):
            with self.subTest(fault=fault):
                body = json.loads(text.splitlines()[2])
                groups = body['file_sets']
                if fault == 'none':
                    del body['file_sets']
                elif fault == 'foreign':
                    groups.append([LOCAL])
                elif fault == 'duplicate':
                    groups.append(groups[0])
                    body['audit']['files'] = len(groups) - 1
                elif fault == 'empty':
                    groups.clear()
                elif fault == 'digest':
                    group = groups[body['current']['files']]
                    group[next(iter(group))] = '7' * 64
                else:
                    body['current']['files'] = {'boolean': False, 'negative': -1, 'range': len(groups)}[fault]
                archive = Archive()
                record = archive.attest(document)
                record['body'] = ATTESTATION + '\n```json\n' + json.dumps(body) + '\n```'
                self.assertEqual(archive.run()['outcome'], 'reported')
                record['body'] = text
                self.assertEqual(archive.run()['outcome'], 'verified')
                self.assertFalse(archive.writes)

    def test_excessive_nesting_in_an_inventory_is_rejected_and_recoverable(self):
        from test_closure import Archive
        for depth in (580, 1200):
            with self.subTest(depth=depth):
                archive = Archive()
                item = archive.attest()
                approved = item['body']
                damaged = '[' * depth + '"solo-para-el-operador"' + ']' * depth
                item['body'] = approved.replace('"file_sets": [', '"file_sets": [' + damaged + ',', 1)
                result = archive.run()
                self.assertEqual(result['outcome'], 'reported')
                self.assertIn('D02', {error['id'] for error in result['errors']})
                self.assertNotIn(LOCAL, json.dumps(result))
                item['body'] = approved
                self.assertEqual(archive.run()['outcome'], 'verified')
                self.assertFalse(archive.writes)
