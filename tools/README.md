# Herramientas del kit (para Claude)

[Preparar un Reel con Slate y un guion o ideas propias](campaign/README.md)

Todo vive en `~/ekia/`. Usá siempre el Python del kit:

```bash
PY=~/ekia/python/bin/python   # en Windows: ~/ekia/python/Scripts/python.exe
H=~/ekia/tools
```

**En Linux** todo es igual que en Mac, salvo abrir una carpeta: `xdg-open "<carpeta>"`.

**En Windows** el Python es `python/Scripts/python.exe`. Si los comandos corren en PowerShell (sin Git Bash), usá `$HOME` en vez de `~`:

```powershell
$PY = "$HOME\ekia\python\Scripts\python.exe"
$H = "$HOME\ekia\tools"
& $PY "$H\reloop.py" open
```

Los comandos, subcomandos y flags están en inglés; cada uno tiene su ayuda en castellano con `--help` (por ejemplo `$PY $H/scale.py make --help`).

En Reloop, [de una idea a una pieza](production.md) explica cómo retomar un proyecto desde **Hoy**, preparar un pedido para un asistente y comparar los resultados que cargaste.

Para editar directamente desde el crudo usá `auto_edit.py`. La primera ejecución prepara el [modelo local](director/runtime.md). Conservá el MP4 junto con su `.director.json`, las palabras, los cortes y la carpeta `.work`. La [revisión](director/inspection.md) de cada intento deja avisos y bloquea la entrega si hay errores. El comando devuelve en JSON las rutas locales. Al subir una versión a Reloop usá su propia transcripción y reservá `--skill reel` para reels verticales.

En la carpeta de trabajo registrada, `reloop.py upload` ejecuta `verification/verify_reel.py` de Slate antes de iniciar Reloop si la versión se identifica con `--skill reel`, tiene `.layout.json` o declara el estilo `kinetic` en `project.txt`. Si falta el verificador o informa errores, la subida se cancela. Los avisos aparecen por stderr y el JSON de la subida queda por stdout. Las subidas externas no ejecutan scripts de la carpeta del video.

En Guiones, si la carpeta registrada incluye un verificador editorial, usá [la revisión local](director/direction.md#revisión-de-guiones-en-la-carpeta-de-trabajo) tanto con `preproduction.py save` como con `preproduction.py hook`. Con `--check` revisás la versión sin subir nada. El archivo indicado con `--review` queda en tu equipo.

Para que la persona revise el texto en Reloop, incluí `"estado": "en revisión"` en el guion. En Guiones va a ver la intención y el formato. En la pestaña Guion puede leer el propósito, votar o comentar cada frase. Para corregir esa propuesta usá `save guion.json --id <id>` con el mismo identificador. Las marcas corresponden al texto que se revisó. Dejá el paso a «Por grabar» en manos de quien revisa.

| Para qué | Comando |
|---|---|
| [Editar desde uno o varios crudos](director/usage.md) sin pedir decisiones editoriales | `$PY $H/auto_edit.py "2 Raw/toma.mp4"`. Sumá las demás tomas en orden. `--brief "Mostrar cómo reservar"` orienta esta pieza y `--assets "apoyos"` autoriza la carpeta de fotos y clips de este proyecto. |
| [Elegir antes de exportar](director/usage.md#participar-antes-del-render) | Agregá `--draft` a la edición. Al aprobar el borrador, corré `$PY $H/auto_edit.py finish "3 Edited/toma/v1/reel_v1.work/draft.json"` con la ruta que devolvió el comando. |
| [Guardar una preferencia para futuras ediciones](director/profiles.md#aprender-sin-mezclar-preferencias) a pedido de la persona | `$PY $H/auto_edit.py learn --profile ana --style ekia --feedback "Menos zoom"`. Para comparar dos variantes, usá `--metrics "comparacion.json"` en lugar de `--feedback`. |
| Transcribir (Parakeet, tiempos por palabra, sin internet) | `$PY $H/transcribe.py "<video>" --output "<carpeta>"` → `.txt` y `.words.json` |
| [Renderizar un corte con una configuración](editorial/README.md) con texto, cámara, gráficos, audio y planos de apoyo | `$PY $H/reel.py config.json`. Usá la transcripción del corte u omití `words` para transcribir. Revisá el MP4 y su `.editorial.json`. Conservá el `.words.json` para Reloop. |
| [Medir cuánto tarda un render](render_goal.md) | `$PY $H/render_benchmark.py`. Usa una toma inventada y una caché propia: no toca ningún proyecto. |
| [Reel 3D hecho con código](motion/README.md): personaje, objetos y texto en React Three Fiber, con voz y efectos | `$PY $H/reel_3d.py new "<carpeta>"` · `stills "<carpeta>" --at 1,2.5` para revisar · `render "<carpeta>" --output reel.mp4` |
| Abrir Reloop en el navegador (lo compila antes: si falla, no lo prende y muestra el error) | `$PY $H/reloop.py open` (`start` lo prende sin abrir el navegador) |
| Compilar Reloop después de editar `reloop/web` sin apagarlo (solo lo que cambió, el servidor al final) | `$PY $H/reloop.py build` |
| Trabajar en la app de React de Reloop con recarga en vivo (Vite con HMR y el servidor de Reloop en el mismo proceso, en un puerto propio y con sus propios datos de prueba en `reloop/dev-data`; abre el navegador). Si Claude atento está instalado para el Reloop del kit, mientras el dev está prendido también lo escucha (el switch de la página del dev, guardado en `reloop/dev-data`) y lo prende si no estaba corriendo | `$PY $H/reloop.py dev` (corre `bun run dev --port <5173 o uno libre>` de `reloop/`; `--no-browser` para no abrirlo; Ctrl+C lo apaga y Claude atento deja de escucharlo) |
| Probar un cambio de Reloop aparte: copia, compilar después de editar, pasar a Reloop real | `$PY $H/reloop.py sandbox start` · `sandbox build` · `sandbox deploy --yes` · `sandbox stop` |
| Apagar Reloop | `$PY $H/reloop.py stop` |
| Subir una versión a Reloop para revisar | `$PY $H/reloop.py upload "<video>" --title "…" --folder Reels --skill reel --transcript "<video>.words.json"` |
| Subir un reel con sus pausas para que la persona las marque (sección «Pausas» del video y botón de pausas en el celu): cada pausa entre palabras que midió `cut.py` (repo slate), con su momento en el reel (de `<reel>.cuts.json`), su clase, en cuánto quedó, quién decidió y por qué | `$PY $H/reloop.py upload "<video>" --title "…" --transcript "<video>.words.json" --pauses "<carpeta del proyecto>"` (o los `.pauses.json` del corte; la persona de las marcas sale de `para:` de `project.txt`) |
| Las pausas de un video desde Claude: verlas (⚠ las que esperan a la persona), marcarlas y llevar las marcas de Reloop a `<crudo>.pause_marks.json`, que `cut.py` usa al volver a cortar. Reloop guarda las marcas en `pauses/<vid>.json` y no escribe en la compu: `list`, `mark` y `feedback` sincronizan solos; `sync` sin id sincroniza todos los videos. Con «Claude atento» corriendo, además, las marcas de la página llegan solas al archivo sin correr nada: apenas se marca una pausa (Reloop lo anota y la línea del escucha trae `pauses:<ms>`) y, de respaldo, cada 60 s (`PAUSE_SYNC_SECONDS` de `watcher.py`); solo escribe los archivos que cambiaron, no abre a Claude y va también con el switch apagado (ahí tarda hasta 30 s). No toca las del Reloop de `reloop.py dev`. Gana la marca de la persona sobre la de Claude, y Claude nunca pisa la de la persona | `$PY $H/reloop.py pauses list <id> [--json]` · `pauses mark <id> <id_pausa> ok\|keep\|shorten --author claude [--needs-review] [--note "…"]` · `pauses sync [<id> …]` |
| Anotar qué se espera de un video **antes** de ver sus números: queda con el guion, la apertura que se escucha, su versión, el formato y el archivo subido, y no se modifica después. Si Reloop ya tiene números o una captura, o si quien escribe ya los vio (`--seen yes`), queda como análisis retrospectivo. Se ve en «Resultados» del video, y el guion muestra qué apertura se publicó | `$PY $H/reloop.py forecast <id> --script-id <guion> --hypothesis "…" [--opening N] [--risk "…"] [--quote "…"] [--seen yes\|no]` (sin `--hypothesis`, muestra lo anotado) |
| Ver cómo le fue a un video **frente a tus propios videos comparables**: misma red, cuenta, distribución (orgánica o con publicidad), propósito y formato, medidos con una cantidad parecida de días publicados. Da la mediana de cada número con cuántos videos la forman, en qué se diferencian y cuáles quedaron afuera con su motivo. Con menos de 5 no hay referencia y dice qué falta. En un video para vender dice además si trajo consultas o conversiones con origen comprobable (`sales`) | `$PY $H/reloop.py reference <id>` |
| Ver qué hay en Reloop | `$PY $H/reloop.py list` |
| Leer el feedback de un video | `$PY $H/reloop.py feedback <id> "<carpeta>"` (`--all` suma los resueltos) → `feedback.md` + una imagen por comentario. Usa la guía `skill-rules/<skill>.md` del proyecto cuando existe. Busca las instrucciones en `.agents/skills`, `.claude/skills` y finalmente en `~/.claude/skills`. |
| Sumar a Reloop una skill que creó la persona (y verla en la lista) | `$PY $H/reloop.py skills add <carpeta-de-la-skill> "Nombre"` · `skills` · `skills remove <carpeta>` (skill `feedback-reloop`). La lista queda en `~/ekia/reloop/data/custom-skills.json` y no se toca al actualizar |
| Contestar y cerrar un comentario | `$PY $H/reloop.py reply <id> <id_comentario> "…"` y `$PY $H/reloop.py resolve <id> <id_comentario>` |
| Papelera y copias de seguridad | `$PY $H/reloop.py trash` · `restore <id>` · `backup list` · `backup create` · `backup restore <copia> [--key m/<id>.json]` |
| Carruseles e historias: elegir fondos y dibujar las placas | `$PY $H/slides.py frames "<video>" --output "<carpeta>"` y `build config.json` (skill `carruseles-e-historias`) |
| El Estudio de Reloop (historias y carruseles que se revisan placa por placa) | `$PY $H/studio.py new config.json --title "…"` · `show <id>` · `version <id> config.json --change "…"` · `download <id>` · `backgrounds` |
| Plan de muchos videos de un crudo | `$PY $H/scale.py upload plan.json` y `assemble …` (skill `contenido-a-escala`) |
| El armador: de tus versiones (una por gancho) a una ficha de piezas | `$PY $H/scale.py sheet <id A> <id B> … --id <proyecto> --name "…"` · `show <proyecto>` · `request <proyecto> H2,C1,CTA1` (skill `contenido-a-escala`) |
| El proceso automático que atiende «Generar con Claude» en Variantes de video | `$PY $H/scale.py helper start` · `status` · `stop` · `once` (arranca solo con Reloop) |
| Los pedidos de «Espera a Claude» (notas, escenas nuevas, partes de otro contenido, un estilo) | `$PY $H/scale.py queue` · `job <tablero> <id>` · `cut <tablero> <id> <N> --output x.mp4` · `make <tablero> <id> --piece N=archivo.mp4` · `claim <tablero> <id> --chat … --name …` · con estilo: `join … --output base.mp4` y `make … --video final.mp4` |
| Proyectos de Variantes de video («Nuevo proyecto» o «Crear variantes» desde una carpeta o un guion) | `$PY $H/scale.py projects` · `download <id> [archivo]` · `trimmed <tablero> piezas.json` (la mejor toma de cada parte, en orden: la ficha) (skill `contenido-a-escala`) |
| «Claude atento» solo con el switch (Windows, Mac y Linux): arranca con Reloop (lo lanza `reloop.py`), queda de fondo sin ventana y abre Claude cuando hace falta (también para ordenar las ideas que se guardan en la página Ideas y para responder lo que la persona le escribe en el chat de una idea o de un guion); deja una nota por trabajo en «Lo que hizo Claude atento» (en la carpeta de trabajo) y avisa una vez por tanda. También lleva solo, sin abrir a Claude, las marcas de pausas del Reloop del kit a cada `<crudo>.pause_marks.json` (apenas se marca una y cada 60 s): lo que escribe y los problemas (un proyecto que se movió, Reloop apagado) van a su log una vez, con el archivo y el video, sin frenar al resto, y `status` dice cuántas marcas llevó, a cuántos archivos y cuándo. Escucha uno o más Reloop (fuentes): el Claude que abre trabaja sobre el Reloop de ese trabajo (`RELOOP_URL`), y uno apagado (como el de `reloop.py dev`) se espera en silencio sin frenar a los demás. Para la persona nunca es «ayudante» | `$PY $H/watcher.py status` · `authorize` (una vez) · `install --kit --folder "<carpeta>"` (una vez) · `uninstall` |
| Esperar a que un video pase a «Hacer de nuevo» (trabajar con los botones de Reloop) | `$PY $H/reloop.py wait redo`, en segundo plano (skill `feedback-reloop`). Estados: `review`, `redo`, `approved`, `rejected` |
| Guiones, ritmo de habla y estilo | `$PY $H/preproduction.py save guion.json`, `hook`, `opening <id>` (qué se oye y se ve al segundo 1, 3 y 6), `pace`, `style "<video>"` (skill `preproduccion`). Usá `gancho`, `lineas` y hasta dos `ganchos_extra`. Si viene de Ideas, incluí `idea_id`. Para completar `descripcion` o `recursos` sin cambiar las frases usá `$PY $H/preproduction.py recording <id> archivo.json`. Los recursos admiten mensaje, pregunta y hasta seis imágenes o PDF de 10 MB cada uno, con rutas relativas al JSON. |
| Guardar una idea que te cuenta la persona (de contenido, de videos, de su público) y verlas en la página Ideas (`/ideas`); antes, compararla con las que hay y decidir si es suelta, relacionada (`--link <id>`), variante (`--variant-of <id>`) o una mejora de otra (`merge <id> --said "…" --note "…"`) | `$PY $H/ideas.py add "<título>" --body "…" --tag reels --tag público [--link <id>] [--variant-of <id>]` · `merge <id> (--from <id> \| --said "…") --note "…" [--body "…"]` · `list [--status new]` · `show <id>` · `status <id> doing` (`new`, `doing`, `done`, `discarded`) · `edit <id> --title "…"` · `delete <id> --confirm` · `open` |
| Guardar una historia de Instagram (secuencia corta de pantallas) que pide la persona en la página Historias (`/stories`) o te cuenta en el chat; las fotos y los videos los sube ella; antes de proponer leé lo que publicó o descartó | `$PY $H/stories.py save historia.json [--id <id>]` (`title`, `purpose` el grupo, `kind` el tipo, `why`, `scriptId`, `frames`) · `list [--script] [--status]` · `show <id> [--json]` · `learnings` |
| Guardar una serie (varios reels conectados por un tema, uno por día) que pide la persona en la página Series (`/series`) o te cuenta en el chat; un episodio lleva tema, día, intención y formato de las listas de Guiones, y un guion que sale de un episodio («Crear guion») lleva su `episodio_id` en el guion.json | `$PY $H/series.py save serie.json [--id <id>]` (`title`, `description`, `startDate`, `episodes`) · `list` · `show <id> [--json]` |
| Ordenar las ideas que la persona escribió o dictó en la página Ideas (quedan «sin ordenar» hasta que Claude atento les pone título, detalle y etiquetas; lo que dijo se conserva) | `$PY $H/ideas.py list --unorganized` · `organize <id> --title "…" --body "…" --tag … --tag …` (falla si ya estaba ordenada: cambiala con `edit`) |
| Responder el chat de una idea en la página Ideas (la persona pide cambios sobre una idea ordenada; Claude atento los recibe como «Editar ideas»): la idea como está, lo que se habló y la guía para responder | `$PY $H/ideas.py pending-chats` · `reply <id> --answers <mensaje> --message "…" [--title "…"] [--body "…"] [--tag …]` (cambia la idea y contesta en un paso; falla si ya estaba respondida o cancelada) |
| Responder el chat de un guion en la página Guiones (Claude atento lo recibe como «Conversar guiones»): el guion, lo que se habló, el fragmento elegido y la guía. Conversar nunca cambia el guion | `$PY $H/preproduction.py pending-chats` · `reply <id> --answers <mensaje> --message "…"` |
| Reloop en el celu (misma wifi, con código) | `$PY $H/reloop.py phone start` · `phone stop` · `phone status` (skill `ayuda`) |
| Instalar el kit en una compu Linux nueva, o ver qué le falta a esta (corre con el `python3` del sistema; guía en `INSTALL.md`) | `python3 $H/install.py` · `--check` · `--folder "<carpeta>"` |
| ¿Hay una versión nueva del kit? / instalarla | `$PY $H/update.py check` · `install --folder "<carpeta>"` · `postpone` |
| Podcast en Premiere (leer secuencias, corregir sincronía) | ver `podcast/README.md` |

- ffmpeg y ffprobe: `~/ekia/bin/ffmpeg` y `~/ekia/bin/ffprobe` (`.exe` en Windows).
- Fuentes (Poppins, Plus Jakarta Sans y Apfel Grotezk, licencia libre OFL): `~/ekia/fonts/`.
- Glosario de la transcripción: `~/ekia/tools/glossary.txt` (formato `mal | variante => bien`).
- El modelo de transcripción: `~/ekia/model/`.
- Reloop corre en `http://127.0.0.1:8795`. Los videos y los guiones quedan en `~/ekia/reloop/data/`; las copias de seguridad, en `~/ekia/reloop/backups/`.
- Las fuentes de Reloop están en `~/ekia/reloop/web/` (páginas `.html`, TypeScript en `web/src/`, el servidor Hono en `web/src/server/` y lo estático en `web/public/`). Vite las compila a `~/ekia/reloop/dist/`, que es lo que sirve wrangler: nunca edites `dist/`. Las dependencias se instalan con el Bun del kit (`~/ekia/bun/bun.exe` en Windows, `~/ekia/bun/bin/bun` en Mac y Linux), nunca con npm, pnpm ni Yarn: `cd ~/ekia/reloop && ../bun/bun.exe install --frozen-lockfile` (versiones exactas, `bun.lock` va a git). Con `~/ekia/node` y `~/ekia/bun` primero en el `PATH`: `bun run build`, `bun lint` (oxlint), `bun check` (tipos), `bun fmt` (o `bun run fmt:check` para solo revisar) y `bun run test` (Vitest, no `bun test`). Vite y wrangler corren con el Node del kit.
- Reloop en el celu: la puerta (`phone.py`) escucha en el puerto 8796 de la wifi y pide el código; Reloop sigue solo en 127.0.0.1.
- Abrir una carpeta para la persona: `open "<carpeta>"` en Mac, `explorer "<carpeta>"` en Windows, `xdg-open "<carpeta>"` en Linux.
