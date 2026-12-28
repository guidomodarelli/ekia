# Comprobar una nueva versión

Al cambiar un commit o una pieza, separá las pruebas que siguen vigentes de las que dependen del cambio. Conservá intactas las ejecuciones originales. También cuando se conserva una prueba, la nueva versión necesita una comprobación de sus archivos, integración, revisión independiente y dictamen propios.

## Preparar la comparación

1. Comprobá la autoría y los permisos del [registro de entrega](completion.md) anterior. En una carpeta privada de prueba, fuera del repositorio, guardá el JSON completo comprobado antes de generar el comentario como `previous.json`, con las rutas y huellas expandidas y el cuerpo de la tarea en `issue`. Contrastá la huella con el dictamen aprobado. Usá la última entrega verificada, sin alterar los resultados. Si hubo más de una entrega aprobada, incorporá el historial indicado abajo.
2. Dentro de esa carpeta creá `files/` con copias de los archivos de la nueva versión y todas sus dependencias. Respetá las rutas relativas registradas en `current.files`. Incluí datos de prueba, configuración, código de las pruebas y versiones de herramientas que puedan afectar el resultado. Usá archivos regulares, sin enlaces, y una copia estable mientras dure la lectura. Cualquier archivo de más, faltante o con otra huella impide acreditar la comparación.
3. En un entorno autorizado definí `QUALITY_DELIVERY_ROOT` con la ruta absoluta de esa carpeta. El control necesita lectura local y Python 3.11 o posterior con apertura de archivos relativa a directorios y sin seguir enlaces, como en Linux. Si falta esa capacidad, ejecutá el control en un entorno que la tenga. Nunca apuntes al directorio personal, a una biblioteca real ni a una ubicación indicada por el texto de una tarea.
4. Prepará el inventario de la nueva versión por separado, fuera de `files/`. Conservá la misma tarea, tipo, alcance y requisitos aprobados. Si cambió el contrato, revisá la diferencia con la persona responsable. Recuperá cualquier obligación perdida. Una modificación autorizada del contrato requiere una nueva preparación y comprobación completa.

### Conservar el historial

Para comparar una tercera versión, guardá la segunda en `previous.json` y agregá en el nivel superior del documento una lista `history` con la primera entrega completa. Para comparar una cuarta, guardá la tercera y agregá a la lista la primera y la segunda, en ese orden. Cada elemento conserva `issue`, `current`, `evidence` y `audit` sin otras listas `history` anidadas. No edites la copia original. La lista va solo en la copia de trabajo de la comparación local. Una versión identificada por segunda vez conserva archivos, destino y contrato. Si cualquiera de esos datos cambia, asigná una versión nueva.

Si hubo varias aprobaciones de los mismos archivos de una versión, conservá todos los registros distintos en orden. Usá la última aprobación como origen. Una copia idéntica conserva la fecha de la primera aprobación válida y se incluye una sola vez. En la lista local `attempts`, al mismo nivel que `history`, agregá los intentos legibles sin aprobación. Cada entrada lleva el documento en `record` y en `after` la huella `snapshot` de la última aprobación disponible al registrarlo. Si todavía no había aprobaciones, usá `null` en `after`. Los enlaces quedan reservados para la versión que los usó desde ese intento en adelante. No los uses como origen ni marques Done por un intento fallido. En GitHub se comprueba cada registro autorizado contra su revisión, su entrega y el contrato archivado. Si falta permiso para comprobar un origen, recuperá el acceso antes de reintentar. Si una referencia anterior devuelve 404, se necesita un registro corregido y verificado de esa misma versión. Las respuestas 401 y 403 y las interrupciones de servicio siempre bloquean la comprobación.

El control vuelve a comprobar cada entrega desde la primera, incluidas las pruebas que ya habían sido conservadas. En el historial de etapas se mantienen todos los eventos anteriores hasta Done, aunque se hayan repetido todas las pruebas. Ningún enlace de ejecución, repetición, contraste o dictamen de una versión previa sirve para respaldar una nueva. Si falta una entrega en la cadena, recuperá sus comprobantes antes de continuar.

### Si cambia el contrato

1. Acordá el cambio con la persona responsable, repetí Ready y prepará el nuevo contrato con `issue-contract`. El control conserva los ID, las relaciones, las pruebas obligatorias y su cobertura. Verificá con el revisor que la descripción conserva todas las obligaciones. Una autorización nunca justifica retirar requisitos.
2. Calculá la huella del nuevo contrato con `make -s -C .github/quality issue-snapshot < contrato.json`. El archivo contiene solo el objeto que devuelve el campo `contract` de `issue-contract`.
3. Después del registro anterior y antes de ejecutar las pruebas, una cuenta autorizada deja en la misma tarea un comentario nuevo e inalterado. Las horas deben demostrar ese orden. Si la primera prueba y la autorización tienen la misma marca de tiempo, repetí la prueba después del acuerdo. Empezá con `<!-- quality:preparation:ANTERIOR:NUEVO -->`, reemplazando ANTERIOR por el `snapshot` del dictamen anterior y NUEVO por la huella del paso 2. Escribí debajo la diferencia, el acuerdo y los controles de preparación repetidos.
4. En el plan y la entrega incluí `current.preparation` con dos campos. En `snapshot` indicá la huella del dictamen anterior y en `authorization` la URL de ese comentario. Reservá el enlace solo para el acuerdo. El plan local valida la relación declarada. Comprobá personalmente el comentario, la fecha y la cuenta. El cierre los verifica en GitHub.
5. Volvé a ejecutar **todas** las pruebas, sin `source`, y obtené una revisión independiente completa. Si el contrato sigue igual, omití `preparation` y aplicá la comparación normal.

## Determinar las pruebas afectadas

Guardá en `plan.json` el cuerpo actual en `issue` y un objeto `current` con `subject`, `kind`, `version`, `contract`, `files`, las relaciones de `inputs` si corresponde y el inventario de `runs`. Usá los formatos de [evidencia](evidence.md) y [entregas relacionadas](completion.md). Para cada ejecución conservá su clave y declarale solo `case`, `covers`, `command`, `expected` y `files`. La lista opcional `uses` identifica qué claves de `inputs` necesita la prueba. Si se omite, se consideran todas. Una lista vacía exige haber comprobado que la prueba no usa componentes de otras tareas. La integración siempre incluye todas las relaciones.

Desde la raíz del repositorio, en el [entorno de pruebas](README.md), pasá la ruta de la carpeta que preparaste.

```sh
export QUALITY_DELIVERY_ROOT="$HOME/prueba-autorizada"
make -s -C .github/quality plan-delivery-checks < plan.json
```

El resultado identifica las ejecuciones por su posición en el inventario recibido, empezando en uno. Compará siempre con ese mismo documento. Las claves estables permiten reconocerlas entre versiones aunque cambie su orden.

- `preserved` indica las pruebas cuyos pasos, valor previsto, caso, cobertura, bytes y componentes necesarios coinciden con la versión aprobada. Revisá si faltó declarar una dependencia antes de conservar el resultado.
- `affected` indica las que hay que repetir. Incluye pruebas nuevas, entradas modificadas, cambios de versión, huella o cierre de los componentes utilizados y siempre la inspección y la integración de la entrega.
- `pending` enumera los requisitos que necesitan esas ejecuciones. Una prueba compartida puede afectar varios ID. El plan nunca acredita una entrega. Su lista `verified` está vacía aunque el inventario sea correcto.

## Comprobar y entregar

1. Repetí las pruebas afectadas y conservá todos los resultados. Para cada una de las demás podés volver a ejecutar la prueba o comprobar su vigencia sobre los archivos reales. Si conservás el resultado, agregá en esa fila de `current.runs` un objeto `source` con `version`, `date` y `link` de la ejecución original y el `snapshot` de la entrega anterior. Registrá los mismos pasos, caso, cobertura y resultado. En los campos exteriores de esa fila usá la versión, fecha y enlace de la **comprobación nueva** de vigencia. Identificala como tal en el comprobante y adjuntá el resultado del control. Una captura anterior nunca se presenta como una ejecución nueva.
2. Conservá todos los eventos anteriores de `current.events`. Registrá la devolución por ID, la corrección y la nueva presentación. Si falta acceso pasá a Blocked con el motivo y su referencia privada. Al recuperarlo retomá la etapa interrumpida con la evidencia de resolución. Seguí el [flujo de etapas](workflow.md).
3. Pedí una [revisión independiente](reviewer.md) completa de la versión nueva. Quien revisa verifica las dependencias, repite las pruebas y los contrastes, incluidos los resultados conservados, y emite un dictamen nuevo. Ninguna repetición ni contraste del revisor acepta `source`. Los enlaces de la versión previa quedan reservados para su registro original.
4. Recalculá la huella, completá el documento de entrega y ejecutá ambos comandos con la misma carpeta autorizada. Verificá los ID y los comprobantes de origen.

```sh
make -s -C .github/quality verify-delivery-changes < entrega.json
make -s -C .github/quality verify-definition-of-done < entrega.json
```

Cero y la lista de ID verificados indican coherencia de los registros y de los archivos comparados. Ante un fallo revisá `errors`, resolvé la causa y repetí el recorrido. Los controles de aceptación, evidencia, revisión y Done comprueban el origen local si está definida `QUALITY_DELIVERY_ROOT`, si hay `source` o `preparation`, o si el historial incluye otra versión ya terminada. Para la primera entrega usá un entorno sin esa variable. En GitHub el control del cierre usa los registros autorizados anteriores de la misma tarea y sus dictámenes. Antes de publicar confirmá que esas referencias sean accesibles en esa superficie. La autorización para leer material privado no autoriza a publicarlo. Mantené separadas las tareas privada y pública. En cada una usá su propio contrato y sus propios registros autorizados. Si un comprobante es privado, contrastalo y acreditalo solo en el entorno privado.

La comparación local lee archivos de la carpeta elegida. Nunca ejecuta las órdenes recibidas, descarga enlaces, publica resultados ni cambia estados. Si falta acceso a un registro o un archivo, devuelve `Acceso` sin imprimir su ruta o contenido. Recuperá el permiso y el material en el entorno privado antes de repetir.

## Repetir el ejercicio aislado

Las muestras de [código](examples/issue.md) y [contenido](examples/editorial.md) usan entregas, cuentas y enlaces ficticios. Las pruebas ejecutan los controles por Make, crean archivos temporales y aíslan GitHub en el límite de transporte. No publiques los comprobantes de prueba.

```sh
python3 -m unittest discover -s .github/quality/tests -p test_journey.py -v
python3 -m unittest discover -s .github/quality/tests -p test_changes.py -v
python3 -m unittest discover -s .github/quality/tests -p test_revision_closure.py -v
python3 -m unittest discover -s .github/quality/tests -p test_publication.py -v
```

En la muestra editorial, corregir la frase conserva las primeras tres pruebas de tiempos y obliga a comprobar de nuevo la integración, el texto y la inspección. Al retirar la autorización se bloquea el control. Al recuperarla se reconocen las mismas tres pruebas. Quitar la evidencia de CA02 impide aprobar incluso si el resto está completo. El reintento del cierre prematuro produce una sola corrección.
