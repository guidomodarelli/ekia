# Planos de apoyo y plantillas 3D

El director elige recursos del catálogo del perfil. Con gráficos 2D, cada identificador se resuelve al archivo local autorizado. El montaje conserva las imágenes y los videos de la persona. Para una edición 3D, el director puede elegir también estados de las plantillas del kit y combinarlos con otros planos. Los estados disponibles describen cambios del relato.

| Familia | Estados | Qué comprobás |
| --- | --- | --- |
| Valija | `suitcase_empty`, `suitcase_full`, `suitcase_squeezed`, `suitcase_room`, `suitcase_new_client`, `suitcase_closed` | Al intentar cerrarla llena, la tapa rebota. Al aparecer espacio libre todavía se ven las cinco carpetas. La sexta, verde, aparece si se indicó el ingreso de un cliente. |
| Documentos | `folder_fat`, `folder_thin`, `folder_client` | El grosor del lomo muestra la diferencia de volumen. La carpeta de un cliente nuevo se distingue en verde. |

La geometría, los materiales, las luces, las sombras y el movimiento están definidos en [la escena de Three.js](scenes/scene.js). El modelo puede seleccionar los estados, su orden y cuándo ocurren. No ejecuta código ni genera rutas. Para crear otra familia hace falta construir su geometría y animaciones.

## Preparación

La primera edición en 3D necesita las dependencias de Reloop y un navegador local. En `reloop/`, con el Node y el Bun del kit primeros en el PATH, ejecutá `bun install --frozen-lockfile` si faltan los paquetes. Para preparar Chromium ejecutá `bunx playwright-core install chromium`. Sin el Chromium de Playwright se intenta usar Chrome en Linux y macOS o Edge en Windows.

[Bun](https://bun.sh/docs/bundler) empaqueta la escena para ese trabajo. Node abre una única instancia aislada de [Chromium con Playwright](https://playwright.dev/docs/browsers), con la página sin red y WebGL por software. La sesión personal del navegador y el servidor de Reloop quedan fuera de la edición. Los apoyos de archivo funcionan también sin esas dependencias.

## Integración

[scenes.py](scenes.py) expone `template_catalog()` y `materialize(inserts, files, folder, progress=...)`. Si un identificador figura en `files`, se usa el archivo. Al elegir una plantilla sobre un archivo del mismo nombre, retiralo de ese mapa antes de resolver los planos. Para cada inserto se recibe un registro con `start`, `end` y `path`, en el mismo orden que las decisiones. Los MP4 generados se guardan en una subcarpeta nueva de `folder`, a 768×576, a la frecuencia del compositor y sin audio. La voz sigue en la mezcla principal.

El inicio incluye el primer cuadro desde `start` y el final excluye el primero desde `end`. Las transiciones contiguas de una misma familia conservan la posición de cámara. Tras volver a la persona o cambiar de familia se muestra directamente el estado solicitado. Revisá que haya tiempo de distinguir la acción. En un plano de un solo cuadro se ve el estado de destino.

La cámara del video usa el multiplicador `editorial.zoom`, mayor que cero y hasta uno. Por ejemplo, `0.5` reduce a la mitad su amplitud manteniendo el énfasis del texto y los efectos de sonido. Se comprueba el desplazamiento renderizado en píxeles. Un valor muy pequeño puede dejar el movimiento por debajo del mínimo visible.

## Verificación

Desde `tools/` ejecutá `../python/bin/python -m pytest -n 0 tests/test_director_scenes*.py`. El contrato de archivos y la cámara se prueban siempre. Para correr también los casos de render instalá el Chromium de Playwright. Se decodifican los MP4 para comprobar duración, códec, imágenes, transiciones y ausencia de audio.
