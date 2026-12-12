# Apoyos visuales de un proyecto

Con `--assets` podés entregar fotos, ilustraciones y clips en una sola carpeta, incluso en la primera edición de una persona. Alcanza con indicar la carpeta. EKIA analiza los archivos localmente y prepara las descripciones para que el [director](direction.md) decida qué mostrar en cada frase. Si ningún recurso explica la idea, puede mantener la toma principal.

```sh
python tools/auto_edit.py toma.mp4 --assets apoyos
```

Incluí solo material propio o autorizado para ese proyecto. Se leen de 1 a 64 archivos del primer nivel, sin entrar en subcarpetas. Se admiten imágenes fijas JPG, JPEG, PNG o WebP y clips MP4, MOV, M4V, WebM o MKV con una duración de video comprobable. Si hay enlaces, animaciones en formato de imagen, archivos ilegibles o formatos ajenos, el proceso informa el problema antes de consultar al modelo. La música se elige por separado.

## Qué ve el modelo

- Cada foto se orienta con [Pillow](https://pillow.readthedocs.io/en/stable/reference/ImageOps.html#PIL.ImageOps.exif_transpose) y se compone sobre gris para respetar las zonas transparentes. El JPEG de análisis excluye los metadatos EXIF.
- En los clips, [ffprobe](https://ffmpeg.org/ffprobe.html#Main-options) mide la primera pista de video. El montaje reproduce el apoyo desde el principio, por eso el mosaico contiene el primer cuadro, uno en la mitad y otro al 90 % de la duración.
- El [modelo local de imagen y texto](https://huggingface.co/Qwen/Qwen3.5-4B) recibe un solo mosaico de hasta cuatro recursos por pedido, sin nombres de archivo, rutas ni sonido. Cada posición tiene su propia respuesta para conservar la asociación con la copia privada. Para cada región se pide primero el sujeto en singular (`family`, hasta 20 caracteres). Luego se piden de cuatro a ocho palabras que describan el objeto y sus símbolos distintivos (`description`, hasta 128 caracteres). Un ícono de olla permite distinguir una receta de una lista con marcas de verificación.

Las familias permiten que un objeto reaparezca en otro estado. El modelo debe indicar `desconocido` si no reconoce el sujeto. Cuando devuelve ese valor o un formato genérico como «imagen» o «video», el recurso conserva su identificador individual como familia. Así, dos clips sin un sujeto claro se evalúan por separado. Una respuesta vacía impide guardar el índice.

En una prueba local con tres imágenes y un clip, pedir primero los detalles dejó las cuatro familias vacías. Al invertir el orden y pedir los íconos, la descripción recuperó la olla. El modelo todavía llamó «lista» a los dos documentos y «video» al clip. Es una observación sobre ese mosaico. La descripción y su correspondencia con la frase siguen siendo necesarias para decidir el apoyo.

El tamaño del lote y los instantes de muestreo son decisiones del kit. Para 64 archivos, 16 mosaicos reducen el presupuesto máximo de visión de 81 920 a 20 480 tokens con la [configuración del motor](runtime.py). Tres cuadros pueden omitir una acción breve, y la descripción puede confundir objetos parecidos. Las asociaciones del modelo son inferencias. El tipo de archivo y la duración se validan por separado.

## Cómo se reanuda

`validate_folder(folder)` comprueba ubicación, extensiones y cantidad de recursos sin cargar el modelo. `index_assets(model, folder, work)` valida el contenido y guarda las copias completas y el índice en `assets/` dentro de la versión privada. Conservá espacio para las copias, que incluyen los metadatos y el audio originales. Los identificadores combinan el orden de los archivos con una huella de su contenido. Las rutas para el render se guardan aparte del catálogo que recibe el director.

`load_assets(work)` recupera el mismo catálogo sin conectar al modelo ni volver a abrir la carpeta original. Rechaza rutas externas, copias reemplazadas y enlaces. Si querés cambiar los apoyos, creá otra versión. La [biblioteca de un perfil](profiles.md#autorizar-recursos) sigue disponible para recursos permanentes y el índice de proyecto queda en su versión.

Desde `tools/`, verificá el flujo con `../python/bin/python -m pytest -n 0 tests/test_director_library.py tests/test_director_profiles_catalog.py`. Se usan imágenes y clips generados para las pruebas, FFmpeg real y respuestas controladas en el límite de inferencia. El ensayo no necesita red ni pesos de IA.
