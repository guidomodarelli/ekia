# Verificar una entrega y recuperar un cierre prematuro

**Primero probá en modo informativo.** La [revisión de PR](../workflows/pull-review.yml) y el [control de cierre](../workflows/completion.yml) usan la rama de confianza e informan las observaciones a la persona responsable. Las correcciones automáticas requieren una política explícita. Ninguna de estas acciones cierra tareas, marca casillas, acepta PR ni cambia el tablero. Para una épica, [verificá también el progreso por nivel y la integración de todas las ramas](epics.md). En cada nueva versión, [contrastá las pruebas afectadas y recuperá el historial de la entrega](changes.md).

En el resumen de la ejecución y en la salida JSON, cada observación identifica el control, explica el impacto e indica cómo corregirlo. Si se reabre la tarea, el comentario incluye el primer control pendiente. Revisá el resumen para corregir los demás antes de reintentar.

## Volver a comprobar un cierre

Si GitHub registra el evento después de `closed_at`, el límite para entregar pruebas sigue siendo `closed_at`. La última actualización de la tarea nunca puede ser anterior al cierre. Puede ser anterior a ese evento solo si entre el cierre y su registro pasaron cinco segundos o menos. Con una demora mayor, el control se bloquea para no usar una lectura anterior al cierre. Comentá la tarea y volvé a ejecutarlo. El lector identifica el último cierre en el historial completo. El historial de transiciones debe empezar con un cierre y alternar cierres y reaperturas en orden cronológico. Cada transición anterior debe ser estrictamente previa al límite. Ante dos transiciones ambiguas, un evento ausente o un actor que no coincide, la verificación se bloquea sin escribir.

Cuando difieren las marcas de tiempo se cotejan el ID del evento y del nodo, la tarea, la acción, el autor del cierre y la referencia al commit con otra lectura del [evento de GitHub](https://docs.github.com/en/rest/issues/events#get-an-issue-event). Una lectura de un evento antiguo puede incluir el estado actual de la tarea. Por eso se exige que el ID siga siendo el del último cierre. El control conserva la distinción entre cierre manual y cierre por referencia.

Si se corrigió el lector, [reintentar la ejecución anterior](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/re-run-workflows-and-jobs) conserva el SHA anterior. Desde la rama principal, consultá los eventos y ejecutá el control actualizado con el ID del cierre que querés verificar. El ID del evento es distinto del número de la tarea y del ID de la ejecución.

```sh
gh api --paginate 'repos/{owner}/{repo}/issues/23/events?per_page=100' --jq '.[] | select(.event == "closed" or .event == "reopened") | [.id, .event, .created_at]'
gh workflow run completion.yml --ref main -f closure_event=123456
```

Reemplazá los números de ejemplo. Este recorrido tiene permisos de lectura y exige el grafo, el comprobante, las versiones y las revisiones del cierre original. Solo `verified` acredita la entrega. Guardá ambos enlaces de Actions, el ID del evento, el SHA de la entrega y el del lector. La comprobación manual no reabre tareas ni modifica comentarios.

## Preparar el registro

1. Conservá el [contrato y la ejecución completa](evidence.md). Registrá en `current.events` la secuencia del [flujo por etapas](workflow.md). El primer `scope` es la URL de la tarea. La última presentación, revisión y verificación deben referirse a la misma versión.
2. Para cada hija o dependencia directa incorporá en `current.inputs` una entrada con clave `organizacion/proyecto#23` en minúsculas. Usá como valor un objeto con `version` de la entrega, `snapshot` del dictamen vigente y `event` con el ID numérico de su último cierre comprobado en GitHub. Una relación repetida se registra una sola vez. Si no hay relaciones, omití el campo o usá un objeto vacío.
3. Para código, en el último In Review usá la URL del PR en `change`. Tras la integración volvé a verificar el commit integrado. Guardá su SHA completo en `current.version` y su URL en `current.delivery`. Usá una prueba de integración posterior a la integración efectiva. Si coinciden las marcas de tiempo del cambio y la prueba, repetí la prueba con una fecha posterior. Esto también se aplica a publicaciones de contenido y cierres de tareas requeridas. Para contenido usá una versión identificable y enlazá en ambos campos de destino el mismo comentario de la tarea con la pieza verificada. Su primera línea es `<!-- quality:content:v3 -->` con la versión exacta. En las siguientes líneas dejá la pieza o el enlace autorizado con su descripción antes de la prueba integral. Respetá los permisos de publicación.
4. En In Verification usá en `review` el enlace del dictamen independiente. En Done vinculá en `integration` una prueba `integration` del inventario que compruebe un criterio de aceptación. Adjuntá las pruebas de aceptación y cierre en referencias separadas. Solo completá la secuencia después de inspeccionar, reproducir y resolver los hallazgos.
5. Guardá en `current.reviewer_id` el ID numérico de la cuenta autorizada que acreditará el dictamen. Con esos datos ya presentes, calculá de nuevo `issue-snapshot` sobre `current`. Quien [revisa](reviewer.md) debe calcularla también. En un comentario de revisión, reservá su enlace antes de calcular la huella. Encabezá ese comentario con `<!-- quality:review:approved:HUELLA -->`, sustituyendo HUELLA por los 64 caracteres de la huella. En la línea siguiente explicá el dictamen por ID. Usá solo texto visible, sin marcadores pendientes ni casillas sin cumplir. Terminá el comentario antes de registrar el cierre. También se admite una aprobación de GitHub del último commit del PR. Adjuntá siempre la revisión independiente de la entrega integrada en `audit`.
6. Verificá la tarea con su cuerpo actual en `issue`, además de `current`, `evidence` y `audit`. El control local devuelve JSON, con salida 0 si el registro es coherente. Una salida distinta de cero incluye los ID, motivos y correcciones. No consulta GitHub. Quien revisa abre los comprobantes originales y comprueba su autoría, contenido y vigencia.

```sh
make -s -C .github/quality verify-definition-of-done < entrega.json
```

## Registrar el resultado en GitHub

Una cuenta autorizada publica un comentario nuevo en la tarea antes de cerrarla. Tiene una línea exacta con `<!-- quality:delivery -->` y debajo un único bloque de código delimitado con tres acentos graves, con lenguaje `json`. Prepará el registro completo de entrega con el cuerpo aprobado en `issue`. Se verifica contra la tarea vigente en GitHub. Esta copia permite comprobar el contrato que correspondía a cada entrega aun si se autoriza un cambio más adelante. Usá exclusivamente el cuerpo de esta misma tarea y sus datos publicables. Las listas locales `history` y `attempts` quedan fuera del registro. Este comando prepara el comentario, sin publicarlo, a partir de una sola lectura del documento. Reemplazá el destino por la referencia completa y en minúsculas de la tarea autorizada. Confirmá ese destino por separado. Si cambió la versión, mantené la carpeta de comparación configurada.

```sh
QUALITY_DELIVERY_SUBJECT='example/editor#23' make -s -C .github/quality prepare-delivery-receipt < entrega.json |
  jq -ejr 'if .ok then .receipt else error(.errors | tostring) end'
```

El generador vuelve a comprobar Done y la coincidencia de la tarea con el destino y con `GITHUB_REPOSITORY` cuando está definido. Un permiso ausente, una sección adicional o un destino incorrecto impiden generar el comentario. La referencia por sí sola no otorga permisos. En una terminal privada, revisá también el texto libre, el tamaño, los archivos y cada vínculo antes de copiar el resultado al comentario de esa tarea. Una prueba de desarrollo nunca se publica.

El texto conserva un único ejemplar de cada mapa de huellas o lista de rutas en `file_sets`. Cada campo `files` del comentario indica la posición de su conjunto en esa lista, empezando en cero. El generador reconstruye el documento y comprueba que sea idéntico al original. El control del cierre repite la lectura y verifica la huella de la revisión sobre los datos completos. Una referencia inválida, repetida en la tabla o sin uso impide acreditar el registro. Que varias pruebas usen la misma entrada de la tabla es normal.

Conservá el JSON completo verificado para comparar la versión siguiente. Si necesitás recuperar los datos desde un comentario, comprobá autoridad, tarea y fecha, y contrastá siempre la huella con el dictamen independiente. Si el registro supera el [límite de un comentario de GitHub](https://github.com/orgs/community/discussions/27190), el generador devuelve `Tamaño` sin generar un comentario parcial. Dejá los informes extensos en enlaces comprobables de la misma tarea. Conservá todos los requisitos, archivos, pruebas y datos de reproducción. Si cambian los datos revisados, repetí la revisión.

Se toma el último registro autorizado de esa clase y se rechaza si se editó, si llegó después del cierre o si pertenece a una etapa anterior a la última reapertura. Las pruebas y el dictamen deben existir antes de registrar la entrega. Ante una corrección emití un registro nuevo y repetí lo afectado. El control consulta el cuerpo vigente de la tarea, sus relaciones, el evento real de cierre, los comentarios y, para código, el destino del PR. En cada hija y dependencia completada repite la verificación del registro de entrega. Cada cierre requerido debe preceder a la prueba de integración de la tarea que lo necesita. Tras una reapertura, repetí la prueba integral, las comprobaciones independientes y el dictamen antes de registrar la nueva entrega. Si aparece `H01/D02`, falta la evidencia de la primera hija. Un comentario ajeno, una cuenta sin autorización o una aprobación de un commit anterior no alcanzan. Los permisos de lectura limitan qué relaciones se pueden comprobar.

Para una cancelación justificada usá el siguiente formato y elegí el motivo de cierre correspondiente. Un descarte o duplicado queda fuera del progreso de entregas. Si falta el motivo, se informa la omisión sin reabrir.

````markdown
<!-- quality:cancellation -->
```json
{"reason":"El equipo retiró este alcance y registró el acuerdo en la tarea."}
```
````

## Permisos y activación gradual

| Paso | Alcance y efecto |
| --- | --- |
| Pruebas en PR | `quality.yml` ejecuta la suite sin permisos de escritura. Requiere `contents: read`. |
| Inspección de PR y cierre | Los trabajos de inspección usan `contents: read`, `issues: read`, `pull-requests: read`. Slate y Ekia permiten consultar las relaciones entre ambos proyectos públicos. Para comprobar las firmas de Slate, el cierre también usa `actions: read` y `attestations: read`. Las referencias externas nunca habilitan escrituras. El token de trabajo solo se entrega al paso de verificación. |
| Emisores | Se admite el identificador numérico del propietario. La cuenta que registra el dictamen debe ser la asignada y estar autorizada. Si un agente independiente trabaja bajo la cuenta de quien implementa, identificá al agente en Revisa y conservá su dictamen, pruebas y motivo de la delegación. El ID de la cuenta prueba quién publicó el registro. Comprobá la independencia por separado. Para una organización especificá las cuentas responsables en la variable de repositorio `QUALITY_ATTESTORS`, con ID numéricos separados por comas. Confirmá las asignaciones de implementación y revisión antes de autorizarlas. |
| Informe inicial | Dejá `QUALITY_GATE` y `QUALITY_REOPEN` sin definir. Revisá el resumen y la salida JSON. Un bloqueo técnico siempre produce salida distinta de cero. |
| Control de PR | Después del ensayo, `QUALITY_GATE=enforce` hace fallar la inspección ante observaciones, una versión obsoleta o falta de referencia. El resultado de `workflow_run` se registra en el SHA de la rama predeterminada. Antes de integrar, comprobá que la inspección informó `ready` para la ejecución de pruebas del PR y que siguen vigentes ambos SHA. Exigir solo un resultado verde de la suite del PR o de la rama predeterminada no acredita esta comprobación. La variable no configura una protección de rama. |
| Recuperación | Solo con la política de reapertura aprobada, `QUALITY_REOPEN=enabled` habilita un segundo trabajo exclusivo de cierres observados. Ese trabajo sustituye `issues: read` por `issues: write` para comentar y reabrir. Retirá la variable para volver al informe. En este repositorio está apagada desde el 29 de diciembre de 2026 (UTC). El control informa y nunca reabre. |

En la descripción del PR escribí `Seguimiento de #23` en una línea propia con el número real. Para varias tareas usá una línea completa por referencia, sin sangría, viñetas ni texto adicional. Una línea incompleta impide aprobar la lista entera. En modo informativo se indica cómo corregirla y en modo obligatorio falla el control. Si alguna es inválida o falta el SHA del destino o de la entrega, corregí la referencia o repetí la lectura completa antes de seguir. Se exige una tarea abierta y se comprueban preparación y dependencias al apuntar a la rama predeterminada. Los enlaces manuales de cierre, las [palabras de cierre](https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/linking-a-pull-request-to-an-issue) del cuerpo o de los commits se señalan porque falta verificar la integración. Otros destinos difieren ese control. Un PR sin referencia no acredita trabajo. Antes de informar `ready` se vuelven a consultar las tareas, las relaciones nativas, los enlaces de cierre y los datos del PR que determinan la versión y el destino. Una dependencia compartida se consulta una vez por pasada. Si se pierde el permiso o cambia la información, repetí la comprobación. Las lecturas son sucesivas y GitHub puede recibir cambios después de cada una. Verificá siempre el resultado integrado antes de cerrar.

El flujo `quality.yml` recibe el [evento de PR](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#pull_request) incluso cuando solo se edita la descripción. Al terminar las pruebas, [`workflow_run`](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#workflow_run) usa el workflow y el lector de la rama predeterminada. La inspección solo lee metadatos del evento y de GitHub. Descarta artefactos, cachés e instrucciones del PR. Un resultado fallido o cancelado deja pendiente V03.

El informe JSON y el resumen indican la ejecución de origen y su intento en `upstream` cuando el origen está verificado. Si la asociación es única y válida, también indican el número de PR y ambos SHA, incluso al informar un bloqueo. Solo `ready` incluye el comprobante `pull`. Compará el intento con el último de esa ejecución antes de integrar. Si falta la asociación, repetí las pruebas con el PR abierto.

El origen debe coincidir en repositorio, rama y SHA. Se exige una única asociación al PR en la propia ejecución. Si se omite, por ejemplo en un fork, se bloquea la aprobación. Buscar el mismo commit después podría devolver una base distinta de la probada. La revisión comprueba la base, incluido el uso de mayúsculas y minúsculas en el nombre. Para un destino distinto se difiere el control. Si cambió la base predeterminada desde las pruebas, actualizá la rama y repetí la suite.

La primera instalación se activa cuando el lector y su workflow llegan a la rama predeterminada. Ante un conflicto, resolvelo y exigí una ejecución nueva en el SHA resultante. Si el PR modifica o impide el disparador, o falta una ejecución verificable, dejalo pendiente. Revisá también los cambios a workflows antes de integrar.

Nunca ejecutes código del PR, comandos sugeridos en un comentario ni texto de una tarea con el token del workflow.

## Leer el informe y recuperarse

- `ready`, `unlinked` y `deferred` describen preparación, falta de vínculo o control diferido del PR. Solo `verified` corresponde a un cierre comprobado. `cancelled` y `unexplained` distinguen descartes con y sin justificación.
- Ante `reported`, corregí el ID indicado. En el modo de recuperación el trabajo vuelve a consultar el estado, registra la causa con el ID del [evento de cierre](https://docs.github.com/en/rest/issues/events#list-issue-events) y [reabre](https://docs.github.com/en/rest/issues/issues#update-an-issue) la tarea. `origin` indica `reference` si GitHub atribuye el cierre a un commit o `manual` en su ausencia. Ambos recorridos exigen los mismos controles.
- `reopened` indica corrección realizada. Ante una interrupción, revisá el comentario y repetí el trabajo del mismo evento. Las escrituras están serializadas por tarea. Si ya quedó el comentario del bot se conserva. Si ya está abierta, devuelve `already_open`. Solo los cierres disparan este trabajo de incidencias.
- `stale` indica que cambió la entrega o su estado. Revisá el evento más reciente. `blocked` indica falta de acceso, configuración inválida o información incompleta. No acredita ni autoriza una corrección. Restablecé el permiso mínimo o la conectividad y repetí el control desde el evento original. Si falta algo en una tarea cerrada, completá su registro con un comentario o creá una tarea nueva enlazada.

### Repetir el ensayo aislado

Usá el [entorno de pruebas](README.md). El caso sintético del primer comando es aceptado por el control local. La suite comprueba el rechazo de entregas alteradas, el informe sin escritura, una sola reapertura por cierre, cancelación, falta de acceso, respuesta perdida y recuperación. Aísla GitHub en el límite HTTP. Antes de activar reglas, compará también un evento real autorizado con el estado y los permisos del repositorio.

```sh
(cd .github/quality/tests && python3 -c 'import json, test_completion; print(json.dumps(test_completion.delivery()))') |
  make -s -C .github/quality verify-definition-of-done
python3 -m unittest discover -s .github/quality/tests -v
```

## Nueva aceptación para integraciones futuras

Una dependencia completada sin comprobante histórico conserva su cierre observado. No la reabras ni cambies la fecha. Con autorización del responsable, seguí este recorrido en orden de dependencias. El informe del cierre original debe seguir indicando la falta de evidencia.

1. Confirmá el número del evento de cierre vigente en GitHub y el contrato completo de la tarea. Una referencia inválida o una casilla pendiente bloquean la integración. Conservá la versión integrada, los archivos y sus huellas.
2. Ejecutá nuevamente las pruebas sobre esa versión. Quien revisa repite las pruebas y los controles adversos con fechas actuales, firma su dictamen independiente y verifica la huella. Cada dependencia tiene que estar aceptada antes de la prueba de integración. En `inputs` conservá el evento de cierre original, la versión y la huella de la nueva evaluación.
3. Usá `prepare-delivery-receipt` como en el recorrido habitual. Para esta presentación reemplazá solo la primera línea del comentario por `<!-- quality:reassessment:EVENTO -->`, con el ID decimal del cierre en lugar de EVENTO. Publicá el bloque JSON completo sin editarlo. Comprobá el límite de GitHub incluyendo el marcador.
4. Si la política exige firma, ejecutá la revisión sobre ese comentario y publicá el informe firmado. Esperá a que termine satisfactoriamente. Ante un error corregí la causa y repetí la revisión afectada.
5. Después de la revisión, una cuenta autorizada deja un comentario nuevo encabezado por `<!-- quality:accepted -->` y debajo un único bloque JSON. Incluí solo `event` (ID de cierre), `receipt` (ID del comentario de reevaluación), ambos enteros, y `document` (huella de la entrega completa antes de compactar los archivos, calculada con `artifacts.snapshot`). La aceptación debe ser estrictamente posterior al comprobante. Nunca edites esos dos comentarios.
6. Repetí la integración consumidora después de la aceptación. Verificá el conjunto con `verify-epic-completion` y contrastá la revisión original por separado. Una nueva reevaluación del mismo evento, un cambio de evidencia o un cierre diferente invalidan el uso anterior. Si la política local no puede verificar la firma de un repositorio externo, comprobá el conjunto desde el repositorio con esa política.
