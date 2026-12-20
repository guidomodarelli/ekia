# Composición con HyperFrames

EKIA y el estilo kinético de Slate comparten este motor. HyperFrames captura capas PNG transparentes en Chromium. GSAP sincroniza los cambios de escala, giro y opacidad. Las escenas 3D usan los modelos de Three.js del kit. Python conserva el análisis de píxeles, las máscaras, el encuadre y la mezcla de capas. FFmpeg genera el archivo final.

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

Los lotes se generan en directorios temporarios. Reservá espacio para una imagen PNG por cuadro de las capas del estilo base. El estilo kinético agrupa las entradas y reutiliza la imagen estable de cada palabra.

## Desarrollo

El módulo recibe únicamente plantillas del kit. El texto de una transcripción se escapa antes de incluirlo en HTML o SVG. Nunca pases como código una respuesta del modelo, una ruta del proyecto o texto del usuario. El script dispone de `root` y de una línea de tiempo GSAP pausada llamada `timeline`. El primer cuadro corresponde al instante cero. La carpeta temporal pertenece al llamador.

Para comprobar animación, transparencia, errores, duración, color y composición en un MP4, desde `tools/`:

```sh
EKIA_HYPERFRAMES=on ../python/bin/python -m pytest -n 0 tests/test_hyperframes.py tests/test_hybrid_reel.py tests/test_director_scenes_render.py tests/test_reel_render.py
```
