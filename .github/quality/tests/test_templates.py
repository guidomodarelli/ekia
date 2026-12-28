"""Exercise the same Markdown boundary used by GitHub and local checks."""
import json
import subprocess
import sys
import unittest
from itertools import product
from pathlib import Path

from assertion_guidance import failure_for

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from checks import identity
from prompts import incomplete

KINDS = ('epic', 'issue', 'subissue')


def evaluate(body):
    completed = subprocess.run(['make', '-s', '-C', ROOT, 'verify-issue-readiness'], input=body, text=True,
                               capture_output=True, timeout=10)
    return completed.returncode, json.loads(completed.stdout)


def example(kind='issue'):
    return (ROOT / 'examples' / f'{kind}.md').read_text(encoding='utf-8')


class TemplateTests(unittest.TestCase):
    failureException = failure_for(
        'La preparación de una plantilla difiere del resultado esperado.',
        'Podría admitirse una tarea incompleta o rechazarse un ejemplo válido.',
        'Compará el campo indicado con el ejemplo y ejecutá make -s -C .github/quality verify-issue-readiness.')

    def test_github_offers_three_independent_choices(self):
        templates = list((ROOT.parent / 'ISSUE_TEMPLATE').glob('*.md'))
        self.assertEqual({file.stem for file in templates}, set(KINDS))

    def test_valid_issue_is_ready_without_granting_approval(self):
        code, report = evaluate(example())
        self.assertEqual((code, report), (0, {'check': 'verify-issue-readiness',
                                             'ok': True, 'errors': []}))

    def test_empty_or_partial_issue_is_not_ready(self):
        for body, field in [('', 'Objetivo'), (example().replace('0,1 y 0,6', '<completar>'), 'Entradas'),
                            (example().replace('[x]', '[ ]', 1), 'R01')]:
            with self.subTest(field=field):
                code, report = evaluate(body)
                self.assertNotEqual(code, 0)
                self.assertFalse(report['ok'])
                self.assertIn(field, [error['id'] for error in report['errors']])

    def test_complete_rejected_recovered_for_every_template(self):
        for kind in KINDS:
            with self.subTest(kind=kind):
                complete = example(kind)
                blank = (ROOT.parent / 'ISSUE_TEMPLATE' / f'{kind}.md').read_text(encoding='utf-8')
                before = evaluate(complete)
                self.assertEqual(before[0], 0)
                for invalid in (blank, blank.replace('[ ]', '[x]'), complete.replace(
                        '**I01** ', '**I01** <cambio concreto> ')):
                    code, report = evaluate(invalid)
                    self.assertNotEqual(code, 0)
                    self.assertIn('I01', {item['id'] for item in report['errors']})
                    self.assertTrue(all(error['correction'] for error in report['errors']))
                self.assertEqual(evaluate(complete), before)
                self.assertEqual(example(kind), complete)

    def test_every_clause_can_be_traced_and_has_a_verification(self):
        body = example()
        for original, replacement, target in [
                ('**CA02 · Caso límite.**', '**CA01 · Caso límite.**', 'CA01'),
                ('**V02 → CA02.**', '**V02 → CA01.**', 'CA02'),
                ('**V02 → CA02.**', '**V02 → CA99.**', 'V02'),
                ('**V04 · Independiente.**', '**V05 · Test.**', 'V04'),
                ('**D05**', 'D05', 'D05'), ('**R03**', '**R04**', 'R03'),
                ('## Implementación', '## Desarrollo', 'I01'),
                ('**R01** Confirmamos', '**R01** TBD', 'R01'),
                ('**Prioridad** · P0', '**Prioridad** · P4', 'Prioridad'),
                ('Equipo de control editorial', '  EQUIPO DE TRANSCRIPCIÓN', 'Revisa'),
                ('**Tipo** · Tarea', '**Tipo** · Entrega', 'Tipo'),
                ('**Dependencias** · Ninguna', '**Dependencias** · casi lista', 'Dependencias'),
                ('**Superior** · #100', '**Superior** · #0', 'Superior'),
                ('**Evidencia** · Adjuntar', '**Evidencia** · Ejemplo de cómo adjuntar', 'Evidencia')]:
            with self.subTest(original=original, replacement=replacement):
                code, report = evaluate(body.replace(original, replacement))
                self.assertNotEqual(code, 0)
                self.assertIn(target, {error['id'] for error in report['errors']})

    def test_hidden_or_ambiguous_readiness_is_not_accepted(self):
        body = example()
        for change in ['<!--' + body + '-->', '```markdown\n' + body + '\n```',
                       body + '\n**Entradas** · Más datos', body + '\n- [ ] **R01** Contradicción.',
                       body.replace('**Objetivo** · Conservar', '**Objetivo** · [completar] Conservar'),
                       body.replace('**Revisa** · Equipo de control editorial', '**Revisa** ·  ')]:
            with self.subTest(start=change[:15]):
                self.assertFalse(evaluate(change)[1]['ok'])

    def test_parent_and_child_constraints(self):
        for body, target in [(example('epic').replace('## Tareas de la épica', '## Referencias'), 'Hijas'),
                             (example('subissue').replace('#101', 'Ninguna'), 'Superior')]:
            with self.subTest(target=target):
                self.assertIn(target, {item['id'] for item in evaluate(body)[1]['errors']})

    def test_meaningful_sentences_are_not_placeholders(self):
        for phrase in ('Los datos sin completar bloquean el guardado.',
                       'Todo el conjunto conserva los tiempos.', 'Completar el formulario abre el editor.'):
            with self.subTest(phrase=phrase):
                self.assertTrue(evaluate(example().replace('Se excluye el reconocimiento de voz.', phrase)
                                         .replace('Conservar las marcas de tiempo al guardar una transcripción.', phrase))[1]['ok'])

    def test_standalone_and_bracketed_prompts_block_readiness(self):
        for phrase in ('TODO', 'completar', '[completar]', '(completar)', '...', 'N/A', 'Ejemplo: cargar'):
            with self.subTest(phrase=phrase):
                self.assertFalse(evaluate(example().replace('Equipo de transcripción', phrase))[1]['ok'])

    def test_placeholder_in_clause_title_or_responsible_is_not_data(self):
        for original, change, field in (
                ('CA02 · Caso límite.', 'CA02 · <criterio>.', 'CA02'),
                ('Equipo de control editorial', '[nombre del revisor]', 'Revisa'),
                ('Equipo de control editorial', 'Equipo   de transcripción', 'Revisa'),
                ('Equipo de control editorial', '@equipo de transcripción', 'Revisa'),
                ('**I01** ', '**I01** [escribir aquí] ', 'I01')):
            with self.subTest(change=change):
                self.assertIn(field, [error['id'] for error in evaluate(
                    example().replace(original, change))[1]['errors']])

    def test_bracketed_examples_do_not_substitute_for_actual_data(self):
        for prompt in ('[Ejemplo: cargar]', '[Completar aquí]', '[pendiente]', '[TODO]'):
            with self.subTest(prompt=prompt):
                self.assertIn('Entradas', [error['id'] for error in evaluate(example().replace(
                    'Dos palabras de prueba a 0,1 y 0,6 segundos y un archivo temporal.', prompt))[1]['errors']])

    def test_notation_and_quoted_ui_text_are_meaningful(self):
        for phrase in ('Rechazar tiempos < 0 o > 60 segundos.', 'Mostrar «Cargando…» al abrir.',
                       'Mostrar «Cargando...» al abrir.'):
            with self.subTest(phrase=phrase):
                self.assertTrue(evaluate(example().replace('**I01** ', '**I01** ' + phrase))[1]['ok'])

    def test_extra_boxes_and_malformed_ids_cannot_disappear(self):
        for original, change, field in [
                ('## Implementación', '## Implementación\n  - [ ] **I02** <cambio concreto>', 'I02'),
                ('## Implementación', '## Implementación\n* [ ] **R04** Comprobar permisos.', 'R04'),
                ('**R03**', '**R03ABC**', 'R03'),
                ('**R03**', '**R03 · Texto**', 'R03'),
                ('**CA01 · Recorrido principal.**', '**CA01ABC**', 'CA01')]:
            with self.subTest(change=change):
                self.assertIn(field, [error['id'] for error in evaluate(
                    example().replace(original, change))[1]['errors']])

    def test_filling_github_templates_produces_a_ready_body(self):
        for kind in KINDS:
            with self.subTest(kind=kind):
                template = (ROOT.parent / 'ISSUE_TEMPLATE' / f'{kind}.md').read_text(encoding='utf-8')
                body = template.split('---\n', 2)[2]
                filled = example(kind).splitlines()
                rows = []
                for line in body.splitlines():
                    if line.startswith('**') and ' · <' in line:
                        name = line.split(' · ')[0]
                        line = next(row for row in filled if row.startswith(name))
                    if line.startswith('- [ ] **R'):
                        line = line.replace('[ ]', '[x]')
                    if line.startswith('- [ ] **') and '<' in line:
                        label = line.split('**')[1]
                        line = next(row for row in filled if row.startswith(f'- [ ] **{label}**'))
                    if line.startswith('- [ ] <referencia>'):
                        line = '- [ ] #101 · Marcas de tiempo conservadas.'
                    rows.append(line)
                submitted = '\n'.join(rows)
                self.assertEqual(evaluate(submitted)[0], 0)
                self.assertNotEqual(evaluate(submitted.replace('[x]', '[ ]', 1))[0], 0)

    def test_examples_cannot_be_used_as_responsible_people(self):
        for prompt in ('[ejemplo]', 'Ejemplo sin completar', 'Ninguna', 'Por decidir', 'Nombre del revisor'):
            with self.subTest(prompt=prompt):
                self.assertIn('Revisa', [error['id'] for error in evaluate(
                    example().replace('Equipo de control editorial', prompt))[1]['errors']])

    def test_partial_markers_mixed_with_a_real_sentence(self):
        for prompt in ('(completar)', '[TODO]', '[ejemplo]', '< responsable independiente >',
                       '<responsable independiente', '[Completar aquí]', '[TBD]'):
            with self.subTest(prompt=prompt):
                self.assertIn('I01', {item['id'] for item in evaluate(example().replace(
                    '**I01** ', f'**I01** {prompt} '))[1]['errors']})

    def test_quoted_values_and_mathematical_comparisons_are_preserved(self):
        for phrase in ('Rechazar tiempos si t<0 o t>60.', 'Rechazar el valor «por definir».',
                       'Mostrar "TBD" en la primera columna.'):
            with self.subTest(phrase=phrase):
                self.assertTrue(evaluate(example().replace('**I01** ', '**I01** ' + phrase))[1]['ok'])

    def test_published_examples_and_links_are_not_prompts(self):
        for value in ('Conservar el `<title>` de la página.', 'Ver <https://example.com/a>.',
                      'Pendiente de pago se muestra en rojo.', 'Aceptar valores < 5 y > 1.'):
            with self.subTest(value=value):
                self.assertTrue(evaluate(example().replace(
                    'Conservar las marcas de tiempo al guardar una transcripción.', value))[1]['ok'])

    def test_comments_preserve_location_and_never_supply_data(self):
        body = '<!--\nnota\n-->\n' + example() + '\n- [ ] Texto sin identificar'
        line = len(body.splitlines())
        self.assertIn(f'L{line}', {item['id'] for item in evaluate(body)[1]['errors']})

    def test_all_github_checklist_styles_are_reviewed(self):
        for marker in ('* ', '+ ', '-  ', '  - ', '1. ', '2) '):
            with self.subTest(marker=marker):
                body = example().replace('## Criterios de aceptación',
                    f'## Criterios de aceptación\n{marker}[ ] **CA04 · Extra.** No se altera el texto.')
                self.assertIn('CA04', {item['id'] for item in evaluate(body)[1]['errors']})

    def test_markdown_links_are_not_bracketed_prompts(self):
        for text in ('Consultar [ejemplo de entrada](https://example.com/entrada).',
                     'Consultar [pendiente](./pagos.md) y comprobar el total.'):
            with self.subTest(text=text):
                self.assertTrue(evaluate(example().replace(
                    'Validar los tiempos antes de escribir y conservar la precisión original.', text))[1]['ok'])

    def test_comparisons_do_not_hide_partial_instructions(self):
        for text, valid in [('Verificar que inicio < fin.', True),
                            ('Comprobar inicio < fin y duración > cero.', True),
                            ('Verificar que inicio < fin. [TODO]', False),
                            ('Verificar que inicio < fin. <cambio concreto>', False),
                            ('< responsable independiente >', False)]:
            with self.subTest(text=text):
                self.assertEqual(evaluate(example().replace(
                    'Validar los tiempos antes de escribir y conservar la precisión original.', text))[1]['ok'], valid)

    def test_contextual_parentheses_and_code_at_either_edge_are_meaningful(self):
        for text in ('Dos palabras (ejemplo: hola y chau).', 'Filtrar pedidos (pendiente de pago).',
                     'Cambiar (todo el archivo).', 'Conservar la etiqueta `<title>`',
                     '`<title>` se conserva al guardar.', 'Mostrar el estado `TBD`',
                     'Rechazar si 0 < t.', 'Rechazar si t<fin y t>inicio.'):
            with self.subTest(text=text):
                self.assertTrue(evaluate(example().replace(
                    'Conservar las marcas de tiempo al guardar una transcripción.', text))[1]['ok'])

    def test_punctuation_and_markup_cannot_complete_an_empty_field(self):
        for text in ('Pendiente.', 'Ejemplo.', 'Pendiente de definir', '<1 cambio>', '<¿qué cambia?>',
                     'Registrar <¿cuál?>', '`<cambio>`', '«Pendiente.»', '[TODO].', 'Pendiente…', '...'):
            with self.subTest(text=text):
                self.assertIn('Objetivo', {item['id'] for item in evaluate(example().replace(
                    'Conservar las marcas de tiempo al guardar una transcripción.', text))[1]['errors']})

    def assert_reference(self, body, field=None):
        """Report both the expected readiness decision and how to reproduce a discrepancy."""
        expected = f'rechazar únicamente {field}' if field else 'aceptar la referencia válida'
        message = (f'ERROR: Se esperaba {expected}. '
                   'POR QUÉ: Un destino incorrecto puede ocultar una tarea incompleta o bloquear un recurso válido. '
                   'CÓMO: Revisá la etiqueta y el destino en .github/quality/prompts.py y repetí '
                   'make -s -C .github/quality verify-issue-readiness con el documento del caso.')
        status, report = evaluate(body)
        if field:
            self.assertEqual((status, report['ok'], [item['id'] for item in report['errors']]), (2, False, [field]),
                             message)
        else:
            self.assertEqual((status, report), (0, {'check': 'verify-issue-readiness', 'ok': True, 'errors': []}),
                             message)

    def test_reference_messages_explain_what_to_repair(self):
        message = ('ERROR: El fallo de referencia no indica cómo resolverlo. '
                   'POR QUÉ: Una prueba fallida debe permitir reproducir y corregir el caso. '
                   'CÓMO: Revisá assert_reference en .github/quality/tests/test_templates.py.')
        with self.assertRaisesRegex(AssertionError, r'ERROR: .*Evidencia.*POR QUÉ: .+CÓMO: .*verify-issue-readiness', msg=message):
            self.assert_reference(example(), 'Evidencia')

    def test_only_real_link_destinations_can_be_template_instructions(self):
        original = 'Adjuntar al PR el archivo de prueba y el resultado del test por criterio.'
        for target in ('url-del-informe', 'pegar-enlace-aquí', 'pegar enlace aquí'):
            for link, definition in ((f'[Informe](<{target}>)', ''),
                                     ('![Informe][ficha]', f'[ficha]: <{target}>')):
                with self.subTest(link=link, target=target):
                    self.assert_reference(example().replace(original, link) + '\n\n' + definition, 'Evidencia')
        for valid in ('[Ficha](nombre "[x](<nombre>)")', '`[x](<nombre>)` y [Ficha](nombre)',
                      '[Informe](<./url-del-informe>)', '[Evidencia](<pegar-enlace-aquí.md>)',
                      '[Ficha](<https://example.org/url-del-informe>)'):
            with self.subTest(valid=valid):
                self.assert_reference(example().replace(original, valid))

    def test_link_targets_survive_quoting_and_escaped_brackets(self):
        original = 'Adjuntar al PR el archivo de prueba y el resultado del test por criterio.'
        for value, definition in (('Ver "[Ficha][r]"', '[r]: TODO'),
                                  (r'[Ficha\\](<nombre>)', ''),
                                  (r'[Ficha][a\]:b]', r'[a\]:b]: <nombre>')):
            with self.subTest(value=value):
                self.assert_reference(example().replace(original, value) + '\n\n' + definition, 'Evidencia')

    def test_only_the_destination_of_the_reference_counts_as_a_marker(self):
        original = 'Adjuntar al PR el archivo de prueba y el resultado del test por criterio.'
        body = example().replace(original, '[Ficha][r]')
        for definition, valid in (('[r]: nombre "[x](<nombre>)"', True),
                                  ('[r]: nombre\n  "ver ]: <nombre>"', True),
                                  ('> [r]:\n> <nombre>', False),
                                  ('> [r]:\n> <./nombre>', True)):
            with self.subTest(definition=definition):
                self.assert_reference(body + '\n\n' + definition, None if valid else 'Evidencia')

    def test_template_destinations_are_checked_at_their_definition(self):
        original = 'Adjuntar al PR el archivo de prueba y el resultado del test por criterio.'
        for target in ('<nombre>', '<_nombre_>', '<descripcio\u0301n>', '<nombre\ufe0f>', '<nom&#8203;bre>'):
            for link in (f'[Ficha]({target})', f'![Ficha][r]\n\n[r]: {target}'):
                with self.subTest(link=link):
                    label, _, definition = link.partition('\n\n')
                    self.assert_reference(example().replace(original, label) + '\n\n' + definition, 'Evidencia')
        for target in ('<./TODO>', '<./informe.md>', 'nombre', 'nombre "<nombre>"'):
            with self.subTest(target=target):
                body = example().replace(original, '[Ficha][r]') + f'\n\n[r]: {target}\n'
                self.assert_reference(body)

    def test_decoded_destinations_cannot_hide_instructions(self):
        original = 'Adjuntar al PR el archivo de prueba y el resultado del test por criterio.'
        for target in ('T&#8203;ODO', '%E2%80%8BTODO', '%C2%A0TODO', 'T&#xFE0F;ODO'):
            with self.subTest(target=target):
                self.assert_reference(example().replace(original, f'[Informe]({target})'), 'Evidencia')
        self.assert_reference(example().replace(original, '[Informe](./datos%20finales)'))

    def test_document_references_cannot_hide_empty_labels_or_duplicate_roles(self):
        objective = 'Conservar las marcas de tiempo al guardar una transcripción.'
        implementation = 'Validar los tiempos antes de escribir y conservar la precisión original.'
        for original, value, target, field in (
                (objective, '[][ficha]', './registro.md', 'Objetivo'),
                (objective, '[&nbsp;][Ficha]', './registro.md', 'Objetivo'),
                (objective, '[Informe][ficha]', 'TODO', 'Objetivo'),
                (implementation, '[][ficha]', './registro.md', 'I01'),
                ('Equipo de control editorial', '[Equipo de transcripción][ficha]', './roles', 'Revisa')):
            with self.subTest(value=value, field=field):
                body = example().replace(original, value) + f'\n\n[ficha]: {target}\n'
                self.assert_reference(body, field)
        valid = example().replace(objective, '[Informe][ficha]') + '\n\n[ficha]: ./registro.md\n'
        self.assert_reference(valid)

    def test_multiline_evidence_preserves_word_boundaries(self):
        for separator in ('\n', '  \n'):
            with self.subTest(separator=separator):
                self.assertTrue(incomplete(f'N/A{separator}Sin observaciones'))
                self.assertTrue(incomplete(f'Ejemplo{separator}sin completar'))
                self.assertEqual(identity(f'Equipo de{separator}transcripción'), identity('Equipo de transcripción'))

    def assert_format_invariance(self):
        """Changing presentation alone must preserve the decision and the reviewer."""
        repair = ('ERROR: Cambió el resultado al aplicar formato al mismo texto. '
                  'POR QUÉ: Una tarea pendiente podría pasar o una respuesta válida podría rechazarse. '
                  'CÓMO: Revisá .github/quality/prompts.py y repetí la combinación indicada con '
                  'make -s -C .github/quality verify-issue-readiness.')
        prefixes = ('', '> ', '1. ', '## ', '- [x] ', '> - [ ] ', '- [  ] ', '- [\t] ', '- [&#9;] ',
                    '- [&nbsp;] ', '- [\u2800] ', '> - [ x ] ', '1. [\u2009X\u2009] ', '- [] ',
                    '- [&NewLine;] ', '- [x&#10;] ', '- [&#x0A;x] ', '☑ ', '- [✓] ', '1. [✔️] ')
        wrappers = ('{}', '**{}**', '_{}_', '«{}»')
        separators = ('', '\u2800', '\x01', '&#8203;', '<!-- nota -->', '~~anterior~~')
        decisions = (('TO{}DO', True), ('Ej{}emplo de tarea', True), ('Pen{}diente de confirmar', True),
                     ('To{}do el conjunto conserva los tiempos.', False), ('Ve{}rsión 1.2.3', False),
                     ('Ve{}rificar el compilador C#', False))
        for prefix, wrapper, separator in product(prefixes, wrappers, separators):
            with self.subTest(prefix=prefix, wrapper=wrapper, separator=ascii(separator)):
                for phrase, pending in decisions:
                    value = prefix + wrapper.format(phrase.format(separator))
                    with self.subTest(value=ascii(value)):
                        self.assertEqual(incomplete(value), pending, repair)
                for team in ('transcripción', 'control editorial'):
                    with self.subTest(team=team):
                        name = prefix + wrapper.format(f'Equi{separator}po de {team}')
                        self.assertEqual(identity(name), f'equipo de {team}', repair)

    def test_block_markers_cannot_complete_a_field_or_distinguish_reviewers(self):
        self.assert_format_invariance()
        objective = 'Conservar las marcas de tiempo al guardar una transcripción.'
        reviewer = 'Equipo de control editorial'
        original = example()
        self.assert_reference(original)
        for value in ('> TODO', '- TODO', '1. TODO', '# TODO', '> **TODO**', '> TO\u2800DO',
                      '- TO\x01DO', '- [ ] TODO', '- [x] TODO', '> Pendiente de confirmar',
                      '- Ejemplo de tarea', '### TODO ###', '>> 2) [X] *TODO*', '+ [x] «TODO»',
                      '1. `TODO`', '> 2) [ ]', '1. > Ejemplo de tarea [Ficha](./datos.md)',
                      '&gt; &#35; TO&#8203;DO', '1. [ ] ~~Anterior~~ Pendiente.',
                      '«> TODO»', "'1. TODO'", '> «- TODO»', '- [ ]TODO', '>[x]TODO',
                      '- [x]<!-- oculto -->TODO', '> - [x]**TODO**', '## TODO ##.', '1. ~TODO~',
                      '- [x] --> TODO'):
            with self.subTest(objective=ascii(value)):
                self.assert_reference(original.replace(objective, value), 'Objetivo')
        for prefix in ('> ', '1. ', '# ', '- [x] ', '> - [ ] ', '- [x]<!-- nota -->', '@> ',
                       '- [  ] ', '- [\t] ', '- [&nbsp;] ', '- [\u2800] ', '- [ x ] ', '1. [] '):
            with self.subTest(marker=ascii(prefix)):
                self.assert_reference(original.replace(objective, prefix + 'TODO'), 'Objetivo')
            with self.subTest(prefix=prefix):
                self.assert_reference(original.replace(reviewer, prefix + 'Equipo de transcripción'), 'Revisa')
        for name in ('«> Equipo de transcripción»', '> «- Equipo de transcripción»',
                     'Equipo de transcripción [x]', 'Equipo\u2800de\u2800transcripción',
                     'Equipo\u3164de\u3164transcripción', 'Equipo de transcripción ☑️',
                     '- [×] Equipo de transcripción', '- [Ｘ] Equipo de transcripción',
                     '- [x] ◦ Equipo de transcripción', '- [x] → Equipo de transcripción',
                     'Equipo de transcripción - [x]', 'Equipo de transcripción ##',
                     'Equipo de transcripción -&nbsp;[x]', 'Equipo de transcripción [x]&nbsp;☑',
                     'Equipo de transcripción - [x] ##', 'Equipo de transcripción ## ##',
                     'Equipo [x] de transcripción', 'Equipo de [ ] transcripción', 'Equipo • de transcripción',
                     'Equipo - [x] de transcripción', 'Equipo + [x] de transcripción', 'Equipo [x]# de transcripción'):
            with self.subTest(reviewer=name):
                self.assert_reference(original.replace(reviewer, name), 'Revisa')
        for marker in ('[x]', '[ ]', '[&NewLine;]', '[ **x** ]', '☑️', '•', '◦', '→', '✓', '- [x]', '[x]#'):
            for phrase in ('Ejemplo {} de tarea', 'Pendiente de {} confirmar', 'Escribir {} aquí'):
                with self.subTest(phrase=phrase, marker=marker):
                    self.assert_reference(original.replace(objective, phrase.format(marker)), 'Objetivo')
        for value in ('Ejemplo[x]: tarea', 'Pendiente[x]: ana', '(TODO[x])', '([x]TODO)', '(Pendiente[✓])',
                      'Ejemplo[ ]: tarea', 'Ejemplo☑: tarea', 'Pendiente[ **x** ]: completar',
                      'Ejemplo [x] 1. de tarea', 'Pendiente 2) de confirmar',
                      'TODO [x]: tarea', 'TODO [ ] : tarea', 'TODO : tarea', 'TODO&#9;: tarea',
                      'Ejemplo [x]1. de tarea', 'Ejemplo 1.[x] de tarea', 'Ejemplo 1[x]. de tarea',
                      'Ejemplo[x]de tarea', 'Ej[ ]emplo[x]de tarea', 'Escribir[x]aquí',
                      'Ejemplo de[x]tarea', 'E[ ]jemplo[x]de[ ]tarea', 'Ejemplo[x]de tarea [Ficha](./datos.md)',
                      'TO [x] DO', '[Ejemplo](./datos.md)[x]de tarea', 'Ejemplo[x]de [tarea](./datos.md)',
                      'Pendiente de[x]confirmar', 'Ejemplo&#x2611;de tarea', 'Ejemplo * de tarea',
                      'Pendiente de * confirmar', 'Ejemplo [x] > de tarea', 'Ejemplo [x] * de tarea',
                      'Nom[x]bre[x]del[x]revisor', 'Por[x]decidir', 'Lorem[x]ipsum',
                      'TO[x]DO', 'Ej[ ]emplo de tarea', 'completar [<!-- nota --> x ] aquí',
                      'Nombre [x] del revisor', 'Ejemplo [x] de tarea [con notas](./datos.md)'):
            with self.subTest(unanswered=value):
                self.assert_reference(original.replace(objective, value), 'Objetivo')
        for value in ('Nad[x]ie', 'N a d i e', 'Nin • guna', 'N i n g u n o', 'Nadie [x]'):
            for role, assigned in (('Implementa', 'Equipo de transcripción'), ('Revisa', reviewer)):
                with self.subTest(role=role, value=value):
                    self.assert_reference(original.replace(assigned, value), role)
        for suffix in ('•', '◦', '→', '+', '+ #', '[x]#', '✓#', '☑#', '[x]##', '[ x ]\u2060#', '##\u2009✓\u2060# #'):
            with self.subTest(suffix=ascii(suffix)):
                self.assert_reference(original.replace(reviewer, 'Equipo de transcripción ' + suffix), 'Revisa')
                self.assert_reference(original.replace(objective, 'TODO ' + suffix), 'Objetivo')
        for name in ('Equipo C#', 'Equipo C++', 'Equipo de transcripción II', 'Equipo de transcripción 2'):
            with self.subTest(distinct=name):
                author = 'Equipo C' if name.startswith('Equipo C') else 'Equipo de transcripción'
                self.assert_reference(original.replace('Equipo de transcripción', author).replace(reviewer, name))
        for value in ('# C#', '## C++ ##', '1. Comprobar el estado', '> 40 segundos', '## Todo el conjunto conserva los tiempos.',
                      '1. Mostrar el texto «TODO» en pantalla.', '- [Ejemplo de datos](./datos.md)',
                      '> [Ejemplo de datos][ficha]\n\n[ficha]: ./datos.md', 'Versión 1.2.3', '#23',
                      'Mostrar «Pendiente [x] de confirmar» en el visor.', 'Comparar A + B con A - B.',
                      'Revisar la opción [x] en el informe.', '[Ejemplo [x] de datos](./datos.md)',
                      '[Ej[ ]emplo[x]de datos](./datos.md)', 'Medir 2 > 1 y 1 < 2 en la tabla.',
                      'Ejemplode es el nombre del recurso.', 'Identificar el archivo loremipsum.txt.',
                      'Guardar la toma 1. Abrir la toma 2.', 'Versión 1.2.3 y 2.0.',
                      'Ejemplo 1.5 de la tabla.', 'Ejemplo 1.5[x] de la tabla.', 'Todo el texto aparece.',
                      '- [ **x** ] [Ejemplo de datos](./datos.md)',
                      '1. [ ~~previo~~ X ]<!-- nota --> ![Ejemplo de datos](./datos.png)',
                      '- [<!--nota--> x ] [Ejemplo de datos][f]\n\n[f]: ./datos.md'):
            with self.subTest(valid=value):
                self.assert_reference(original.replace(objective, value))
        self.assert_reference(original)

    def test_invisible_fillers_cannot_complete_fields_or_distinguish_reviewers(self):
        repair = ('ERROR: Un carácter sin representación visible alteró el resultado de preparación. '
                  'POR QUÉ: Puede ocultar un objetivo incompleto o la coincidencia de los responsables. '
                  'CÓMO: Revisá la normalización en .github/quality/prompts.py y repetí '
                  'make -s -C .github/quality verify-issue-readiness con la plantilla indicada.')
        for kind in KINDS:
            original = example(kind)
            prefix, separator, rest = original.partition('**Objetivo** · ')
            _, line_end, following = rest.partition('\n')
            before = evaluate(original)
            self.assertEqual(before, (0, {'check': 'verify-issue-readiness', 'ok': True, 'errors': []}), repair)
            for filler in ('\u115f', '\u1160', '\u3164', '\uffa0', '&#x3164;', 'Pen\u034fdiente',
                           '[\u3164](informe.txt)', '[Informe](%E3%85%A4)'):
                with self.subTest(kind=kind, filler=ascii(filler)):
                    code, report = evaluate(prefix + separator + filler + line_end + following)
                    self.assertEqual((code, report['ok'], [error['id'] for error in report['errors']]),
                                     (2, False, ['Objetivo']), repair)
            with self.subTest(kind=kind, action='recuperar'):
                self.assertEqual(evaluate(original), before, repair)
        for name in ('Equipo de trans\u115fcripción', 'Equipo de trans&#12644;cripción'):
            with self.subTest(reviewer=ascii(name)):
                self.assert_reference(example().replace('Equipo de control editorial', name), 'Revisa')
        self.assert_reference(example().replace('Conservar las marcas de tiempo', 'Revisar la transcripcio\u0301n 한글'))

    def test_removed_text_and_control_characters_cannot_supply_a_visible_value(self):
        original = 'Conservar las marcas de tiempo al guardar una transcripción.'
        for value in ('~~Contenido retirado~~', 'T<!-- palabra -->ODO', 'TO~~retirado~~DO', 'TO\x00DO',
                      'T<!-- x\ny -->ODO', 'T<!-- x\ny -->O<!-- z\nz -->DO', 'TO\x7fDO',
                      '**T**<!-- nota -->**ODO**', '**T**<!-- x\ny -->**ODO**',
                      'TO\u2800DO', 'TO\x01DO', '**\u2800TODO**', '**\x01TODO**',
                      '[Informe](TO%E2%A0%80DO)', '[Informe](TO%01DO)'):
            with self.subTest(value=ascii(value)):
                self.assert_reference(example().replace(original, value), 'Objetivo')
        for joiner in ('\u2800', '\x01', '<!-- nota -->', '<!-- x\ny -->', '~~otra persona~~'):
            with self.subTest(joiner=ascii(joiner)):
                self.assert_reference(example().replace(
                    'Equipo de control editorial', f'Equipo de trans{joiner}cripción'), 'Revisa')
        for value in ('~~Texto viejo~~ Evaluar la precisión.', 'Preservar el intervalo de 0,1 a 0,6.',
                      'Guardar el ejemplo `~~retirado~~`.', 'Revisar la nota tras guardar. <!-- nota -->',
                      '**Revi**<!-- nota -->**sar la entrada.**', 'Revi<!-- x\ny -->sar la entrada.',
                       'Comprobar `<!-- comentario -->`.'):
            with self.subTest(value=value):
                self.assert_reference(example().replace(original, value))

    def test_only_a_leading_resource_can_name_the_example_input(self):
        original = 'Dos palabras de prueba a 0,1 y 0,6 segundos y un archivo temporal.'
        for value in ('Eje\u034fmplo de datos sin completar', 'Ejemplo&#32;de datos sin completar',
                      'Ej**emplo** de datos sin completar', 'Eje&#8203;mplo de datos sin completar',
                      'Ejemplo de datos sin completar [Fuente](./fuente.md)',
                      'Eje<!-- nota -->mplo de datos sin completar', '~~Anterior~~ Ejemplo de datos',
                      '[](./prueba.md) Ejemplo de datos', '[Eje](./prueba.md)mplo de datos'):
            with self.subTest(value=ascii(value)):
                self.assert_reference(example().replace(original, value), 'Entradas')
        for value in ('[Ejemplo de datos](./prueba.md)', '**[Ejemplo de datos](./prueba.md)**',
                      'Revisar el ejemplo de datos.', '[Ejemplo de datos][muestra]\n\n[muestra]: ./prueba.md'):
            with self.subTest(value=value):
                self.assert_reference(example().replace(original, value))

    def test_identical_html_in_code_cannot_redirect_a_comment_to_another_row(self):
        goal = 'Conservar las marcas de tiempo al guardar una transcripción.'
        inputs = 'Dos palabras de prueba a 0,1 y 0,6 segundos y un archivo temporal.'
        evidence = 'Adjuntar al PR el archivo de prueba y el resultado del test por criterio.'
        for note in ('<!-- a\nb -->', '<!-- a\nb\nc -->'):
            quoted = f'Copiar `{note}` al informe.'
            with self.subTest(comment=note, field='Objetivo'):
                body = example().replace(goal, f'TO{note}DO').replace(inputs, quoted)
                self.assert_reference(body, 'Objetivo')
            with self.subTest(comment=note, field='Revisa'):
                body = example().replace('Equipo de control editorial', f'Equipo de trans{note}cripción')
                self.assert_reference(body.replace(evidence, quoted), 'Revisa')
                self.assert_reference(body.replace(inputs, quoted), 'Revisa')
            with self.subTest(comment=note, field='Entradas'):
                self.assert_reference(example().replace(goal, f'Revi{note}sar el registro.').replace(inputs, quoted))
        self.assert_reference(example().replace(inputs, '![~~viejo~~Ejemplo de datos](./datos.png)'))

    def test_comments_do_not_supply_the_literal_checkbox(self):
        repair = ('ERROR: La casilla {identifier} no coincide con la lista visible. '
                  'POR QUÉ: Un comentario dentro de la marca no completa la condición. '
                  'CÓMO: Comprobá la apertura de la casilla con make -s -C .github/quality verify-issue-readiness.')
        for comment in ('<!-- nota -->', '<!-- x\ny -->'):
            for mark in (f'[{comment}x]', f'[x{comment}]', f'[x]{comment}'):
                with self.subTest(mark=mark, identifier='R01'):
                    status, report = evaluate(example().replace('- [x] **R01**', f'- {mark} **R01**'))
                    self.assertEqual(status, 2, repair.format(identifier='R01'))
                    self.assertIn('R01', [item['id'] for item in report['errors']], repair.format(identifier='R01'))
            self.assert_reference(example().replace('- [x] **R01**', f'- [x] {comment}**R01**'))
            for mark in ('[x]', '[ ]'):
                with self.subTest(mark=mark, comment=comment, identifier='R04'):
                    row = f'- {mark}{comment} **R04** Comprobar la duración.\n\n'
                    body = example().replace('## Implementación', row + '## Implementación')
                    status, report = evaluate(body)
                    self.assertEqual(status, 2, repair.format(identifier='R04'))
                    self.assertIn('R04', [item['id'] for item in report['errors']], repair.format(identifier='R04'))

    def test_notes_can_cite_an_identifier_without_supplying_a_checkbox(self):
        for reference in ('`R01`', '<code>R01</code>', '**[R01](./permisos.md)**'):
            with self.subTest(note=reference):
                self.assert_reference(example() + f'\n## Notas de la entrega\n\n- {reference} indica el permiso.\n')

    def test_only_visible_markdown_can_complete_a_field(self):
        original = 'Conservar las marcas de tiempo al guardar una transcripción.'
        for text in ('[](https://example.org)', '&nbsp;', '&#160;', '[](/docs/example_(1))',
                     '[](/docs "Descripción")', '[&nbsp;](./datos)', 'Pen&#100;iente',
                     'Pen&ZeroWidthSpace;diente', 'Pen&#xAD;diente', '[Informe](%54ODO)',
                     '![captura](TODO)', 'Resultado ![Captura](pendiente)', '![Captura](<url>)',
                     '[![Captura](TODO)](https://example.org)', '![![Foto](TBD)](./captura.png)',
                     '![&nbsp;](./foto)', '[Informe]()', '[Informe](<> "Título")'):
            with self.subTest(text=text):
                code, report = evaluate(example().replace(original, text))
                self.assertNotEqual(code, 0)
                self.assertEqual([error['id'] for error in report['errors']], ['Objetivo'])
        for text in ('[Ver informe](./informe)', 'Medir A&nbsp;y B', 'Mostrar `&nbsp;`', '<https://example.org>',
                     '[Informe](<./informe.md>)', '![captura](<./captura.png>)', '`[Informe](#)`',
                     '![captura](./captura.png)', '[![Captura](./foto)](./informe)',
                     '«Cargando…» ![](./captura.png)', '`make test`&nbsp;', '«Guardar» [](./informe)'):
            with self.subTest(text=text):
                self.assertEqual(evaluate(example().replace(original, text)), evaluate(example()))

    def test_entity_and_link_formatting_cannot_create_a_second_reviewer(self):
        role = 'Equipo de control editorial'
        for name in ('Equipo&nbsp;de transcripción', 'Equipo&#8203; de transcripción',
                     'Equipo de transcripcio\u0301n', '[Equipo de **transcripción**](./roles)'):
            with self.subTest(name=name):
                code, report = evaluate(example().replace(role, name))
                self.assertNotEqual(code, 0)
                self.assertEqual([error['id'] for error in report['errors']], ['Revisa'])

    def test_unassigned_or_repeated_roles_even_with_punctuation(self):
        for text in ('Ninguno', 'Ninguna.', 'Nadie.', 'Nadie…', 'Equipo de transcripción.', '@'):
            with self.subTest(text=text):
                self.assertIn('Revisa', {item['id'] for item in evaluate(example().replace(
                    'Equipo de control editorial', text))[1]['errors']})

    def test_autolinks_and_spaces_around_instructions(self):
        for text, valid in (('<https://example.org/prueba>', True),
                            ('Medir inicio <' + ' ' * 32000 + 'fin.', True),
                            ('Medir < responsable del cambio > a diario.', False),
                            ('Medir [ejemplo de entrada] a diario.', False),
                            ('(ejemplo: cargar la prueba)', False)):
            with self.subTest(text=text[:50]):
                self.assertEqual(evaluate(example().replace(
                    'Conservar las marcas de tiempo al guardar una transcripción.', text))[1]['ok'], valid)

    def test_links_never_hide_the_instruction_or_the_actual_role(self):
        for link in ('[<responsable independiente>](https://example.org/revisiones)',
                     '[ejemplo de datos](<completar>)', '[responsable](https://example.org/<completar>)',
                     '[TODO](https://example.org)', '[Pendiente](./destino)', '[completar](./destino)',
                     '[Equipo de transcripción](./equipo)', '**Nadie**', '**Equipo de transcripción**'):
            with self.subTest(link=link):
                self.assertIn('Revisa', {item['id'] for item in evaluate(example().replace(
                    'Equipo de control editorial', link))[1]['errors']})

    def test_numeric_thresholds_and_arrows_are_not_prompts(self):
        for text in ('Responder en <200 ms', 'Rechazar si a <5.', 'Aceptar valores <5 y >1.',
                     'Volver <- inicio', 'Si a < b entonces x => y', 'Medir a < b, c -> d.'):
            with self.subTest(text=text):
                self.assertTrue(evaluate(example().replace(
                    'Conservar las marcas de tiempo al guardar una transcripción.', text))[1]['ok'])

    def test_formatted_or_padded_instructions_still_block_readiness(self):
        for text in ('[pendiente: definir alcance]', '[escribir aquí el objetivo]',
                     '[nombre del revisor o equipo]', '[reemplazar aquí por el alcance]',
                     '[pendiente de definir]', '(pendiente de definir)', '(TODO: definir)',
                     '(completar con datos)', 'Registrar < cambio concreto >',
                     'Registrar < cambio >', 'Registrar < resultado observable >.',
                     '**Pendiente**.', '**TODO**.', '*Ejemplo*.'):
            with self.subTest(text=text):
                self.assertIn('Objetivo', {item['id'] for item in evaluate(example().replace(
                    'Conservar las marcas de tiempo al guardar una transcripción.', text))[1]['errors']})

    def test_a_named_resource_can_start_a_field_without_masking_prompts(self):
        original = 'Dos palabras de prueba a 0,1 y 0,6 segundos y un archivo temporal.'
        for link, valid in (('[Ejemplo de datos](https://example.org/ensayo) para verificar 0,1 y 0,6 s.', True),
                            ('[Ejemplo de datos](./entrada.md)', True),
                            ('[Ejemplo de datos](<completar>)', False),
                            ('[Ejemplo de <recurso>](./entrada.md)', False),
                            ('[Ejemplo de datos](./entrada.md) y <otra entrada>', False),
                            ('Ejemplo de datos sin completar', False)):
            with self.subTest(link=link):
                result = evaluate(example().replace(original, link))[1]
                self.assertEqual(valid, result['ok'])
                if not valid:
                    self.assertIn('Entradas', {entry['id'] for entry in result['errors']})

    def test_link_destinations_require_data_but_may_name_a_real_file(self):
        for destination, valid in (('TODO', False), ('completar', False), ('Pendiente.', False),
                                   ('...', False), ('', False), ('./TODO', True), ('./completar', True)):
            with self.subTest(destination=destination):
                body = example().replace('Dos palabras de prueba a 0,1 y 0,6 segundos y un archivo temporal.',
                                         f'[Ejemplo de datos]({destination})')
                report = evaluate(body)[1]
                self.assertEqual(report['ok'], valid)
                if not valid:
                    self.assertIn('Entradas', {item['id'] for item in report['errors']})

    def test_indented_code_cannot_supply_ready_checkboxes(self):
        for indent, valid in (('', True), ('   ', True), ('    ', False), ('\t', False)):
            with self.subTest(indent=indent):
                body = example().replace('- [x] **R0', f'{indent}- [x] **R0')
                code, report = evaluate(body)
                self.assertEqual((code == 0, report['ok']), (valid, valid))
                if not valid:
                    self.assertTrue({'R01', 'R02', 'R03'} <= {item['id'] for item in report['errors']})

    def test_an_ambiguous_nested_requirement_does_not_disappear(self):
        body = example().replace('## Criterios de aceptación',
                                 '## Criterios de aceptación\n    - [ ] **CA04 · Extra.** Verificar.')
        self.assertNotEqual(evaluate(body)[0], 0)

    def test_only_visible_list_markers_can_supply_checks(self):
        for marker, valid in (('-    ', True), ('-     ', False), ('-\t', True), ('-\t\t', False),
                              ('123456789. ', True), ('1234567890. ', False), ('\u00a0- ', False)):
            with self.subTest(marker=marker):
                body = example().replace('- [x] **R0', f'{marker}[x] **R0')
                code, report = evaluate(body)
                self.assertEqual((code == 0, report['ok']), (valid, valid))

    def test_list_context_matches_markdown_fences_comments_and_paragraphs(self):
        ordered = example().replace('- [x] **R0', '2) [x] **R0')
        for body, valid in (
                ('~~~md\n    ~~~\n' + example(), False),
                ('~~~md\n\t~~~\n' + example(), False),
                ('~~~md\n   ~~~\n' + example(), True),
                (ordered.replace('2) [x] **R01', 'Control previo.\n2) [x] **R01'), False),
                (ordered.replace('2) [x] **R01', 'Control previo.\n\n2) [x] **R01'), True),
                (ordered.replace('2) [x] **R01', 'Control previo.\n1) [x] **R01'), True),
                (example().replace('- [x] **R01', '<!-- nota -->- [x] **R01'), False),
                (example().replace('- [x] **R01', '<!-- nota -->\n- [x] **R01'), True),
                ('<div>\n' + example().replace('\n\n', '\n') + '\n</div>', False)):
            with self.subTest(prefix=body[:20], expected=valid):
                code, report = evaluate(body)
                self.assertEqual((code == 0, report['ok']), (valid, valid))
                if not valid:
                    self.assertIn('R01', {error['id'] for error in report['errors']})

    def test_subheadings_keep_the_current_section(self):
        for level in range(3, 7):
            with self.subTest(level=level):
                heading = '#' * level + ' Recuperación'
                body = example().replace('- [ ] **CA03', heading + '\n\n- [ ] **CA03')
                self.assertEqual(evaluate(body)[0], 0)

    def test_literal_comment_delimiters_do_not_erase_an_extra_obligation(self):
        for opening, closing in (('<!-- nota', '-->'), ('`<!--`', '`-->`')):
            with self.subTest(opening=opening):
                body = example().replace('## Criterios de aceptación', (
                    '## Criterios de aceptación\n'
                    f'- [ ] **CA04 · Reintento.** Verificar el guardado. {opening}\n'
                    f'- [ ] **CA05 · Lectura.** Reabrir el archivo. {closing}\n'
                    '- [ ] **CA06 · Estado.** Recuperar el estado.\n'))
                body = body.replace('## Verificadores obligatorios', (
                    '## Verificadores obligatorios\n'
                    '- [ ] **V05 → CA04.** Revisar el contenido.\n'
                    '- [ ] **V06 → CA06.** Recuperar el estado.\n'))
                self.assertIn('CA05', {item['id'] for item in evaluate(body)[1]['errors']})

    def test_inline_comments_cannot_provide_data_or_obscure_other_real_rows(self):
        for comment in ('<!-- tarea -->', '<!-- tarea\n**Entradas** · Otra cosa.\n-->'):
            with self.subTest(comment=comment):
                body = example().replace('Equipo de control editorial', comment)
                report = evaluate(body)[1]
                self.assertEqual([error['id'] for error in report['errors']], ['Revisa'])

    def test_unprepared_python_reports_the_install_command_as_json(self):
        import os
        import shutil
        import tempfile
        import venv
        from pathlib import Path
        with tempfile.TemporaryDirectory() as folder:
            venv.EnvBuilder(with_pip=False).create(folder)
            programs = 'Scripts' if os.name == 'nt' else 'bin'
            env = {'PATH': str(Path(folder) / programs)}
            result = subprocess.run([shutil.which('make'), '-s', '-C', ROOT, 'verify-issue-readiness'],
                                    text=True, capture_output=True, input=example(), env=env, timeout=10)
            self.assertNotEqual(result.returncode, 0)
            self.assertNotIn('Traceback', result.stderr)
            self.assertTrue(result.stdout)
            report = json.loads(result.stdout)
            self.assertFalse(report['ok'])
            self.assertIn('requirements.txt', report['errors'][0]['correction'])

    def test_unchecked_or_malformed_extra_rows_cannot_silently_disappear(self):
        for prefix in ('- [ ]', '- [] ', '- [✓] ', '- ', '1. [x]', '* [X]', '+ [ ]'):
            for identifier, heading in (('**R04**', '## Preparación · Definition of Ready'),
                                        ('**I02**', '## Implementación')):
                with self.subTest(prefix=prefix, identifier=identifier):
                    body = example().replace(heading, f'{heading}\n{prefix}{identifier} Verificar el guardado.')
                    report = evaluate(body)[1]
                    self.assertIn(identifier.strip('*'), {item['id'] for item in report['errors']})

    def test_malformed_child_rows_block_an_otherwise_complete_epic(self):
        for prefix in ('- [ ]', '- [] ', '- [✓] ', '- ', '1. [x]'):
            with self.subTest(prefix=prefix):
                body = example('epic').replace('- [ ] #101', prefix + '#101')
                self.assertIn('Hijas', {item['id'] for item in evaluate(body)[1]['errors']})

    def test_non_requirement_notes_are_allowed(self):
        body = example().replace('## Implementación', '## Implementación\n- El ejemplo usa dos marcas de tiempo.')
        self.assertTrue(evaluate(body)[1]['ok'])
