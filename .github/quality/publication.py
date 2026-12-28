"""Format only the checked document for an operator-selected issue, without writing to GitHub."""
import json
import os

from changes import COMPLETION, local, rejected
from issue import finding
from receipt_files import MAX_COMMENT_CHARACTERS, pack, unpack
from receipts import DELIVERY
from references import resolve

TARGET = 'QUALITY_DELIVERY_SUBJECT'


def prepare(document):
    """A read error, a different destination or any incomplete check precludes all comment output."""
    target = os.environ.get(TARGET, '')
    subject = resolve(target, '')
    repository = os.environ.get('GITHUB_REPOSITORY')
    current = document.get('current') if isinstance(document, dict) else None
    if (not subject or not isinstance(current, dict) or current.get('subject') != subject
            or (repository is not None and repository.lower() != subject.split('#')[0])):
        return rejected([finding('Destino', 'Falta el destino autorizado o no coincide con la entrega.',
                                 'Confirmá el repositorio y la tarea en QUALITY_DELIVERY_SUBJECT.')])
    result = local(COMPLETION, document)
    if result['errors']:
        return result
    packed = pack(document)
    if unpack(packed) != document:
        return rejected([finding('D02', 'No se pudo recuperar el inventario completo.',
                                 'Compará los archivos y sus huellas con el documento comprobado.')])
    data = json.dumps(packed, ensure_ascii=False, separators=(',', ':'))
    receipt = DELIVERY + '\n```json\n' + data + '\n```'
    if len(receipt) > MAX_COMMENT_CHARACTERS:
        return rejected([finding('Tamaño', 'El registro excede la capacidad de un comentario.',
                                 'Enlazá los informes extensos en la misma tarea. Conservá todas las pruebas y repetí la revisión.')])
    return {**result, 'receipt': receipt}
