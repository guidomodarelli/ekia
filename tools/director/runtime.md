# Modelo local del director

La edición normal usa **Qwen3.5-4B** si hay recursos suficientes. El director se ejecuta en CPU. El redactor local de campañas es opcional y la elección no cambia quién escribe en Reloop.

## Selección por tarea

Con `EKIA_LOCAL_MODEL=auto` (valor predeterminado), EKIA comprueba los hilos disponibles y la RAM libre antes de preparar los archivos. Son márgenes orientativos para el motor, el contexto y la edición.

| Modelo | RAM disponible | Hilos en automático | Uso | Descarga aproximada |
| --- | ---: | ---: | --- | ---: |
| [2B](https://huggingface.co/unsloth/Qwen3.5-2B-GGUF) | 4 GiB | 1 | Equipos con menos recursos | 1,95 GB |
| [4B](https://huggingface.co/ggml-org/Qwen3.5-4B-GGUF) | 8 GiB | 4 | Edición habitual | 3,4 GB |
| [9B](https://huggingface.co/unsloth/Qwen3.5-9B-GGUF) | 24 GiB | Manual | Comparaciones puntuales | 6,6 GB |

Para elegir manualmente, definí `EKIA_LOCAL_MODEL` como `2b`, `4b` o `9b` en el proceso que ejecuta la edición. Se aplica el mínimo de RAM si se puede medir. Con menos de 4 GiB se detiene antes de descargar. Sin una lectura de RAM, el modo automático usa 4B o 2B según los hilos. El 9B queda como opción manual porque en una prueba corta de tres textos comerciales tardó más sin mejorar la cantidad de borradores listos para usar. La selección automática evita descargarlo incluso si sobra RAM. Los archivos de 2B y 9B se separan por carpeta porque sus proyectores visuales tienen el mismo nombre.

## Instalación

La caché está en `~/.cache/ekia-director/` (Windows, `%USERPROFILE%\.cache\ekia-director`). La descarga inicial usa HTTPS. El kit compara cada SHA-256 con [model_files.py](model_files.py) antes de usar el archivo, incluso en sesiones posteriores. Si la huella de un archivo en caché falla, apartalo y repetí la operación.

El [motor de llama.cpp b12977](https://github.com/ggml-org/llama.cpp/releases/tag/b12977) tiene paquetes de CPU para Linux, macOS y Windows en x64 y ARM64. Se elige el correspondiente a la plataforma que informa Python. La prueba con pesos reales se realizó en Linux x64. En los demás destinos se probó la selección del paquete, sin ejecutar los binarios.

Para preparar un equipo que va a trabajar sin conexión, desde `tools/` ejecutá esto con Python del kit en el destino. Solo imprime las rutas de descarga fijadas y sus huellas.

```python
import platform
from director.model_files import MODELS, engine_source

engine = engine_source(platform.system(), platform.machine())
for artifact in (engine, *MODELS["4b"]):  # elegí el tamaño que vas a usar
    print(artifact.url, artifact.sha256)
```

Descargá los tres archivos desde otro equipo y copialos directamente en la caché del destino con los nombres originales (raíz para el motor y 4B, subcarpetas `2b/` y `9b/` para los otros pares). Conservá comprimido el paquete del motor. Cada edición lo extrae en una carpeta privada y elimina esa copia temporal cuando termina. La carpeta debe permitir ejecutar programas.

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
