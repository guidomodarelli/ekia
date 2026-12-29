# Pantallas que dibuja EKIA

Un comentario, un mensaje o una publicación se escriben en `draft.json` y EKIA los dibuja con los datos del [caso](concepts.md#el-caso). Para probar otro canal, otro nombre u otro precio cambiás el texto. No hace falta preparar una imagen.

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

## Qué escribir en `screen`

| Campo | Qué va |
| --- | --- |
| `name` | Quién escribe. |
| `channel` | `instagram`, `whatsapp`, `tiktok`, `facebook`, `email` o `web`. |
| `text` | Lo que se lee. |
| `state` | Opcional. En pantalla se ve en español, por ejemplo «Leído». |
| `avatar` | Opcional. El `id` de una imagen de `catalog.json`. Si falta, se usa la inicial. |
| `quoted` | `name` y `text` de lo que se responde. Va en `reply` y, si querés, en `message`. |

## Si el texto es largo

El nombre y el texto bajan de línea y la letra se achica hasta un mínimo que se lee en el celular. Una cifra queda en el mismo renglón que su moneda, su escala o su unidad de uso común, como «$ 45.000», «45 mil» o «16 h». Si aun así no entra, la edición se detiene y te pide acortarlo o repartirlo en dos escenas. Nunca se corta.

Los emojis todavía no se pueden dibujar. EKIA avisa cuáles sacar.

## Pruebas

Desde `tools/`, `python -m pytest -n 0 tests/test_director_screens.py`.
