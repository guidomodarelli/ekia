# Comparar ediciones en Reloop

Abrí una edición de la Biblioteca y elegí **Comparar**. En Lite, tocá el ícono de las dos columnas. La edición abierta es **A** y la que elijas en la lista es **B**. Primero aparecen las de la misma carpeta.

1. Alterná entre A y B. Se conservan el segundo, el volumen, el silencio y la velocidad. Al salir podés retomar la revisión original donde la dejaste.
2. Marcá inicio y fin en el reproductor o escribí los segundos. **Tramos comentados** ubica las marcas de cualquiera de las dos ediciones. Un comentario puntual toma hasta un segundo y medio a cada lado. **Repetir tramo** reproduce solo ese intervalo.
3. Elegí qué conservar. **Imagen completa** marca juntos textos, encuadre, movimiento, gráficos, cortes y color. Podés cambiar una fila o volver a tocar una elección para desmarcarla. La mezcla de audio va aparte.
4. Escribí el motivo y tocá **Guardar decisión**. La última elección de una fila manda solo dentro del tramo seleccionado. Las demás se mantienen. Donde todavía nadie eligió se conserva A.
5. Revisá el **Historial** o agregá otra decisión. **Pedir versión integrada** abre Crear con la revisión guardada. Los cambios posteriores quedan en otra revisión.

Los segundos se miden desde el inicio de cada archivo. Si A y B tienen cortes en momentos distintos, revisá que las palabras y las acciones coincidan antes de pedir la mezcla. La comparación llega al final de la edición más corta. Si A sigue, se conserva su final.

El borrador se mantiene al cerrar el comparador y volver a abrirlo en el mismo video. Guardá antes de recargar la página o cambiar de dispositivo. Si otra persona guardó primero o se perdió una respuesta, **Comprobar historial** recupera la revisión sin reenviar el pedido. La edición se puede retomar después de restaurar un video de la papelera. Al eliminarlo definitivamente también se eliminan los historiales en los que participaba.

## Integración con el kit

Para abrir la selección usá `/v/<A>?compare=choose`. Para volver al par exacto usá `/v/<A>?compare=<B>`. En Lite anteponé `/lite`. Invertir A y B cambia cuál es la base y abre otro historial.

| Operación del dueño | Resultado |
| --- | --- |
| `GET /api/compare/<A>/<B>` | Fuentes, marcas, revisión actual e historial ordenado desde la decisión más reciente. |
| `PUT /api/compare/<A>/<B>` | Agrega una decisión sobre la revisión y los archivos vistos. Recibe `revision`, `baseEtag`, `alternativeEtag`, `start`, `end`, `choices` y `reason`. El servidor aporta nombre de sesión y hora UTC. |
| `GET /api/compare/<A>/<B>/revisions/<n>` | Pedido editable en `brief` y plan reproducible en `manifest`. Los intervalos incluyen el inicio y excluyen el final. |
| `GET /api/compare/<A>/<B>/revisions/<n>/media/<source>` | Descarga `base` o `alternative` solo si el archivo coincide con el de la revisión. |

El historial vive en `comparisons/<A>/<B>.json`. El autor local es el nombre configurado en Reloop o «Vos». La revisión comienza en 1 al guardar la primera decisión. Un 409 indica un conflicto de revisión o un archivo reemplazado. Si cambió el archivo, usá las ediciones originales o iniciá una comparación con el nuevo video.

Crear recibe `/crear?comparison=<A>&revision=<n>&alternative=<B>` o su equivalente en Lite. Los títulos y motivos escritos por personas quedan fuera de las instrucciones para el agente.

## Generar y revisar el MP4

Con el Python del kit y `tools/` en la ruta de importación, usá los dos identificadores, el número de revisión y la ruta libre de la nueva versión. Para trabajar con Reloop de desarrollo, definí `RELOOP_URL` antes de importar el módulo.

```python
from compare_edits import render_comparison

result = render_comparison(base_id, alternative_id, revision, output_mp4)
```

- En modo `streams` se pueden elegir por separado la imagen completa y la mezcla de cada tramo. Si la imagen cambia, A y B deben tener el mismo tamaño. Para cambiar la mezcla hacen falta las pistas de audio. Si la pista de A queda intacta y ya es H.264 o AAC, se copia sin recomprimir.
- En modo `layers` se necesita el proyecto editable para separar elementos que ya están impresos en la imagen. Si falta el proyecto o un recurso, indicá qué material necesitás antes de seguir.
- El módulo comprueba los archivos de origen con sus identificadores de contenido, mide los medios con ffprobe y revisa dimensiones, duración y presencia de audio al terminar. Deja un MP4 nuevo y su plan `.comparison.json`. No reemplaza archivos ni sube el resultado.

Antes de entregar, mirá y escuchá cada unión y la versión completa. Revisá la voz y los textos, aplicá los controles del proyecto y compartí la versión verificada en Reloop.
