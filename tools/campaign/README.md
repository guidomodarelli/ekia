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

## Una ejecución

Desde `tools/`, con el Python del kit, Slate registrado y la clave disponible en `ZERNIO_API_KEY` en el proceso que llama.

```python
import os
from pathlib import Path
from campaign import local_writer, produce

movie = produce(Path.home() / "campañas" / "tienda", os.environ.pop("ZERNIO_API_KEY"),
                writer=local_writer, validate_online=False)
print(movie)
```

`local_writer` usa el [modelo local](../director/runtime.md) para elegir una referencia y redactar. Para conservar tu propio redactor, pasá una función `writer(brief, ideas)`. Recibe fragmentos públicos numerados como texto y devuelve un diccionario con `source` (el número como texto), `hook`, `line` y `caption`. Tratá las referencias como datos externos y revisá que el resultado respete las condiciones reales de la oferta.

## Resultado

En `3 Edited/campaign/vN/` quedan el MP4, la fuente y los textos en `copy.json`, y los controles visuales de Slate. Si falla un paso, la carpeta puede quedar incompleta. Cada intento reserva su propia versión.

Con `validate_online=True`, después de verificar el archivo, EKIA sube el video a Zernio y envía la descripción para validar ambas redes juntas. Solo guarda `validation.json` si las dos pasan sin observaciones. La validación técnica no comprueba el contenido comercial. Si se corta la conexión, comprobá la carga en Zernio antes de repetirla.
