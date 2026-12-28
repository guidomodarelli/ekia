"""Validate approvals in order. Only accepted deliveries can support another version."""
from dataclasses import dataclass, field
from datetime import datetime

from artifacts import same_version, snapshot
from comparison import compare_inventory, needs_history, new_observations, retained_rows, used_proofs
from issue import finding


@dataclass
class DeliveryHistory:
    """Keep immutable approvals, including distinct checks of one version and rejected attempts."""
    latest: dict | None = None
    previous: dict | None = None
    latest_date: datetime | None = None
    previous_date: datetime | None = None
    approvals: set = field(default_factory=set)
    earlier_links: set = field(default_factory=set)
    latest_links: set = field(default_factory=set)
    attempts: list = field(default_factory=list)

    def reject(self, document):
        """Even a failed submission reserves any readable proofs for that version."""
        current = document.get('current')
        version = current.get('version') if isinstance(current, dict) else None
        self.attempts.append((version, used_proofs(document)))

    def reserved(self, current, *, retry=False):
        links = self.earlier_links.copy()
        if not retry:
            links.update(self.latest_links)
        for version, proofs in self.attempts:
            if not same_version(current, version):
                links.update(proofs)
        return links

    def retry(self, current):
        return self.latest is not None and same_version(self.latest['current'], current['version'])

    def check(self, document, *, authorization=None):
        """Check a complete, individually verified record against earlier accepted origins."""
        current = document['current']
        retry = self.retry(current)
        if retry:
            earlier = self.latest['current']
            if any(earlier[key] != current[key] for key in ('subject', 'kind', 'files', 'delivery', 'contract')):
                return [finding('Entrega', 'Se modificó una entrega ya aprobada con el mismo identificador.',
                                'Identificá la versión nueva y volvé a comprobar la entrega completa.')]
        origin = self.previous if retry else self.latest
        origin_date = self.previous_date if retry else self.latest_date
        reserved = self.reserved(current, retry=retry)
        if origin is None:
            if needs_history(document):
                return [finding('D02', 'Falta el comprobante de una entrega anterior.',
                                'Contrastá el historial completo y sus dictámenes antes de continuar.')]
            if reserved.intersection(used_proofs(document)):
                return [finding('D02', 'Se reutilizó un comprobante de otra versión.',
                                'Repetí las pruebas y la revisión con referencias vigentes.')]
            return []
        if origin_date is not None:
            if 'preparation' in current and (authorization is None or authorization <= origin_date):
                return [finding('Contrato', 'La autorización no es posterior al registro de origen.',
                                'Comprobá la entrega previa antes de autorizar un contrato distinto.')]
            if any(datetime.fromisoformat(run['date']) <= origin_date for run in current['runs'].values()):
                return [finding('D02', 'Hay comprobaciones anteriores al registro de origen.',
                                'Comprobá la versión después de acreditar el registro anterior.')]
        errors = list(compare_inventory(origin, document, planning=False))
        if errors:
            return errors
        preserved = retained_rows(origin, current)
        return list(new_observations(origin, document, preserved, reserved))

    def accept(self, document, date=None):
        """Commit a checked record once. Later copies cannot move its effective time."""
        if not self.retry(document['current']):
            self.previous, self.previous_date = self.latest, self.latest_date
            self.earlier_links.update(self.latest_links)
            self.latest_links.clear()
        self.latest, self.latest_date = document, date
        self.approvals.add(snapshot(document))
        self.latest_links.update(used_proofs(document))
