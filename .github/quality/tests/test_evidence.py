"""Check evidence from independently supplied delivery data, including negative controls."""
import copy
from functools import cache
import hashlib
import json
import subprocess
import unittest

from assertion_guidance import failure_for

from test_templates import ROOT, example
from artifacts import steps

ACCEPTANCE = 'verify-acceptance-criteria'
EVIDENCE = 'verify-issue-evidence'
REPOSITORY = 'example/editor'
REVISION = 'b' * 40
EARLIER = 'a' * 40
SOURCE = 'src/timing.py'
TEST = 'tests/test_timing.py'
REVIEWER = 'Equipo de control editorial'
OTHER = 'confidencial'
CHECKS = {
    'read': ('positive', ['CA01', 'V01'], '0,1 y 0,6 segundos'),
    'reject': ('negative', ['CA02', 'V02'], 'El dato negativo se rechaza'),
    'preserve': ('edge', ['CA02', 'V02'], 'El archivo conserva sus bytes'),
    'retry': ('integration', ['CA03', 'V03'], 'Se recuperan dos palabras'),
    'repeat': ('regression', ['CA03', 'V03'], 'La repetición conserva dos palabras'),
    'inspection': ('inspection', ['R01', 'R02', 'R03', 'I01', 'V04', 'D01', 'D02', 'D03', 'D04', 'D05'],
                   'Archivo, reglas, integración y cobertura comprobados'),
}


def digest(data):
    return hashlib.sha256(data.encode()).hexdigest()


@cache
def prepare(body):
    status, report = execute('issue-contract', body)
    if status:
        raise AssertionError(
            'ERROR: El caso sintético no cumplió las condiciones de preparación. '
            'POR QUÉ: La prueba de evidencia requiere una entrada válida. '
            'CÓMO: Revisá los ejemplos de .github/quality/examples y la preparación del caso.')
    return report['contract']


def bind_snapshot(request):
    """Record two synthetic attestations before mutating the independent data in a test."""
    checksum = digest(json.dumps(request['current'], sort_keys=True, ensure_ascii=False, separators=(',', ':')))
    request['evidence']['snapshot'] = checksum
    request['evidence']['review']['snapshot'] = checksum
    return request


def sample():
    """Represent a synthetic bundle, never a real assertion of approval."""
    body = example().replace('[ ]', '[x]')
    files = {SOURCE: digest('Lectura de tiempos'), TEST: digest('Pruebas de precisión')}
    address = f'https://github.com/{REPOSITORY}'
    runs, records, verdicts = {}, {}, {}
    for index, (name, (case, covers, value)) in enumerate(CHECKS.items(), 1):
        runs[name] = {'case': case, 'covers': list(covers),
                      'command': 'python3 -m unittest tests.test_timing.TestSave.test_' + name,
                      'date': '2026-01-01T11:00:00Z', 'expected': value, 'observed': value,
                      'result': 'passed', 'version': REVISION, 'files': files.copy(),
                      'link': f'{address}/actions/runs/{index}'}
        for point in covers:
            row = records.setdefault(point, {'implementation': 'Guardado con comprobación de tiempos',
                                              'files': [SOURCE, TEST], 'runs': []})
            row['runs'].append(name)
            verdicts[point] = 'approved'
    review = {'by': REVIEWER, 'version': REVISION, 'link': f'{address}/issues/23#issuecomment-99',
              'verdicts': verdicts}
    target = {'version': REVISION, 'subject': REPOSITORY + '#23'}
    current = {**target, 'kind': 'commit', 'runs': runs, 'files': files, 'contract': prepare(body).copy()}
    evidence = {**target, 'requirements': records, 'review': review}
    return bind_snapshot({'issue': body, 'current': current, 'evidence': evidence})


def execute(target, request):
    data = request if isinstance(request, str) else json.dumps(request, ensure_ascii=False)
    process = subprocess.run(['make', '-s', '-C', ROOT, target], input=data, text=True,
                             capture_output=True, timeout=15)
    if not process.stdout:
        raise AssertionError(
            f'ERROR: Falta el informe de {target}. '
            'POR QUÉ: El resultado de cada criterio debe poder comprobarse. '
            'CÓMO: Revisá la salida JSON de .github/quality/runner.py.')
    return process.returncode, json.loads(process.stdout)


class EvidenceTests(unittest.TestCase):
    failureException = failure_for(
        'La evidencia acreditó un resultado distinto del esperado.',
        'Cada criterio necesita una prueba vigente y reproducible.',
        'Contrastá los ID, las versiones y los resultados con make -s -C .github/quality verify-issue-evidence.')

    def assert_rejected(self, request, identifier, target=EVIDENCE):
        code, response = execute(target, request)
        self.assertEqual(code, 2)
        self.assertEqual(response['check'], target)
        self.assertFalse(response['ok'])
        self.assertIn(identifier, {row['id'] for row in response['errors']})
        self.assertTrue(all(row['reason'] and row['correction'] for row in response['errors']))
        self.assertNotIn(OTHER, json.dumps(response))
        return response

    def test_block_markers_in_commands_preserve_shell_tests(self):
        repair = ('ERROR: Se confundió una casilla sin acción con una orden. '
                  'POR QUÉ: El formato no demuestra la ejecución de una prueba. '
                  'CÓMO: Revisá steps en .github/quality/artifacts.py y repetí verify-issue-evidence.')
        for marker in ('  ', '\t', '&nbsp;', '&#9;', ' x ', 'X  ', '\u2009', '\u2800', ''):
            with self.subTest(marker=ascii(marker)):
                self.assertFalse(steps(f'- [{marker}] TODO'), repair)
                self.assertFalse(steps(f'1. [{marker}] # TODO'), repair)
                self.assertFalse(steps(f'- [{marker}]'), repair)
                self.assertTrue(steps(f'1. [{marker}] git grep TODO'), repair)
        for command in ('[ x ]', '[ x ] && git grep TODO', '[ -f datos ] && cat datos',
                        '[ x ] || printf ok', '1. [  x  ] && git grep TODO', '[[ x ]] && git grep TODO'):
            with self.subTest(command=command):
                self.assertTrue(steps(command), repair)

    def test_redirects_cannot_complete_a_marker_or_hide_a_real_command(self):
        repair = ('ERROR: Se usó una redirección como parte de la acción de CA01. '
                  'POR QUÉ: El nombre del archivo podría completar una instrucción pendiente. '
                  'CÓMO: Revisá la acción anterior a la redirección y repetí verify-issue-evidence.')
        for marker in ('> # nota', '>> # nota', '1. > # nota', '- [x] > # comprobar',
                       'completar <entrada>salida', 'TODO<input>output', '- [x] completar <entrada >salida',
                       'reemplazar 0<entrada>salida', '1. **completar**<entrada>salida',
                       'TO<!-- nota -->DO<entrada>salida', '- [x] TO<em>D</em>O<entrada>salida',
                       'completar <entrada>salida # </entrada>', 'TODO<input>output && echo "</input>"'):
            with self.subTest(marker=marker):
                self.assertFalse(steps(marker), repair)
                request = sample()
                request['current']['runs']['read']['command'] = marker
                self.assert_rejected(bind_snapshot(request), 'CA01')
        for command in ('cat<entrada>salida', '- [x] cat <entrada>salida', '1. **cat**<entrada>salida'):
            with self.subTest(command=command):
                self.assertTrue(steps(command), repair)

    def test_shell_continuations_require_an_action_and_preserve_listed_tests(self):
        repair = ('ERROR: La continuación de CA01 no se distinguió de una casilla. '
                  'POR QUÉ: Una prueba de shell puede continuar en otra línea o terminar en el comando nulo. '
                  'CÓMO: Revisá la prueba y la acción tras el operador y repetí verify-issue-evidence.')
        pending = ('[ -f datos ] &&', '[ -f datos ] ||\n# nota', '[ -f datos ] && \\\n TODO',
                   '[ -f datos ] &&\n 2>salida', '[ -f datos ] ||\n [ -s otro ] &&\n TODO',
                   '1. [ x ] || :', '- [x] [ x ] &&\n :', '- [x] [ x ] 2>&1', 'TODO\ncat datos')
        valid = ('[ -f datos ] &&\n cat datos', '[ -f datos ] && \\\n cat datos',
                 '1. [ -f datos ] || :', '- [x] [ -f datos ] || :', '1. [[ x ]] || :',
                 '- [x] [ -f datos ] && : # revisado', '1. [ -s datos ] || \\\r\n : 2>&1',
                 '[ -f datos ] && # nota\n cat datos', '[ -f datos ] |\n cat',
                 '[ -f datos ] ||\n [ -s otro ] &&\n cat otro', '[ x ] &&\n git grep TODO')
        for expected, commands in ((False, pending), (True, valid)):
            for command in commands:
                with self.subTest(command=command):
                    request = sample()
                    request['current']['runs']['read']['command'] = command
                    if expected:
                        self.assertEqual(execute(EVIDENCE, bind_snapshot(request))[0], 0, repair)
                    else:
                        self.assert_rejected(bind_snapshot(request), 'CA01')
                    self.assertEqual(steps(command), expected, repair)

    def test_checkbox_commands_require_an_action_and_preserve_shell_syntax(self):
        repair = ('ERROR: La orden de CA01 no se clasificó por su acción. '
                  'POR QUÉ: Una casilla puede ocultar una instrucción pendiente o parecer una prueba de shell. '
                  'CÓMO: Revisá la orden indicada y repetí verify-issue-evidence.')
        pending = ('- [x] TO<!-- nota\nde dos líneas -->DO', '- [x] *T*ODO', '- [x] **T**ODO',
                   '- [ ] **Ej**emplo de tarea', '- [ **x** ] # TODO', '- [ **x** ] TODO',
                   '- [ ~~antes~~ X ] # TODO', '- [ ~~antes~~ X ] TODO', '- [x] <!-- aviso\npendiente -->',
                   '- [x] TO<!-- comentario\r\nen dos líneas -->DO', '- [x] **T**ODO # nota',
                   '- [x] **2>errores TODO**', '- [x] `<entrada TODO >>salida`', '**2>errores TODO**',
                   '`2>errores TODO`', '1. **2>errores *T*ODO**', '~~1. git status~~',
                   '~~1. [x] cat prueba~~', '~~<entrada cat >>salida~~', '- [x] Ejemplo [x] de tarea',
                   'Ejemplo[x]de tarea', 'Ej[ ]emplo[x]de tarea', 'Escribir[x]aquí', 'Ejemplo * de tarea',
                   'Ejemplo[x]: tarea', 'Pendiente[x]: ana', '(TODO[x])', 'TO~~x > y~~DO', 'TO~~x & y~~DO',
                   'TO~~x | y~~DO', 'TO~~x # y~~DO', 'TO~~x ; y~~DO', 'TO~~x < y~~DO', 'TO~~x && y~~DO',
                   'com~~x & y~~pletar<entrada>salida', 'TO~~x & y~~DO<entrada>salida',
                   'T[ ]ODO # comentario', 'com[ ]pletar', 'Reempla[x]zar', 'TO[x]DO', 'TO [x] DO',
                   'Escribir [x] aquí', 'completar # nota', 'reemplazar # comentario', 'completar [x] # nota',
                   '- [ x ] # TODO', '- [ x ] <!-- nota -->', '- [ x ]<!-- nota -->TODO',
                   '1. [ x ] <!-- nota --> TODO', '- [ x ] <pendiente>', '- [ x ] &lt;pendiente&gt;',
                   '- [x] ~~anterior~~ TODO', '- [x] Ejemplo de tarea', '1. [&#9;X&#9;] **Ejemplo de tarea**',
                   '- [ x ] &&', '- [ x ] ||', '- [ x ] 2>&1', '- [ x ] > TODO',
                   '- [ x ]<pendiente>', '- [ x ] && TODO', '- [ x ] || # TODO',
                   '- [x] TO<!-- nota -->DO', '- [ ] TO**D**O', '1. ✅ Ejemplo de tarea',
                   '1. [✓] TO~~texto retirado~~DO', '- [x] Ej<!-- nota -->emplo de tarea',
                   '* [ x ] # TODO', '* [ x ]', '• [ x ] TODO', '◦ [x] Ejemplo de tarea', '→ [ x ] # TODO',
                   '- [x] TO*D*O', '- [x] <i>Ejemplo de tarea</i>', '- [x] TO<em>D</em>O',
                   'TO`D`O', '- [x] TO`D`O', '- [ x ] :', '- [ x ] && :', 'TODO:', '[ x ] && TODO:')
        valid = ('[ x ] # verificar', '[ x ] 2>/dev/null', '[ x ] 2>&1', '<entrada [ x ]',
                 '>salida [ x ]', '[ x ] 2>errores && printf ok', '[ x ] && git grep TODO',
                 '- [x] <!-- nota --> git status', '1. [ x ] && git grep TODO',
                 '- [x] git grep "Ejemplo de tarea"', '- [x] <entrada cat 2>&1',
                 '[ x ] && <entrada cat 2>&1', '[ x ]&&printf ok', '1. ✅ git grep TODO',
                 '- [x] git grep "TO<!-- nota -->DO"', 'git grep "~~anterior~~ TODO"',
                 "awk '$1 < 3 && $2 > 4' datos", "git grep -E '<i>TODO</i>'",
                 "[ x ] && jq 'select(.cantidad > 5)' datos", '<entrada cat >>salida',
                 "<entrada git grep '<i>TODO</i>'", '[ x ] && :', '[ x ] || :',
                 '[ x ] || : # Sin coincidencias', '[ x ] && : >/dev/null', '[ x ] || : 2>&1',
                 '[ x ] && :;', '[ x ] && : # verificar', '- [ **x** ] git grep TODO',
                 '- [ ~~antes~~ X ] git grep TODO', '- [<!-- nota --> x ] git grep TODO',
                 '- [ <i>x</i> ] git grep TODO', '- [**X**] <entrada cat >>salida',
                 '- [**x**] [ -e datos ] && git grep TODO',
                 'git grep "TO~~x & y~~DO"', 'git grep -F "Ejemplo[x]: tarea"', 'git status ~~x > y~~',
                 'git grep "Ejemplo [x] de tarea"', 'git grep "completar # nota"',
                 '- [x] **2>errores git status**', '- [x] `2>errores git status`', '**2>errores printf ok**',
                 '- [x] `<entrada cat >>salida`', '`<entrada cat >>salida`', '- [x] **<entrada cat >>salida**', '- [x] <!-- nota de dos\n líneas --> git grep TODO',
                 '[ x ] # **TODO**', '[ x ] 2>&1 # **comprobar**')
        for expected, commands in ((False, pending), (True, valid)):
            for command in commands:
                with self.subTest(command=command):
                    request = sample()
                    request['current']['runs']['read']['command'] = command
                    code, report = execute(EVIDENCE, bind_snapshot(request))
                    self.assertEqual((steps(command), code, report['ok']),
                                     (expected, 0 if expected else 2, expected), repair)
                    if not expected:
                        self.assertIn('CA01', {error['id'] for error in report['errors']}, repair)
                        self.assertEqual(report['verified'], [], repair)

    def test_block_markers_do_not_describe_an_implementation(self):
        repair = ('ERROR: La implementación pendiente acreditó un requisito. '
                  'POR QUÉ: El formato de una lista no identifica el cambio entregado. '
                  'CÓMO: Revisá CA02 en requirements y repetí make -s -C .github/quality verify-issue-evidence.')
        for target in (ACCEPTANCE, EVIDENCE):
            valid = sample()
            baseline = execute(target, valid)
            self.assertEqual(baseline[0], 0, repair)
            for value in ('> TODO', '- [x]<!-- nota -->TODO', '- TODO\n- Pendiente',
                          '1. TODO\n2. Ejemplo de tarea', '1. Ejemplo de tarea'):
                with self.subTest(target=target, implementation=value):
                    request = copy.deepcopy(valid)
                    request['evidence']['requirements']['CA02']['implementation'] = value
                    code, report = execute(target, request)
                    self.assertEqual((code, report['verified'], [error['id'] for error in report['errors']]),
                                     (2, [], ['CA02']), repair)
                    self.assertEqual(execute(target, valid), baseline, repair)

    def test_continuations_belong_to_their_field_requirement_or_child(self):
        for key, start, note in (
                ('Alcance', '**Alcance**', 'Exigir lectura en 1 s.'),
                ('Alcance', '**Alcance**', '\nOtro párrafo en 1 s.'),
                ('CA02', '- [ ] **CA02', '  - Rechazar antes de 1 s.'),
                ('CA02', '- [ ] **CA02', '  <br>Rechazar antes de 1 s.'),
                ('H01', '- [ ] #101', '\n  - Reabrir en 1 s.')):
            with self.subTest(point=key, note=note):
                body = example('epic' if key == 'H01' else 'issue')
                line = next(row for row in body.splitlines() if row.startswith(start))
                extended = body.replace(line, line + '\n' + note)
                original = prepare(extended)
                changed = prepare(extended.replace('1 s.', '900 s.'))
                self.assertEqual({name for name in original if original[name] != changed[name]}, {key})
                self.assertEqual(prepare(extended.replace('[ ]', '[x]') + '\n## Avance\n\nRevisado.'), original)

    def test_changing_a_continuation_or_its_destination_requires_fresh_evidence(self):
        request = sample()
        line = next(row for row in request['issue'].splitlines() if row.startswith('- [x] **CA02'))
        # The two literal backticks occur in distinct list items, so they
        # cannot turn the reference between them into an inline code span.
        items = '\n  - `\n  - Aplicar [límite][tiempo] en 1 s.\n  - `'
        body = request['issue'].replace(line, line + items)
        body += '\n[tiempo]: ./un-segundo\n'
        quoted = body.replace(items, '\n  - `[límite][tiempo]`')
        self.assertEqual(prepare(quoted), prepare(quoted.replace('./un-segundo', './otro')))
        shared = body.replace('**Alcance** · ', '**Alcance** · [Ver][tiempo] ')
        before, after = prepare(shared), prepare(shared.replace('./un-segundo', './otro'))
        self.assertEqual({name for name in before if before[name] != after[name]}, {'Alcance', 'CA02'})
        nested = shared.replace('[Ver][tiempo]', '![Ver [plazo][tiempo]](./tabla)')
        self.assertNotEqual(prepare(nested)['Alcance'],
                            prepare(nested.replace('./un-segundo', './otro'))['Alcance'])
        request['issue'] = body
        request['current']['contract'] = prepare(body).copy()
        bind_snapshot(request)
        for target in (ACCEPTANCE, EVIDENCE):
            baseline = execute(target, request)
            self.assertEqual(baseline[0], 0)
            for damaged in (body.replace('1 s.', '900 s.'), body.replace('./un-segundo', './otro')):
                with self.subTest(target=target, changed=damaged != body, link='./otro' in damaged):
                    self.assert_rejected(dict(request, issue=damaged), 'CA02', target)
                    self.assertEqual(execute(target, request), baseline)

    def test_contract_detects_a_link_moving_to_another_label(self):
        # A reference named X may be used by the description, never by its check mark.
        base = example().replace('**I01** ', '**I01** Ver [x]. ') + '\n\n[x]: ./entrada\n'
        original = prepare(base)
        for mark in ('[x]', '[X]'):
            with self.subTest(mark=mark):
                checked = base.replace('[ ]', mark)
                self.assertEqual(prepare(checked), original)
                moved = prepare(checked.replace('./entrada', './otra'))
                self.assertEqual({key for key in original if original[key] != moved[key]}, {'I01'})
        body = example().replace('**I01** ', '**I01** Ver [entrada] y [salida]. ')
        before = prepare(body + '\n\n[entrada]: ./datos')
        after = prepare(body + '\n\n[salida]: ./datos')
        self.assertNotEqual(before['I01'], after['I01'])

    def test_document_references_bind_only_the_affected_rows_and_preserve_reviewer_identity(self):
        request = sample()
        body = request['issue'].replace(REVIEWER, f'[{REVIEWER}][equipo]').replace(
            '**I01** ', '**I01** [Fuente][datos] ') + '\n\n[equipo]: ./roles\n[datos]: ./uno\n'
        request['issue'] = body
        request['current']['contract'] = prepare(body).copy()
        bind_snapshot(request)
        with self.subTest(case='reviewer'):
            self.assertEqual(execute(EVIDENCE, request)[0], 0)
        with self.subTest(case='destination'):
            request['issue'] = body.replace('./uno', './dos')
            self.assert_rejected(request, 'I01')
        with self.subTest(case='unrelated'):
            self.assertEqual(prepare(body + '[extra]: ./otro\n'), prepare(body))

        line = next(row for row in body.splitlines() if row.startswith('- [x] **CA02'))
        note = 'Conservar los datos de entrada.'
        continued = body.replace(line, line + '\n\n' + note + '\n')
        original = prepare(continued)
        for definition in ('[extra]: ./otro\n', '[extra]: ./otro\n  "Título"\n',
                           '[extra]: ./otro\n[extra]: ./segundo\n'):
            with self.subTest(definition=definition):
                extended = continued.replace(note, definition + note)
                self.assertEqual(prepare(extended), original)
                changed = prepare(extended.replace(note, 'Revisar las diferencias.'))
                self.assertEqual({key for key in changed if changed[key] != original[key]}, {'CA02'})

    def test_verified_omission_and_recovery_per_criterion_and_verifier(self):
        valid = sample()
        for target in (ACCEPTANCE, EVIDENCE):
            with self.subTest(target=target):
                code, report = execute(target, valid)
                self.assertEqual(code, 0)
                self.assertEqual(report['errors'], [])
                self.assertTrue(report['ok'])
                self.assertEqual(report['check'], target)
                self.assertIn('CA02', report['verified'])
                for point in ('CA01', 'CA02', 'CA03', 'V01', 'V02', 'V03'):
                    invalid = copy.deepcopy(valid)
                    del invalid['evidence']['requirements'][point]
                    self.assert_rejected(invalid, point, target)
                self.assertEqual(execute(target, valid), (code, report))
        self.assertEqual(valid, sample())

    def test_empty_link_stale_capture_and_omitted_failure_do_not_pass(self):
        for target in (ACCEPTANCE, EVIDENCE):
            for fault in ('link', 'version', 'failure'):
                with self.subTest(target=target, fault=fault):
                    request = sample()
                    runs = request['current']['runs']
                    if fault == 'link':
                        runs['reject']['link'] = ''
                    elif fault == 'version':
                        runs['reject'].update(version=EARLIER,
                                              link=f'https://github.com/{REPOSITORY}/blob/{EARLIER}/capture.png')
                    else:
                        runs['extra'] = dict(runs['reject'], result='failed', observed=OTHER,
                                             link=f'https://github.com/{REPOSITORY}/actions/runs/800')
                    self.assert_rejected(request, 'CA02', target)

    def test_an_unreported_failure_cannot_disappear_by_removing_its_row(self):
        request = sample()
        request['current']['runs']['preserve']['result'] = 'failed'
        for point in ('CA02', 'V02'):
            request['evidence']['requirements'][point]['runs'].remove('preserve')
        self.assert_rejected(request, 'CA02')

    def test_all_requirements_have_evidence_even_outside_acceptance(self):
        for point in ('R01', 'I01', 'V04', 'D05'):
            with self.subTest(point=point):
                request = sample()
                del request['evidence']['requirements'][point]
                self.assertEqual(execute(ACCEPTANCE, request)[0], 0)
                self.assert_rejected(request, point)

    def test_no_point_can_be_approved_without_its_implementation_files_tests_and_verdict(self):
        for key, value in (('implementation', ''), ('implementation', '<completar>'),
                           ('files', []), ('files', ['untracked.py']), ('files', [SOURCE, SOURCE]),
                           ('files', [SOURCE]), ('runs', ['read', 'read'])):
            with self.subTest(key=key, value=value):
                request = sample()
                request['evidence']['requirements']['CA01'][key] = value
                self.assert_rejected(request, 'CA01')
        for value in ('changes_requested', 'pending', True, ''):
            with self.subTest(verdict=value):
                request = sample()
                request['evidence']['review']['verdicts']['I01'] = value
                self.assert_rejected(request, 'I01')

    def test_a_review_must_match_the_assigned_person_and_version(self):
        for key, value in (('version', EARLIER), ('by', 'Equipo de transcripción'),
                           ('by', OTHER), ('by', ''), ('link', ''),
                           ('link', 'https://github.com/example/editor/issues/400#issuecomment-1')):
            with self.subTest(key=key, value=value):
                request = sample()
                request['evidence']['review'][key] = value
                self.assert_rejected(request, 'Revisa')

    def test_the_delivered_subject_and_revision_are_independently_compared(self):
        for field, value in (('version', 'main'), ('version', EARLIER), ('subject', 'example/editor#35')):
            with self.subTest(field=field):
                request = sample()
                request['evidence'][field] = value
                self.assert_rejected(request, 'Entrega', ACCEPTANCE)
        for version in ('main', 'a123450', '', '0' * 40):
            with self.subTest(version=version):
                request = sample()
                self.update_version(request, version)
                self.assert_rejected(request, 'Entrega')

    @staticmethod
    def update_version(request, version):
        request['current']['version'] = request['evidence']['version'] = version
        request['evidence']['review']['version'] = version
        for run in request['current']['runs'].values():
            run['version'] = version
        bind_snapshot(request)

    def test_content_version_is_also_bound_to_the_delivered_bytes(self):
        request = sample()
        request['current']['kind'] = 'content'
        self.update_version(request, 'v3')
        self.assertEqual(execute(EVIDENCE, request)[0], 0)
        request['current']['files'][SOURCE] = digest('Entrega distinta bajo el mismo nombre')
        self.assert_rejected(request, 'CA01')

    def test_missing_or_misleading_test_output_is_never_a_pass(self):
        for key, value in (('command', ''), ('date', 'ayer'), ('date', '2026-02-30T00:00:00Z'),
                           ('date', '2026-02-11'), ('date', '2999-01-01T00:00:00Z'),
                           ('result', True), ('expected', ''), ('observed', 'otro resultado'),
                           ('files', {SOURCE: digest('Otra entrega')}), ('case', 'unknown')):
            with self.subTest(key=key):
                request = sample()
                request['current']['runs']['reject'][key] = value
                self.assert_rejected(request, 'CA02', ACCEPTANCE)

    def test_external_unversioned_or_mismatched_artifacts_are_rejected(self):
        base = f'https://github.com/{REPOSITORY}'
        for link in (' ', 'file:///local.png', 'https://other.example.org/runs/1', 'http://github.com/',
                     base + '/blob/main/capture.png', base + '/blob/' + EARLIER + '/capture.png',
                     base + '/actions/runs/1?key=' + OTHER, base + '/issues/24#issuecomment-2',
                     base + '/blob/' + REVISION + '/../file', base + '/actions/runs/0'):
            with self.subTest(link=link):
                request = sample()
                request['current']['runs']['preserve']['link'] = link
                self.assert_rejected(request, 'CA02')
        valid = sample()
        valid['current']['runs']['preserve']['link'] = base + '/blob/' + REVISION + '/samples/capture.png'
        bind_snapshot(valid)
        self.assertEqual(execute(EVIDENCE, valid)[0], 0)

    def test_each_verifier_has_to_exercise_the_criterion_it_claims(self):
        request = sample()
        request['current']['runs']['read']['covers'].remove('V01')
        request['current']['runs']['retry']['covers'].append('V01')
        request['evidence']['requirements']['V01']['runs'] = ['retry']
        self.assert_rejected(request, 'V01', ACCEPTANCE)

    def test_each_required_test_family_must_be_observed(self):
        for name in ('read', 'reject', 'preserve', 'retry', 'repeat'):
            with self.subTest(case=name):
                request = sample()
                request['current']['runs'][name]['case'] = 'inspection'
                self.assert_rejected(request, 'Pruebas')

    def test_an_unmapped_failure_or_a_foreign_point_cannot_be_ignored(self):
        for covers in ([], ['CA99'], [OTHER], ['CA01', 'CA01']):
            with self.subTest(covers=covers):
                request = sample()
                request['current']['runs']['unused'] = dict(request['current']['runs']['read'],
                                                            result='failed', covers=covers)
                self.assert_rejected(request, 'Pruebas')

    def test_ambiguous_duplicate_fields_and_invalid_json_never_hide_a_failure(self):
        data = json.dumps(sample())
        duplicate = data.replace('"result": "passed"', '"result": "failed", "result": "passed"', 1)
        for value in (duplicate, '{', '{}', 'null', '[]', '', '{"issue":NaN}', '[' * 2000):
            with self.subTest(prefix=value[:20]):
                self.assert_rejected(value, 'Informe')

    def test_missing_or_wrong_document_sections_fail_with_a_safe_correction(self):
        for section, key in ((None, 'current'), (None, 'evidence'), (None, 'issue'), ('current', 'runs'),
                             ('evidence', 'review'), ('evidence', 'requirements'), ('review', 'verdicts')):
            for bad in (None, [OTHER]):
                with self.subTest(section=section, key=key, value=bad):
                    request = sample()
                    parent = request if section is None else request[section] if section != 'review' else request['evidence']['review']
                    parent[key] = bad
                    self.assert_rejected(request, 'Informe')

    def test_all_record_and_verdict_identifiers_belong_to_the_current_task(self):
        for location in ('requirements', 'verdicts'):
            with self.subTest(location=location):
                request = sample()
                evidence = request['evidence']
                rows = evidence['requirements'] if location == 'requirements' else evidence['review']['verdicts']
                rows[OTHER] = rows['CA01']
                self.assert_rejected(request, 'Informe')

    def test_run_name_and_shape_must_be_unambiguous_without_leaking_values(self):
        for value in (None, [OTHER], 12, OTHER):
            with self.subTest(value=value):
                request = sample()
                request['current']['runs']['read'] = value
                self.assert_rejected(request, 'Pruebas')
        request = sample()
        request['current']['runs'][''] = request['current']['runs'].pop('read')
        for point in ('CA01', 'V01'):
            request['evidence']['requirements'][point]['runs'] = ['']
        self.assert_rejected(request, 'Pruebas')

    def test_unchecked_input_files_cannot_be_absent_from_the_entire_report(self):
        request = sample()
        request['current']['files']['another.py'] = digest('Cambio nuevo sin revisar')
        self.assert_rejected(request, 'Archivos')

    def test_context_and_headers_may_not_supply_credentials_as_artifact_urls(self):
        for link in ('https://github.com/login/editor/actions/runs/1',
                     'https://github.com@example.com/editor/actions/runs/1',
                     'https://github.com/example/editor/blob/' + REVISION + '/%2e%2e/file',
                     'https://github.com/example/editor/blob/' + REVISION + '/capture.png%0A',
                     'https://github.com/example/editor/blob/' + REVISION + '/capture%3Ftoken=' + OTHER):
            with self.subTest(link=link):
                request = sample()
                request['current']['runs']['read']['link'] = link
                self.assert_rejected(request, 'CA01')

    def test_one_verified_commit_can_cover_a_closed_epic_with_visible_children(self):
        request = sample()
        request['issue'] = example('epic').replace('[ ]', '[x]')
        request['current']['contract'] = prepare(request['issue']).copy()
        review = request['evidence']['review']
        review['by'] = next(line.split(' · ', 1)[1] for line in request['issue'].splitlines()
                            if line.startswith('**Revisa**'))
        self.assert_rejected(request, 'H01')
        for child in ('H01', 'H02'):
            request['current']['runs']['inspection']['covers'].append(child)
            request['evidence']['requirements'][child] = copy.deepcopy(request['evidence']['requirements']['I01'])
            review['verdicts'][child] = 'approved'
        bind_snapshot(request)
        code, report = execute(EVIDENCE, request)
        self.assertEqual(code, 0)
        self.assertIn('H02', report['verified'])

    def test_the_same_identifier_cannot_hide_a_different_requirement_or_scope(self):
        for original, replacement, expected in (
                ('Un tiempo negativo', 'Un tiempo posterior al final', 'CA02'),
                ('Validar los tiempos antes', 'Verificar las palabras antes', 'I01'),
                ('Enviar −1', 'Enviar −400', 'V02'),
                ('Guardado y lectura local', 'Guardado y lectura remota', 'Alcance')):
            with self.subTest(point=expected):
                request = sample()
                self.assertIn(original, request['issue'])
                request['issue'] = request['issue'].replace(original, replacement)
                self.assert_rejected(request, expected)
        request = sample()
        request['issue'] = request['issue'].replace('[x] **CA01', '[ ] **CA01')
        self.assertEqual(execute(EVIDENCE, request)[0], 0)

    def test_a_failed_run_is_visible_even_if_it_was_not_classified_as_acceptance(self):
        request = sample()
        request['current']['runs']['inspection']['result'] = 'failed'
        self.assert_rejected(request, 'Pruebas', ACCEPTANCE)

    def assert_reused_receipt_rejected(self, request):
        code, report = execute(EVIDENCE, bind_snapshot(request))
        self.assertEqual(code, 2)
        self.assertEqual(report['verified'], [])
        self.assertEqual([(row['id'], row['reason']) for row in report['errors']],
                         [('Revisa', 'El dictamen repite la prueba de la implementación.')])

    def test_the_review_link_is_independent_of_the_authors_test_artifact(self):
        request = sample()
        request['current']['runs']['read']['link'] = request['evidence']['review']['link']
        self.assert_reused_receipt_rejected(request)

    def test_a_result_for_an_unrelated_row_cannot_supply_a_missing_test_category(self):
        request = sample()
        runs = request['current']['runs']
        runs['read']['case'], runs['inspection']['case'] = 'inspection', 'positive'
        self.assert_rejected(request, 'CA01')

    def test_contract_records_fields_and_rows_without_revealing_private_text(self):
        body = example().replace('una transcripción', OTHER)
        code, report = execute('issue-contract', body)
        self.assertEqual(code, 0)
        self.assertTrue(report['ok'])
        self.assertNotIn(OTHER, json.dumps(report))
        self.assertEqual(report['contract']['CA02'], digest(next(line[6:] for line in body.splitlines()
                                                                 if line.startswith('- [ ] **CA02'))))
        self.assertEqual(report['contract']['Prioridad'], digest('P0'))
        self.assertEqual(execute('issue-contract', body.replace('[ ]', '[x]')), (code, report))
        self.assert_rejected(body.replace('[x] **R03', '[ ] **R03'), 'R03', 'issue-contract')

    def test_review_cannot_alias_its_own_test_receipt_under_the_pull_route(self):
        request = sample()
        proof = request['evidence']['review']['link']
        request['current']['runs']['read']['link'] = proof
        request['evidence']['review']['link'] = proof.replace('/issues/', '/pull/')
        self.assert_reused_receipt_rejected(request)

    def test_a_missing_extreme_case_is_not_replaced_by_an_unrelated_inspection(self):
        request = sample()
        runs = request['current']['runs']
        runs['preserve']['case'] = 'negative'
        runs['inspection']['case'] = 'edge'
        self.assert_rejected(request, 'Pruebas')

    def test_extra_json_fields_cannot_hide_malformed_numeric_data(self):
        request = json.dumps(sample())
        for token in ('NaN', 'Infinity', '-Infinity'):
            with self.subTest(token=token):
                self.assert_rejected('{"count":' + token + ', ' + request[1:], 'Informe')

    def test_inspection_alone_cannot_connect_a_verifier_to_an_unrelated_run(self):
        request = sample()
        runs = request['current']['runs']
        records = request['evidence']['requirements']
        runs['read']['covers'].remove('V01')
        runs['inspection']['covers'].extend(['CA01', 'V01'])
        records['V01']['runs'] = ['inspection']
        records['CA01']['runs'].append('inspection')
        self.assert_rejected(request, 'V01', ACCEPTANCE)

    def test_a_review_cannot_claim_a_receipt_bound_to_another_delivery_repo(self):
        request = sample()
        request['evidence']['review']['link'] = 'https://github.com/another/editor/issues/23#issuecomment-7'
        self.assert_rejected(request, 'Revisa')

    def test_a_second_json_document_never_replaces_or_hides_an_execution(self):
        valid = sample()
        invalid = copy.deepcopy(valid)
        invalid['current']['runs']['read']['result'] = 'failed'
        for first, second in ((valid, invalid), (invalid, valid)):
            for target in (ACCEPTANCE, EVIDENCE):
                with self.subTest(target=target):
                    self.assert_rejected(json.dumps(first) + '\n' + json.dumps(second), 'Informe', target)

    def test_invalid_unicode_in_input_never_leaves_a_traceback(self):
        body = json.dumps(sample()).replace('CA02 ', 'CA02 ' + r'\ud800', 1)
        for target in (ACCEPTANCE, EVIDENCE):
            with self.subTest(target=target):
                self.assert_rejected(body, 'Informe', target)

    def test_file_references_and_versions_must_be_pinned(self):
        for version in ('main', 'LATEST', 'HEAD', 'develop', 'stable', 'trunk', 'next'):
            with self.subTest(version=version):
                request = sample()
                request['current']['kind'] = 'content'
                self.update_version(request, version)
                self.assert_rejected(request, 'Entrega')
        request = sample()
        request['current']['files'][SOURCE] = '0' * 64
        for run in request['current']['runs'].values():
            run['files'][SOURCE] = '0' * 64
        self.assert_rejected(request, 'Archivos')

    def test_blob_paths_require_valid_escapes_and_utf8(self):
        for suffix in ('%ZZ', '%FF', 'photo%'):
            with self.subTest(suffix=suffix):
                request = sample()
                request['current']['runs']['read']['link'] = (
                    f'https://github.com/{REPOSITORY}/blob/{REVISION}/sample/{suffix}.png')
                self.assert_rejected(request, 'CA01')

    def test_reusing_an_old_report_and_review_with_new_files_contract_or_runs_never_passes(self):
        for change in ('files', 'contract', 'runs'):
            with self.subTest(change=change):
                request = sample()
                request['current']['kind'] = 'content'
                self.update_version(request, 'v3')
                self.assertEqual(execute(EVIDENCE, request)[0], 0)
                original = copy.deepcopy(request['evidence'])
                if change == 'files':
                    value = digest('Otra implementación de tiempos')
                    request['current']['files'][SOURCE] = value
                    for run in request['current']['runs'].values():
                        run['files'][SOURCE] = value
                elif change == 'contract':
                    request['issue'] = request['issue'].replace('Un tiempo negativo', 'Un tiempo cero')
                    request['current']['contract'] = prepare(request['issue']).copy()
                else:
                    request['current']['runs']['read']['command'] = 'python3 -m unittest tests.test_another'
                self.assertEqual(request['evidence'], original)
                self.assert_rejected(request, 'Entrega')
                self.assert_rejected(request, 'Revisa', ACCEPTANCE)

    def test_an_independent_hash_of_the_snapshot_is_available_before_review(self):
        current = sample()['current']
        code, report = execute('issue-snapshot', current)
        self.assertEqual(code, 0)
        self.assertEqual(report['snapshot'], digest(json.dumps(current, sort_keys=True, ensure_ascii=False,
                                                             separators=(',', ':'))))
        self.assertEqual(execute('issue-snapshot', dict(reversed(list(current.items())))), (code, report))
        self.assert_rejected('{"files":{}, "files":{}}', 'Informe', 'issue-snapshot')

    def test_results_identify_the_required_correction_without_disclosing_values(self):
        cases = (
            ('\u2800', '\u2800', 'passed', 'contenido visible'),
            (OTHER, '<completar>', 'passed', 'contenido visible'),
            ('0', OTHER, 'passed', 'diferencia entre el resultado esperado y el observado'),
            (OTHER, OTHER, 'failed', 'estado de la prueba'),
        )
        for target in (ACCEPTANCE, EVIDENCE):
            baseline = execute(target, sample())
            self.assertEqual(baseline[0], 0)
            for expected, observed, result, correction in cases:
                with self.subTest(target=target, correction=correction, result=result):
                    request = sample()
                    request['current']['runs']['read'].update(expected=expected, observed=observed, result=result)
                    report = self.assert_rejected(bind_snapshot(request), 'CA01', target)
                    self.assertEqual(report['verified'], [])
                    for identifier in ('CA01', 'V01'):
                        repairs = [row['correction'] for row in report['errors'] if row['id'] == identifier]
                        self.assertTrue(any(correction in repair for repair in repairs), repairs)
                    self.assertEqual(execute(target, sample()), baseline)

    def test_literal_commands_and_outputs_are_not_template_prose(self):
        for command in ('git status || <b>:</b> && cat datos', '<b>git status</b> || <b>:</b> && <b>cat datos</b>',
                        '<b>printf "a&&b"</b> | cat', '<code>cat datos</code> && <b>git grep TODO</b>',
                        '<b> git status </b> || <b> cat datos </b>', '<b> git status </b> || <b> : </b>',
                        '<code>git status</code> || <code>:</code>', '<b><b>git status</b> || <b>:</b></b>',
                        '<code> git status || : </code>', 'env CI=true python3 -m unittest',
                        'git grep "texto con espacios"', '<code> git status </code>', '<b> git status </b>', '<b> git status </b> && cat datos',
                        '`git status || :`', '**git status || :**', '1. `[ -f datos ] || :`',
                        'printf "dato | TODO\nfin"', "printf 'dato && TODO\nfin' | cat",
                        'CI=true python3 -m unittest', 'NAME="a b" LC_ALL=C git status',
                        'EXAMPLE=TODO git grep TODO', 'MODE= cat datos', 'echo CI=true',
                        '<input sort> output', '<input sort > output', '1. <input sort> output',
                        '<entrada git grep TODO> salida', '<"archivo de entrada" cat> "archivo de salida"',
                        '[ -f datos ] 2>/dev/null && cat datos', '<b>cat</b> || :',
                        'cat ~/in && cp ~/in ~/out', 'git status \\\n && git diff',
                        'printf "%s" "a && b" | cat', 'cat ~/in | grep "TODO"',
                        'git status | grep "&&"', "printf 'texto |'", r'echo \|',
                        'npm test &&\n git status', 'git status || :', 'git status # nota &&',
                        '<entrada.txt cat > salida.txt', 'git diff |& cat', 'git status >|salida',
                        'todo.sh list', 'todo-cli add x', 'pendiente.sh', '1. Ejecutar el recorrido',
                        'Todo el recorrido: abrir y guardar', '1. Todo el proceso: revisar los cambios',
                        '- [x] todo.sh list', 'na -x'):
            with self.subTest(action=command):
                request = sample()
                request['current']['runs']['read']['command'] = command
                bind_snapshot(request)
                for target in (ACCEPTANCE, EVIDENCE):
                    self.assertEqual(execute(target, request)[0], 0)
        for marker in ('<b>{{completar}}</b> || cat datos', 'git status || <b>TODO</b> && cat datos',
                       '<b>TO</b>DO | cat', '<b>git status</b> && <b> TODO </b>', '<code>git status</code> || <code>pendiente</code>',
                       '<b><b>git status</b> || <b>TODO</b></b>', '<b>git status</b> && <b> </b>',
                       'echo "texto sin terminar', 'env CI=true TODO', '<code> git status && TODO </code>',
                       'printf "línea 1\nlínea 2" && TODO', "printf 'a\nb' | pendiente",
                       '<b> TODO </b>', '<b> git status </b> && TODO', '`git status || TODO`',
                       'CI=true TODO', 'CI=true # TODO', 'CI=true', 'A= B="a b" pendiente',
                       'git status && CI=true TODO', '2>salida MSG="A && B" # falta acción',
                       '<comando exacto> salida', '<completar comando> archivo', '<input TODO> output',
                       '<input sort> output && TODO', '[ -f datos ] 2>/dev/null && TODO', '[ -f datos ] > /dev/null |',
                       '<b>cat</b> && TODO', '<b>cat</b> &&', 'cat ~/in && TODO ~/out',
                       'cat ~alfa/in || TODO ~beta/out', 'git status \\\n && TODO',
                       'TO\\\nDO', 'git status \\', 'git status \\\r\n |',
                       '<comando exacto> --verbose', '1. <completar aquí> archivo.txt',
                       'npm test &&', 'git status |', 'git status || # nota', 'git status |&',
                       'git status && echo hecho ||', 'npm test &&\n TODO', 'git status | 2>log',
                       'git status || : &&', 'TO<!-- texto && texto -->DO',
                       'TODO - completar', 'todo... revisar', 'todo. salida', 'pendiente-',
                       'pendiente de confirmar', 'TODO: guardar', 'todo # abrir', 'NA', 'N/A -x',
                       'Todo el recorrido: {{completar}}', 'Todo el recorrido: // pendiente',
                       '1. Todo el recorrido: /* pendiente */', 'Todo el caso: - [x] TODO',
                       'Todo el recorrido: pendiente', 'Todo el recorrido: TODO', 'Todo el caso: # abrir'):
            with self.subTest(prompt=marker):
                request = sample()
                request['current']['runs']['read']['command'] = marker
                for target in (ACCEPTANCE, EVIDENCE):
                    self.assert_rejected(bind_snapshot(request), 'CA01', target)
        for output in ('< completar >', '<completar: dato>', '<completar aquí>', '< REEMPLAZAR >',
                       '< pendiente de confirmar >', '<TO\u2800DO>'):
            with self.subTest(result=output):
                request = sample()
                request['current']['runs']['read'].update(expected=output, observed=output)
                for target in (ACCEPTANCE, EVIDENCE):
                    self.assert_rejected(bind_snapshot(request), 'CA01', target)
        for command, outcome in (('cat ejemplo.json', '{"estado":"<completar>"}'),
                                  ('cat parcial.html', '<br>'),
                                  ('python3 check.py < issue.md > salida.json', '[]'),
                                  ('python3 check.py <issue.md', '<b>Hola</b>'),
                                  ('cat <<EOF | python3 check.py\nDatos\nEOF', '{}'),
                                  ("gh api x --template '{{.body}}'", '0')):
            with self.subTest(command=command):
                request = sample()
                request['current']['runs']['read'].update(command=command, expected=outcome, observed=outcome)
                bind_snapshot(request)
                self.assertEqual(execute(EVIDENCE, request)[0], 0)
        for blank in (' ', '\n', '<completar>', '...', '\u200b', '\u2800', '\u3164', '\u034f',
                      ' \u2800\u034f\n', '<com\u2800pletar>', '.\u3164..'):
            for field in ('command', 'expected'):
                with self.subTest(field=field, value=blank):
                    request = sample()
                    run = request['current']['runs']['read']
                    run[field] = blank
                    run['observed'] = run['expected']
                    self.assert_rejected(bind_snapshot(request), 'CA01')

    def test_only_commit_versions_ignore_hex_letter_case(self):
        for key in ('current', 'evidence', 'review', 'run'):
            with self.subTest(key=key):
                request = sample()
                sections = dict(request, review=request['evidence']['review'], run=request['current']['runs']['read'])
                sections[key]['version'] = REVISION.upper()
                self.assertEqual(execute(EVIDENCE, bind_snapshot(request))[0], 0)
        request = sample()
        request['current']['kind'] = 'content'
        self.update_version(request, 'v3')
        request['evidence']['review']['version'] = 'V3'
        self.assert_rejected(request, 'Revisa')
        self.update_version(request, REVISION)
        request['evidence']['version'] = REVISION.upper()
        self.assert_rejected(request, 'Entrega')

    def test_wrong_version_types_produce_an_actionable_error(self):
        for key, point in (('current', 'Entrega'), ('evidence', 'Entrega'), ('review', 'Revisa'), ('run', 'CA01')):
            with self.subTest(key=key):
                request = sample()
                sections = dict(request, review=request['evidence']['review'], run=request['current']['runs']['read'])
                sections[key]['version'] = []
                self.assert_rejected(bind_snapshot(request), point)

    def test_corrupted_utf8_is_reported_at_every_markdown_entry_point(self):
        invalid = example().encode().replace(b'Un tiempo negativo', b'Un tiempo \xffnegativo')
        self.assertIn(b'\xff', invalid)
        for target in ('issue-contract', 'verify-issue-readiness', 'verify-issue-checklist'):
            with self.subTest(target=target):
                run = subprocess.run(['make', '-s', '-C', ROOT, target], input=invalid, capture_output=True, timeout=10)
                self.assertEqual(run.returncode, 2)
                self.assertNotIn(b'Traceback', run.stderr)
                result = json.loads(run.stdout)
                self.assertFalse(result['ok'])
                self.assertEqual(result['errors'][0]['id'], 'Markdown')
                self.assertNotIn(b'negativo', run.stdout)
                if target == 'issue-contract':
                    self.assertEqual(result['contract'], {})

    def test_executable_steps_cannot_be_a_bare_template_marker(self):
        for marker in ('TODO', 'pendiente', 'TBD', 'completar', 'N/A', '[pendiente]', '-',
                       '<comando exacto>', '<completar comando>', '(pendiente)', '{{command}}'):
            with self.subTest(marker=marker):
                request = sample()
                request['current']['runs']['read']['command'] = marker
                self.assert_rejected(bind_snapshot(request), 'CA01')
        for outcome in ('-', 'N/A', 'pendiente'):
            with self.subTest(outcome=outcome):
                request = sample()
                request['current']['runs']['read'].update(expected=outcome, observed=outcome)
                self.assertEqual(execute(EVIDENCE, bind_snapshot(request))[0], 0)

    def test_lists_and_redirections_preserve_the_action_between_them(self):
        for item in ('', '1. ', '[x] ', '- [ ] ', '1) [x] ', '[x] 1. '):
            for source in ('<datos', '0<datos', '2>errores <datos', '3<datos 0<&3', '<entrada#23.txt'):
                for output in ('>copia', '>>copia', '>|copia', '2>&1', '>&2'):
                    with self.subTest(item=item, source=source, output=output):
                        prefix = f'{item}{source} '
                        self.assertTrue(steps(f'{prefix}cat {output}'))
                        for marker in ('TODO', '1.', '1.\u200b TODO', '[x] 1) TODO', 'completar aquí', '# pendiente'):
                            self.assertFalse(steps(f'{prefix}{marker} {output}'), marker)

    def test_formatting_preserves_list_markers_and_background_operators(self):
        for marker in ('**1. TODO**', '**[x] TODO**', '_1. TODO_', '~~1. TODO~~', '`1) TODO`',
                       '**1.** [x] TODO', '* **[x]** TODO', '**1.**', '**// TODO**', '1. _[x]_ TODO',
                       '"1. TODO"', '«1. TODO»', '"[x] TODO"', '«[x] 1. TODO»', '“1. TODO”',
                       '‘1. TODO’', "'[ ] TODO'", '1. «[x] TODO»', '"1. **TODO**"', '1. ‘completar’',
                       '“1.” [x] TODO', '«[x]» // TODO', '&quot;1. TODO&quot;',
                       '<data& TODO', '<data & TODO', '2>log& pendiente', '2>&1 & TODO', '<data& # TODO'):
            with self.subTest(marker=marker):
                self.assertFalse(steps(marker))
        for action in ('**1. Revisar la tarea**', '`[x] cat informe`', '1. **git grep TODO**',
                       '"1. Revisar la tarea"', '«[x] git grep TODO»', '“1. **git grep TODO**”',
                       '"./mi programa" --check', '1. <"entrada 1" cat >>"salida 1"',
                       'cat <data&', '2>&1 cat informe', '&>log cat informe', 'cat informe & wait',
                       '& "$HOME/scripts/verificar.ps1"'):
            with self.subTest(action=action):
                self.assertTrue(steps(action))

    def test_an_invisible_separator_cannot_turn_a_list_into_a_command(self):
        for separator in ('\u034f', '&#847;', '\u115f', '\u1160', '\u17b4', '\u17b5', '\u2065',
                          '\u3164', '\uffa0', '\ufff0', '\u2800', '\x01', '\U000e0100', '\U000e0fff'):
            with self.subTest(separator=repr(separator)):
                self.assertFalse(steps(f'1.{separator} TODO'))
                self.assertFalse(steps(f'1. {separator}// TODO'))
                self.assertTrue(steps(f'1.{separator} Comprobar la etiqueta «TODO».'))

    def test_comments_and_control_operators_do_not_supply_an_action(self):
        for marker in ('# TODO', '  # sin pasos', 'TODO # completar', 'TODO &&', 'TODO && echo',
                       'TBD&', 'TODO: completar', 'FIXME; echo', 'TODO #', '&nbsp;', '[](<./informe>)',
                       'T\u200bODO # comentario', '2>salida # TODO', '# datos\n# pendiente',
                       '<datos.json pendiente && cat', 'TODO\nprobar', 'TODO&nbsp;# pendiente',
                       'pendiente de definir', 'pendiente de confirmar', 'TODO... completar',
                       '// TODO', '/* pendiente */', '>>salida && # pendiente', '[ ] # TODO',
                       '[ ] TODO', '- [ ] TODO', 'completar aquí', 'ejemplo sin completar',
                       '`TODO` # completar', '**TODO** # completar', '"TODO" # completar',
                       '2>error.txt **TBD** &&', '0<entrada // comentario', '<!-- comprobar -->',
                       'por definir # ejemplo', 'pendiente de decidir', '2>salida || # pendiente',
                       '(TBD)', "'TBD' # completar", '_completar_ # pendiente', '- TODO', '@TODO',
                       '& # pendiente', '[...] # TODO', '- # pendiente', '__TODO__ # falta', 'completar: # TODO',
                       '[x] TODO', '[X] pendiente de definir', '1. TODO', '1) TODO', '2>log 3. TODO',
                       '1. [x] TODO', '- [x] TODO', '2. **TODO** # completar', '1. # TODO',
                       '1. // TODO', '[x] /* pendiente */', '- [ ] 2>log // TODO',
                       '1.\u200b TODO', '1. \u200b// TODO', '[x]\ufe0f 1. TODO', '2> # TODO',
                       '**1. TODO**', '**[x] TODO**', '<data& TODO',
                       '"1. TODO"', '«1. TODO»', '"[x] TODO"', '“1. [ ] TODO”',
                       '[ Informe ](TODO) [ ]', '[ Informe ](<nombre>) [ ]', '~~1. completar~~',
                       '1. ~~completar~~', '~~reemplazar~~', '1. `~~completar~~`', '& TODO',
                       '1.\u034f TODO', '1.&#847; TODO', '1. \u034f// TODO', '1. \u034f[x] TODO',
                       '1.\u200b', '2>error#23.log TODO',
                       '[ ](https://example.org)', '[ enlace ](<nombre>)', '[ ](informe.txt)', '2>log \u200b/* pendiente */',
                       '1.\u2800 TODO', 'T\u2800ODO', 'TO\x01DO',
                       'TO\x1cDO', 'TO\x1dDO', 'TO\x1eDO', 'TO\x0bDO', 'TO\x0cDO',
                       'TO\x00DO', 'TO\x7fDO', 'TO\x85DO', 'TO&#x0c;DO',
                       '1.', '1)', '1.   ', '2) ', '[x] 1. TODO', '- [x] 1. TODO',
                       '1. [ ]', '1. 2) [x] TODO', '2>log 3.', '[x]', '2>log [ ]',
                       '<entrada.txt TODO >>salida.txt', '<entrada.txt TODO 2>&1'):
            with self.subTest(marker=marker):
                request = sample()
                request['current']['runs']['reject']['command'] = marker
                for target in (ACCEPTANCE, EVIDENCE):
                    self.assert_rejected(bind_snapshot(request), 'CA02', target)
        for action in ('git grep TODO', 'git grep "# TODO"', 'python3 validar.py # repetir',
                       '# comprobación\n\npython3 validar.py', 'Buscar la etiqueta TODO y volver a probar',
                       'cat < entrada && git grep FIXME', '0<entrada python3 validar.py',
                       'git grep "pendiente de definir"', 'Completar el formulario y pulsar Guardar',
                       './TODO', 'git grep "ejemplo sin completar"', '[ -e resultado ] && cat resultado',
                       '<entrada.txt cat >salida.txt', '<entrada.txt >salida.txt cat',
                       '2>errores.txt <entrada.txt cat >salida.txt', '<entrada.txt cat > salida.txt',
                       '1. Completar el formulario y pulsar Guardar', '2) git grep TODO',
                       '1. <entrada.txt cat >salida.txt', '[x] git grep TBD', '1. >out git grep TODO',
                       '«[x] git grep TODO»', '"1. Revisar la tarea"', '“1. **git grep TODO**”',
                       '& ./verificar.ps1', '& python -m unittest', '1. & ./verificar.ps1',
                       '[ Informe ](https://example.org) y revisar el contenido',
                       '<entrada#23.txt cat >salida.txt', '2>error#23.log cat entrada.txt',
                       '<"entrada 1"#23.txt cat >salida.txt', '<entrada#23.txt cat >>salida.txt',
                       '[ -e entrada.txt ] && grep FIXME entrada.txt', '[ -e archivo.XXX ] && cat archivo.XXX',
                       '<entrada#23.txt [ -e entrada.txt ] && grep FIXME entrada.txt',
                       '[[ -e entrada.txt ]] && grep TBD entrada.txt',
                       '<entrada.txt cat >>salida.txt', '<entrada.txt cat 2>&1',
                       '1. <entrada.txt cat >>salida.txt', '1. <entrada.txt cat 2>&1',
                       '2) [x] <entrada.txt cat >|salida.txt', '0<entrada.txt cat 2>&1',
                       'Abrir la tarea #23 y comprobar el rechazo.', 'test -n "$valor" && echo "hay valor"'):
            with self.subTest(command=action):
                request = sample()
                request['current']['runs']['reject']['command'] = action
                for target in (ACCEPTANCE, EVIDENCE):
                    self.assertEqual(execute(target, bind_snapshot(request))[0], 0)

    def test_a_marker_as_data_or_an_initial_redirection_do_not_change_the_command(self):
        for action in ('git grep -n FIXME', '<entrada.json python3 -m unittest',
                       'test ! -e out.XXX', 'Buscar por definir en la guía', 'grep -rn TBD src',
                       'Buscar la etiqueta [pendiente] en el editor'):
            with self.subTest(command=action):
                request = sample()
                request['current']['runs']['reject']['command'] = action
                self.assertEqual(execute(EVIDENCE, bind_snapshot(request))[0], 0)

    def test_redirecting_a_placeholder_does_not_turn_it_into_a_command(self):
        for action in ('TODO < entrada.md', 'TODO > salida.md', 'completar > salida.md',
                       '[pendiente] < ejemplo.md > reporte.json', '<completar> >> registro'):
            with self.subTest(command=action):
                request = sample()
                request['current']['runs']['reject']['command'] = action
                self.assert_rejected(bind_snapshot(request), 'CA02')

    def test_both_sides_of_the_command_may_contain_redirects_but_not_replace_the_action(self):
        for action in ('< entrada.md TODO', '> salida.md completar', '< entrada.md', '> salida.md',
                       'TODO 2> salida.md', 'Pendiente.', 'TODO.', ' 2>>"error log" [pendiente]. ',
                       "<'my file' 2>logs TODO > report", '2>&1', '0<input >>output',
                       '< data <completar orden>', '0< "entrada de prueba" TODO. 1>salida',
                       '<ejemplo> 2>log', '1>output.XXX 2>errors', 'TODO 2>&1 | cat'):
            with self.subTest(command=action):
                request = sample()
                request['current']['runs']['read']['command'] = action
                self.assert_rejected(bind_snapshot(request), 'CA01')
        for action in ('< entrada.md python3 comprobar.py', '2> "archivos de error" python3 -m unittest',
                       'git grep -n TODO 2>&1', 'Probar el texto "pendiente." y comprobar el rechazo',
                       'test ! -e out.XXX', 'python3 -m unittest < data >log', "0<'my file' cat > output"):
            with self.subTest(command=action):
                request = sample()
                request['current']['runs']['read']['command'] = action
                self.assertEqual(execute(EVIDENCE, bind_snapshot(request))[0], 0)
