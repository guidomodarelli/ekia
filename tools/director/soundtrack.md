# Música y diseño sonoro del director

Al terminar una edición, el director interpreta el ritmo de la voz y el tono del plan. Respeta `--music` y `--no-music` antes de considerar una selección automática. Cuando la elección es automática, `choose_music` registra en el informe la pista y el motivo. El resultado puede ser silencio musical.

## Decisión de acompañamiento

1. Se evita agregar música cuando la persona la desactivó, cuando el pedido requiere silencio o cuando el clip dura menos de 1,5 s. Se conservan la pista de origen y los efectos sincronizados.
2. Se revisan hasta tres muestras de diez segundos al principio, a la mitad y al final del corte. Si no hay diálogo y ya suena algo, se conserva ese audio. Con diálogo se buscan notas sostenidas simultáneas y energía tonal en los huecos entre palabras. Si la grabación parece contener música, se evita la superposición.
3. El director usa la primera pista del catálogo de la persona que coincide con el tono de la pieza. El [catálogo de cada perfil](profiles.md) actúa como lista de archivos autorizados. Al incorporarlos, comprobá los permisos para su destino y que puedan repetirse si son breves.
4. Cuando no hay una pista adecuada, se sintetiza localmente una base estéreo original. El piano eléctrico y el bajo acompañan el tono tranquilo. En el neutro y el urgente se suman pulsos y percusión. La velocidad de habla ajusta la cantidad de compases, los últimos acordes resuelven en la tónica y el acompañamiento tiene exactamente la cantidad de muestras del corte. Cada archivo nuevo queda en la carpeta de ese intento, sin descargas ni muestras ajenas.

La detección de música es una estimación acústica. Un sonido de ambiente sostenido puede provocar un falso positivo. Una melodía tapada por la voz o fuera de las muestras analizadas puede pasar inadvertida. El sistema conserva el audio de la toma y no intenta separar una pista mezclada.

## Nivel de mezcla

En el modo autónomo, la preferencia `music_level_db` vale por defecto −20 dB. Se admiten valores de −40 a −18. Cuando se agrega una canción, se mide con [EBU R128 de FFmpeg](https://ffmpeg.org/ffmpeg-filters.html#ebur128-1) y se ajusta en la [mezcla por ventanas](../editorial/audio.md). El formato estéreo se fija antes de medir y comprimir para respetar la misma referencia en ambas pasadas. El nivel indica el objetivo relativo a la voz durante sus intervenciones. El valor medido varía por las rampas, la dinámica y el limitador. Durante una pausa la música puede recuperar hasta 9 dB. Si la fuente carece de audio o está en silencio, el valor indica el objetivo de la música sola en LUFS. Así un clic aislado conserva su nivel.

El estilo kinético conserva su mezclador. Se usa el mismo nivel por persona con su medición de las partes fuertes. Los acentos de palabra tienen prioridad, después se usan efectos de entrada y cambio de objeto y por último los de corte. Los movimientos cercanos comparten el acento dentro de una ventana de 120 ms. En cortes rápidos se usan sonidos más cortos y se evita repetir un barrido en todas las uniones.

Las preferencias de nivel y los umbrales de detección son decisiones de diseño que se probaron con grabaciones reales y tonos de control. Cada edición se evalúa en su archivo final. El modo previo de `reel.py` mantiene la mezcla histórica cuando se omite `music_level_db`.

## Verificación

Desde `tools/`, ejecutá `../python/bin/python -m pytest -n 0 tests/test_director_soundtrack.py tests/test_editorial_audio.py`. En Slate se verifica el patrón de cortes con las pruebas de `styles/kinetic/tests/test_automatic.py`.
