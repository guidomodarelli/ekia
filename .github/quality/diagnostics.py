"""Render actionable findings only after the final checklist location and command are known."""

FIELD_IMPACT = {
    'Raíz': 'Hace falta identificar la tarea para comprobar sus dependencias.',
    'H': 'Una hija pendiente deja incompleta la entrega de la épica.',
    'B': 'Una entrega puede depender de trabajo pendiente o sin comprobar.',
    'Markdown': 'Sin leer la estructura del documento es imposible distinguir casillas reales de ejemplos.',
    'Tipo': 'El tipo determina qué relaciones y casillas son obligatorias.',
    'Superior': 'Hace falta ubicar la tarea para comprobar los requisitos que hereda.',
    'Prioridad': 'El equipo necesita saber en qué orden atender las tareas.',
    'Objetivo': 'Falta una referencia clara para decidir si se logró el resultado esperado.',
    'Alcance': 'Los límites de la entrega determinan qué cambios y pruebas corresponden.',
    'Entradas': 'Quien revisa necesita reproducir el caso con los mismos datos.',
    'Dependencias': 'Puede faltar una entrega necesaria para empezar.',
    'Implementa': 'La entrega necesita un responsable distinto de quien la verifica.',
    'Revisa': 'Una revisión independiente exige identificar a alguien distinto de quien implementó.',
    'Evidencia': 'Sin un registro comprobable otra persona no puede repetir la verificación.',
    'Hijas': 'Se podría aprobar la épica sin verificar todas sus entregas.',
}
CHECK_IMPACT = {
    'B': 'La aprobación requiere comprobar cada entrega previa.',
    'H': 'Una hija pendiente deja incompleta la entrega de la épica.',
    'R': 'Falta confirmar una condición para empezar a trabajar.',
    'I': 'El cambio debe quedar identificado para poder comprobar la implementación.',
    'CA': 'El resultado esperado debe poder contrastarse con una prueba concreta.',
    'V': 'Sin una prueba identificable no se puede repetir la verificación del resultado.',
    'D': 'Un cierre sin comprobar todas las condiciones puede ocultar trabajo pendiente.',
}


def impact(identifier):
    """Use stable field and checklist labels, never a value supplied by an issue author."""
    label = identifier.rsplit('/', 1)[-1]
    if label in FIELD_IMPACT:
        return FIELD_IMPACT[label]
    prefix = label.rstrip('0123456789')
    if prefix != label and prefix in CHECK_IMPACT:
        return CHECK_IMPACT[prefix]
    return 'La fila debe poder asociarse sin ambigüedad a un requisito de la tarea.'


def diagnostic(error, command):
    """Keep machine-readable data alongside a complete explanation for the operator."""
    identifier = error['id']
    message = (f"ERROR: {identifier} · {error['reason']} POR QUÉ: {impact(identifier)} "
               f"CÓMO: {error['correction']} Volvé a ejecutar {command}")
    return {**error, 'message': message}
