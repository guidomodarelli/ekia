# Dirección y control de una edición

Para pasar de las grabaciones al MP4 revisado, empezá por la [edición autónoma](../director/usage.md). Podés darle una intención para el video. Si ya tenés un corte y un plan, aplicá la [configuración del render](#renderizar-un-corte-con-un-plan).

## Dirección desde el crudo

Desde la carpeta de trabajo, con el [Python del kit](../README.md), una edición de dos tomas con material de apoyo propio se puede pedir así.

```bash
~/ekia/python/bin/python ~/ekia/tools/auto_edit.py "2 Crudos/inicio.mov" "2 Crudos/demo.mp4" --assets "apoyos" --brief "Mostrar cómo se reserva un turno"
```

1. El director transcribe cada toma con voz, elige entre repeticiones y conserva el orden de los archivos. [Observa la imagen y mide la voz](../director/perception.md) del corte. Los gestos y las pausas ayudan a decidir cuándo mantener el plano.
2. A partir del relato, [elige la apertura, las palabras importantes y los apoyos](../director/direction.md). Contrasta cada frase con los [archivos autorizados](../director/library.md). Si el contenido y el [estilo o perfil](../director/profiles.md) lo permiten, también puede animar los estados de una [plantilla 3D](../director/scenes.md).
3. La [mezcla](../director/soundtrack.md) conserva la voz. Si detecta música en la grabación, evita agregar otro acompañamiento. La [inspección del MP4](../director/inspection.md) combina mediciones con una muestra visual y puede corregir y volver a exportar. El `.director.json` registra las decisiones y los controles de cada intento.
4. Para participar antes de exportar, agregá `--draft` y retomá con `finish` y la ruta devuelta. En ambos recorridos revisá la pieza completa sin sonido a tamaño celular y con sonido a pantalla completa. Prestá atención a gestos breves que pueden quedar entre los cuadros muestreados.

## Criterio para las cuatro capas

Definí qué tiene que entender, sentir o hacer la audiencia al final. Mirá el material, escuchá la toma y corregí la transcripción **del corte**. Marcá lo que necesita una demostración, lo que depende de una expresión de la persona y lo que necesita silencio. Para una cifra, por ejemplo, se puede acercar el plano al anticiparla, destacar el número cuando se oye y acompañar su aparición con un clic. Si la cifra ya aparece en una captura, preservá la captura en vez de taparla.

El mínimo de cada edición son texto animado, movimiento de cámara, gráfico animado y efecto sonoro. Las cuatro capas se distribuyen a lo largo de la pieza. La [referencia de Instagram](https://www.instagram.com/p/Dgno27LhR5h/) repite la misma frase para demostrar el proceso. A los 0 s aparece el crudo, a los 3 s el texto con énfasis, a los 6 s el nuevo encuadre, a los 8 s los íconos y hacia los 10 s se oyen los acentos de sonido. La repetición, el fondo de papel y los logos pertenecen a la demostración.

## Renderizar un corte con un plan

1. Trabajá sobre una copia. Seleccioná las tomas y el orden, hacé los cortes y transcribí el resultado. En una entrevista conservá las respuestas y pausas que cambian el sentido. Si hay varios micrófonos, comprobá sincronía al principio y al final. En un proyecto de Premiere, [podcast](../podcast/README.md) permite examinar y corregir el desfase en otra copia.
2. Elegí encuadre y estilo. Revisá en particular los cambios de orientación. Si el recorte centrado pierde una cara, un dato o una demostración, prepará el reencuadre de ese plano antes de usarlo. Poné la estética en el estilo, las preferencias individuales en el perfil y los acentos de esta pieza en las indicaciones del plan. Un estilo nuevo que usa `reel.py` hereda el flujo completo. Un motor propio debe aportar las cuatro capas en su lenguaje visual y comprobarlas antes de entregar.
3. Guardá la configuración junto al proyecto. Usá rutas relativas a la carpeta desde la que ejecutás el comando o rutas absolutas. Ejemplo para una toma cuyo primer enunciado termina con el tercer término «listo».

```json
{
  "input": "corte.mp4",
  "words": "corte.words.json",
  "output": "explicacion_v1.mp4",
  "format": "horizontal",
  "editorial": {
    "style": {"strength": 0.55},
    "profile": {"gap": 4},
    "emotion": "calm",
    "cues": [
      {"word_index": 2, "intent": "result", "reason": "Se confirma que el archivo quedó listo"}
    ]
  }
}
```

4. Ejecutá `~/ekia/python/bin/python ~/ekia/tools/reel.py config.json` (Windows, con el Python y las rutas de [Herramientas](../README.md)). Para transcribir automáticamente, omití `words`. Para una pieza vertical, usá `vertical`. Controlá la transcripción automática antes de publicar, en especial nombres, cifras y negaciones.
5. Leé el plan y los avisos en `explicacion_v1.editorial.json`. Revisá el MP4 completo primero sin sonido a tamaño celular y luego con sonido a pantalla completa. Repetí con auriculares y con el altavoz del dispositivo de destino. Confirmá que la interfaz real no tape información. Anotá cada problema con tiempo, corrección y resultado. Generá otra versión y volvé a mirar la unión con el plano siguiente.

## Decisiones de montaje

| Momento | Recurso | Qué revisar |
|---|---|---|
| Apertura | Presentar pregunta, consecuencia o demostración. Un golpe breve puede anunciar un cambio. | En el primer plano se entiende la promesa aun en silencio. El desarrollo la cumple. |
| Pausa o repetición | Acortar la vacilación con un corte directo o salto visible. Mantener una pausa que cambia el sentido. | Escuchar consonantes a ambos lados y el ruido de fondo. Mirar manos y posición de la cabeza. |
| Cambio de interlocutor | Adelantar el audio siguiente con un corte J o mantener la voz anterior sobre la reacción con un corte L. | Se entiende quién habla. La reacción corresponde al momento. |
| Proceso o tutorial | Mostrar la acción con material de apoyo. Unir dos tomas por posición, gesto o forma. | Se puede seguir el objeto o cursor y leer el resultado antes de pasar de plano. |
| Contraste o giro | Cambiar de escala, gráfico, ambiente o ritmo cuando cambia la idea. | El cambio dirige la mirada. Si distrae, reducir la intensidad o marcar descanso. |
| Cierre | Recuperar la promesa inicial, dejar terminar el gesto, la frase y la cola sonora. | La siguiente acción se entiende y tiene tiempo en pantalla. |

Estos son criterios de montaje para preparar el corte. El render trabaja sobre una línea de tiempo ya montada. [Adobe sobre cortes](https://www.adobe.com/creativecloud/video/post-production/cuts-in-film), [J y L en Premiere](https://helpx.adobe.com/ca/premiere/desktop/edit-projects/trim-clips/perform-j-cuts-and-l-cuts.html) y [Frame.io sobre edición y B-roll](https://blog.frame.io/2023/03/16/essential-editing-techniques-for-any-editor/) explican las técnicas. Un [estudio de seguimiento ocular](https://pmc.ncbi.nlm.nih.gov/articles/PMC5502321/) observó que la tarea del espectador influye en la búsqueda de continuidad tras un corte. Por eso conviene comprobar la dirección de la mirada en el montaje real.

## Formatos y entrega

- **Reels, TikTok y anuncios.** Partí de 9:16 y preservá espacio para botones y descripción. [Meta](https://business.secure.facebook.com/business/learn/video/reels-best-practices) y [TikTok](https://ads.tiktok.com/resources/help/article/creative-best-practices) recomiendan vertical, audio y zonas seguras para anuncios. El espacio varía con la [descripción y los componentes del anuncio](https://ads.tiktok.com/resources/help/article/tiktok-interactive-add-on-download-card-ad-specifications?lang=en). Los márgenes del kit son una plantilla de trabajo. Comprobá la vista previa real, también con texto largo.
- **Shorts.** [YouTube](https://support.google.com/youtube/answer/15424877?hl=es) admite Shorts verticales o cuadrados de hasta tres minutos para las subidas actuales. Seleccioná vertical en el kit. En piezas de más de un minuto revisá los derechos de música antes de exportar.
- **Horizontal, entrevista y tutorial.** Usá 16:9 para mantener el contexto de un diálogo o una captura. Reservá el centro de atención para quien responde o el control que cambia. El texto necesita espacio libre y el plano debe quedar quieto mientras se lee.
- **Podcast.** Priorizá inteligibilidad, consistencia entre micrófonos y continuidad de ambiente. Para la entrega de audio independiente [Apple Podcasts](https://podcasters.apple.com/support/893-audio-requirements) recomienda −16 LKFS ±1 y pico verdadero de hasta −1 dBFS. Prepará ese máster aparte del video.
- **Exportación.** [YouTube](https://support.google.com/youtube/answer/1722171?hl=es) recomienda MP4, H.264 progresivo, AAC a 48 kHz, conservar los cuadros por segundo de origen y BT.709 para SDR. Revisá bordes finos, bandas en degradados, sincronía y duración tras comprimir. El flujo a 25 fps del kit requiere mirar especialmente los paneos de fuentes de 30 o 60 fps.

## Evidencia, decisiones y límites

La [guía de subtítulos del W3C](https://www.w3.org/WAI/media/av/captions/) incluye sonidos significativos e identificación de hablantes. Si hay varias voces o sonidos que aportan información, prepará también subtítulos accesibles con esos datos. La transcripción de palabras por sí sola puede perderlos. Contrastá la segmentación con la [guía de español de Netflix](https://partnerhelp.netflixstudios.com/hc/en-us/articles/217349997-Spanish-Latin-America-Spain-Timed-Text-Style-Guide). Las reglas de entrega de una plataforma no fijan la velocidad adecuada de toda tipografía animada.

Usá [seguimiento de máscaras](https://helpx.adobe.com/after-effects/desktop/animate-in-after-effects/track-mask/rigid-mask-tracking.html) para oclusiones y revisá el contorno cuando el sujeto sale de cuadro. Si el mensaje depende del volumen o la distancia, planificá [cámara 3D, punto de interés y profundidad de campo](https://helpx.adobe.com/after-effects/desktop/work-with-layers/camera-layer/cameras-lights-points-interest.html) en la composición de apoyo. Para igualar planos medí exposición y balance antes del acabado creativo, como práctica de [corrección de color de DaVinci Resolve](https://www.blackmagicdesign.com/products/davinciresolve/training). Son tareas de preparación cuando el motor elegido carece de esas herramientas.

Los tiempos, intensidades, símbolos y márgenes son decisiones del producto. La mejora de retención es una hipótesis. Para evaluarla, compará variantes con el mismo mensaje, duración y público cambiando una cosa por vez. Examiná [picos y caídas de retención](https://support.google.com/youtube/answer/9314415?hl=es) en el segundo de cada acento. Una repetición puede indicar interés o confusión. Verificá ambas posibilidades antes de convertir una elección creativa en regla.

## Auditoría y pruebas con material real

En la revisión de partida (`5133a24`), `tools/reel.py` recortaba al centro a 1080×1920, mantenía el gancho, almacenaba una imagen de cuadro completo por palabra distinta y copiaba la pista de entrada a AAC sin mezcla editorial. El kit ya ofrecía transcripción y control de duración. Los estilos con motor propio disponían de sus propios recursos de movimiento y audio. La revisión detectó que el control de entrega dependía del motor y que faltaba un criterio común para las cuatro capas.

Las responsabilidades y sus comprobaciones están en [plan por frase](plan.md), [composición y planos de apoyo](visual.md), [mezcla](audio.md) y [control del MP4](quality.md). Los estilos que generan sus propios planos conservan su estética. En la carpeta de trabajo, el verificador usa el informe del kit o, en el estilo kinético, los registros de cámara, cajas de tinta y efectos.

Durante la integración se renderizó dos veces el mismo material, con el motor de partida y con la edición nueva. La medición se hizo sobre los MP4 decodificados con FFmpeg. Los valores son observaciones de estas muestras, sin extrapolación a otros contenidos.

| Muestra | Antes | Después | Qué se revisó |
|---|---|---|---|
| Apertura de la referencia, 2,4 s | −14,2 LUFS | −14,0 LUFS | Caja de texto, acercamiento y advertencia sincronizada con un impacto. |
| Explicación a cámara, 8,6 s | −40,7 LUFS | −14,5 LUFS | El énfasis pasó de un círculo suelto a un trazo ligado a la palabra. El título se retira al terminar la primera frase. |
| Toma HLG, 6,1 s | −40,8 LUFS, altas luces lavadas | −14,3 LUFS, SDR | Se ajustó la conversión y se volvió a mirar el detalle de piel. |
| [Video educativo del W3C](https://www.w3.org/WAI/videos/standards-and-benefits/), 9,16 s | −18,0 LUFS, recorte vertical que dejaba a un participante casi fuera del cuadro | −15,0 LUFS, horizontal | Conservación del plano y lectura sobre un teléfono blanco. La pista ya contenía música. |
| Edición completa, 41,5 s | Una sola toma de salida sin efectos agregados por el motor público | 122 palabras, 13 efectos sonoros, −14,5 LUFS, pico −2,0 dBTP | Seis planos de apoyo, salida y retorno a cámara, 22 tramos de voz y cierre completo. Se conservó una pausa expresiva de 0,41 s. |

También se comprobó que el control agregado al motor kinético dejara intacta la imagen del proyecto de referencia. La comparación de los 1.037 cuadros dio SSIM 1. Se reprodujeron los videos en Chrome a 390×844 sin sonido y 1920×1080 con sonido, se escucharon las mezclas y se revisaron hojas de cuadros. Las pruebas de navegador usan ventanas simuladas. La escucha en un teléfono físico y la vista previa de la aplicación de destino son controles de publicación independientes.

Para repetir la parte automatizada, desde `tools/` usá `../python/bin/python -m pytest tests/test_editorial_*.py tests/test_reel_render.py tests/test_b_roll.py`. Los tests generan medios locales. Los videos, transcripciones y configuraciones personales quedan fuera del repositorio público.
