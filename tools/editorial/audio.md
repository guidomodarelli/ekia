# Cómo se decide y se verifica el sonido

El plan marca un gesto y su motivo. La mezcla usa ese tiempo, la duración y la intensidad del gesto para generar la señal. La voz del video sigue en primer plano. Para sumar música, pasá `"music": "tema.wav"` en el JSON de `reel.py`. Elegí una pista con permiso para ese uso y un inicio y un final que empalmen si dura menos que el video. Se repite y se funde en los extremos del video. Para conservar silencios, dejá la música fuera o prepará una pista que ya los tenga.

## Dirección de sonido

- Al confirmar una acción, un clic corto ayuda a localizar el cambio. Un pop con altura ascendente puede marcar la aparición de un objeto. Reservá el impacto descendente para una consecuencia importante. Su armónico permite reconocerlo también en un parlante chico.
- Para un desplazamiento, el soplido mezcla ruido suavizado y un barrido tonal ascendente. Empieza y termina en silencio. Para anticipar una revelación con una subida larga (*riser*), buscá una progresión en la pista y alineá su resolución con el corte. El sintetizador trabaja con los cuatro gestos anteriores.
- Si dos sonidos compiten por el mismo instante, escuchá primero la combinación sin música. Elegí qué aporta cada uno. Las [capas de estos efectos de movimiento](https://www.asoundeffect.com/wp-content/uploads/2024/10/00_Cinematic-Nightmares-Whooshes-Vol.1_Layers_Metadata.pdf) ilustran cómo distinguir ataque, cuerpo y salida. Las señales del motor se sintetizan localmente.
- Para una explicación, probá un acompañamiento sin letra y con pocos ataques. Para un giro, probá una pausa antes de la revelación. Son hipótesis creativas que hay que escuchar con la voz de cada persona. [Walter Murch describe su uso del silencio como contraste](https://www.filmsound.org/murch/interview-with-walter-murch.htm).

## Mezcla implementada

El flujo anterior copiaba el audio de entrada a AAC. Ahora `mix_audio` en `audio.py` toma la primera pista como diálogo. Si ya incluye música o ambiente, también influyen en la medición. Para una mezcla controlable, entregá la voz y la música por separado. Un video sin pista admite efectos y música.

1. Se aplica compresión moderada con ataque de 8 ms, recuperación de 180 ms y relación 2,5 a 1. Evitá una ecualización fija para todas las voces. Escuchá si hay resonancias, siseo o retumbe y corregí el problema en la toma antes de mezclar. [iZotope detalla el flujo de posproducción de diálogos, ambiente, música y efectos](https://izotope.com/community/blog/mixing-audio-for-video-part-2-audio-post-production-workflows).
2. Se mide la sonoridad integrada con el filtro `ebur128` de [FFmpeg](https://www.ffmpeg.org/ffmpeg-filters.html#ebur128-1) y se ajusta la ganancia hacia −14 LUFS antes de limitar. El silencio y los tramos que no llegan a la ventana de medición conservan la ganancia de salida del compresor. El limitador compensa su retardo. El objetivo y el techo de muestras de −2,5 dBFS son decisiones locales para dejar margen al codificar. La sonoridad final depende del contenido.
3. Por cada 100 ms, se suman los efectos coincidentes y se protege la voz. Cuando el original supera −44 dBFS RMS, el pico de los efectos se limita a 9 dB por debajo de ese RMS y la música queda al menos 15 dB por debajo en RMS. La pista musical parte con −18 dB de ganancia y baja otros 9 dB al entrar la voz. Las rampas anticipan el cambio una ventana para evitar saltos. [Adobe explica cómo ajustar sensibilidad, atenuación y fundidos del ducking](https://helpx.adobe.com/premiere/desktop/add-audio-effects/adjust-volume-and-levels/automatically-duck-audio.html).
4. El resultado intermedio es un WAV estéreo PCM de 16 bits a 48 kHz. En `audio` del informe, `sfx_over_voice_db` y `music_over_voice_db` son los peores cocientes RMS por ventana activa. Si no se superponen, quedan en `null`. `peak_dbfs` es el pico de muestras previo a codificar, con un piso de −120 para silencio.

## Pruebas y escucha

Desde `tools/`, ejecutá `python -m pytest -n 0 tests/test_editorial_audio.py`. Las pruebas usan FFmpeg real y separan voz y música por frecuencia para comprobar la bajada y la recuperación. También prueban una toma débil, efectos simultáneos, música ausente y video mudo.

En el archivo **final**, medí de nuevo con `ffmpeg -hide_banner -i salida.mp4 -vn -af ebur128=peak=true -f null -`. Contrastá la sonoridad integrada y el pico real tras AAC con los valores de entrega. Escuchá toda la pieza con auriculares y con el parlante del celular. Comprobá consonantes, sincronía de cada gesto, continuidad de los fondos y recuperación de la música en pausas. Si un acento distrae, bajá su intensidad en el plan y repetí la escucha.
