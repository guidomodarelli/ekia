# Composición con HyperFrames

EKIA y el estilo kinético de Slate comparten este motor. Chromium dibuja las capas PNG transparentes: las poses de textos y gráficos, directo con `capture_sheets.cjs`; las escenas 3D animadas, con HyperFrames. GSAP sincroniza los cambios de escala, giro y opacidad. Las escenas 3D usan los modelos de Three.js del kit. Python conserva el análisis de píxeles, las máscaras, el encuadre y la mezcla de capas. FFmpeg genera el archivo final.

## Preparación local

Con el kit instalado (Node 22.19 o superior y Bun), desde la raíz de EKIA en Linux o Mac:

```sh
(cd tools/hyperframes && ../../bun/bin/bun install --frozen-lockfile)
(cd reloop && ../bun/bin/bun install --frozen-lockfile && ../bun/bin/bun x playwright-core install chromium)
```

En Windows, usá `bun/bun.exe` en lugar de `bun/bin/bun`. Si Chromium ya está instalado para Playwright, alcanza con el primer paso. Los renders usan archivos locales y no necesitan una cuenta. El instalador anterior sigue funcionando sin este paquete.

## Elección del motor

- `EKIA_HYPERFRAMES=auto` es el valor predeterminado. Si faltan dependencias locales, las capas 2D usan Pillow y el director omite las plantillas 3D en modo automático.
- `EKIA_HYPERFRAMES=on` exige el motor al generar capas. Si falta una dependencia, la exportación se detiene. Un error durante una animación detiene la entrega también en modo automático.
- `EKIA_HYPERFRAMES=off` permite editar sin navegador con Pillow. Las plantillas 3D requieren HyperFrames y Chromium. Una solicitud explícita de esas plantillas sin el motor informa el requisito.
- `HYPERFRAMES_BROWSER_PATH` permite indicar la ruta absoluta a un Chromium local compatible.

Los dos estilos piden poses sueltas con `render_cells`: cada palabra o gráfico en su entrada, en reposo y en su salida, recortado a su caja. Muchas poses entran en cada página, porque lo caro es abrir Chromium y sacar cada captura, y se capturan hasta cuatro páginas a la vez. Si una pose da un error o una imagen no se puede leer, el render se detiene. Cada pose queda en la [caché de renders](../render_goal.md#la-caché) y no se vuelve a dibujar. `render_frames` sigue disponible para las animaciones que ocupan todo el cuadro, como las escenas 3D del director.

## Desarrollo

El módulo recibe únicamente plantillas del kit. El texto de una transcripción se escapa antes de incluirlo en HTML o SVG. Nunca pases como código una respuesta del modelo, una ruta del proyecto o texto del usuario. En `render_cells`, el script de cada pose recibe `node` (su caja) y `state`, arma su línea de tiempo pausada y la lleva a ese momento. Cada pose se arma recién cuando se captura su página. GSAP no dibuja el instante cero de una línea pausada: el estado inicial se aplica aparte, con `gsap.set` o `fromTo`. En `render_frames`, el script dispone de `root` y de una línea de tiempo GSAP pausada llamada `timeline`. El primer cuadro corresponde al instante cero. La carpeta temporal pertenece al llamador.

Para comprobar animación, transparencia, errores, duración, color y composición en un MP4, desde `tools/`:

```sh
EKIA_HYPERFRAMES=on ../python/bin/python -m pytest -n 0 tests/test_hyperframes.py tests/test_hybrid_reel.py tests/test_director_scenes_render.py tests/test_reel_render.py
```
