# Preparar y verificar una tarea

En **Issues → New issue** elegí una [épica](../ISSUE_TEMPLATE/epic.md), una [tarea](../ISSUE_TEMPLATE/issue.md) o una [subtarea](../ISSUE_TEMPLATE/subissue.md). Las tres plantillas se publican desde la rama predeterminada. Reemplazá cada indicación entre ángulos. Separá los datos privados del material publicable. Conservá los requisitos de la tarea superior. Cuando cambia el commit o la pieza, [compará las versiones y repetí las pruebas afectadas](changes.md).

Consultá el [flujo por etapas](workflow.md) para registrar evidencia, responsables, bloqueos y vistas en GitHub Projects. Antes de cerrar, [comprobá la entrega, prepará su registro con `prepare-delivery-receipt` y revisá la política de recuperación](completion.md). Para una épica, [verificá también el progreso por nivel y la integración de todas las ramas](epics.md).

## Antes de empezar

El control lee el texto visible de los campos y las casillas. Para decidir si falta información o se repite un responsable, ignora texto tachado, comentarios y caracteres de relleno. Un enlace como [Ejemplo de datos](./examples/issue.md) identifica una entrada concreta. Un ejemplo sin reemplazar sigue incompleto aunque agregues un enlace al final. Si usás enlaces o imágenes, completá también el destino, incluso cuando lo definas al pie de la tarea. Por ejemplo, reemplazá `[Informe](<url-del-informe>)` por `[Informe](./informe.md)`. Para archivos sin extensión usá una ruta explícita como `./informe`.

Las marcas de cita, título, lista o casilla no completan una indicación pendiente. Por ejemplo, `> TODO`, `1. Ejemplo de tarea` y `Ejemplo [x] de tarea` siguen sin describir el objetivo. Usá una frase concreta como «Conservar los tiempos al guardar».

Asigná la implementación y la revisión a responsables distintos. Agregar espacios, signos sueltos o una casilla como `- [  ]` al nombre mantiene la misma asignación. Los signos unidos al nombre se conservan, como en C# y C++. El lector compara los nombres que figuran en la tarea. Comprobá también quién realizó la revisión y quién publicó el dictamen, especialmente si dos agentes comparten una cuenta.

1. Acordá el resultado observable, el alcance, los datos permitidos y dos responsables distintos. Indicá dónde quedarán las pruebas. Usá P0 para lo primero y P3 para lo último.
2. Escribí las referencias como `#23`, `organizacion/proyecto#23` o URL completa de la incidencia en GitHub. Separá dependencias con comas. Si no hay, escribí `Ninguna`. Una subtarea siempre tiene superior. En una épica enumerá todas las hijas obligatorias bajo «Tareas de la épica», una por casilla.
3. Definí la implementación, los casos principal, límite y de recuperación, y cómo se distingue un acierto de un fallo. Usá una línea por campo o casilla, respetá los títulos y los identificadores. Para ampliar usá I02, CA04, V05 → CA04 y sucesivos. V04 queda reservado para la revisión independiente.
4. Comprobá permisos, instrucciones y muestras. Registrá cualquier bloqueo en la tarea. Marcá R01 a R03 únicamente con esas comprobaciones hechas.

Ejemplos sintéticos completos de preparación de una [épica](examples/epic.md), una [tarea](examples/issue.md) y una [subtarea](examples/subissue.md). Sus casillas de entrega quedan abiertas deliberadamente. Las referencias son ilustrativas.

Desde la raíz, usá Make y Python 3.11 o posterior. El lector Markdown coincide con la versión del kit. En un entorno limpio preparalo una vez y activalo antes de ejecutar los controles.

```sh
python3 -m venv "$HOME/.venvs/issue-quality"
. "$HOME/.venvs/issue-quality/bin/activate"
python3 -m pip install --require-hashes -r .github/quality/requirements.txt
```

Escribí cada casilla en una lista de primer nivel y dejá una línea en blanco antes de la lista. Las filas que se muestran como código, texto común o comentarios no acreditan un control. Para incluir ejemplos de listas, usá un bloque de código delimitado.

Verificá el cuerpo de la tarea. Si la consultás por GitHub, basta lectura de incidencias. El control local no necesita red ni permisos de escritura.

```sh
make -s -C .github/quality verify-issue-readiness < .github/quality/examples/issue.md
make -s -C .github/quality verify-issue-readiness < .github/ISSUE_TEMPLATE/issue.md
gh api 'repos/{owner}/{repo}/issues/23' --jq .body | make -s -C .github/quality verify-issue-readiness
python3 -m unittest discover -s .github/quality/tests -v
```

El primer caso devuelve `ok: true` y salida cero. El segundo debe fallar con salida distinta de cero y un detalle por error. Cada entrada de `errors` conserva el identificador (`id`), el problema (`reason`) y la corrección (`correction`). Leé `message` para ver qué falló, por qué importa y cómo corregirlo, incluido el comando que hay que repetir desde la raíz con la misma entrada. Los comandos leen el Markdown sin ejecutarlo ni modificarlo. Corregí la entrada y repetí el control. El resultado de preparación verifica la estructura, los enlaces entre criterios y pruebas y las casillas Ready. Confirmá aparte el estado de las dependencias, la identidad de quien revisa y la validez del contenido.

## Revisar el estado real

Comprobá en conjunto la preparación y las dependencias antes de avanzar. Al entregar sumá la lista completa. Los controles locales leen el cuerpo de una tarea y se pueden usar sin conexión. La consulta de relaciones recibe una referencia y lee GitHub en ese momento. Ninguno de los tres concede aprobación, modifica incidencias ni guarda resultados entre ejecuciones.

```sh
export GITHUB_REPOSITORY="$(gh repo view --json nameWithOwner --jq .nameWithOwner)"
gh api 'repos/{owner}/{repo}/issues/23' --jq .body | make -s -C .github/quality verify-issue-readiness
printf '%s\n' '#23' | make -s -C .github/quality verify-issue-dependencies
gh api 'repos/{owner}/{repo}/issues/23' --jq .body | make -s -C .github/quality verify-issue-checklist
```

- **Permisos.** Usá GitHub CLI con lectura de incidencias (`issues: read`). GitHub Actions ya define `GITHUB_REPOSITORY`. Slate y Ekia pueden leer sus dependencias en ambos sentidos. Los demás proyectos solo consultan su propio repositorio por defecto. Para una verificación local se pueden indicar destinos adicionales mediante `QUALITY_REPOSITORIES`, separados por comas. Definilos en un entorno de confianza, nunca a partir del cuerpo de la tarea. Comprobá las relaciones privadas en el entorno privado. Si falta autorización, dejá constancia del bloqueo allí. Evitá trasladar nombres, referencias, respuestas o credenciales a otra superficie.
- **Qué se comprueba.** La preparación requiere todos los campos y las casillas R. La lista exige también las casillas de implementación, criterios, verificadores, cierre, extensiones e hijas. Las dependencias se recorren combinando las referencias escritas con las [subtareas](https://docs.github.com/en/rest/issues/sub-issues) y los [bloqueos](https://docs.github.com/en/rest/issues/issue-dependencies) de GitHub. Una misma entrega compartida se consulta una vez. La raíz puede estar abierta. Cada entrega requerida debe tener cierre por cumplimiento y la lista completa. Comprobá además la versión, las pruebas y el dictamen antes de aprobar.
- **Cómo corregir.** En el JSON, `visited` cuenta las tareas leídas, incluida la raíz. Un error indica la ruta a la primera aparición de la tarea. Por ejemplo, `H01/B02/D03` señala el punto D03 del segundo bloqueo de la primera hija. Cada fila escrita conserva su número aunque esté mal formada o repita otra referencia. Las relaciones adicionales de GitHub se numeran después de las filas escritas. Si falta un campo, corregilo en la tarea. Si hay un ciclo, revisá el vínculo que vuelve a un antecesor. Una cancelación o un duplicado no acreditan entrega.
- **Recuperación.** Un error de acceso, una respuesta parcial, una página repetida, una espera agotada o una cuota agotada dan salida distinta de cero. Los errores contienen un motivo y una acción segura. Los fallos de consulta nunca se interpretan como listas vacías. Una página que supera el límite solicitado se rechaza completa. Si falla una relación, el informe señala Hijas o Dependencias y conserva los diagnósticos de las referencias válidas de las páginas leídas y del cuerpo de la tarea. Corregí la causa indicada y repetí la lectura. Una vista parcial no sirve como evidencia de cierre.

Para probar la lista sin modificar GitHub usá solo un ejemplo sintético. La primera entrada debe identificar las casillas faltantes. La segunda debe devolver éxito. La sustitución solo sirve para esta muestra ficticia.

```sh
make -s -C .github/quality verify-issue-checklist < .github/quality/examples/issue.md
sed 's/\[ \]/[x]/g' .github/quality/examples/issue.md | make -s -C .github/quality verify-issue-checklist
python3 -m unittest discover -s .github/quality/tests -p test_dependencies.py -v
```

## Al entregar

Usá los [controles de criterios y evidencia por versión](evidence.md) y contrastá cada punto con la entrega real. Por cada ID registrá qué se implementó, archivos, commit o versión, fecha, pasos o comandos, resultado esperado, observado, enlace reproducible y dictamen independiente. Incluí fallos y cómo se resolvieron. Seguí la [revisión independiente](reviewer.md) para inspeccionar el resultado, repetir las pruebas críticas y emitir un dictamen por criterio. Una captura o un estado verde por sí solos son insuficientes.

Repetí el recorrido tras el caso adverso. En una épica comprobá todos los descendientes y el recorrido integrado. Si cambia la versión, repetí los controles afectados antes de dar por válida la evidencia. Actualizá las casillas, la documentación y la tarea superior con el PR y el commit integrado o la pieza y su versión. Mantené abierta la tarea si falta alguna condición. Una tarea cerrada no se reabre, salvo que lo pida la persona responsable. Corregí un error del registro con un comentario. Si falla lo entregado o falta cumplir un requisito, creá una tarea nueva y enlazala. Las tareas que dependen de la cerrada siguen como están.

## Regresión automática

Al cambiar las plantillas, las pruebas o el verificador, GitHub Actions ejecuta la misma suite al abrir o actualizar el PR y después de integrar en `main`. Los trabajos usan permisos de lectura y descargan las carpetas necesarias. Ningún resultado de esta suite marca casillas ni cierra incidencias.

### Repetir un grupo de pruebas de CI

La matriz de [calidad](../workflows/quality.yml) ejecuta cuatro grupos en paralelo. Cada grupo dispone de cinco minutos y usa dos procesos. Si uno falla, los demás terminan y conservan sus informes. El reparto usa los módulos descubiertos por `unittest`, de mayor a menor cantidad de pruebas. Cada módulo va al grupo con menos pruebas asignadas. Así se incluyen los archivos nuevos y se mantienen juntas las pruebas que comparten preparación.

Para repetir el grupo 2 de 4 usá el índice 1. El primer índice es 0. Para ejecutar todos los módulos en un solo grupo usá índice 0 y total 1.

```sh
QUALITY_SHARD_INDEX=1 QUALITY_SHARD_TOTAL=4 python3 .github/quality/parallel_tests.py
```

Cada prueba debe tener un identificador único en toda la suite. Si aparece repetido, revisá si dos módulos importan la misma clase de pruebas. Cada grupo compara sus identificadores con los que se iniciaron, pasaron y terminaron una sola vez. Un grupo vacío, una omisión, un fallo esperado, una interrupción o un error impiden aprobar el trabajo. Para investigar un fallo en orden, repetí la orden de descubrimiento secuencial indicada arriba.
