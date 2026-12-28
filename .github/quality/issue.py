"""Read the line-oriented Markdown contract used by the issue templates."""
import re
from dataclasses import dataclass, field

from markdown_rows import rows
from prompts import incomplete, visible_text
from references import REFERENCE

FIELDS = ('Tipo', 'Superior', 'Prioridad', 'Objetivo', 'Alcance', 'Entradas',
          'Dependencias', 'Implementa', 'Revisa', 'Evidencia')
SECTIONS = {
    'R': 'Preparación · Definition of Ready',
    'I': 'Implementación',
    'CA': 'Criterios de aceptación',
    'V': 'Verificadores obligatorios',
    'D': 'Cierre · Definition of Done',
}
REQUIRED = ('R01', 'R02', 'R03', 'I01', 'CA01', 'CA02', 'CA03',
            'V01', 'V02', 'V03', 'V04', 'D01', 'D02', 'D03', 'D04', 'D05')
CHILDREN = 'Tareas de la épica'
FIELD = re.compile(r'\*\*([^*]+)\*\* ·[ \t]*(.*)')
BULLET = re.compile(r'\s*(?:[-*+]|\d+[.)])\s+(?:\[[^\]]*\]\s*)?(.*)')
REQUIREMENT = re.compile(r'\**((?:CA|[RIVD])[0-9]{2,})\b')
BOX = re.compile(r'\s*(?:[-*+]|\d+[.)])\s+\[([ xX])\](?:\s+(.*))?')
LABELED = re.compile(r'\*\*((CA|[RIVD])\d{2,})([^*]*)\*\* *(.*)')


def finding(identifier, reason, correction):
    """Only report known identifiers, never quote untrusted issue text."""
    return {'id': identifier, 'reason': reason, 'correction': correction}


@dataclass
class Issue:
    environment: dict = field(default_factory=dict)
    fields: dict[str, str] = field(default_factory=dict)
    checked: dict[str, bool] = field(default_factory=dict)
    targets: dict[str, str] = field(default_factory=dict)
    children: list[tuple[str, bool]] = field(default_factory=list)
    errors: list[dict] = field(default_factory=list)

    def identifiers(self):
        """List declared checks and the stable row IDs used for child deliveries."""
        return [*self.checked, *(f'H{index:02}' for index in range(1, len(self.children) + 1))]

    def add_box(self, section, text, checked, line_number):
        """A checklist row has a stable ID, or identifies a mandatory child."""
        if section == CHILDREN:
            reference, _, description = text.partition(' · ')
            if (not REFERENCE.fullmatch(reference) or incomplete(description, self.environment)
                    or any(previous == reference for previous, _ in self.children)):
                self.errors.append(finding('Hijas', f'Fila inválida o repetida en línea {line_number}.',
                                           'Indicá una referencia única y el resultado de la hija.'))
            self.children.append((reference, checked))
            return
        label = LABELED.fullmatch(text)
        if not label:
            self.errors.append(finding(f'L{line_number}', 'Casilla sin identificador.',
                                       'Usá el formato de la sección de la plantilla.'))
            return
        identifier, group, title, description = label.groups()
        if identifier in self.checked:
            self.errors.append(finding(identifier, 'Identificador repetido.', 'Asigná un ID único.'))
        if group == 'CA':
            if not title.startswith(' · ') or incomplete(title[3:], self.environment):
                self.errors.append(finding(identifier, 'Falta el nombre del criterio.',
                                           'Usá el formato CA seguido de número, punto medio y nombre.'))
        elif group != 'V' and title:
            self.errors.append(finding(identifier, 'Identificador inválido.',
                                       'Separá el identificador de la descripción.'))
        if section != SECTIONS[group] or incomplete(description, self.environment):
            self.errors.append(finding(identifier, 'Texto incompleto o sección incorrecta.',
                                       f'Completá {identifier} en {SECTIONS[group]}.'))
        self.checked[identifier] = checked
        if group == 'V':
            if identifier == 'V04' and title == ' · Independiente.':
                return
            target = re.fullmatch(r' → (CA\d{2,})\.', title)
            if not target or identifier == 'V04':
                self.errors.append(finding(identifier, 'Verificador sin destino válido.',
                                           'Enlazá un CA con → y reservá V04 para revisión independiente.'))
            else:
                self.targets[identifier] = target[1]

    def reject_malformed(self, section, text, line_number):
        """Do not let broken checkbox syntax erase a requirement or renumber later children."""
        # A comment adjacent to a broken checkbox must not hide an extra requirement.
        label = REQUIREMENT.match(text)
        if not label and text.startswith('<!--'):
            label = REQUIREMENT.match(visible_text(text, self.environment))
        if section == CHILDREN:
            identifier = 'Hijas'
            self.add_box(section, text, False, line_number)
        elif label:
            identifier = label[1]
        else:
            return
        self.errors.append(finding(identifier, f'Falta una casilla válida en la línea {line_number}.',
                                   'Escribí la fila con el formato - [ ] seguido de un espacio.'))


def parse(body):
    """Read issue data without executing or accepting commented or fenced examples."""
    issue = Issue()
    section = ''
    for number, kind, line in rows(body, issue.environment):
        if kind == 'heading':
            section = line[3:].strip() if line.startswith('## ') else ''
        elif kind == 'field' and (match := FIELD.fullmatch(line)):
            name, value = match.groups()
            if name in FIELDS:
                if name in issue.fields:
                    issue.errors.append(finding(name, 'Campo repetido.', 'Dejá una sola definición.'))
                issue.fields[name] = value.strip()
        elif box := BOX.fullmatch(line):
            if kind != 'item':
                if section == CHILDREN:
                    # Never lose a required child or its position due to a formatting error.
                    issue.add_box(section, box[2] or '', False, number)
                identifier = 'Hijas' if section == CHILDREN else f'L{number}'
                issue.errors.append(finding(identifier, f'La casilla de la línea {number} no es una lista visible.',
                                            'Escribí la fila desde el margen con un guion y un espacio.'))
                continue
            issue.add_box(section, box[2] or '', box[1].lower() == 'x', number)
        elif kind == 'item' and (bullet := BULLET.fullmatch(line)):
            issue.reject_malformed(section, bullet[1], number)
    return issue
