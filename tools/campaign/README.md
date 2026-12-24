# Preparar un Reel para dos redes

**Instagram → idea y guion → Slate → revisión → validación opcional en Zernio**

Una llamada prepara una versión. Revisá el video y la descripción antes de compartirlos. El flujo termina sin programar ni publicar. Los guiones de Reloop siguen su recorrido habitual.

## Preparación por cliente

Creá una carpeta privada fuera de los repositorios. Guardá ahí una toma propia vertical de 7 a 15 segundos con espacio arriba (`background.mp4`) y este `profile.json` con los datos de ese cliente.

```json
{
  "profile": "tienda",
  "hashtag": "bicicletas",
  "brief": "Antes de salir en bici, revisá la presión indicada en el lateral del neumático.",
  "instagram": "id-de-la-cuenta-profesional",
  "facebook": "id-de-la-pagina"
}
```

Usá los IDs de Zernio de dos conexiones activas del mismo perfil, dentro de las primeras 100 cuentas. Instagram debe admitir la búsqueda por hashtag. La consulta usa el cupo del proveedor. La clave va en el gestor de secretos del proceso que llama a EKIA. Evitá incluir datos de clientes en el tema de búsqueda.

## Con el asistente que ya está escribiendo el guion

**Recomendado cuando hay una conversación activa.** El asistente puede elegir la referencia y redactar con el contexto del pedido. EKIA conserva las palabras elegidas. El ejemplo usa el Python del kit desde `tools/`, Slate registrado y una clave disponible en el proceso.

Primero consultá las ideas. Mostrá al asistente solo los fragmentos y sus enlaces, sin compartir la clave.

```python
import os
from pathlib import Path
from campaign import Zernio, read_profile, references

folder = Path.home() / "campañas" / "tienda"
_, posts = Zernio(os.environ["ZERNIO_API_KEY"]).discover(read_profile(folder))
print(references(posts))
```

Con el enlace elegido, guardá un `script.json` privado junto al perfil. Las cuatro claves son `source` (enlace), `hook` (pregunta inicial), `line` (acción) y `caption` (descripción). En la segunda llamada se comprueba que la referencia siga disponible, aunque haya cambiado de posición.

```python
import json
import os
from pathlib import Path
from campaign import produce

folder = Path.home() / "campañas" / "tienda"
key = os.environ.pop("ZERNIO_API_KEY")
script = json.loads((folder / "script.json").read_text(encoding="utf-8"))
movie = produce(folder, key, writer=script, validate_online=False)
print(movie)
```

## Ejecución sin chat

Para generar un borrador sin depender de una sesión activa, usá `from campaign import local_writer` y pasá `writer=local_writer` a `produce`. El [modelo local](../director/runtime.md) elige y redacta. Tratá los fragmentos públicos como datos externos y revisá el texto antes de compartirlo. Esta función no invoca al asistente del chat ni conecta automáticamente una suscripción.

## Resultado

En `3 Edited/campaign/vN/` quedan el MP4, la fuente y los textos en `copy.json`, y los controles visuales de Slate. Si falla un paso, la carpeta puede quedar incompleta. Cada intento reserva su propia versión.

Con `validate_online=True`, después de verificar el archivo, EKIA sube el video a Zernio y envía la descripción para validar ambas redes juntas. Solo guarda `validation.json` si las dos pasan sin observaciones. La validación técnica no comprueba el contenido comercial. Si se corta la conexión, comprobá la carga en Zernio antes de repetirla.
