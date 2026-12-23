# Goal: renders lo más rápidos posible

**Objetivo:** que ver un cambio en un video cueste segundos, no minutos, tanto en un borrador como en el render final, sin perder calidad y con el menor consumo que no agregue tiempo.

Un borrador y el final son el mismo archivo. No hay un modo de baja calidad: si el borrador te gusta, ya está hecho, y si pedís un cambio se rehace solo la parte que cambió.

## Metas

Medidas con `render_benchmark.py` (12 s de video de 1080×1920, 300 cuadros) en una máquina de 4 hilos, sin placa de video.

| `reel.py` | Antes | Ahora | Meta |
|---|---|---|---|
| La primera vez | 46,8 s | 19,2 s (2,4 veces más rápido) | 10 s |
| Corregir una palabra | 46,8 s | 9,5 s (5 veces) | 5 s |
| Repetir igual | 46,8 s | 3,4 s (14 veces) | 2 s |

| Motor kinético (repo `slate`) | Antes | Ahora | Meta |
|---|---|---|---|
| La primera vez | 41,5 s | 18,7 s (2,2 veces) | 10 s |
| Corregir una palabra | 41,5 s | 7,1 s (6 veces) | 4 s |
| Repetir igual | 41,5 s | 1,9 s (22 veces) | 1 s |

| Corte del crudo (12 tramos, 9,6 s) | Antes | Ahora | Meta |
|---|---|---|---|
| La primera vez | 24,5 s | 12,5 s (2 veces) | 6 s |
| Repetir igual | 24,5 s | 0,6 s (39 veces) | 0,6 s |

El «antes» del motor kinético y del corte se midió con otra toma sintética del mismo largo y tamaño. Todavía no hay mediciones con un reel real ni con placa de video. En una computadora con más núcleos hay más procesos a la vez (uno cada dos hilos, hasta 12), así que la primera vez debería bajar: es una proyección, no una medición.

En los videos largos pesa menos lo que se paga una sola vez (abrir Chromium, armar la tabla de color): los tramos solos salen a unos 27 cuadros por segundo en esa máquina.

## Límites

Una mejora entra solo si cumple todo esto:

- **Se ve igual o mejor.** Las cajas de los textos no se mueven más de 1 px, el sonido es idéntico y la codificación no pierde más de 0,005 de SSIM. Los cuadros que más difieren se miran.
- **Consumir menos nunca cuesta tiempo.** Si ahorrar memoria o procesador hace más lento el render, se descarta.
- **La caché nunca muestra algo viejo.** Todo lo que define un tramo está en su nombre: otro dato es otro nombre.
- **Un solo camino.** El motor nuevo reemplaza al viejo, sin una segunda implementación al lado.

## Cómo quedó armado

1. **Plan primero, píxeles después.** Se calcula qué lleva cada cuadro (cámara, textos, apoyos) antes de dibujar. Así, un cuadro no depende del anterior y se puede empezar por cualquiera.
2. **Tramos de 2 s** ([segments.py](segments.py)). Cada proceso decodifica, dibuja y codifica su tramo, sin mandar cuadros enteros de un proceso a otro. Al final se unen sin volver a comprimir.
3. **Color con una sola consulta por píxel** ([raster.py](raster.py)). FFmpeg calcula una vez la tabla con todos los colores posibles. Es más fiel: el camino anterior oscurecía la imagen un nivel de 255.
4. **Animaciones en grupo** ([hyperframes](hyperframes/README.md)). Chromium captura muchas poses en una misma página, y solo las de entrada, reposo y salida.
5. **Codificación más rápida.** El ajuste `veryfast` con un punto menos de CRF tarda alrededor de un tercio que `medium` y pesa algo menos, dentro del límite de calidad. Con placa de video, el kit sigue eligiendo el codificador de la placa cuando conviene.
6. **Corte en paralelo**, con un cuadro completo por segundo, para que cada tramo del render abra rápido el video.

### La caché

Guarda tramos terminados, poses de las animaciones, tablas de color y tramos del corte en `~/.cache/ekia-render` (otra carpeta con `EKIA_RENDER_CACHE`). Ocupa hasta 4 GB y borra sola lo que hace más que no se usa. Se puede borrar entera: el próximo render tarda como la primera vez. `EKIA_RENDER_WORKERS` fija cuántos procesos trabajan a la vez.

## Lo que se evaluó y no entró

- **Reescribir el dibujo en Rust.** Color y cámara tardan 6 a 8 ms por cuadro en Rust contra unos 13 ms con OpenCV y NumPy. Son menos de 10 ms de unos 125 por cuadro: la mayor parte es decodificar y codificar, que ya es código nativo. A cambio habría que distribuir un binario por sistema.
- **Numba.** No tiene paquete para Mac con Intel.
- **Un borrador en baja calidad.** Bajaría la primera pasada, pero el final habría que renderizarlo entero otra vez.

## Lo que sigue

En orden de cuánto puede dar:

1. Medir con un reel real y placa de video, y ajustar cuántos procesos conviene usar.
2. Bajar los 5 s de Chromium de la primera vez: dejarlo abierto entre renders o empezar los tramos que no lo necesitan.
3. Bajar los 1,3 s de la verificación final, revisando solo los tramos nuevos.
4. Decodificar con la placa.

## Texto para `/goal`

```text
/goal Bajar el tiempo de render de ekia (tools/) y slate (styles/kinetic, cutting) hasta las metas de tools/render_goal.md, medidas con tools/render_benchmark.py y styles/kinetic/kinetic_benchmark.py: 10 s la primera vez, 5 s al corregir una palabra y 2 s al repetir, con 12 s de video en 4 hilos. En cada vuelta: medir, atacar lo que más tarda, verificar los límites del documento (cajas a 1 px, sonido idéntico, SSIM a 0,005), mirar los cuadros que más difieren, correr las pruebas de los dos repos y actualizar la tabla. Terminar cuando se cumplan las metas o cuando dos vueltas seguidas mejoren menos de 5 %, explicando con números qué lo impide.
```
