# Grabar por bloques

En escritorio o Lite, abrí un guion y elegí **Grabar por bloques**. Grabá con tu cámara. Reloop te muestra qué decir, las indicaciones de cámara y el avance. El lector no pide permisos de cámara ni de micrófono.

- **Revisar guion** recorre cada apertura con el cuerpo y el cierre. Marca siglas, términos del público, referencias como «esa carpeta» sin una mención anterior y pedidos de cierre que conviene revisar. También muestra datos por confirmar y recursos prometidos que faltan. Las señales son orientativas.
- **Siguiente** confirma la frase y busca la próxima pendiente. **Repetir** deja la frase actual pendiente y cuenta otro intento. En **Bloques** podés saltear una frase o volver a grabar una terminada. Después de la última, el recorrido vuelve a las que te saltaste.
- **Apoyos** reúne preparativos, imágenes que pide cada frase, archivos del guion, apertura recomendada y orden de grabación. Marcá lo que ya tenés o vinculá un video de la biblioteca al apoyo que corresponde. Desvincularlo vuelve a dejarlo pendiente y conserva el archivo original.
- **Guiones** abre los demás pendientes. Al terminar, también podés continuar con cualquiera de ellos. Cada uno conserva su propio avance.
- **Tomas** permite elegir los videos con voz y revisar qué frases aparecen, cuáles se repiten y qué cambió al decirlas. Elegí una toma para escucharla en contexto. **Probar encuadre vertical** muestra un recorte centrado a 9:16 y la proporción que quedaría visible. **Medir audio** indica el pico de la señal durante la reproducción cuando el navegador lo permite. Revisá el sonido y el encuadre a ojo y oído antes de decidir.

Al terminar, **Preparar edición** abre el pedido con el guion, las tomas y los apoyos vinculados. Revisá el material y el texto antes de confirmar. Podés volver a **Guiones** y seguir con otro sin mandar el pedido.

## Desde otro dispositivo

Abrí el mismo guion con el acceso de dueño de Reloop. El lector recupera el último avance confirmado al abrirse y al volver a la ventana. Si otro dispositivo se adelantó o la respuesta de un guardado se perdió, elegí **Actualizar avance** antes de seguir. Un guardado con una versión anterior se rechaza para evitar contar una toma dos veces.

Los enlaces directos los arma `recordingHref` en `recording-links.ts`. Usá `/preproduction?record=1#/g/<id>` en escritorio y `/lite/g/<id>?record=1` en Lite.

## Qué se guarda

El guion conserva sus marcas en `recording`. Una edición conserva las frases y los apoyos que se puedan identificar por texto y tipo, incluso si cambiaron de posición. Las frases nuevas o modificadas quedan pendientes. El documento guarda identificadores de videos, sin copiar ni recortar los originales. Los apoyos y las tomas con voz se vinculan por separado.

- `GET /api/preproduction` incluye el resumen opcional `recording` de cada guion con avance, bloque actual, apoyos pendientes, videos con voz y videos de apoyo.
- `GET /api/recording/:id` devuelve el recorrido y su versión. `POST` recibe esa versión y una acción de `RecordingCommand`. El estado «grabado» queda confirmado al completar todos los bloques hablados.
- `GET /api/recording/:id/takes` consulta únicamente los videos con voz vinculados. El resultado se comparte con Aprendizajes mediante `recordingTakesQuery`. La consulta no modifica el avance ni las preferencias.

Al guardar desde el kit, `tools/preproduction.py` usa la revisión de vocabulario local y envía solo las posiciones de los términos por explicar. El perfil y su diccionario se quedan en la computadora. Si editás las palabras en Reloop, las posiciones antiguas se descartan para evitar marcar otro término.

## Cómo leer las coincidencias

La comparación usa las transcripciones cargadas. Admite hasta un cambio por cada tres palabras del guion y separa frases con pausas de más de 0,6 segundos. Los tiempos corresponden a los segmentos de transcripción. Una paráfrasis amplia o una transcripción incorrecta pueden ocultar una coincidencia. Cuando falta una transcripción, el lector deja sin evaluar las frases que todavía no pudo ubicar.

Si una sustitución se repite en al menos dos momentos distintos, puede aparecer en **Tu forma de decirlo**. Los cambios que parecen cifras, fechas, negaciones o nombres se muestran para revisar en contexto. La detección es aproximada. Escuchá el material antes de aceptar una propuesta en **Aprendizajes**. Abrir el enlace no guarda una preferencia.

## Pruebas

Desde `reloop/`, con los ejecutables del kit en el PATH, corré `bun run test tests/app/recording-page.test.tsx tests/server/recording-session.test.ts tests/layout/recording.test.ts`. Cubren escritorio, Lite, cambios concurrentes, originales intactos, transcripciones, diseño en Chromium y una señal de audio de referencia.

Desde `tools/`, corré `../python/bin/python -m pytest -n 0 tests/test_recording_integration.py tests/test_preproduction_recording_command.py`. La integración usa una copia compilada con almacenamiento temporal y un puerto libre.
