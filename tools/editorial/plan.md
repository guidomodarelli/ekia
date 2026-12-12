# Dirigir una edición desde la transcripción

El planificador recibe la transcripción del **corte que se va a renderizar**. Devuelve una lista ordenada de eventos con la capa, el efecto, su motivo, la intensidad relativa y sus tiempos en segundos. No modifica la transcripción ni recorta el archivo. La dirección de una frase queda en los datos de esa pieza. No hace falta cambiar el motor ni adoptar la estética de otra persona.

## Ejemplo reproducible

Desde `tools/`, con el Python del kit, probá el siguiente ejemplo. La palabra «revisá» pide una acción. La pausa siguiente deja espacio para observar el resultado.

```python
from editorial.plan import build_plan

words = [
    {"word": "Primero", "start": 0, "end": 0.5},
    {"word": "revisá", "start": 0.5, "end": 1},
    {"word": "esto.", "start": 1, "end": 1.4},
    {"word": "Esperá.", "start": 2, "end": 2.5},
    {"word": "¡Listo!", "start": 4, "end": 4.5},
]
cfg = {
    "format": "vertical",
    "editorial": {
        "style": {"strength": 0.65, "gap": 3},
        "profile": {"strength": 0.45},
        "emotion": "calm",
        "cues": [
            {"word_index": 1, "intent": "action", "reason": "Guiar la mirada al ajuste"},
            {"word_index": 3, "intent": "rest"},
            {"word_index": 4, "intent": "result", "strength": 0.55},
        ],
    },
}
plan = build_plan(words, 5.2, cfg)
```

El gráfico y el sonido de acción coinciden a los 0,5 s. La cámara prepara el plano desde los 0,2 s. A los 2 s solo aparece el subtítulo. El resultado lleva una tilde y un sonido breve a los 4 s. La flecha genérica no sabe dónde está el ajuste. En una demostración, encuadrá el detalle y comprobá la relación entre la flecha y lo que mostrás.

### Qué se configura

- **Formato.** `vertical` reserva por defecto 2,5 s entre acentos y `horizontal`, 4 s. Elegí el encuadre que preserve el contenido relevante. Dos personas lado a lado pueden necesitar un plano horizontal aunque el destino sea un recorte vertical.
- **Estilo y persona.** Dentro de `editorial`, `style` define la base. `profile` prevalece en los campos que proporcione. `strength` va de más de 0 a 1, por defecto 0,6. `gap` es la separación en segundos entre palabras acentuadas, con un mínimo de 1,5 s para completar el movimiento más lento. Esos valores son decisiones editoriales revisables.
- **Pieza.** Los valores de `strength`, `gap` y `emotion` directamente en `editorial` tienen prioridad sobre los de `profile` y `style`. `emotion` puede ser `neutral`, `calm` o `urgent`. En calma el énfasis es menor y los movimientos duran más. Con urgencia sucede lo inverso. La intensidad se limita a 1. Un ajuste de intensidad explícito en un acento tiene prioridad.
- **Frase.** Cada objeto de `cues` necesita `word_index` desde cero e `intent`. Puede incluir `reason`, `emotion` y `strength`. Se conserva el texto de toda la frase. Una indicación dirigida desplaza las sugerencias cercanas. Si hay dos indicaciones incompatibles por su separación, el plan informa el conflicto. Volvé a calcular los índices después del montaje.
- **Sin voz.** Con la lista de palabras vacía, proporcioná `hook` como lista de líneas. El título usa el índice reservado -1. Sin transcripción ni título se detiene la edición y se pide texto.

| Intención | Qué quiere comunicar | Gráfico | Sonido |
| --- | --- | --- | --- |
| `warning` | Problema | Cruz | Impacto |
| `result` | Resolución | Tilde | Pop |
| `action` | Siguiente paso | Flecha | Barrido |
| `focus` | Concepto, cifra o pregunta | Subrayado (`underline`) | Clic |
| `rest` | Reacción o pausa | Se omite el acento de la frase | Se conserva el audio de origen |

### Alcance de la selección automática

Se segmenta por pausa de 0,45 s, puntuación de cierre o bloques de hasta 5 s si el reconocimiento llega sin puntuación. Se prefieren las marcas `*palabra*`, luego señales de problema, acción o resultado en español, negaciones y cifras. A falta de señales se subraya un término largo.

Para evitar un veredicto equivocado, el bloque recibe un subrayado y un clic neutros si incluye una pregunta con signos, una negación, una condición con «si», expresiones de duda o rectificación reconocidas («quizá», «mejor dicho», «rectifico»), o señales contradictorias de problema y resultado. Así «No es correcto», «¿Funciona?» y «El resultado es un error» no generan una tilde de éxito.

Es una heurística de vocabulario local. Si el transcriptor pierde una palabra o los signos, si una pausa separa la negación de lo que modifica o si la rectificación llega en la frase siguiente, puede elegir un símbolo equivocado. Para ironía, otros idiomas, preguntas retóricas, emoción o significados específicos, asigná la intención en `cues`. El planificador no reconoce expresiones faciales, objetos ni testimonios.

La cámara se anticipa hasta 0,30 s. Gráfico y sonido entran juntos al hablar, adelantándose en el cierre cuando hace falta reservar hasta 0,32 s para completar el movimiento. En repeticiones automáticas consecutivas del mismo gráfico se alterna con un acento de cámara y texto. Una elección explícita se respeta. `rest` evita nuevos acentos en esa frase y conserva los subtítulos. El plan necesita al menos una oportunidad para las cuatro capas.

El consumidor de `build_plan(words, duration, cfg)` obtiene `layer` (`text`, `camera`, `graphic`, `sfx`), `start` inclusivo, `end` exclusivo, `strength`, `kind`, `reason` y `word_index`. Se comprueba que las palabras estén ordenadas, no se solapen y entren en el video. La última puede excederse hasta 0,5 s por el cierre del transcriptor. El texto se recorta al final de la pieza.

## Evidencia y decisiones de montaje

| Punto de partida | Cómo aplicarlo y comprobarlo |
| --- | --- |
| [Referencia del proceso de edición](https://www.instagram.com/p/Dgno27LhR5h/) | El mismo fragmento aparece crudo y después con texto, zoom, gráficos y efectos sonoros. Revisá cada capa de forma aislada y en contexto. La demostración no exige disparar las cuatro en cada palabra. |
| [TikTok Creative Codes](https://ads.tiktok.com/business/en/creative-codes) | Para un anuncio, abrí con una pregunta o resultado reconocible, desarrollá la prueba y cerrá con la acción propuesta. Comprobá la zona ocupada por la interfaz. Es una guía para anuncios y su utilidad en videos orgánicos requiere contraste con datos propios. |
| [YouTube, momentos clave de retención](https://support.google.com/youtube/answer/9314415?hl=es) | Compará piezas de duración y audiencia similares. Revisá el contexto de picos y caídas. Un pico puede corresponder a una explicación confusa que hubo que volver a mirar. Para probar una interrupción del patrón, compará dos versiones que difieran solo en ese acento y anotá qué pasó alrededor del mismo instante. |
| [Magliano y Zacks, segmentación de eventos en cine](https://pmc.ncbi.nlm.nih.gov/articles/PMC3208769/) | El estudio analiza cómo influye la continuidad de la acción al percibir límites narrativos. En un tutorial, cortá conservando el gesto entre planos. Reservá la ruptura de acción para un cambio de idea. Es una aplicación creativa de un estudio sobre cine, sin garantía de retención en redes. |
| [Adobe, jump cuts y match cuts](https://www.adobe.com/creativecloud/video/discover/jump-cut.html) | Un salto acorta una espera. Un empalme por gesto, objeto o dirección enlaza dos tomas. Revisá los fotogramas a ambos lados y comprobá que no se pierda el estado del objeto. |
| [Adobe, cortes J y L](https://helpx.adobe.com/ca/premiere/desktop/edit-projects/trim-clips/perform-j-cuts-and-l-cuts.html) | En entrevista o podcast, adelantá la voz del siguiente hablante para introducirlo o conservá el audio del anterior sobre la reacción. Escuchá la unión con los ojos cerrados y después comprobá sincronía labial en los planos visibles. |
| [Steve Audette, montaje de FRONTLINE](https://blog.frame.io/2017/06/02/frontline-editor-engaging-the-audience/) | Para material de apoyo elegí una secuencia que muestre una acción y su consecuencia. Por ejemplo, en un tutorial, plano general del instrumento, ajuste en detalle y resultado. Al silenciar la voz verificá que se entienda la progresión. |
| [Entrevistas a montajistas de los Óscar, Frame.io](https://blog.frame.io/2021/04/26/2021-oscars-best-editing/) | La actuación, el diálogo y la reacción determinan cuánto sostener el plano. En un relato íntimo, probá `rest` en la reacción y compará con el acento automático. |

El plan dirige efectos sobre un montaje existente. La selección del B-roll, la continuidad entre tomas, los empalmes de audio y el análisis de retención requieren una decisión de montaje o datos externos. No se ejecutan automáticamente al generar eventos.

## Verificación

Desde `tools/`, corré `python -m pytest -n 0 tests/test_editorial_plan.py`. Compará el render con la transcripción, en una pantalla chica y a tamaño completo. Sin sonido, verificá que el mensaje y el orden de lectura sean claros. Con sonido, escuchá las palabras debajo de cada acento. Si el gráfico contradice una frase, corregí su intención. Si te distrae, reservá esa frase con `rest` y volvé a renderizar.
