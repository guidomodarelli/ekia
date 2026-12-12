# Qué comprueba la revisión automática

`review(output, report, words)` en `quality.py` compara el MP4, la evidencia de composición y mezcla, y las palabras del corte. Cada entrada de `issues` lleva código, gravedad, motivo y corrección. Un `error` requiere corregir la edición y volver a exportar. Un `warning` señala un punto para mirar o escuchar antes de decidir.

| Control | Evidencia y límites |
|---|---|
| Cuatro capas | Busca eventos de texto, gráfico, cámara y sonido. Comprueba el dibujo de texto y gráficos durante cada intervalo y la cantidad de efectos mezclados. Exige también `camera_motion: true`, la evidencia de movimiento de encuadre que registra el compositor. No reconstruye el zoom comparando el MP4 con el crudo. |
| Continuidad y sincronía | Comprueba cobertura de palabras y desfase de inicio mayor a un cuadro, respetando la anticipación de cámara y la salida del gráfico final. Detecta eventos cortados y movimientos de menos de tres cuadros. Mirá a velocidad real la suavidad entre planos y comprobá la transcripción de oído. |
| Legibilidad | Compara las cajas registradas con el área segura del formato y entre sí mientras coinciden en pantalla. Exige un alto mínimo del 2 % del lado corto y contraste de 4,5 a 1 entre los colores declarados de texto y fondo o trazo. La fórmula de luminancia relativa y la referencia de contraste provienen de [WCAG](https://www.w3.org/TR/WCAG22/#contrast-minimum). Es una guía de diseño. Verificá el fondo cambiante, las sombras y el tamaño efectivo en pantalla chica. |
| Saturación | Avisa ante tres gráficos o sonidos seguidos del mismo tipo y ante dos apariciones gráficas en menos de un segundo. Pueden ser repeticiones intencionales. Revisá si ayudan a seguir la explicación. |
| Mezcla | Compara los máximos relativos a la pista de voz con los [márgenes del mezclador](audio.md). Controla el pico de muestras de la mezcla y vuelve a medir el pico verdadero del archivo codificado con [ebur128](https://ffmpeg.org/ffmpeg-filters.html#ebur128-1). Rechaza silencio digital y picos finales desde 0 dBFS. No separa voz, música ni efectos ya mezclados en la fuente. |
| Exportación | Verifica video H.264 YUV 4:2:0, tamaño, fps, audio AAC e inicio y duración de ambas pistas con dos cuadros de tolerancia. Decodifica las dos pistas completas. [freezedetect](https://ffmpeg.org/ffmpeg-filters.html#freezedetect) avisa si la imagen reducida a 160 píxeles de ancho varía menos de −55 dB durante 1,5 s. Puede ser una placa o una pausa deliberada. |

Cada revisión vuelve a calcular `report["export"]` en memoria sin modificar el video. La misma pasada de decodificación registra la sonoridad integrada en `lufs` y el pico verdadero en `true_peak_dbtp`. Un valor `null` indica silencio para el pico o una medida de sonoridad que no supera la puerta de −70 LUFS. Si no se pudo medir, la sección queda vacía y se informa el error. Con una pista de audio original y una medición válida, salir del intervalo de −14 ± 2,5 LUFS genera un aviso. En videos sin audio original el nivel de los efectos por sí solo no representa la voz.

Los márgenes de tiempo, tamaño, densidad, audio y detección de congelamiento son criterios del kit. Un informe sin hallazgos requiere igualmente revisión audiovisual completa, con y sin audio, en pantalla grande y a tamaño de celular.

Desde `tools/`, ejecutá `python -m pytest -n 0 tests/test_editorial_quality.py` con el Python del kit. Las pruebas incluyen un MP4 truncado, otro congelado con pista muda y una edición con acciones sincronizadas. El MP4 temporal se genera y se comprueba con FFmpeg.
