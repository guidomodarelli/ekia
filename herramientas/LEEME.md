# Herramientas del kit (para Claude)

Todo vive en `~/ekia/`. Usá siempre el Python del kit:

```bash
PY=~/ekia/python/bin/python   # en Windows: ~/ekia/python/Scripts/python.exe
H=~/ekia/herramientas
```

**En Linux** todo es igual que en Mac, salvo abrir una carpeta: `xdg-open "<carpeta>"`.

**En Windows** el Python es `python/Scripts/python.exe`. Si los comandos corren en PowerShell (sin Git Bash), usá `$HOME` en vez de `~`:

```powershell
$PY = "$HOME\ekia\python\Scripts\python.exe"
$H = "$HOME\ekia\herramientas"
& $PY "$H\felia.py" abrir
```

| Para qué | Comando |
|---|---|
| Transcribir (Parakeet, tiempos por palabra, sin internet) | `$PY $H/transcribir.py "<video>" --salida "<carpeta>"` → `.txt` y `.words.json` |
| Reel con gancho y subtítulos palabra por palabra | `$PY $H/reel.py config.json` (el formato del config está arriba de `reel.py`). Si cortaste el crudo, no le pases la transcripción del crudo: transcribe el corte solo. Deja `<reel>.words.json` para Felia |
| Abrir Felia en el navegador (la compila antes: si falla, no la prende y muestra el error) | `$PY $H/felia.py abrir` |
| Compilar Felia después de editar `felia/web` sin apagarla (solo lo que cambió, el servidor al final) | `$PY $H/felia.py compilar` |
| Probar un cambio de Felia aparte: copia, compilar después de editar, pasar a Felia real | `$PY $H/felia.py sandbox start` · `sandbox build` · `sandbox deploy --yes` · `sandbox stop` |
| Apagar Felia | `$PY $H/felia.py cerrar` |
| Subir una versión a Felia para revisar | `$PY $H/felia.py subir "<video>" --titulo "…" --carpeta Reels --skill reel --transcripcion "<video>.words.json"` |
| Ver qué hay en Felia | `$PY $H/felia.py lista` |
| Leer el feedback de un video | `$PY $H/felia.py feedback <id> "<carpeta>"` → `feedback.md` + una imagen por comentario |
| Sumar a Felia una skill que creó la persona (y verla en la lista) | `$PY $H/felia.py skills sumar <carpeta-de-la-skill> "Nombre"` · `skills` · `skills sacar <carpeta>` (skill `feedback-felia`). La lista queda en `~/ekia/felia/datos/mis-skills.json` y no se toca al actualizar |
| Contestar y cerrar un comentario | `$PY $H/felia.py responder <id> <id_comentario> "…"` y `$PY $H/felia.py resolver <id> <id_comentario>` |
| Preparar un video para YouTube | `$PY $H/youtube.py preparar …` y `guardar …` (skill `toolkit-youtube`) |
| Carruseles e historias: elegir fondos y dibujar las placas | `$PY $H/placas.py cuadros …` y `armar config.json` (skill `carruseles-e-historias`) |
| El Estudio de Felia (historias y carruseles que se revisan placa por placa) | `$PY $H/estudio.py nueva config.json --titulo "…"` · `ver <id>` · `version <id> config.json --cambio "…"` · `bajar <id>` · `fondos` |
| Plan de muchos videos de un crudo | `$PY $H/escala.py subir plan.json` y `armar …` (skill `contenido-a-escala`) |
| El armador: de tus versiones (una por gancho) a una ficha de piezas | `$PY $H/escala.py ficha <id A> <id B> … --id <proyecto> --nombre "…"` · `ver <proyecto>` · `pedir <proyecto> H2,C1,CTA1` (skill `contenido-a-escala`) |
| El render automático que hace los pedidos de «Renderizar con Claude» | `$PY $H/escala.py ayudante prender` · `estado` · `apagar` · `una` (arranca solo con Felia) |
| Los pedidos de «Espera a Claude» (notas, escenas nuevas, partes de otro contenido, un estilo) | `$PY $H/escala.py cola` · `pedido <tablero> <id>` · `cortar <tablero> <id> <N> --salida x.mp4` · `hacer <tablero> <id> --pieza N=archivo.mp4` · `tomar <tablero> <id> --chat … --nombre …` · con estilo: `unir … --salida base.mp4` y `hacer … --video final.mp4` |
| Proyectos nuevos de la página (+ Nuevo proyecto, una carpeta, «Editar a escala» en Guiones) | `$PY $H/escala.py proyectos` · `bajar <id> [archivo]` · `cortado <tablero> piezas.json` (la mejor toma de cada parte, en orden: la ficha) (skill `contenido-a-escala`) |
| «Claude atento» solo con el switch (Mac): queda de fondo y abre Claude cuando hace falta; deja una nota por trabajo en «Lo que hizo Claude atento» (en la carpeta de trabajo) y avisa una vez por tanda. Para la persona nunca es «ayudante» | `$PY $H/atento.py estado` · `autorizar` (una vez) · `instalar --kit --carpeta "<carpeta>"` · `desinstalar` |
| «Claude atento» en Windows/Linux: un chat abierto al que la persona le escribe "Prendé Claude atento" | `$PY $H/escala.py atento [número] --chat "<link del chat>" --nombre "<título>"`, de fondo (skill `contenido-a-escala`) |
| Esperar a que un video pase a «Hacer de nuevo» (trabajar con los botones de Felia) | `$PY $H/felia.py esperar "hacer de nuevo"`, en segundo plano (skill `feedback-felia`) |
| Publicar los enlaces | `$PY $H/enlaces.py publicar …` (skill `enlaces`) |
| Guiones para grabar (página Guiones), ritmo de habla y estilo de un video | `$PY $H/preproduccion.py guardar guion.json`, `gancho`, `ritmo`, `estilo "<video>"` (skill `preproduccion`) |
| Felia en el celu (misma wifi, con código) | `$PY $H/felia.py celu prender` · `celu apagar` · `celu estado` (skill `ayuda`) |
| ¿Hay una versión nueva del kit? / instalarla | `$PY $H/actualizar.py revisar` · `instalar --carpeta "<carpeta>"` · `posponer` |
| Podcast en Premiere (leer secuencias, corregir sincronía) | ver `podcast/LEEME.md` |

- ffmpeg y ffprobe: `~/ekia/bin/ffmpeg` y `~/ekia/bin/ffprobe` (`.exe` en Windows).
- Fuentes (Poppins, Plus Jakarta Sans y Apfel Grotezk, licencia libre OFL): `~/ekia/fuentes/`.
- Glosario de la transcripción: `~/ekia/herramientas/glosario.txt` (formato `mal | variante => bien`).
- Felia corre en `http://127.0.0.1:8795`. Los videos y los guiones quedan en `~/ekia/felia/datos/`.
- Las fuentes de Felia están en `~/ekia/felia/web/` (páginas `.html`, TypeScript en `web/src/`, lo estático y el servidor `_worker.js` en `web/public/`). Vite las compila a `~/ekia/felia/dist/`, que es lo que sirve wrangler: nunca edites `dist/`. Las dependencias se instalan con el Bun del kit (`~/ekia/bun/bun.exe` en Windows, `~/ekia/bun/bin/bun` en Mac y Linux), nunca con npm, pnpm ni Yarn: `cd ~/ekia/felia && ../bun/bun.exe install --frozen-lockfile` (versiones exactas, `bun.lock` va a git). Con `~/ekia/node` y `~/ekia/bun` primero en el `PATH`: `bun run build`, `bun lint` (oxlint), `bun check` (tipos), `bun fmt` (o `bun run fmt:check` para solo revisar) y `bun run test` (Vitest, no `bun test`). Vite y wrangler corren con el Node del kit.
- Felia en el celu: la puerta (`celu.py`) escucha en el puerto 8796 de la wifi y pide el código; Felia sigue solo en 127.0.0.1.
- Abrir una carpeta para la persona: `open "<carpeta>"` en Mac, `explorer "<carpeta>"` en Windows, `xdg-open "<carpeta>"` en Linux.
