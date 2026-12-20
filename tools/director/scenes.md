# Planos de apoyo y plantillas 3D

El director elige recursos del catálogo del perfil. Con gráficos 2D, cada identificador se resuelve al archivo local autorizado. El montaje conserva las imágenes y los videos de la persona. Para una edición 3D, el director puede elegir también estados de las plantillas del kit y combinarlos con otros planos. Los estados disponibles describen cambios del relato.

| Familia | Estados | Qué comprobás |
| --- | --- | --- |
| Reloj | `clock`, `clock_ringing` | Las agujas avanzan. Si suena el despertador, las campanas vibran. |
| Tareas | `tasks_pending`, `tasks_done` | La lista empieza con casilleros vacíos. Solo aparecen tildes cuando la acción se completa. |
| Computadora | `computer`, `computer_web`, `computer_lesson` | El escritorio, un sitio web y la reproducción de un video se distinguen a tamaño de celular. Son esquemas, sin sitios, personas ni datos de uso reales. |
| Valija | `suitcase_empty`, `suitcase_full`, `suitcase_squeezed`, `suitcase_room`, `suitcase_new_client`, `suitcase_closed` | Al vaciarla, cada carpeta se eleva y se reduce en un arco corto dentro del encuadre. Al llenarla, el movimiento se invierte. Al intentar cerrarla llena, la tapa rebota. Al aparecer espacio libre todavía se ven las cinco carpetas. La sexta, verde, aparece si se indicó el ingreso de un cliente. |
| Documentos | `folder_fat`, `folder_thin`, `folder_client` | El grosor del lomo muestra la diferencia de volumen. La carpeta de un cliente nuevo se distingue en verde. |

Para un video sobre estudiar en línea, se puede ir de `computer` a `computer_lesson`. Si nunca se menciona la navegación web, conservá solo esos dos estados. Para representar una alarma basta `clock_ringing` aunque la pieza no incluya antes un reloj. El tiempo de las agujas y del reproductor es ilustrativo.

La geometría, los materiales, las luces, las sombras y el movimiento están definidos en [la escena de Three.js](scenes/scene.js). El modelo puede seleccionar los estados, su orden y cuándo ocurren. No ejecuta código ni genera rutas. Para crear otra familia hace falta construir su geometría y animaciones.

## Preparación

La primera edición en 3D necesita las dependencias de Reloop y un navegador local. En `reloop/`, con el Node y el Bun del kit primeros en el PATH, ejecutá `bun install --frozen-lockfile` si faltan los paquetes. Para preparar Chromium ejecutá `bunx playwright-core install chromium`. Sin el Chromium de Playwright se intenta usar Chrome en Linux y macOS o Edge en Windows.

[Bun](https://bun.sh/docs/bundler) empaqueta la escena para ese trabajo. Con [HyperFrames](../hyperframes/README.md), GSAP controla el tiempo de la escena Three.js y FFmpeg codifica cada tramo en su propio MP4. El recorrido conserva la posición de la cámara entre estados consecutivos. Con HyperFrames desactivado o sin sus dependencias en modo automático, Node abre una única instancia aislada de [Chromium con Playwright](https://playwright.dev/docs/browsers), con la página sin red y WebGL por software. La sesión personal del navegador y el servidor de Reloop quedan fuera de la edición. Los apoyos de archivo funcionan también sin esas dependencias.

## Disponibilidad

`available()` comprueba que la instalación local pueda producir un cuadro 3D real. Comparte el empaquetado, el navegador aislado, la codificación y la verificación de los clips finales. No inicia el servidor de Reloop ni descarga dependencias. Se consulta una vez antes de ofrecer gráficos automáticamente. Si el equipo no está preparado devuelve `False` y deja el motivo en el registro. Si se pidió expresamente una plantilla 3D, `materialize` informa el error del motor para que se pueda corregir.

## Integración

[scenes.py](scenes.py) expone `template_catalog()` y `materialize(inserts, files, folder, progress=...)`. Si un identificador figura en `files`, se usa el archivo. Al elegir una plantilla sobre un archivo del mismo nombre, retiralo de ese mapa antes de resolver los planos. Para cada inserto se recibe un registro con `start`, `end` y `path`, en el mismo orden que las decisiones. Los MP4 generados se guardan en una subcarpeta nueva de `folder`, a 768×576, a la frecuencia del compositor y sin audio. La voz sigue en la mezcla principal.

El inicio incluye el primer cuadro desde `start` y el final excluye el primero desde `end`. Las transiciones contiguas de una misma familia conservan la posición de cámara. Tras volver a la persona o cambiar de familia se muestra directamente el estado solicitado. Revisá que haya tiempo de distinguir la acción. En un plano de un solo cuadro se ve el estado de destino.

La cámara del video usa el multiplicador `editorial.zoom`, mayor que cero y hasta uno. Por ejemplo, `0.5` reduce a la mitad su amplitud manteniendo el énfasis del texto y los efectos de sonido. Se comprueba el desplazamiento renderizado en píxeles. Un valor muy pequeño puede dejar el movimiento por debajo del mínimo visible.

## Color y continuidad del fondo

Los dos motores comparten el color de fondo `MATTE` de [b_roll.py](../editorial/b_roll.py). En las plantillas 3D el degradado y el material que recibe la [sombra proyectada](https://threejs.org/docs/pages/ShadowMaterial.html) terminan en ese mismo tono. Así la sombra conserva su forma bajo el objeto y se funde con el fondo sin delatar el borde del clip.

En [la codificación](scenes/render.cjs), el [escalador de FFmpeg](https://ffmpeg.org/ffmpeg-scaler.html) convierte los cuadros JPEG a YUV 4:2:0 con matriz Rec.709 y rango limitado. Se usa redondeo preciso e interpolación completa de croma porque en las pruebas con el kit un tono neutro se desviaba al comprimir y volver a escalar. [`setparams`](https://ffmpeg.org/ffmpeg-filters.html#setparams) declara la matriz, las primarias y la transferencia del video SDR para que los lectores puedan identificarlo.

## Verificación

Desde `tools/` ejecutá `../python/bin/python -m pytest -n 0 tests/test_director_scenes*.py`. El contrato de archivos y la cámara se prueban siempre. Para correr también los casos de render instalá el Chromium de Playwright. Se decodifican los MP4 para comprobar duración, códec, etiquetas de color, imágenes, transiciones y ausencia de audio. En las pruebas de fondo se compara cada lado con `MATTE` en todos los cuadros a 192×144. Se admite un nivel de diferencia mediana por canal y hasta cuatro en un píxel por compresión y reescalado. Son tolerancias del kit, medidas sobre los clips de prueba. Para la valija se recorre cada cuadro al sacar y reponer las carpetas y al rebotar la tapa. Se comprueba que el cuerpo siga visible, que las carpetas se eleven y que ninguna figura llegue a la franja de 16 píxeles junto a los cuatro bordes del clip original.
