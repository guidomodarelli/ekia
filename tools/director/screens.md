# Pantallas que dibuja EKIA

Un comentario, un mensaje, un formulario o un calendario se escriben en `draft.json` y EKIA los dibuja con los datos del [caso](concepts.md#el-caso). Para probar otro canal, otro nombre u otro precio cambiás el texto. No hace falta preparar una imagen.

Para separar renglones dentro de `text`, escribí `\n` en el JSON. Un renglón vacío también ocupa espacio. Poné el salto antes o después de la cifra completa, incluida la moneda o la unidad. Si el mensaje completo no entra, repartilo en dos pantallas.

```json
{
  "phrase": "le pedís la marca, el modelo y el año",
  "case": "auto",
  "shows": {"marca": "marca", "modelo": "modelo", "año": "año"},
  "component": "comment",
  "screen": {
    "name": "Cliente de ejemplo",
    "channel": "instagram",
    "text": "Hola, tengo un {marca} {modelo} {año}. ¿Cuánto sale el seguro?"
  },
  "purpose": "Identificar el vehículo",
  "action": "Entra el comentario y se destaca cada dato cuando se nombra",
  "result": "Se entiende de qué auto se pide el precio"
}
```

`{marca}` toma el valor de `cases`. Los datos de `shows` se resaltan cuando la voz los nombra, y tienen que estar escritos en la pantalla.

Para dirigir la mirada solo al año, dejá los tres datos en `screen.text` y usá `"shows": {"año": "año"}`. Se conserva el comentario completo y se anima el año cuando se lo nombra. Para destacar los tres en orden, usá el ejemplo de arriba. El estilo fija la entrada y la intensidad del resaltado.

## Qué podés mostrar

| `component` | Qué es | `state`, con el habitual primero |
| --- | --- | --- |
| `comment` | Un comentario | `published`, `pending`, `answered` |
| `reply` | Una respuesta, con lo que se responde en `quoted` | `published`, `pending` |
| `message` | Un mensaje directo. Los que mandás van a la derecha | Ajeno: `received`, `unread`. Propio: `pending`, `sent`, `delivered`, `read` |
| `notice` | Un aviso | `unread`, `read` |
| `post` | Una publicación, con una foto opcional en `image` | `published`, `draft` |
| `form` | Un formulario, con cada dato en su casillero | `draft`, `sent` |
| `document` | Un documento con su texto y, si querés, sus datos | `ready`, `draft` |
| `quote` | Una cotización con sus líneas y el total | `draft`, `sent` |
| `calendar` | Un turno en su día y su hora | `confirmed`, `pending` |

## Qué escribir en un mensaje o una publicación

| Campo | Qué va |
| --- | --- |
| `name` | Quién escribe. |
| `channel` | `instagram`, `whatsapp`, `tiktok`, `facebook`, `email` o `web`. |
| `text` | Lo que se lee. |
| `state` | Opcional. En pantalla se ve en español, por ejemplo «Leído». |
| `avatar` | Opcional. El `id` de una imagen de `catalog.json`. Si falta, se usa la inicial. |
| `quoted` | `name` y `text` de lo que se responde. Va en `reply` y, si querés, en `message`. |

## Qué escribir en un formulario, un documento, una cotización o un calendario

| Campo | Va en | Qué va |
| --- | --- | --- |
| `name` | Todos | El título. |
| `fields` | `form`, `quote` y, si querés, `document` | Una lista con `label` y `value`. |
| `text` | `document` | Lo que dice el documento. |
| `total` | `quote` | El total. |
| `day` y `time` | `calendar` | El día de la semana y la hora, como «jueves» y «16 h». |
| `date` | `calendar`, opcional | Usá el mismo campo del caso que en la consulta, por ejemplo `{fecha}` con valor `18/03/2027` o `2027-03-18`. Si falta el año, omití `date` para mostrar solo el día semanal. |

```json
{
  "component": "calendar",
  "case": "turno",
  "screen": {"name": "{motivo}", "day": "{dia}", "time": "{hora}"}
}
```

Las etiquetas del formulario se ven siempre, aunque la voz diga la misma palabra. Sin ellas no se entiende qué es cada dato.

EKIA comprueba lo que se contradice y detiene la edición en estos casos.

- La fecha no viene del caso o cae en otro día de la semana.
- La hora puede ser a la mañana o a la tarde, como «a las 4», o tiene minutos incompletos como «16:3». Usá «16:03».
- Las líneas de una cotización no suman el total. Se comprueba cuando todas son importes en la misma moneda.

Un formulario y un calendario copian lo que alguien pidió. Si muestran un dato del caso que no se leyó antes en el video, el borrador avisa. Mostrá primero el mensaje que lo pide.

## Si el texto es largo

El nombre y el texto bajan de línea y la letra se achica hasta un mínimo que se lee en el celular. Una cifra queda en el mismo renglón que su moneda, su escala o su unidad de uso común, como «$ 45.000», «45 mil» o «16 h». Si aun así no entra, la edición se detiene y te pide acortarlo o repartirlo en dos escenas. Nunca se corta.

Los emojis todavía no se pueden dibujar. EKIA avisa cuáles sacar.

## Que se lea en el celular

En un video vertical, `finish --check` ubica cada pantalla con el título, los subtítulos, las marcas y la cámara que se ven en ese momento. Elige la letra que mejor se lee en el lugar que queda. `finish` hace la misma comprobación antes de preparar el modelo y de exportar.

| Qué comprueba | Qué pasa si no se cumple |
| --- | --- |
| El mensaje y los datos miden 34 px o más, y las etiquetas 28 px o más, en un cuadro de 1080 × 1920 | Se detiene y pide acortar el texto, repartirlo en dos escenas o esperar a que se vaya el título |
| La pantalla queda fuera de los controles de la red, también cuando la cámara se acerca | Se detiene |
| El título, los subtítulos y las marcas no la pisan | Se detiene |
| Se ve al menos 0,32 s | Se detiene |
| Alcanza el tiempo para leerla, a 17 caracteres por segundo, incluidos los nombres y las etiquetas que señala la voz | Avisa y propone un `hold`, o pide acortarla si después viene otro plano |

Si falta tiempo y después de la frase hay un silencio, la pantalla se queda lo necesario. Nunca se extiende sola sobre otra frase ni sobre otro plano. El dato que se nombra queda con el resaltado fuerte y los anteriores, con uno suave.

Cada escena del informe guarda en `layout` su lugar y el tamaño de sus letras, y en `reading` los segundos que necesita, los que dura y los libres hasta el plano siguiente.

La velocidad es el máximo para adultos de la [guía de subtítulos en español de Netflix](https://partnerhelp.netflixstudios.com/hc/en-us/articles/217349997-Castilian-Latin-American-Spanish-Timed-Text-Style-Guide). Los tamaños mínimos son una decisión del kit. En un teléfono de 360 puntos de ancho, 34 px se ven como 11 y 28 px como 9.

Quedan para revisar a ojo las letras de una imagen o un video propios, las piezas horizontales y el estilo kinético, que ubica las pantallas con sus medidas. En ese caso EKIA avisa.

Las [copias para revisión](usage.md#participar-antes-del-render) sin palabras son archivos aparte. El video de la entrega conserva los subtítulos y los datos.

## Pruebas

Desde `tools/`, `python -m pytest -n 0 tests/test_director_screens.py tests/test_director_records.py tests/test_director_composition.py`.

### Contraste con el MP4

Al terminar cada intento de EKIA, el director vuelve a dibujar las pantallas desde los datos del borrador. Contrasta el primer cuadro estable, los destaques y el final de cada pantalla con los mismos instantes del MP4. En el archivo `.director.json`, cada intento con pantallas conserva en `screens` la huella SHA-256 del video, los cuadros inspeccionados y la mayor diferencia de luminancia por bloque de 4 × 4 píxeles.

Una diferencia superior a 40 sobre 255 en un bloque impide entregar ese intento. Revisá la frase y el segundo indicados. Compará las cifras y los bordes con el pedido y exportá de nuevo. En las pruebas de turno y seguro, la compresión llegó a 15. Cambiar un dígito de la hora superó 160 y recortar un borde alcanzó 255.

El muestreo puede pasar por alto un defecto entre dos cuadros inspeccionados. Mirá el montaje completo en tamaño de teléfono, primero sin sonido y después con la voz. Usá la copia sin palabras para diagnosticar qué se entiende por la acción. Conservá los subtítulos en la entrega.
