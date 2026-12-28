"""Validate a planned sequence of GitHub Projects transitions without writing to GitHub."""
import re
from dataclasses import dataclass, field

from checks import checklist, readiness
from issue import finding, parse
from prompts import incomplete
from references import REPOSITORY, proof_identity

IMPLEMENTER = 'Implementa'
REVIEWER = 'Revisa'
BACKLOG = 'Backlog'
READY = 'Ready'
WORK = 'In Progress'
REVIEW = 'In Review'
VERIFY = 'In Verification'
CHANGES = 'Changes Requested'
BLOCKED = 'Blocked'
DONE = 'Done'
REQUIREMENTS = {
    BACKLOG: ('scope',), READY: ('readiness', 'dependencies'), WORK: ('plan',),
    REVIEW: ('change', 'tests'), VERIFY: ('review',), CHANGES: ('finding',),
    BLOCKED: ('block',), DONE: ('acceptance', 'integration', 'done'),
}
NEXT = {
    BACKLOG: (IMPLEMENTER, 'Comprobá alcance, entradas, asignaciones y dependencias.'),
    READY: (IMPLEMENTER, 'Registrá el plan antes de empezar.'),
    WORK: (IMPLEMENTER, 'Vinculá el cambio y sus pruebas a la versión.'),
    REVIEW: (REVIEWER, 'Inspeccioná el cambio y devolvé los incumplimientos por ID.'),
    VERIFY: (REVIEWER, 'Repetí los controles de la versión integrada y registrá el dictamen.'),
    CHANGES: (IMPLEMENTER, 'Corregí el requisito indicado y presentá una versión revisada.'),
    BLOCKED: (IMPLEMENTER, 'Registrá la resolución y recuperá la etapa anterior.'),
    DONE: (IMPLEMENTER, 'Mantené el seguimiento actualizado y reabrí si cambia la entrega.'),
}
ROUTES = {
    None: (BACKLOG,), BACKLOG: (READY,), READY: (WORK,), WORK: (REVIEW,),
    REVIEW: (VERIFY, CHANGES), VERIFY: (DONE, CHANGES), CHANGES: (WORK,), DONE: (CHANGES,),
}
CAUSES = {'dependency', 'permission', 'regression', 'service', 'review', 'input'}
PROOF = re.compile(
    rf'https://github\.com/{REPOSITORY.pattern}/'
    r'(?:issues/[1-9][0-9]*(?:#issuecomment-[1-9][0-9]*)?'
    r'|pull/[1-9][0-9]*(?:#(?:issuecomment-|discussion_r|pullrequestreview-)[1-9][0-9]*)?'
    r'|actions/runs/[1-9][0-9]*|commit/[0-9a-fA-F]{40})')
VERSION = re.compile(r'[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}')
COMMIT = re.compile(r'[a-fA-F0-9]{40}')


def canonical_version(version):
    """Only Git object identifiers are case insensitive."""
    return version.lower() if COMMIT.fullmatch(version) else version


def actor_for(target):
    """The same role records a stage on first entry and after a block."""
    return REVIEWER if target in (VERIFY, CHANGES, DONE) else IMPLEMENTER


@dataclass
class History:
    """Keep the last accepted stage on failure, including the original cause of a block."""
    state: str | None = None
    resume: str | None = None
    version: str | None = None
    blocks: list[dict] = field(default_factory=list)
    changes: dict[str, str] = field(default_factory=dict)
    receipts: dict[str, str] = field(default_factory=dict)
    checkpoint: tuple = ()
    evidence_only: bool = False

    def advance(self, event, identifier, issue):
        target = event.get('state')
        if not isinstance(target, str) or target not in REQUIREMENTS:
            return 'Indicá una etapa del tablero.'
        if self.state == BLOCKED:
            if target != self.resume:
                return 'Volvé a la etapa que se bloqueó antes de avanzar.'
        elif target not in ROUTES[self.state] and not (target == BLOCKED and self.state not in (None, DONE)):
            return 'Completá la etapa anterior y respetá el orden de revisión.'
        actor = event.get('actor')
        expected = actor_for(target)
        if actor != expected and not (target == BLOCKED and actor == REVIEWER):
            return 'Verificá que el cambio lo solicite el responsable de la etapa.'
        links = REQUIREMENTS[target]
        if self.state == BLOCKED:
            links += ('resolution',)
        for key in links:
            proof = event.get(key)
            if not isinstance(proof, str) or not PROOF.fullmatch(proof):
                return f'Enlazá la evidencia de {key} en GitHub.'
        # All path components accepted by PROOF are case insensitive identifiers
        # or exact GitHub literals. Keep content version labels case sensitive.
        event = {**event, **{key: proof_identity(event[key]) for key in links}}
        references = {event[key]: key for key in links}
        if len(references) != len(links):
            return 'Enlazá el resultado concreto de cada control mediante su referencia.'
        if self.state == BLOCKED and event['resolution'] in self.receipts:
            return 'Enlazá una prueba de resolución posterior al bloqueo.'
        if target == READY and event['dependencies'] in self.receipts:
            return 'Volvé a comprobar las dependencias antes de retomar la tarea.'
        for reference, purpose in references.items():
            previous = self.receipts.get(reference)
            if previous is not None and previous != purpose:
                return f'Enlazá una prueba de {purpose} distinta de la usada para {previous}.'
        if target in (REVIEW, VERIFY, CHANGES, DONE):
            if correction := self.check_delivery(target, event, issue):
                return correction
        if target == BLOCKED:
            cause, reason = event.get('cause'), event.get('reason')
            if not isinstance(cause, str) or cause not in CAUSES or not isinstance(reason, str) or incomplete(reason):
                return 'Registrá la causa del bloqueo, el motivo concreto y su evidencia.'
            self.resume = self.state
            self.blocks.append({'id': identifier, 'cause': cause})
        self.receipts.update(references)
        self.state = target
        return None

    def check_delivery(self, target, event, issue):
        """Bind each approval to one submission and preserve it across a suspension."""
        version = event.get('version')
        if not isinstance(version, str) or not VERSION.fullmatch(version) or incomplete(version):
            return 'Identificá la versión o el commit evaluado.'
        version = canonical_version(version)
        checkpoint = tuple(event[key] for key in REQUIREMENTS[target])
        if target == CHANGES:
            if 'scope' in event and event['scope'] != 'evidence':
                return 'Usá evidence solo cuando falte adjuntar pruebas. Para cambiar la entrega omití scope.'
            criterion = event.get('criterion')
            if not isinstance(criterion, str) or criterion not in issue.identifiers():
                return 'Indicá el ID del requisito observado.'
            checkpoint += (criterion, event.get('scope'))
        if self.state == BLOCKED:
            if version != self.version or checkpoint != self.checkpoint:
                return 'Recuperá la misma entrega y sus comprobaciones antes de avanzar.'
            return None
        if target != REVIEW and version != self.version:
            return 'Volvé a revisar la versión que se quiere acreditar.'
        if target == REVIEW:
            if self.evidence_only:
                if version != self.version or self.changes[version] != event['change']:
                    return 'Conservá la entrega observada al completar solo su evidencia.'
            elif version in self.changes:
                return 'Identificá la nueva entrega después de corregir las observaciones.'
        receipts = {event[key] for key in REQUIREMENTS[target] if key not in ('change', 'finding')}
        if receipts.intersection(self.receipts):
            return 'Vinculá pruebas y dictámenes nuevos para esta presentación.'
        if target == REVIEW:
            self.changes[version] = event['change']
        self.evidence_only = target == CHANGES and event.get('scope') == 'evidence'
        self.version = version
        self.checkpoint = checkpoint
        return None

    def summary(self):
        responsible, action = NEXT.get(self.state, NEXT[BACKLOG])
        if self.state == BLOCKED:
            responsible = actor_for(self.resume)
        return {'state': self.state, 'responsible': responsible, 'action': action,
                'blocker': self.blocks[-1] if self.state == BLOCKED else None, 'blocks': self.blocks}


def verify(request):
    """Evaluate an ordered transcript. A valid plan cannot itself authorize closure."""
    history = History()
    if not isinstance(request, dict) or not isinstance(request.get('issue'), str):
        return history, [finding('Tarea', 'Falta el cuerpo.', 'Incluí la tarea de GitHub en issue.')]
    issue = parse(request['issue'])
    events = request.get('events')
    if not isinstance(events, list) or not events:
        return history, [finding('Eventos', 'Falta el recorrido.', 'Incluí los cambios en orden en events.')]
    # A retried write contributes a single row. Review the present checklist only
    # against the final state, since reopening can legitimately uncheck prior work.
    changes = [event for index, event in enumerate(events) if not index or event != events[index - 1]]
    for position, event in enumerate(changes, 1):
        identifier = f'T{position:02}'
        if not isinstance(event, dict):
            return history, [finding(identifier, 'Falta el evento.', 'Indicá la etapa y sus pruebas.')]
        if position == len(changes) and event.get('state') in (READY, WORK, REVIEW, VERIFY, DONE):
            errors = checklist(issue) if event['state'] == DONE else readiness(issue)
            if errors:
                return history, errors
        if correction := history.advance(event, identifier, issue):
            errors = [finding(identifier, 'Transición pendiente.', correction)]
            # A rejected submission cannot reach the final delivery check.
            change = event.get('change')
            if (event.get('state') == REVIEW and isinstance(change, str)
                    and history.receipts.get(proof_identity(change)) not in (None, 'change')):
                errors.append(finding('D04', 'El comprobante no identifica una entrega propia.',
                                      'Vinculá el PR o la pieza de la versión presentada.'))
            return history, errors
    return history, []
