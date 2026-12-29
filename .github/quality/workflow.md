# Trabajo por etapas en GitHub

La tarea conserva el alcance, los responsables y la evidencia. En GitHub Projects cada fila indica quién debe hacer qué a continuación. Usá los [controles de la tarea](README.md) y las relaciones actuales de GitHub antes de moverla. Mantené los datos de coordinación en un proyecto privado. En repositorios públicos, compartí solo cambios, pruebas y enlaces publicables. Antes de cerrar, [comprobá la entrega y la política de recuperación](completion.md). Al reabrir una entrega, [comprobá los cambios y la vigencia de las pruebas](changes.md).

## Quién decide y qué comprueba

Quien implementa ejecuta los controles y revisa su propio trabajo. Otra persona o agente inspecciona la entrega por separado, repite las pruebas y documenta su dictamen por requisito. En cada paso, comprobá el actor contra las asignaciones de la tarea y abrí las referencias. El historial de abajo valida el orden y las referencias declaradas. La autorización, el contenido de los enlaces y la verificación efectiva de la entrega se comprueban aparte.

| Etapa | Quién la registra y con qué prueba | Siguiente paso |
| --- | --- | --- |
| Backlog | Implementa vincula la tarea y su alcance en `scope` | Implementa confirma entradas, responsables y permisos |
| Ready | Implementa enlaza la preparación en `readiness` y las dependencias satisfechas en `dependencies` | Implementa prepara el plan |
| In Progress | Implementa vincula el `plan` después de Ready o de una devolución | Implementa trabaja, prueba y revisa |
| In Review | Implementa identifica `version`, entrega en `change` y pruebas en `tests` | Revisa inspecciona y contrasta la versión |
| In Verification | Revisa enlaza su revisión favorable en `review` para esa `version` | Revisa repite los controles de la entrega integrada |
| Changes Requested | Revisa registra la `version`, el requisito `criterion` y la observación `finding` | Implementa corrige y vuelve a In Progress |
| Blocked | Cualquiera documenta en `block` el impedimento, su causa `cause` y el motivo `reason` | Quien registró la etapa interrumpida acredita la resolución y recupera esa etapa |
| Done | Revisa confirma la `version` y enlaza aceptación en `acceptance`, integración en `integration` y cumplimiento total en `done` | Implementa actualiza la tarea superior y registra lo que aparezca después en un comentario o una tarea nueva |

Usá una referencia de GitHub distinta para cada función del historial. Por ejemplo, el resultado de las pruebas de quien implementa no sirve como observación del revisor. Podés conservar el mismo PR como entrega al corregir una versión. Identificá el commit o la versión de contenido desde In Review. Para corregir una entrega presentá una versión nueva. Si solo faltó adjuntar evidencia, Revisa indica `scope` igual a `evidence` en Changes Requested. En ese caso se conserva la entrega y se exigen nuevas pruebas y revisión. Las pruebas, dictámenes y controles finales de una presentación anterior no acreditan una nueva. Una tarea cerrada no se reabre, salvo que lo pida la persona responsable. Corregí un error del registro con un comentario. Si falla lo entregado o falta cumplir un requisito, creá una tarea nueva y enlazala. Las tareas que dependen de la cerrada siguen como están. Solo si la persona responsable pide reabrirla, volvé de Done a Changes Requested, documentá la observación por ID y repetí las comprobaciones afectadas.

Se puede bloquear cualquier etapa activa. Elegí como causa `dependency`, `permission`, `regression`, `service`, `review` o `input`. Conservá el detalle y el enlace original en el historial privado. Al resolver, añadí un comprobante nuevo en `resolution` junto con la evidencia de la etapa a la que se vuelve. Para recuperar Ready, volvé a consultar las dependencias y registrá el resultado nuevo. Si se interrumpió una revisión, verificación o devolución, recuperá esa misma entrega y sus comprobaciones antes de avanzar. Si hay cambios, devolvela a corrección. Un cierre manual, una referencia de PR o un cambio automático de Status en GitHub nunca justifican Done.

## Comprobar un recorrido

Para comprobar una transición o las vistas del tablero, usá un documento JSON completo en UTF-8. Cada clave debe aparecer una sola vez por objeto, incluso cuando se escribe con escapes. Si el documento repite una clave, contiene un número no finito o incluye texto inválido, el control devuelve un error de JSON en `Proyecto` o `Tarea`. La transición queda sin etapa. Volvé a solicitar los datos antes de avanzar. La lectura y el informe usan UTF-8 aunque la terminal tenga otra configuración.

Cada evento incluye `state`, `actor` y los datos de la tabla. Guardá los eventos en orden junto a la tarea. El cuerpo vigente va como texto en `issue`. Se comprueba la preparación en las etapas de trabajo y la lista completa al terminar. El historial de etapas anteriores se conserva aunque una reapertura quite marcas a la entrega actual. El control devuelve la última etapa válida, el rol responsable y la acción siguiente. En un error, localizá la fila por `T01`, `T02` y sucesivas, sin contar dos veces un reintento consecutivo idéntico. El identificador del bloqueo remite al motivo original sin imprimirlo. Para observar una entrega hija usá H01, H02 y sucesivos según la posición de la fila.

El [ejemplo sintético](examples/transitions.json) recorre las ocho etapas en once eventos. Desde la raíz, prepará el [entorno de pruebas](README.md#antes-de-empezar) y usá jq para combinar las entradas. La sustitución de casillas solo corresponde a este ejemplo ficticio.

```sh
sample=.github/quality/examples
jq -n --rawfile issue "$sample/issue.md" --slurpfile events "$sample/transitions.json" \
  '{issue: ($issue | split("[ ]") | join("[x]")), events: $events[0]}' |
  make -s -C .github/quality verify-issue-transition
python3 -m unittest discover -s .github/quality/tests -p test_transitions.py -v
```

La muestra termina en Done y conserva el bloqueo T03 en `blocks`. Al quitar `resolution` del cuarto evento debe devolver T04, conservar Blocked y salir con error. Recuperá el original y comprobá que da el mismo resultado. El comando solo lee la entrada.

## Configurar y comprobar las vistas

Usá un proyecto personal privado activo. Para consultar datos alcanzan lectura de Issues y `read:project`. Para configurarlo y actualizar las filas hace falta escritura en Projects (`project` con GitHub CLI). Para documentar la tarea o reabrirla se necesita escritura de Issues. Mantené los permisos de edición fuera de los procesos que ejecutan cambios de terceros.

1. Agregá una fila por tarea usando su referencia de GitHub. Antes de añadirla buscá la existente. Usá **Etapa** de selección única con los ocho nombres de la tabla. Mantenela separada del Status automático.
2. Agregá **Prioridad** con P0, P1, P2, P3 en orden de atención. **Dependencia** usa Ninguna, Abierta o Resuelta. Una relación pendiente, descartada o inaccesible corresponde a Abierta. **Épica** identifica el conjunto de la entrega. Cada opción de Épica debe tener un nombre visible y distinto. Los espacios en los extremos y los caracteres invisibles no distinguen dos nombres. Los tres campos son de selección única. Las referencias completas y todos los bloqueos siguen en la tarea.
3. Agregá cuatro campos de texto. En **Responsable** indicá la asignación vigente del rol. Copiá la **Acción siguiente** y enlazá el registro de **Evidencia**. En **Bloqueo** dejá el motivo y el vínculo mientras siga activo. Al resolver, preservá el historial de la tarea.
4. Creá tres [vistas de tabla](https://docs.github.com/en/issues/planning-and-tracking-with-projects/customizing-views-in-your-project/customizing-the-table-layout) llamadas **Por prioridad**, **Por dependencia** y **Por épica**, agrupadas por el campo correspondiente. Mostrá el título y los ocho campos en cada vista. Dejá el filtro vacío o usá `is:issue`. Comprobá que las filas bloqueadas sigan visibles. Usá los nombres exactos de los campos y las vistas requeridas. Evitá duplicarlos con caracteres invisibles.
5. Revisá la [configuración real](https://docs.github.com/en/issues/planning-and-tracking-with-projects/automating-your-project/using-the-api-to-manage-projects) con el número del proyecto de la cuenta autenticada en `QUALITY_PROJECT`. El comando consulta únicamente el esquema y valida las tres vistas. Si hay más de 100 elementos en una conexión, reuní todas sus páginas antes de verificar. Los resultados parciales impiden la aprobación.

```sh
gh api graphql -f query="$(cat .github/quality/project.graphql)" -F number="$QUALITY_PROJECT" |
  make -s -C .github/quality verify-issue-project
python3 -m unittest discover -s .github/quality/tests -p test_project.py -v
```

Antes de actualizar una fila, releé la tarea, verificá los resultados y el recorrido, y compará la versión del tablero. Si hubo una edición concurrente, conciliá los cambios. Tras guardar, releé cada valor. Si falta permiso o hubo un fallo parcial, conservá en la tarea el último paso comprobado y el motivo. Reanudá desde esa fila y comprobá las tres vistas con los datos reales.
