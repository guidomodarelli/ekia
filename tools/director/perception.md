# Observar la toma y medir la voz

`observe(model, video, words, duration)` recibe el video ya cortado, su transcripción por palabra y la duración en segundos. Devuelve dos partes independientes. El avance opcional `progress` recibe mensajes en español. El modelo corre [en la misma computadora](runtime.md).

## Imagen

La consulta visual recibe solamente la hoja de cuadros e instrucciones de observación. El guion, el catálogo, las preferencias y las rutas de archivos se mantienen fuera del pedido. Así se evita sugerir que se ve un objeto mencionado en el relato. El resultado describe el entorno y la acción en `visual.summary`, los gestos en `visual.performance` y la posición del sujeto y el espacio disponible en `visual.framing`.

`contact_sheet(video, duration, times=None)` devuelve los bytes de un JPEG. Por defecto toma el centro de doce intervalos iguales. Para inspeccionar momentos concretos, pasá una lista de segundos desde cero y anteriores al final de la pieza. Se ordenan y se busca la imagen que ya se estaba mostrando en cada instante. El último cuadro conserva su intervalo visible. Las imágenes van de izquierda a derecha y de arriba abajo, con las proporciones de exhibición de la fuente.

Son observaciones de una muestra. Un gesto breve entre dos muestras puede faltar, y el modelo puede confundir objetos u omitir cambios. No deduzcas intención, identidad ni emociones como hechos a partir de estos campos. Para revisar un acento, pedí también cuadros inmediatamente antes y después de ese instante.

## Voz

El campo `voice` combina los tiempos del corte con mediciones de la primera pista, convertida a mono a 16 kHz y alineada al inicio del video. No se normaliza antes de medir.

- `has_audio` indica si hay pista. Una pista musical también cuenta.
- `pace` mide palabras por segundo sobre la duración completa. `pauses` registra silencios de transcripción de al menos 0,45 s entre palabras. Cada elemento contiene el índice desde cero de la palabra previa (`after_word`) y la separación en segundos (`seconds`). Puede haber otros sonidos en esas pausas.
- `levels_dbfs` registra el nivel RMS por palabra y `pitch_hz` la mediana de las estimaciones periódicas de tono en ventanas de 50 ms. El rango de búsqueda es de 70 a 420 Hz. Una medición ausente o poco definida se guarda como `null`. Las listas mantienen los índices del corte.
- `emphasis` propone los índices con una subida de nivel de al menos 3 dB o un aumento de tono del 22 % sin caída de nivel respecto de la mediana local, hasta cuatro palabras por lado. Son criterios de edición ajustables en `prosody.py`. Un artículo puede sonar fuerte sin ser la palabra clave. El director considera además el mensaje.

Sin palabras, las listas quedan vacías. Sin pista, tampoco se crean acentos. Si el original ya incluye música, los niveles y los tonos pueden reflejarla. Conservá la voz aislada cuando esté disponible.

## Comprobación

Desde `tools/` usá `../python/bin/python -m pytest -n 0 tests/test_director_perception.py`. Las pruebas generan video y audio con FFmpeg, incluyendo un corte de color, un plano de un solo cuadro, vocales sintéticas de tono y amplitud conocidos, silencio y audio con inicio demorado. No descargan el modelo. Para la comprobación local se usaron también cortes reales verticales y horizontales con el modelo del kit.
