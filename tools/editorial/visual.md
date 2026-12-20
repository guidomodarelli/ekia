# Dirección visual del render de EKIA

El recorrido de [reel.py](../reel.py) recibe una toma o montaje terminado y la transcripción de ese mismo corte. Convierte el [plan por frase](plan.md) en gestos de cámara, texto y dibujo sobre el video. [El informe](README.md) conserva tiempos, cajas y problemas de cada entrega. Las decisiones que siguen describen el estilo del render incluido en el kit. Los demás estilos pueden resolver el mismo propósito con otros recursos.

## Capas animadas

Con [HyperFrames](../hyperframes/README.md) disponible, GSAP anima gancho, subtítulos y gráficos en una misma línea de tiempo. Los subtítulos sin caja usan SVG con la fuente local y la línea de base que midió Pillow. El gancho, los textos con caja y los íconos conservan su dibujo original. Python sigue a cargo del encuadre, las zonas seguras, el subrayado ligado a la palabra y la mezcla de píxeles. El informe guarda el motor en `overlay_engine`.

Para editar sin navegador usá `EKIA_HYPERFRAMES=off` y `--graphics 2d` con el director. El render base vuelve a Pillow. Un fallo durante la animación detiene la entrega para evitar cambios inadvertidos de estilo.

## Exportación del MP4

La codificación del video es independiente del dibujo de las capas. Con `EKIA_VIDEO_ENCODER=auto`, el kit busca un codificador H.264 compatible. Si falla la codificación por hardware, reinicia la composición desde el primer cuadro con la CPU y conserva la mezcla de audio. El informe `.editorial.json` guarda en `video_encoder` el codificador usado y en `boxes` solo las mediciones del intento final.

El modo automático es el predeterminado. En piezas de 8 segundos o más prueba 40 cuadros del video a partir del primer tercio. Compara libx264 con los motores que puede iniciar FFmpeg en ese equipo. En Linux busca VAAPI por dispositivo y NVENC, en macOS usa VideoToolbox y en Windows prueba NVENC, AMF y Quick Sync. Una prueba fallida o incompleta deja disponible la CPU.

Para elegir hardware, la muestra debe codificarse al menos un 15 % más rápido, recuperar el tiempo de la prueba en la proyección del video completo, perder como máximo 0,005 de similitud estructural (SSIM) frente a libx264 y pesar como máximo un 15 % más. La muestra estima el resultado sobre el material de entrada. Las capas animadas y el audio se componen aparte y el tiempo total puede variar. Para clips más cortos o CRF 0 se usa libx264 directamente.

Usá `EKIA_VIDEO_ENCODER=cpu` para elegir `libx264` directamente. Ambos modos entregan video SDR Rec. 709 en YUV 4:2:0 y audio AAC. La configuración de HyperFrames sigue controlando únicamente la composición visual.

## Qué se ve y por qué

- **Abrir y ceder el plano.** El gancho entra por escala y opacidad, y se retira al primer cierre de oración o a los cuatro segundos, lo que ocurra primero. Sin voz ni transcripción se mantiene como título durante la pieza. Para una entrada sin pista de audio alcanza con indicar `hook`. Si la pista contiene música sin palabras, pasá un archivo `words` con `[]`.
- **Mostrar la palabra a tiempo.** Se conserva Poppins Medium, el énfasis Bold del título y su barra de color. `hook_y` y `sub_y` indican centros preferidos en píxeles. El texto se ajusta al área disponible y se mantiene el contorno oscuro sobre imagen en movimiento. Los estilos con `boxed` o `sub_boxed` usan la caja elegida. Una línea demasiado larga para el mínimo de 38 px requiere dividir o acortar el gancho. Nunca acortes lo que la persona dijo para hacerlo entrar.
- **Dar tiempo de lectura.** El subtítulo aparece con la voz. Si una palabra dura menos de 0,2 segundos, puede seguir visible hasta completar cinco cuadros a 25 fps. Si entonces quedaría un hueco de menos de 0,2 segundos, se sostiene hasta la palabra siguiente o el fin del video. Cuando el habla es más rápida, siempre tiene prioridad la entrada a tiempo de la próxima palabra. Las cajas del informe registran la permanencia visual. La transcripción y los eventos del plan conservan los tiempos originales. El umbral es un criterio de edición compartido con la [revisión kinética](../director/inspection.md).
- **Un solo foco.** La indicación `focus` del plan genera el gesto `underline`. El subrayado automático se anima dentro del tiempo en pantalla de la palabra elegida, aunque el plan haya anticipado el acento cerca del final. Cuando sólo caben uno o dos cuadros, la línea se muestra completa y fija junto con la palabra. El manual sigue el ancho de la palabra activa. Al cambiar la palabra se registra otro intervalo de dibujo. En pausas conserva la última posición hasta salir. Con un título sin voz sigue al título. La cruz, el tilde y la flecha señalan advertencia, resolución y acción. Los trazos llevan contraste y forma propios para distinguirlos aun sin percibir el color.
- **Acercar sin temblores.** La cámara cambia de escala antes de componer el texto. `push` llega al máximo al 35 % del gesto y vuelve con calma. `pull` prepara el acercamiento hasta el 65 % y sale más rápido. Ambos terminan en el encuadre original. El recorte bicúbico admite coordenadas fraccionarias. La amplitud máxima es 13 % multiplicada por `strength`. La suavidad y los tiempos son elecciones de diseño inspiradas en las [curvas de velocidad de After Effects](https://helpx.adobe.com/after-effects/desktop/animate-in-after-effects/speed-between-keyframes/speed.html).
- **Conservar los rótulos de origen.** Al iniciar un gesto, [la cámara](camera.py) busca bordes de alto contraste que permanezcan en los mismos píxeles durante tres cuadros, dentro del 12,5 % de cada esquina. Si encuentra varios, mantiene como punto fijo la esquina con más evidencia horizontal y vertical. El anclaje dura todo el gesto, incluso si aparece otra gráfica, para evitar saltos. Sin evidencia suficiente conserva el centro. Los planos de apoyo ya tienen márgenes calculados para un zoom centrado. Al volver a la toma se evalúan sus propias esquinas. Estos umbrales son decisiones de diseño. Comprobá las gráficas tenues, en movimiento o situadas en extremos opuestos porque la cámara sólo puede privilegiar un punto.
- **Respetar la composición.** `vertical` entrega 1080×1920 y `horizontal` entrega 1920×1080. El ajuste inicial llena el destino y recorta al centro. Si la persona está a un costado, prepará el plano con ese encuadre antes de editar. [Geometría](geometry.py) reserva en vertical 130 px a cada lado, los primeros 215 px, el espacio desde y=1460 y los botones desde x=845, y=900. Son medidas de una vista de Reels, sujetas a cambios de dispositivo e interfaz. En horizontal se usa una reserva editorial de 5 %.

El [metaanálisis sobre materiales educativos](https://eric.ed.gov/?id=EJ1338120) aporta evidencia sobre señalización y cercanía temporal y espacial entre palabra e imagen. Es una razón para acercar el trazo al concepto en tutoriales. La retención en redes requiere medir cada pieza. Al preparar subtítulos por frases, contrastá el montaje con los criterios de segmentación y regionalismos de la [guía en español de Netflix](https://partnerhelp.netflixstudios.com/hc/en-us/articles/217349997-Spanish-Latin-America-Spain-Timed-Text-Style-Guide). El estilo palabra por palabra exige comprobar aparte la lectura a velocidad real. Para el contraste se toma como referencia [WCAG 2.2, criterio 1.4.3](https://www.w3.org/TR/WCAG22/#contrast-minimum). El control de colores de texto y contorno debe complementarse mirando el material comprimido sobre fondos claros y oscuros.

## Movimiento, profundidad y continuidad

Los [doce principios de animación](https://www.adobe.com/creativecloud/animation/discover/principles-of-animation.html) sirven como preguntas de revisión. Cada escena puede necesitar sólo algunos.

| Principios | Decisión y prueba |
| --- | --- |
| Puesta en escena y atractivo | Identificá la idea a primera vista. Dejá aire en la dirección de la mirada y quitá adornos que compitan con el mensaje. |
| Anticipación y ritmo | La cámara puede preparar el acento. El sonido y la figura deben llegar con la palabra. Mirá la unión al corte siguiente. |
| Aceleración y desaceleración, arcos | Revisá la trayectoria cuadro por cuadro. Para un objeto lanzado trazá un arco, para una etiqueta de lectura priorizá estabilidad. |
| Compresión y estiramiento, exageración | En animaciones expresivas, reservá la deformación para objetos. El motor conserva las proporciones de texto y rostro. |
| Acción directa o pose a pose, dibujo sólido | Para explicar un mecanismo, fijá primero posiciones de inicio y fin y verificá perspectiva, escala y silueta durante la transición. |
| Continuación y superposición, acción secundaria | Dejá terminar el gesto antes del próximo énfasis. Evitá que un movimiento accesorio tape la información principal. |

Para una transformación 2D mantené el punto de anclaje y la identidad del objeto. En 3D usá profundidad de campo cuando la distancia entre objetos explique la escena. El desenfoque de movimiento puede suavizar objetos rápidos, pero revisá la legibilidad de números y letras. Una [máscara con seguimiento](https://helpx.adobe.com/after-effects/using/rigid-mask-tracking.html) necesita comprobación en cada oclusión. Son indicaciones para preparar material de apoyo. El compositor integrado usa trazos 2D, recorte con anclaje y capas RGBA. No genera escenas 3D ni rastrea caras.

## Color, memoria y verificación

[La gestión de color](https://helpx.adobe.com/premiere/desktop/correct-color/set-up-color-management/how-color-management-works.html) distingue convertir los valores de imagen de etiquetar el archivo. En las entradas marcadas HLG o PQ el kit usa [zscale](https://ffmpeg.org/ffmpeg-filters.html#zscale) para trabajar en luz lineal y [tonemap](https://ffmpeg.org/ffmpeg-filters.html#tonemap) con Mobius para comprimir luces antes de componer en SDR. El parámetro de luminancia nominal es 600 para HLG y 100 para PQ. Son elecciones del kit. En una toma HLG, 100 aplanaba luces de piel y pared. Se compararon 203, 400, 600, 800 y 1000 sobre el mismo cuadro. Con 600 se distinguieron mejor piel y pared manteniendo detalle en las sombras. Para PQ queda pendiente la evaluación con una toma real. Si falta la etiqueta HDR comprobá la fuente antes de procesar.

La salida es H.264 SDR Rec.709, 25 fps, YUV 4:2:0 y AAC estéreo. El compositor anticipa dos cuadros para reconocer rótulos, mantiene las imágenes de los eventos en curso y reutiliza hasta 16 fuentes y cuatro dibujos. Para validar con FFmpeg y Pillow desde `tools/`, ejecutá `python -m pytest -n 0 tests/test_reel_render.py tests/test_camera_corners.py`. Las pruebas miden desplazamiento sobre una marca fija, márgenes de un rótulo durante el acercamiento y el regreso, trazos visibles, tiempo del título, separación de dos luces HLG, salida sin pista original y rechazo de superposiciones. Mirá también cada exportación con y sin audio, a pantalla completa y al tamaño de un teléfono. Confirmá que el texto sigue legible al moverse el fondo, el gesto señala lo correcto y el rostro queda libre durante todo el acercamiento.

## Material de apoyo con la voz continua

Si una frase necesita una demostración, anotá el instante en la transcripción del corte y elegí una captura o un video propio con el detalle que la explica. Como orienta [Adobe para la selección de planos de apoyo](https://www.adobe.com/creativecloud/video/discover/b-roll.html), conviene decidir al preparar el guion qué se verá en esos instantes. En una entrevista podés mostrar el objeto que la persona menciona y volver a su cara cuando cuente qué le pasó.

En el JSON de `reel.py`, agregá `b_roll` junto a `input` y `output`. Para mostrar primero un ajuste y después cómo se usa en una pieza de más de seis segundos, la parte nueva sería

```json
{
  "b_roll": [
    {"start": 1.2, "end": 3.0, "path": "captura.png"},
    {"start": 3.0, "end": 5.8, "path": "demostracion.mp4"}
  ]
}
```

- Las rutas son locales y relativas al directorio de ejecución o absolutas. El kit acepta imágenes fijas PNG, JPEG y WebP, y clips que FFmpeg pueda decodificar y cuya pista de video tenga duración medible. Cada clip arranca en su primer cuadro, debe alcanzar para todo el intervalo y se usa sin su audio. Las entradas y los archivos de salida se validan por ruta y archivo para proteger los originales.
- Los intervalos se indican en segundos de la pieza editada, en orden y sin superponerse. Se muestra el apoyo en los cuadros con `start ≤ tiempo < end`. En la toma principal avanza el mismo tiempo, incluida su voz. Al llegar a `end` se recupera el cuadro que corresponde al audio.
- El recurso se ajusta al lienzo con su proporción original y márgenes oscuros. Se reserva espacio para el gancho, subtítulos, señales y recorrido de cámara. Primero se cambia el plano, luego se aplica el zoom y por último se dibujan las capas tipográficas. El informe marca `camera_motion` cuando el recorte de algún cuadro desplaza el encuadre al menos un píxel por lado. Una imagen lisa puede seguir pareciendo estática. Comprobá el movimiento en la escena real.
- En el teléfono, verificá que se lea también **lo que aparece dentro del recurso**. Un panel completo o una captura con letra chica pueden entrar enteros y seguir siendo ilegibles. Prepará un acercamiento al detalle útil antes de componer. Si el contenido se pierde, cambiá el recurso.

Desde `tools/`, `python -m pytest -n 0 tests/test_b_roll.py` comprueba imagen, clip, audio, proporciones, retorno a la toma, tiempos, archivos inválidos y protección de entradas. La prueba usa dos tonos diferentes para detectar si se cuela el sonido del video de apoyo.
