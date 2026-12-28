"""Render actionable findings only after the final checklist location and command are known."""

FIELD_IMPACT = {
    'Raíz': 'Hace falta identificar la tarea para comprobar sus dependencias.',
    'Repositorios': 'Solo se pueden consultar las dependencias de los repositorios autorizados.',
    'Etapa': 'La etapa identifica el control que le toca realizar al equipo.',
    'Dependencia': 'Hace falta distinguir las tareas previas resueltas de las pendientes.',
    'Épica': 'Cada tarea debe quedar vinculada al conjunto que se va a entregar.',
    'Responsable': 'El equipo necesita saber quién tiene que actuar a continuación.',
    'Acción siguiente': 'El tablero debe indicar qué paso permite avanzar.',
    'Bloqueo': 'Hace falta conocer la causa y su resolución para reanudar el trabajo.',
    'Título': 'Hay que identificar la tarea en cada vista del tablero.',
    'Por prioridad': 'La vista debe agrupar las tareas según el orden de atención.',
    'Por dependencia': 'La vista debe agrupar las tareas según el estado de sus dependencias.',
    'Por épica': 'La vista debe agrupar las tareas de una misma entrega.',
    'Proyecto': 'Las vistas deben mostrar todas las entregas y sus bloqueos.',
    'Acceso': 'La verificación necesita leer las pruebas autorizadas del proyecto.',
    'Eventos': 'Faltan las etapas que acreditan cómo avanzó el trabajo.',
    'Contrato': 'Los resultados deben corresponder a los requisitos que se van a aprobar.',
    'Informe': 'Solo se puede evaluar el conjunto completo de controles de una entrega.',
    'Archivos': 'Las pruebas tienen que corresponder a los archivos de la versión evaluada.',
    'Entrega': 'Sin una versión concreta no se puede reproducir el resultado.',
    'Pruebas': 'Cada verificación debe demostrar qué se comprobó y cómo se repite.',
    'GitHub': 'El cierre depende de poder confirmar las referencias y permisos en GitHub.',
    'Estado': 'Solo una tarea activa puede recibir nuevos cambios.',
    'Destino': 'Un registro publicado en otra tarea no acredita el cierre.',
    'Tamaño': 'El comprobante debe caber completo en un comentario de GitHub.',
    'Tarea': 'El cambio tiene que estar asociado con el alcance y las pruebas de una tarea.',
    'Anterior': 'Para reutilizar una prueba hace falta acreditar la versión de origen.',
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
    'T': 'Cada etapa necesita evidencia y una persona responsable de la próxima acción.',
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
    return 'Este control necesita datos completos para determinar si la tarea cumple sus requisitos.'


def diagnostic(error, command):
    """Keep machine-readable data alongside a complete explanation for the operator."""
    identifier = error['id']
    message = (f"ERROR: {identifier} · {error['reason']} POR QUÉ: {impact(identifier)} "
               f"CÓMO: {error['correction']} Volvé a ejecutar {command}")
    return {**error, 'message': message}
