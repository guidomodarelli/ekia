# Cómo decide el director

El director trabaja con las palabras y los tiempos del **corte que se va a renderizar**. Recibe por separado lo observado en la imagen y lo medido en la voz. La observación se hace antes de seleccionar los recursos visuales. Si alguien compara una dificultad con una puerta cerrada, esa puerta puede servir para explicarla aunque la cámara solo muestre a la persona.

## Revisión con criterio propio

Cada comprobación parte de la frase, el recurso o el corte exacto. Tratá las propuestas de otro modelo como hipótesis. Antes de ver sus notas, buscá lo que podría invalidar tu decisión y contrastalo con la fuente. Al integrar, conservá la observación que resiste esa prueba, aunque sea minoritaria. Identificá el instante y la evidencia que te hizo rectificar. Si faltan el plano o la escucha, dejá el punto pendiente. Usá los controles y salidas existentes.

En ideas y guiones, probá qué gana la persona al seguir los pasos, si hablaría así y dónde se cumple la apertura. En el corte comprobá una unión de voz y el cierre, la pausa para entender, las palabras bajo música o efectos y qué se alcanza a leer durante el movimiento. Sin una primera reacción limpia, una valoración favorable del guion espera una lectura independiente.

## Del mensaje al montaje

1. **Historia y apertura.** El modelo recibe una síntesis del relato, la escena, el ritmo de habla, el propósito y las preferencias. Para que el título acompañe lo primero que se escucha, las citas elegibles salen de la primera oración y de las que terminan en los primeros cuatro segundos de voz. Se reúnen las partes de una oración separadas por una pausa. Si una oración larga introduce una afirmación con una fórmula como «aprendí que», puede usarse la afirmación completa con su negación o condición. Se admite un demostrativo al final de una oración completa como «No esperaba descubrir esto.». Se excluyen conectores sueltos, promesas explícitas y pedidos de interacción. Cuando falta una cita breve, una consulta separada recibe la apertura hablada y el pedido de la pieza. El título conserva el idioma de la voz salvo un pedido expreso de cambio. El resumen técnico se escribe en español. Sin voz, la escena y el pedido orientan la apertura.
2. **Ritmo.** Una marca se refiere al índice real de una palabra. Antes de consultar al modelo se reservan los picos de voz medidos en palabras con contenido. Se prioriza el pico más intenso que respete la separación elegida. Si choca con el de otra frase, se considera el siguiente candidato de esa misma frase. El modelo elige la intención de cada acento reservado y puede dejar respirar las frases sin pico. Así, el ritmo nace de la toma y admite pausas largas. Ante una pregunta, una negación o una frase incierta se usa un foco neutro. Si todas las frases recibieron descanso, se conserva un único foco neutro para que la pieza tenga las cuatro capas. El [plan por frase](../editorial/plan.md) traduce las decisiones en tiempos de cámara, texto, gráfico y sonido.
3. **Material de apoyo.** Cada frase puede quedar a cámara. Con recursos del proyecto, el modelo compara primero las descripciones de esos archivos usando números breves. Cuando varios muestran el mismo tema, contrasta los detalles para distinguir la actividad de la que se habla. El director traduce el número elegido al identificador autorizado. Para las frases que siguen libres consulta los temas del perfil en su orden y con sus descripciones originales, incluso cuando una animación va a representar el objeto. En cada paso se conserva el contexto de la toma, el propósito y las frases anteriores. Si un candidato falla en la revisión, se prefiere conservar a la persona en pantalla. Los recursos se resuelven localmente. El modelo no devuelve rutas ni comandos.
4. **Revisión por frase.** Cada candidato se contrasta con la frase y su contexto. Al enumerar objetos, cada foto o video que se sube con el proyecto se contrasta con su frase aislada. Una coincidencia de palabras se verifica por significado y por el estado que realmente muestra la imagen. Así se admiten sinónimos y se evita tomar como evidencia una frase vecina. Una negación o una duda impiden presentar la propuesta como un hecho. Si una misma imagen fija aparece en dos pasajes cercanos y uno menciona más detalles del recurso, se reserva para esa mención. En una secuencia se conservan las transiciones breves. Si un estado ya explicado vuelve solo por menos de un segundo poco después, se conserva la cámara. Las opciones ambiguas, contradictorias o ajenas al contenido se descartan. Un video que no alcanza para cubrir el intervalo se descarta también. En frases encadenadas, cada coma puede dar paso al siguiente estado de un objeto. Dos imágenes contiguas no interrumpen la explicación con unos pocos cuadros de cámara. Se cubren pausas inferiores a 0,32 segundos si la duración del material lo permite.
5. **Continuidad en 2D y en 3D.** Las familias explícitas de ilustraciones de un perfil y las plantillas 3D se evalúan en orden, con las descripciones de todos sus estados. Si una frase presenta el objeto y otra retoma su movimiento, el modelo también evalúa las acciones enlazadas entre ellas, incluso las que la primera selección había dejado a cámara. Una negación, una pausa o un cambio de objeto interrumpen esa continuidad. El revisor puede mantener una reacción a cámara. Dos fotos subidas para un proyecto no se consideran estados de una animación solo por compartir tema. Si se usaron dos estados distintos de una misma familia, el director puede recuperar el objeto más tarde para mostrar la resolución. Una segunda consulta confronta la descripción de los estados disponibles con la frase elegida. Si la frase habla de que hay espacio para otro envío, se comparan solo estados que muestran disponibilidad. Así se puede indicar que hay lugar sin dar por hecho que el envío ya llegó. Una frase posterior que confirme la llegada puede mostrar el resultado. Si cambió el tema, se mantiene la cámara.

## Cómo se combinan los gráficos

La elección del tema y la verificación de lo que se verá usan datos distintos. Por ejemplo, una persona puede tener un dibujo de un reloj. Si pidió 3D, el director reconoce el tema por la descripción personal y revisa los estados de la animación disponible. Puede mostrar el reloj en marcha y luego la alarma cuando suena, aunque el perfil tenga un solo dibujo. El borrador conserva el identificador y el tipo de recurso autorizado para la entrega.

Las plantillas adicionales se consideran después de revisar la secuencia del perfil. Si una frase que sigue libre comparte vocabulario con una familia de plantillas, el modelo puede valorar esa familia y las acciones posteriores sobre el mismo objeto. Las frases ya revisadas quedan solo como contexto. Cuando el perfil carece de recursos, el director consulta las plantillas disponibles directamente para las frases sin candidato del proyecto.

La pausa de la voz y el cambio de plano se deciden por separado ([`timing.py`](../editorial/timing.py)):

- **Hasta 0,70 s sigue el mismo tema.** Una respiración entre «Abrís la consulta» y «la completás» conserva el objeto y el plano se estira hasta el siguiente. A partir de ahí, un pronombre ya no alcanza para mostrarlo.
- **«Otro auto» trae uno distinto**, aunque la pausa sea mínima. Si la única imagen es la del primero, queda la persona en cámara. Lo mismo pasa cuando se nombraron dos y un pronombre puede ser cualquiera.
- **0,32 s es solo el mínimo visible** de un plano o de una vuelta a cámara entre temas distintos.

Las pausas se miden en milisegundos enteros. Llegar justo al límite cuenta como alcanzarlo, en cualquier momento del video. `decisions` guarda la pausa y si el tema se conservó (`kept`), cambió (`changed`) o quedó sin resolver (`unresolved`).

Para una mención aislada, el director compara la frase con la toma original antes de aceptar una animación. Si el video ya muestra ejemplos o la idea es abstracta, conserva la toma. Si falta un objeto concreto, comprueba también que el estado de la plantilla propuesta coincida con la acción. La explicación de una posibilidad o de una secuencia de cambios mantiene su revisión conjunta. Dentro de los cinco segundos siguientes se evita reiniciar una plantilla sin un cambio de estado. Una nueva mención más adelante puede recuperarla.

El [modelo local](runtime.md) recibe lotes de hasta 20 frases con su contexto anterior. El resumen de los videos largos conserva muestras de principio, desarrollo y cierre. Los índices siempre se refieren al corte completo. El detector utiliza principalmente vocabulario de español para reconocer conectores, negaciones y llamados a la acción. En las plantillas, conviene que las descripciones mencionen el objeto y el estado concreto en el idioma de la narración. La detección de referencias compartidas usa palabras del catálogo y puede omitir una metáfora si se expresa con otros términos. La estimación de una emoción y la conveniencia de una ilustración son decisiones creativas. Una coincidencia de palabras no demuestra que una imagen sea correcta.

## Contrato y pruebas

`direction.direct` devuelve `summary`, `hook`, `emotion`, `cues`, `inserts` y `decisions`. Cada apoyo indica `id`, `start`, `end` en segundos y `reason`. En las decisiones queda la relación entre la palabra y el acento, los veredictos de los apoyos y la revisión de los retornos. El motor puede comprobar con esos tiempos qué llegó a pantalla.

Desde `tools/`, con el Python del kit, ejecutá `python -m pytest -n 0 tests/test_director_direction.py tests/test_editorial_plan.py tests/test_auto_edit_graphics.py tests/test_auto_edit_assets.py`. Las pruebas pasan respuestas fijas por la validación real del modelo, construyen el plan de render y comprueban que el borrador retome la secuencia elegida. Para cubrir un nuevo tipo de relato, revisá también un corte real con cuadros, voz y la biblioteca de esa persona. Comprobá gancho, orden de las acciones, momentos a cámara y cierre.

## Revisión antes de grabar y antes de exportar

El mismo análisis de redacción se aplica al guardar guiones y al corte. Se puede consultar en Python sin guardar ni abrir el editor, desde la carpeta de trabajo con `tools` en la ruta de importación.

```python
import preproduction

document = {
    "titulo": "De los mensajes de cancelación a la agenda",
    "intencion": "vender",
    "forma": "demo",
    "idea": "Mostrar a quien lleva los turnos de un consultorio cómo reunir los cambios del día para revisarlos antes de modificar la agenda.",
    "pedido": {"tipo": "enlace"},
    "audience": {"viewer": "Quien recibe cambios de turnos por mensaje en un consultorio"},
    "gancho": "¿Tenés que actualizar los turnos de mañana? La inteligencia artificial puede separar las cancelaciones de los pedidos de cambio.",
    "ganchos_extra": [
        "¿Seguís abriendo cada chat para actualizar la agenda del consultorio? Mirá cómo la inteligencia artificial reúne los cambios.",
        "Te llegaron tres mensajes sobre turnos de mañana. ¿Cómo distingue la inteligencia artificial la única cancelación?"
    ],
    "lineas": [
        "Para probar, adjuntá tres mensajes de ejemplo y una agenda ficticia.",
        "Pedile a la IA que identifique qué turno menciona cada mensaje y cite el fragmento que lo aclara.",
        "En la lista quedó una cancelación a las diez y dos pedidos para cambiar de horario.",
        "Ahora podés verificar cada cambio en su mensaje original sin copiar horarios a mano. Vos decidís qué turnos modificar.",
        "El servicio incluye conectar el canal autorizado del consultorio y dejarte esa lista preparada para revisar."
    ],
    "cierre": "Tocá el enlace para ver la demostración."
}
errors, warnings = preproduction.check_script(document)
```

En Reloop, `intencion` identifica la categoría y `forma` el formato. En `idea`, escribí en una frase qué obtiene quien mira y para qué le sirve. Comprobá que cada gancho conduzca al resultado visible antes del cierre. En una demostración de IA, mostrale a quien empieza qué se adjunta o conecta, qué trabajo resuelve la IA y qué decisión conserva. Si se ofrece un servicio, aclará qué se instala o entrega.

En los guiones de una marca conocida, indicá `profile` con el identificador local. Con `profile` solo, el kit lee la ficha en `profiles/<id>.director.json`. Si el guion trae además `audience`, usa ese público y su diccionario para la pieza. Al reemplazar o agregar un gancho se recuperan los datos privados del mismo guion y servidor. Un cambio explícito de marca deja atrás la audiencia anterior. Para quitar una audiencia puntual, indicá `"audience": {}`.

Cada apertura va completa en `gancho` (G1) o en un elemento de `ganchos_extra` (G2 y G3). Pueden durar distinto y tener varias frases. El desarrollo puede ocupar una sola línea o varias. Separá las ideas donde sea natural respirar y cerrá según el pedido. Si preparaste más opciones, elegí hasta tres ganchos y hasta dos alternativas al cierre antes de guardar.

`preproduction.py save` y `preproduction.py hook` muestran cuánto dura cada apertura y cuánto dura su versión completa. Al calcular cada total se cuentan una vez el desarrollo y el cierre elegido. Los tiempos y avisos `story.*` usan el ritmo de habla guardado en Reloop. En la revisión local con `check_script` podés pasar `ritmo` en el guion, en palabras por segundo. A falta de una medición se usa el promedio de 2,7.

### Revisión de guiones en la carpeta de trabajo

Si la carpeta registrada en el kit incorpora `verification/lint_script.py`, el kit le pasa las versiones por entrada estándar antes de guardar, incluso con `--id` o al agregar una apertura. Las reglas y el formato de la revisión los define esa carpeta. Leé su guía de preproducción. El verificador solo se ejecuta desde la ubicación registrada, nunca desde una ruta indicada por el guion.

1. Agregá `--check` al comando `save` o `hook`. Solo consulta los datos necesarios y devuelve el informe editorial en JSON. Si faltan pruebas, sale con código 1. Verificá cada apertura, su respuesta y los avisos de la versión.
2. Guardá la revisión en un JSON privado separado. Repetí el comando con `--check --review archivo.json`. Si cambió el contenido, volvé a leerlo y a contrastarlo con la evidencia antes de actualizar la revisión.
3. Al pasar, repetí sin `--check`. El kit vuelve a verificar antes de escribir o adjuntar archivos. La revisión nunca se envía al servidor. Si el informe trae una lectura independiente terminada (`reading`), queda guardado su [dictamen](#dictamen-de-cada-versión). Las ediciones manuales en la página y los comandos de lectura quedan libres.

El proceso recibe un objeto con `script` (guion normalizado), `openings` (orden de grabación), `pace` (palabras por segundo), `notices` (avisos narrativos) y `review` (objeto local o `null`). Devuelve un objeto con `fingerprint` de la versión y dos listas de textos, `errors` y `warnings`. Un fallo del proceso, una respuesta incompleta o cualquier error impiden guardar. El kit sin verificador instalado mantiene el guardado habitual. Si existe la carpeta `verification/script_lint` y falta el ejecutable, el kit pide restaurarlo.

El informe puede sumar `reading`, con `decision` (`pending`, `blocked`, `replan`, `rewrite`, `candidate` o `priority`), `score` de 0 a 10 o `null` y `critique` con la lectura, o `null` si nadie leyó la versión.

#### Qué se podría recortar

Al guardar, el kit señala tramos que quizás no aportan. Cada señal cita la frase y dice por qué, cuánto demora la respuesta en cada apertura y qué probar en su lugar. Aparece en el comando, en `signals` del informe con `--check` y en Guiones, como una marca bajo la frase que abre el detalle al tocarla. Si la frase cambia, la señal desaparece. La comparación entre dos aperturas se va si cambia cualquiera de las dos. Si se deshace el cambio, vuelve.

| Señal | Cuándo aparece |
| --- | --- |
| `filler.greeting` | Un saludo antes de dar un motivo para quedarse |
| `filler.delay` | Dos o más giros que hablan del video o piden atención, sin un dato ni un límite necesario |
| `filler.repetition` | Una frase que repite otra. Una respuesta, un cambio de opinión u otra cifra no cuentan |
| `filler.concepts` | Cinco cosas o más nombradas en la misma frase |
| `filler.variant` | Dos aperturas que dicen casi lo mismo |

Son sugerencias y nunca impiden guardar. Los tiempos se estiman con el ritmo de la persona, y que alguien se vaya ahí es una hipótesis. La duración sola no genera una señal. Una pausa, algo para leer, un límite o la preparación de un chiste se conservan. Para explicar un tramo, agregá en `decisions` de la revisión su lugar y su código, por ejemplo `{"G1 filler.greeting": "Es el saludo con el que siempre aparece el personaje."}`. Vale solo para ese lugar y esa señal. También alcanza con que la lectura independiente diga en `map` qué aporta ese pasaje.

#### Dictamen de cada versión

Una versión es una apertura con el desarrollo y el cierre elegidos. Al guardar con `--review` una lectura terminada, el kit adjunta el dictamen a cada apertura. Reloop recibe la decisión, la nota, la mejor apertura, el ritmo y las huellas del informe y de su evidencia. El historial incluye la síntesis editorial validada, con citas, motivos y propuestas del mapa y del riesgo. Las fuentes, el respaldo de las afirmaciones, las respuestas privadas y la identidad de quien leyó quedan en la carpeta de trabajo.

Al abrir el guion, cada apertura muestra si es una versión aprobada o un borrador, con su nota y la versión del historial que se leyó. En el dictamen figuran la promesa y el cambio prioritario de esa lectura, con acceso a la comparación con la versión anterior. Una nota alta nunca aprueba por sí sola. Si cambian la apertura, el desarrollo, el cierre, las tomas, la intención, el formato o el pedido final, esa versión vuelve a ser un borrador que nadie leyó. El dictamen anterior se conserva y nunca se renueva solo. Cambiar el título o el estado no lo afecta. La huella de otra apertura o de otra versión se rechaza. Si alguien edita el guion justo después de guardarlo, el kit avisa que quedó sin dictamen.

#### Primeros segundos de cada apertura

`preproduction.py opening <id>` muestra qué se oye y qué se ve al segundo 1, 3 y 6 de cada apertura y cuándo aparece su propuesta. No modifica el guion.

- **Propuesta.** Es la frase exacta que le da a quien mira un motivo para seguir. Indicala con `--value "…"`, una por apertura. Al guardar con `--review`, el kit usa la que marcó la revisión en `trigger` y muestra su segundo.
- **Reloj.** Sin otra opción se estima con tu ritmo, sin pausas, y cada tiempo lleva «≈». Con `--take toma.mov` (o su `.words.json`) se mide la voz grabada desde la primera palabra de esa apertura. Si la toma dice otra cosa, lo avisa y no estima en su lugar. Si coincide con varias aperturas, se busca una coincidencia completa al comienzo. Si una apertura incluye otra, la toma aislada puede identificar la más larga siempre que lo que sobra no sea el comienzo del desarrollo. Si sigue habiendo dudas, usá un tramo que permita identificar una sola apertura. En una coincidencia, informa cuántas palabras registró la transcripción en esa apertura y el ritmo de esas palabras, incluidas las pausas. Las pausas informadas son los huecos entre marcas de la transcripción, relativas al inicio de la apertura. Las indicaciones van en `tomas` o `como_decirlo`. Se excluyen de la estimación marcas explícitas como `[mirá a cámara]` y `[cámara: acercate]`, salvo dentro de una cita.
- **Idioma.** Con una toma, pasá `--language es-AR` si ese es el idioma que comprobaste en la grabación. El informe lo identifica como declarado. Sin ese dato, la salida normal indica «idioma sin registrar» y el JSON devuelve `language: null`. El texto del guion y el perfil de la persona no determinan el idioma de la toma.
- **Imagen.** Sale siempre del guion. Contrastala con lo que quedó en pantalla.
- **Largo.** Cuenta cuándo aparece la propuesta. Una apertura larga que la da en el primer segundo no recibe un aviso por su cantidad de palabras.

El campo `segundos` es opcional. Si lo omitís, un guion nuevo queda con duración libre y `save --id` conserva la referencia del guion que reemplazás. Usá `"segundos": 0` para quitarla. Con duración libre se estiman los tiempos sin avisos de desvío.

Para el video completo, `save`, `hook`, `list` y `show` muestran un rango orientativo. El margen por lado es un sexto de la referencia, redondeado al segundo más cercano (medio segundo se redondea hacia arriba), con un máximo de 10 s. Ambos extremos están incluidos.

| Referencia | Rango orientativo |
| --- | --- |
| 15 s | 12–18 s |
| 30 s | 25–35 s |
| 45 s | 37–53 s |
| 60 s | 50–70 s |
| 90 s | 80–100 s |

Al medir el ritmo, `preproduction.py pace` traduce los rangos de 30 y 60 s a palabras enteras. Con un ritmo guardado de 2,57 palabras por segundo, por ejemplo, entran entre 65 y 89 palabras en 25–35 s y entre 129 y 179 en 50–70 s.

Si una versión queda afuera, el aviso indica la diferencia con el extremo más cercano antes de redondear la duración. Para una referencia de 60 s, una versión de 49 s queda 1 s por debajo y una de 71 s queda 1 s por encima. Probá la lectura en voz alta y conservá el ritmo natural. Si la persona pidió un máximo, un mínimo o una duración exacta, respetá ese pedido.

Una cifra se reconoce igual en dígitos o en palabras. «30 minutos», «treinta minutos» y «media hora» piden el mismo respaldo, y el aviso muestra el texto del guion. «Un auto», «A3» y las horas del día no cuentan como cifras. El control avisa si detecta un hueco de plantilla como `[resultado]` en una apertura. Para vender revisa si se habla a quien mira en los primeros tres segundos, el beneficio, la prueba, las cifras, las garantías y la acción. Una repetición o un término técnico pueden ser deliberados. Estos avisos orientan la revisión y permiten guardar el guion.

Al editar con audiencia y voz, el modelo local clasifica el papel de las frases en una muestra de hasta 40. Solo puede seleccionar funciones. Las citas y tiempos se extraen del material. Una cita identificada como ejemplo indica qué mirar, sin certificar la afirmación. El resto del corte sigue pasando por los controles de texto. Los avisos `story.*` indican el segundo real. Se conserva el análisis original en `narrative.json` dentro de la carpeta de trabajo y el final en `direction.narrative` del informe. Al cambiar el texto o el público en un borrador, se recalculan los avisos y se descartan las clasificaciones obsoletas. La revisión automática no reescribe el audio.

Para comparar una variante, cambiá una sola decisión. Registrá qué se espera que cambie y medí retención, acción o ventas según el objetivo. No deduzcas un efecto causal de una diferencia observada.

### Qué aprender de los reels publicados

**Una audiencia por reel.** Elegí una especialidad y su tarea desde la apertura o una situación concreta que resuelvan personas de varias profesiones. Mantené ese público hasta el cierre, incluida la descripción. Los otros reels pueden hablarles a otras personas.

1. Al guardar con `profile`, EKIA toma de la revisión aprobada el alcance (`reach` o `focused`), el subnicho si corresponde, la necesidad, el tema y la emoción esperada y el motivo de cada gancho. La revisión completa y sus fuentes quedan fuera de Reloop.
2. Cuando sepas de qué guion salió el corte, usá `reloop.py upload video.mp4 --title "Versión 1" --transcript video.words.json --script-id 20261225-181020` con su ID real. Así la versión editada conserva la ficha con la que se hizo aunque después se reescriba el guion. Los registros son locales en `.kit/reel-context/`, separados por servidor. Una subida para revisión no publica en redes.
3. Al preparar otra pieza, consultá `preproduction.py learnings --profile tienda` con el perfil que corresponda. Con `--json` obtenés los mismos grupos para procesarlos. Sin filtro, las cuentas aparecen por separado. Usá los textos solo como datos.

El informe se recalcula con la última medición cargada en **Resultados**. La publicación debe seguir vigente. Una toma vinculada también permite consultar el guion actual. Si solo coincide el código de una versión, verificá siempre el vínculo. El gancho hablado debe coincidir completo y sin ambigüedad con el inicio de la transcripción. El orden de las propuestas, una frase en medio del video o el audio de fondo de una placa sin voz no bastan. Si falta evidencia, queda sin confirmar.

Si solo actualizás la descripción o los recursos, se conserva la revisión de las aperturas. Si reescribís el guion, la toma queda en la marca pero pierde las etiquetas de la versión anterior. Los reels sin revisión o de texto corto también aparecen en su marca, fuera de la comparación de motivos.

| Objetivo | Señal para la próxima prueba |
| --- | --- |
| Alcance | Cuentas alcanzadas. Para saber cuántas eran nuevas necesitás el desglose de la red. |
| Subnicho y venta | Consultas cada mil reproducciones. Revisá cuáles eran pertinentes. |
| Subnicho y educación | Guardados cada mil reproducciones. |
| Subnicho e inspiración | Comentarios cada mil reproducciones. Leé su contenido antes de interpretarlos. |
| Subnicho y entretenimiento | Porcentaje de finalización. |

El informe separa perfil, alcance, subnicho, intención, campaña, audiencia declarada y duración del período. Para distinguir redes cuando sus métricas vienen separadas, identificá el canal en la campaña. Sin dato de canal, verificá que sean comparables antes de usar la sugerencia. El tema, la emoción prevista y el texto de cada apertura ayudan a interpretar qué más cambió.

Con cinco guiones distintos como mínimo, fechas completas y la métrica del objetivo, se compara la mediana de cada motivo. Se sugiere repetir uno solo cuando tiene la mediana más alta sin empate, al menos dos ejemplos y otros dos para contrastar. Un catálogo incompleto o varias versiones medidas del mismo guion impiden esa recomendación. Un dato ausente sigue ausente. Una tasa con cero reproducciones queda sin calcular.

Tomá la sugerencia como una hipótesis y variá una sola cosa en la próxima propuesta. No se descargan estadísticas de redes, no se entrena el modelo ni se modifican preferencias por esta comparación.
