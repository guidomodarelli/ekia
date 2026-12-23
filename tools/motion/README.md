# Reels 3D

Motor para hacer reels verticales de 1080×1920 a 30 fps con código: un personaje, objetos y texto en 3D, animados sobre los tiempos de tu voz. Usa React Three Fiber y dibuja cada cuadro en la placa de video.

## Uso

Desde la carpeta del kit, con su Python (`python/bin/python` en Linux y Mac, `python/Scripts/python.exe` en Windows):

```bash
python/bin/python tools/reel_3d.py new "mi-reel"
python/bin/python tools/reel_3d.py stills "mi-reel" --at 1,2.5,4
python/bin/python tools/reel_3d.py render "mi-reel" --output mi-reel.mp4
```

`new` copia una película de ejemplo de 6 segundos. `stills` deja un PNG por instante, igual al cuadro del video. Para una prueba rápida, sumá `--samples 8`.

## El proyecto

`movie.tsx` exporta por defecto los planos, los subtítulos y los tramos de texto grande. Puede importar otros archivos de su carpeta, `ekia-motion`, `react` y `three`. Las piezas disponibles están en [`library/ekia-motion/index.ts`](library/ekia-motion/index.ts).

- Todo se anima con `useMovie((time) => …)`, a partir del segundo de la película. Nada puede depender del cuadro anterior ni del azar: así un cuadro suelto sale igual que en el video.
- `<Shot span={[2.4, 6]} camera={…}>` muestra su contenido solo en ese tramo. Los tramos se tocan sin encimarse.
- `<Character pose={…} />` lleva las manos a donde esté el objeto. Con `look` cambia de aspecto: un `Look` trae la cabeza, el torso, los brazos y la cara, y conserva la misma animación.

`movie.json` lleva la duración, la voz y los efectos:

```json
{
  "duration": 12.5,
  "voice": "voz.mp3",
  "sounds": [{ "kind": "block", "time": 3.6, "pan": 0.2 }]
}
```

`time` es el instante del contacto. Todos aceptan `level_db` y `pan` (de -1 a 1).

| `kind` | Suena a | Ajuste propio |
|---|---|---|
| `slam` | Una hoja que gira y golpea | |
| `block` | Un bloque de madera que apoya | `pitch`, en Hz |
| `press` | Un material que se comprime | `duration` |
| `pen` | Una lapicera sobre papel | `duration` |
| `ring` | Un teléfono | `duration` |

La voz solo cambia de volumen: la mezcla queda en -14 LUFS, el nivel de las redes. Si la voz dura más que la película, avisa en vez de cortarla.

## Instalación

El [instalador del kit](../../INSTALL.md) lo deja listo en Linux. En otro sistema, con Reloop ya instalado:

```bash
(cd tools/motion && ../../bun/bin/bun install --frozen-lockfile)
(cd reloop && ../bun/bin/bun x playwright-core install chromium)
```

Se probó en Linux. En Windows y Mac usa la misma ruta de código, pero todavía no se comprobó. Sin una placa de video compatible dibuja por software y avisa: tarda mucho más.

## Por qué es rápido

Cada cuadro promedia 48 muestras, que dan el foco, las sombras suaves y el desenfoque de movimiento. Para que eso no se note en la espera:

- Los píxeles van de la placa a ffmpeg sin pasar por una captura PNG. Viajan en un `Blob`: el mismo envío como bytes sueltos tardaba 15 veces más.
- La placa dibuja un cuadro mientras el anterior viaja y ffmpeg comprime.
- El fondo desenfocado se guarda mientras la cámara está quieta, y sus sombras se calculan una sola vez.

En una placa integrada AMD Renoir, un cuadro lleva entre 50 y 250 ms, según el plano.
