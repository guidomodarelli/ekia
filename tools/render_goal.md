# Goal: renders lo más rápidos posible

**Objetivo:** que ver un cambio en un video cueste segundos, no minutos, tanto en un borrador como en el render final, sin perder calidad y con el menor consumo que no agregue tiempo.

Un borrador y el final son el mismo archivo. No hay un modo de baja calidad: si el borrador te gusta, ya está hecho, y si pedís un cambio se rehace solo la parte que cambió.

## Metas

Medidas con `render_benchmark.py` (12 s de video de 1080×1920, 300 cuadros). «Nube» es una máquina de 4 hilos sin placa de video, donde se midió el punto de partida. «Compu» es un Ryzen 7 5700G con placa integrada Radeon Vega: con 4 de sus hilos (2 núcleos, para comparar) y con los 16.

| `reel.py` | Antes (nube) | Primera versión (nube) | Compu, 4 hilos | Compu, 16 hilos | Meta |
|---|---|---|---|---|---|
| La primera vez | 46,8 s | 19,2 s | 10,0 a 10,1 s | 6,8 s | 10 s |
| Corregir una palabra | 46,8 s | 9,5 s | 4,1 s | 3,4 s | 5 s |
| Repetir igual | 46,8 s | 3,4 s | 1,0 s | 1,0 s | 2 s |

| Motor kinético (repo `slate`) | Antes (nube) | Primera versión (nube) | Compu, 4 hilos | Compu, 16 hilos | Meta |
|---|---|---|---|---|---|
| La primera vez | 41,5 s | 18,7 s | 10,0 a 10,2 s | 7,3 s | 10 s |
| Corregir una palabra | 41,5 s | 7,1 s | 3,0 a 3,1 s | 2,8 s | 4 s |
| Repetir igual | 41,5 s | 1,9 s | 0,9 s | 0,9 s | 1 s |

Las dos máquinas no son iguales. En la compu con 4 hilos, la primera versión tardaba 13,7 / 8,0 / 4,1 s con `reel.py` y 18,8 / 8,0 / 4,0 s con el kinético: contra eso se comparan las mejoras de abajo.

Un reel real con el motor kinético (23 s, 587 cuadros), en la compu con 16 hilos:

| Reel real | Antes | Primera versión | Ahora |
|---|---|---|---|
| La primera vez | 66,5 s | 41,4 s | 23,3 s |
| Corregir una palabra | sin medir | 26,2 s | 9,0 s |
| Repetir igual | 62,2 s | 10,4 s | 5,4 s |

| Corte del crudo (12 tramos, 9,6 s, en la nube) | Antes | Ahora | Meta |
|---|---|---|---|
| La primera vez | 24,5 s | 12,5 s (2 veces) | 6 s |
| Repetir igual | 24,5 s | 0,6 s (39 veces) | 0,6 s |

El «antes» del motor kinético y del corte se midió con otra toma sintética del mismo largo y tamaño.

## Límites

Una mejora entra solo si cumple todo esto:

- **Se ve igual o mejor.** Las cajas de los textos no se mueven más de 1 px, el sonido es idéntico y la codificación no pierde más de 0,005 de SSIM. Los cuadros que más difieren se miran.
- **Consumir menos nunca cuesta tiempo.** Si ahorrar memoria o procesador hace más lento el render, se descarta.
- **La caché nunca muestra algo viejo.** Todo lo que define un tramo está en su nombre: otro dato es otro nombre.
- **Un solo camino.** El motor nuevo reemplaza al viejo, sin una segunda implementación al lado.

## Cómo quedó armado

1. **Plan primero, píxeles después.** Se calcula qué lleva cada cuadro (cámara, textos, apoyos) antes de dibujar. Así, un cuadro no depende del anterior y se puede empezar por cualquiera.
2. **Tramos de 2 s** ([segments.py](segments.py)). Cada proceso decodifica, dibuja y codifica su tramo, sin mandar cuadros enteros de un proceso a otro. Al final se unen sin volver a comprimir.
3. **Color con una sola consulta por píxel** ([raster.py](raster.py)). FFmpeg calcula una vez la tabla con todos los colores posibles. Es más fiel: el camino anterior oscurecía la imagen un nivel de 255. Se arma una sola vez, mientras se mezcla el sonido y se dibujan las poses.
4. **Animaciones en grupo** ([hyperframes](hyperframes/README.md)). Chromium captura muchas poses en una misma página, y solo las de entrada, reposo y salida. El kit le habla directo, con 2 pestañas: con 4 tarda más en una máquina de 4 hilos y lo mismo en una de 16.
5. **Codificación más rápida** ([video_encoder.py](video_encoder.py)). El ajuste `superfast` con `mbtree`, una mirada de 10 cuadros y un punto menos de CRF hace 45 % menos trabajo que `veryfast`: pierde como mucho 0,0012 de SSIM y el archivo pesa hasta 11 % más. Con placa de video, el kit compara las dos y elige, pero solo desde 20 s de video: comparar cuesta 1 a 1,5 s y en uno más corto no se recuperan. La respuesta queda guardada para ese video.
6. **Cámara con el detalle donde se ve** (`enlarge` en [raster.py](raster.py)). Al acercarse, solo el brillo se interpola en bicúbico y el color en bilineal: 20 ms por cuadro contra 37, a menos de 0,0002 de SSIM en una toma real.
7. **Cada tramo depende solo de lo suyo.** Si un tramo no usa código del plan, editar el plan no lo rehace.
8. **Corte en paralelo**, con un cuadro completo por segundo, para que cada tramo del render abra rápido el video.

### La caché

Guarda tramos terminados, poses de las animaciones, tablas de color y tramos del corte en `~/.cache/ekia-render` (otra carpeta con `EKIA_RENDER_CACHE`). Ocupa hasta 4 GB y borra sola lo que hace más que no se usa. Se puede borrar entera: el próximo render tarda como la primera vez. `EKIA_RENDER_WORKERS` fija cuántos procesos trabajan a la vez.

## Lo que se evaluó y no entró

- **Reescribir el dibujo en Rust.** Color y cámara tardan 6 a 8 ms por cuadro en Rust contra unos 13 ms con OpenCV y NumPy. Son menos de 10 ms de unos 125 por cuadro: la mayor parte es decodificar y codificar, que ya es código nativo. A cambio habría que distribuir un binario por sistema.
- **Reescribir los motores en [fframes](https://github.com/dmtrKovalenko/fframes)** (1.5.0, Rust, dibuja con la placa por Vulkan). Una pieza simplificada, con la misma toma de 12 s y el mismo ajuste de x264, tarda 4,9 s con 4 hilos y 3,1 s con 16, contra 9,7 a 10,3 s y 6,4 a 7,1 s de los dos motores en la misma tanda. Es un piso: tiene acercamientos, color, viñeta, subtítulos animados y una tarjeta, pero no las animaciones de Chromium, la mezcla de sonido ni los registros de cajas y sonido. No entró por tres motivos:
  - No guarda tramos: corregir una palabra o repetir costaría otra vez los 4,9 s, contra 3,1 a 4,2 s y 1 s de ahora. Habría que rehacer la caché.
  - Hay que reescribir los dos motores y volver a cumplir los límites, con otro dibujo de letras. Además, 73 de 300 cuadros no coinciden con los de FFmpeg (SSIM menor a 0,99), quizá porque al pasar de 30 a 25 fps elige otro cuadro.
  - Sin placa tarda 24,3 s con 4 hilos, más del doble que el kit (5,9 s con 16), y habría que distribuir un binario por sistema. En Arch, el FFmpeg que baja ya compilado no enlaza con el x264 del sistema: hubo que compilarlo.
- **Numba.** No tiene paquete para Mac con Intel.
- **Mandarle el cuadro ya convertido (yuv420p) al codificador.** Baja un poco el procesador y menos de 1 % el tiempo.
- **Más procesos que núcleos**, o empezar un tramo mientras termina de codificarse el anterior. Con 4 hilos ya están todos ocupados: tarda igual o hasta 5 % más.
- **Otras formas de acercar la cámara.** Recortar en píxeles enteros cuesta 4,5 ms, pero corre la imagen hasta 0,67 px y se ve temblar. Pillow tarda más que el bicúbico de OpenCV.
- **Cerrar Chromium de golpe.** No ahorra nada.
- **Un borrador en baja calidad.** Bajaría la primera pasada, pero el final habría que renderizarlo entero otra vez.

## Lo que sigue

Con 4 hilos, el primer render ocupa más de tres en promedio, y leer y comprimir el video (FFmpeg) es cerca del 40 % del trabajo. Lo que queda por ganar está en hacer menos trabajo, no en repartirlo mejor:

1. Dibujar los cuadros con la placa sin cambiar de motor, y conservar los tramos y la caché. En la pieza de fframes, dibujar todo tardó lo mismo que copiar la toma sola, y FFmpeg solo, sin dibujar nada, tarda 3,6 s con 4 hilos: ahí está casi todo lo que queda por ganar en la primera vez.
2. Decodificar con la placa.
3. Bajar los 0,7 s de la verificación final de `reel.py`, revisando solo los tramos nuevos.

## Texto para `/goal`

```text
/goal Bajar el tiempo de render de ekia (tools/) y slate (styles/kinetic, cutting) hasta las metas de tools/render_goal.md, medidas con tools/render_benchmark.py y styles/kinetic/kinetic_benchmark.py: 10 s la primera vez, 5 s al corregir una palabra y 2 s al repetir, con 12 s de video en 4 hilos. En cada vuelta: medir, atacar lo que más tarda, verificar los límites del documento (cajas a 1 px, sonido idéntico, SSIM a 0,005), mirar los cuadros que más difieren, correr las pruebas de los dos repos y actualizar la tabla. Terminar cuando se cumplan las metas o cuando dos vueltas seguidas mejoren menos de 5 %, explicando con números qué lo impide.
```
