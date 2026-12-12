# Modelo local del director

La primera edición prepara [Qwen3.5-4B](https://huggingface.co/Qwen/Qwen3.5-4B) en la [distribución GGUF de ggml-org](https://huggingface.co/ggml-org/Qwen3.5-4B-GGUF/tree/8d43d974efc48399cb58957ad49c8b26bf5a109c), con el modelo de texto Q4_K_M y el proyector visual Q8_0. Usá el Python del kit. No hace falta una cuenta ni una GPU.

## Instalación

Dejá unos 4 GB de disco libres para las descargas y el motor. Los pesos ocupan unos 3,4 GB y se comparten entre los proyectos del mismo usuario. La caché está en `~/.cache/ekia-director/` (Windows, `%USERPROFILE%\.cache\ekia-director`). La descarga inicial usa HTTPS. El kit compara cada SHA-256 con [model_files.py](model_files.py) antes de usar el archivo, incluso en sesiones posteriores. Si la huella de un archivo en caché falla, apartalo y repetí la operación.

El [motor de llama.cpp b12977](https://github.com/ggml-org/llama.cpp/releases/tag/b12977) tiene paquetes de CPU para Linux, macOS y Windows en x64 y ARM64. Se elige el correspondiente a la plataforma que informa Python. La prueba con pesos reales se realizó en Linux x64. En los demás destinos se probó la selección del paquete, sin ejecutar los binarios.

Para preparar un equipo que va a trabajar sin conexión, desde `tools/` ejecutá esto con Python del kit en el destino. Solo imprime las rutas de descarga fijadas y sus huellas.

```python
import platform
from director.model_files import LANGUAGE_MODEL, VISUAL_MODEL, engine_source

engine = engine_source(platform.system(), platform.machine())
for artifact in (engine, LANGUAGE_MODEL, VISUAL_MODEL):
    print(artifact.url, artifact.sha256)
```

Descargá los tres archivos desde otro equipo y copialos directamente en la caché del destino con los nombres originales. Conservá comprimido el paquete del motor. Cada edición lo extrae en una carpeta privada y elimina esa copia temporal cuando termina. La carpeta debe permitir ejecutar programas.

## Privacidad y contrato

La inferencia se hace en el equipo local. Se inicia un proceso por edición y se lo reutiliza para todos los pedidos. El [servidor de llama.cpp](https://github.com/ggml-org/llama.cpp/blob/b12977/tools/server/README.md) trabaja sin interfaz web, con modo sin conexión, una clave aleatoria por proceso y un puerto de loopback asignado por el sistema. La conexión directa a `127.0.0.1` evita proxies y redirecciones. Los cuadros y los textos se envían solo al proceso local. La clave nunca se incluye en la línea de comandos.

```python
from director.runtime import local_model
from director.schema import choice_schema, object_schema

with local_model(progress=print) as model:
    answer = model.ask(
        "Clasificá el objeto de esta frase.",
        "La reunión está anotada en la agenda.",
        object_schema(asset=choice_schema(["camera", "agenda"])),
        max_tokens=64,
    )
    print(answer)
```

Para enviar imágenes usá `images=(jpeg_bytes,)`. El contexto de 12.288 tokens incluye el pedido y la respuesta. El motor reserva entre 1.024 y 1.280 tokens por imagen y la respuesta tiene un máximo predeterminado de 512 tokens. Repartí los cortes largos en pedidos acotados. La IA ve los cuadros proporcionados y el texto. La medición del audio corresponde a otras herramientas del kit.

El esquema restringe la generación y [schema.py](schema.py) vuelve a comprobar la forma de la respuesta. Usá objetos con `properties`, `required` y `additionalProperties: false`, listas con `items` y límites de cantidad, texto con límites de longitud, enteros y números con límites inclusivos, booleanos, nulos y opciones `enum`. Un JSON truncado, duplicado o incompatible detiene el pedido. Una respuesta estructuralmente válida todavía requiere comprobar su sentido.

## Comprobación

Desde `tools/`, `../python/bin/python -m pytest -n 0 tests/test_director_runtime*.py` comprueba descargas, integridad, paquetes, mensajes multimodales, respuestas incompatibles y cierre del proceso sin descargar pesos. Para comprobar el modelo real usá el ejemplo anterior. Si el motor no arranca en dos minutos o deja de responder durante diez minutos, revisá la memoria libre, los permisos de ejecución y los archivos de la caché.
