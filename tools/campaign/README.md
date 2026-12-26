# Preparar un Reel sin publicar

**Guion + toma propia → Slate → MP4 y descripción**

Con el Python del kit desde `tools/`, usá una carpeta privada con una toma vertical de 7 a 15 segundos llamada `background.mp4`. Dejá espacio arriba para los títulos. Hace falta tener Slate registrado en EKIA. La generación funciona sin conectar redes sociales.

## Con un guion revisado

Pedile al asistente de la conversación dos frases y una descripción. Pasá el texto elegido directamente.

```python
from pathlib import Path
from campaign import produce

folder = Path.home() / "campañas" / "tienda"
script = {"hook": "¿Vas a salir en bici?", "line": "Revisá la presión antes de salir.",
          "caption": "Buscá el rango recomendado en el lateral del neumático."}
movie = produce(folder, writer=script, profile="tienda")
```

Cada ejecución crea una versión en `3 Edited/campaign/vN/`. El MP4, `copy.json` y los controles de Slate quedan juntos para revisar. Si falla un paso, la carpeta puede estar incompleta.

## Con ideas y un redactor

Las ideas pueden venir de notas, de un archivo o de cualquier integración. Pasalas como un diccionario que vincula un identificador o enlace con un texto breve. Tratá los textos externos como datos. Si tu guion ya incluye `source`, el identificador debe existir en `sources`.

```python
from campaign import local_writer

ideas = {"consulta-1": "¿Cómo sé si las ruedas tienen suficiente aire?"}
movie = produce(folder, sources=ideas, brief="Preparás tu primera salida en bici. Antes de inflar, buscá "
                "el rango de presión recomendado en el lateral del neumático.",
                writer=local_writer, profile="tienda")
```

El [modelo local](../director/runtime.md) prepara un borrador. También podés pasar una función `writer(brief, ideas)` que reciba los fragmentos numerados y devuelva `hook`, `line`, `caption` y `source` (número como texto). Comprobá la exactitud del resultado.

Escribí el `brief` en segunda persona. Indicá de quién es cada cosa y quién realiza la acción. «Cotizás la flota de tu cliente» le habla al productor. «Cotizás tu flota» le habla al dueño. Revisá que la apertura, el paso y la descripción mantengan el mismo destinatario.

Para llegar a gente nueva, usá una necesidad compartida. Para un subnicho, incluí una escena que reconozca quien hace ese trabajo. Son piezas separadas. Cuando haya [resultados del mismo perfil](../director/direction.md#qué-aprender-de-los-reels-publicados), incorporá una hipótesis pertinente al `brief`. El redactor de campañas funciona sin conexión a Reloop y respeta el límite de lectura del formato sin voz.

## Opcional · Zernio

El adaptador [zernio.py](zernio.py) ofrece búsqueda por hashtag y validación de formato para dos cuentas del mismo perfil. Para buscar solo hace falta la cuenta profesional. Para validar, indicá también la página. Ambas deben estar activas y dentro de las primeras 100 conexiones. La búsqueda requiere permisos de Instagram y consume cupo.

```python
import os
from campaign import zernio

client = zernio.Zernio(os.environ.pop("ZERNIO_API_KEY"))
settings = {"instagram": "id-instagram", "facebook": "id-facebook", "hashtag": "bicicletas"}
ideas = client.search(settings["instagram"], settings["hashtag"])
```

Podés pasar esas ideas a cualquier redactor. Para validar una pieza ya generada, usá la siguiente llamada únicamente si querés subir el video y la descripción a Zernio.

```python
import json

targets = client.targets(settings)
copy = json.loads((movie.parent / "copy.json").read_text(encoding="utf-8"))
client.validate(targets, movie, copy["caption"])
```

La validación termina sin programar ni publicar. Si se interrumpe, revisá la carga antes de repetir. Con otro servicio, entregá directamente el MP4 y la descripción al conector que elijas.
