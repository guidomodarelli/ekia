# Qué muestra cada frase

Cuando la voz dice «la marca, el modelo y el año», la imagen puede mostrar un Audi A3 2020. En `draft.json` escribís el caso una vez y elegís qué se ve en cada frase. EKIA toma los tiempos de la voz y agrega el plano. La transcripción no cambia.

```json
{
  "cases": {
    "auto": {
      "concept": "El auto de la consulta",
      "values": {"marca": "Audi", "modelo": "A3", "año": "2020"},
      "origin": "example",
      "identified": "Comenta una cuenta que se llama Cliente de ejemplo"
    }
  },
  "scenes": [
    {
      "phrase": "le pedís la marca, el modelo y el año",
      "case": "auto",
      "shows": {"marca": "marca", "modelo": "modelo", "año": "año"},
      "component": "comentario",
      "purpose": "Identificar el vehículo",
      "action": "Acercar el comentario y destacar cada dato cuando se nombra",
      "result": "Los tres datos son del auto de la consulta",
      "hold": 0.6
    }
  ]
}
```

Comprobalo con `auto_edit.py finish "primera.work/draft.json" --check`. Muestra cómo se reconoce cada ejemplo y devuelve cada escena con su inicio, su fin y el instante en que la voz nombra cada dato (`at`). Al exportar, lo mismo queda en `direction.scenes` del informe.

## El caso

| Campo | Qué va |
| --- | --- |
| `concept` | Qué representa, en pocas palabras. |
| `values` | Cada dato con su valor. Otra escena que use el mismo caso muestra los mismos valores. |
| `origin` | `example`, un ejemplo, con `identified`, que cuenta cómo lo reconoce quien mira. O `documented`, un caso real, con `source`, que dice de dónde sale. |
| `illustrative` | En un caso documentado, los datos que faltaban y se completaron con un ejemplo. También pide `identified`. |

Si falta un valor, dejalo en `null` mientras lo pedís. «?» o «pendiente» también cuentan como ausentes. La edición se detiene y nombra el dato que falta. EKIA nunca lo completa por su cuenta.

### El mismo auto en dos escenas

Usá el mismo `case` en las dos y los valores no pueden diferir. Si la consulta y la ficha necesitan casos separados porque llevan datos distintos, EKIA compara los que tienen en común. Un año diferente detiene la edición e indica las dos frases.

| Situación | Qué anotar en cada caso |
| --- | --- |
| Es el mismo auto y un dato quedó mal | Corregí el valor. |
| Son dos autos que se comparan | Un `entity` distinto, como `"el A3"` y `"el Gol"`. |
| Es el mismo y el dato cambia en la historia, como un estado | El mismo `entity`, y el dato en `changes` del segundo. Las escenas que siguen se comparan con el último valor. |

Cada escena devuelve su `entity` y `continuity`, con la pausa y si el tema se conservó, cambió o quedó sin resolver. Entre dos escenas del mismo auto, el primer plano se estira para cubrir una pausa menor a 0,70 s. Una escena sin `case` queda sin resolver.

Los tiempos salen de la voz. Si preparás otro corte con las mismas frases, EKIA vuelve a calcular las pausas y la continuidad.

## La escena

| Campo | Qué va |
| --- | --- |
| `phrase` | Las palabras como se dicen en el corte. Si se repiten, numerá `occurrence` desde 1. |
| `component` | El `id` de `catalog.json` que se ve durante la frase, o una [pantalla](screens.md) con su contenido en `screen`. |
| `purpose`, `action`, `result` | Para qué está, qué pasa en la imagen y qué tiene que entenderse. |
| `case`, `shows` | El caso y, por cada dato, la palabra de la frase que lo nombra. Se omiten si la escena no muestra datos. |
| `hold` | Opcional. Segundos que el plano sigue después de la frase, para terminar de leer. Si a una pantalla le falta tiempo, `--check` propone cuánto. |

`action` y `result` son indicaciones para preparar el recurso y revisar el video. No agregan una animación.

## Qué componente pedir

| Necesitás | Pedí | Cómo |
| --- | --- | --- |
| Un comentario, un mensaje, una respuesta, un aviso o una publicación | `comment`, `message`, `reply`, `notice` o `post` | Escribí el contenido en `screen`. Ver [las pantallas](screens.md). |
| Un formulario, un documento, una cotización o un turno | `form`, `document`, `quote` o `calendar` | Escribí los datos en `screen`. Ver [las pantallas](screens.md). |
| Otra pantalla con sus datos | Una imagen o un video propio que ya los muestre | Sumá la carpeta con `--assets` al preparar el borrador y usá su `id`. Ver [la biblioteca](library.md). |
| Un objeto que cambia de estado, sin texto | Una plantilla 3D | Con `--graphics 3d` o `auto`. Ver [las plantillas](scenes.md). No admite `shows`. |
| Destacar la palabra que se está diciendo | Una marca en `cues` | Ver [la guía de edición](../editorial/plan.md). |
| El comentario al que responde el video, desde el primer segundo | `--comment "…"` | Necesita el estilo kinético. |
| Un recurso propio de un estilo | El que indique la ficha de ese estilo | Si no lo tiene, usá una imagen o un video. |

Las letras de una imagen ya están dibujadas y EKIA no las lee. Si la descripción del recurso no menciona un valor, recibís un aviso para comprobarlo.

## Pruebas

Desde `tools/`, `python -m pytest -n 0 tests/test_director_concepts.py tests/test_subject_continuity.py`.
