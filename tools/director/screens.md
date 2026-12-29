# Pantallas que dibuja EKIA

Un comentario, un mensaje, un formulario o un calendario se escriben en `draft.json` y EKIA los dibuja con los datos del [caso](concepts.md#el-caso). Para probar otro canal, otro nombre u otro precio cambiás el texto. No hace falta preparar una imagen.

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

## Pruebas

Desde `tools/`, `python -m pytest -n 0 tests/test_director_screens.py tests/test_director_records.py`.
