# Preparar y verificar una tarea

En **Issues → New issue** elegí una [épica](../ISSUE_TEMPLATE/epic.md), una [tarea](../ISSUE_TEMPLATE/issue.md) o una [subtarea](../ISSUE_TEMPLATE/subissue.md). Las tres plantillas se publican desde la rama predeterminada. Reemplazá cada indicación entre ángulos. Separá los datos privados del material publicable. Conservá los requisitos de la tarea superior.

## Antes de empezar

El control lee el texto visible de los campos y las casillas. Para decidir si falta información o se repite un responsable, ignora texto tachado, comentarios y caracteres de relleno. Un enlace como [Ejemplo de datos](./examples/issue.md) identifica una entrada concreta. Un ejemplo sin reemplazar sigue incompleto aunque agregues un enlace al final. Si usás enlaces o imágenes, completá también el destino, incluso cuando lo definas al pie de la tarea. Por ejemplo, reemplazá `[Informe](<url-del-informe>)` por `[Informe](./informe.md)`. Para archivos sin extensión usá una ruta explícita como `./informe`. El formato del nombre no permite asignar a la misma persona para implementar y revisar.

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

## Al entregar

Contrastá cada punto con la entrega real. Por cada ID registrá qué se implementó, archivos, commit o versión, fecha, pasos o comandos, resultado esperado, observado, enlace reproducible y dictamen independiente. Incluí fallos y cómo se resolvieron. Quien revisa debe inspeccionar el resultado, repetir las pruebas críticas y emitir un dictamen por criterio. Una captura o un estado verde por sí solos son insuficientes.

Repetí el recorrido tras el caso adverso. En una épica comprobá todos los descendientes y el recorrido integrado. Si cambia la versión, repetí los controles afectados antes de dar por válida la evidencia. Actualizá las casillas, la documentación y la tarea superior con el PR y el commit integrado o la pieza y su versión. Mantené abierta la tarea si falta alguna condición. Si se cerró antes de tiempo, reabrila y registrá el motivo.

## Regresión automática

Al cambiar las plantillas, las pruebas o el verificador, GitHub Actions ejecuta la misma suite al abrir o actualizar el PR y después de integrar en `main`. El trabajo usa solo lectura de contenido y descarga las carpetas necesarias. Ningún resultado de esta suite marca casillas ni cierra incidencias.
