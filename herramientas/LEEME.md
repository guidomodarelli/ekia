# Herramientas del kit (para Claude)

Todo vive en `~/editar-con-ia/`. Usá siempre el Python del kit:

```bash
PY=~/editar-con-ia/python/Scripts/python.exe
H=~/editar-con-ia/herramientas
```

**En Linux** todo es igual que en Mac, salvo abrir una carpeta: `xdg-explorer "<carpeta>"`.

**En Windows** el Python es `python/Scripts/python.exe`. Si los comandos corren en PowerShell (sin Git Bash), usá `$HOME` en vez de `~`:

```powershell
$PY = "$HOME\editar-con-ia\python\Scripts\python.exe"
$H = "$HOME\editar-con-ia\herramientas"
& $PY "$H\doom.py" abrir
```

| Para qué | Comando |
|---|---|
| Transcribir (Parakeet, tiempos por palabra, sin internet) | `$PY $H/transcribir.py "<video>" --salida "<carpeta>"` → `.txt` y `.words.json` |
| Reel con gancho y subtítulos palabra por palabra | `$PY $H/reel.py config.json` (el formato del config está arriba de `reel.py`). Si cortaste el crudo, no le pases la transcripción del crudo: transcribe el corte solo. Deja `<reel>.words.json` para DOOM |
| Abrir DOOM en el navegador | `$PY $H/doom.py abrir` |
| Apagar DOOM | `$PY $H/doom.py cerrar` |
| Subir una versión a DOOM para revisar | `$PY $H/doom.py subir "<video>" --titulo "…" --carpeta Reels --skill reel --transcripcion "<video>.words.json"` |
| Ver qué hay en DOOM | `$PY $H/doom.py lista` |
| Leer el feedback de un video | `$PY $H/doom.py feedback <id> "<carpeta>"` → `feedback.md` + una imagen por comentario |
| Sumar a DOOM una skill que creó la persona (y verla en la lista) | `$PY $H/doom.py skills sumar <carpeta-de-la-skill> "Nombre"` · `skills` · `skills sacar <carpeta>` (skill `feedback-doom`). La lista queda en `~/editar-con-ia/doom/datos/mis-skills.json` y no se toca al actualizar |
| Contestar y cerrar un comentario | `$PY $H/doom.py responder <id> <id_comentario> "…"` y `$PY $H/doom.py resolver <id> <id_comentario>` |
| Preparar un video para YouTube | `$PY $H/youtube.py preparar …` y `guardar …` (skill `toolkit-youtube`) |
| Carruseles e historias: elegir fondos y dibujar las placas | `$PY $H/placas.py cuadros …` y `armar config.json` (skill `carruseles-e-historias`) |
| El Estudio de DOOM (historias y carruseles que se revisan placa por placa) | `$PY $H/estudio.py nueva config.json --titulo "…"` · `ver <id>` · `version <id> config.json --cambio "…"` · `bajar <id>` · `fondos` |
| Plan de muchos videos de un crudo | `$PY $H/escala.py subir plan.json` y `armar …` (skill `contenido-a-escala`) |
| El armador: de tus versiones (una por gancho) a una ficha de piezas | `$PY $H/escala.py ficha <id A> <id B> … --id <proyecto> --nombre "…"` · `ver <proyecto>` · `pedir <proyecto> H2,C1,CTA1` (skill `contenido-a-escala`) |
| El render automático que hace los pedidos de «Renderizar con Claude» | `$PY $H/escala.py ayudante prender` · `estado` · `apagar` · `una` (arranca solo con DOOM) |
| Los pedidos de «Espera a Claude» (notas, escenas nuevas, partes de otro contenido, un estilo) | `$PY $H/escala.py cola` · `pedido <tablero> <id>` · `cortar <tablero> <id> <N> --salida x.mp4` · `hacer <tablero> <id> --pieza N=archivo.mp4` · `tomar <tablero> <id> --chat … --nombre …` · con estilo: `unir … --salida base.mp4` y `hacer … --video final.mp4` |
| Proyectos nuevos de la página (+ Nuevo proyecto, una carpeta, «Editar a escala» en Guiones) | `$PY $H/escala.py proyectos` · `bajar <id> [archivo]` · `cortado <tablero> piezas.json` (la mejor toma de cada parte, en orden: la ficha) (skill `contenido-a-escala`) |
| «Claude atento» solo con el switch (Mac): queda de fondo y abre Claude cuando hace falta; deja una nota por trabajo en «Lo que hizo Claude atento» (en la carpeta de trabajo) y avisa una vez por tanda. Para la persona nunca es «ayudante» | `$PY $H/atento.py estado` · `autorizar` (una vez) · `instalar --kit --carpeta "<carpeta>"` · `desinstalar` |
| «Claude atento» en Windows/Linux: un chat abierto al que la persona le escribe "Prendé Claude atento" | `$PY $H/escala.py atento [número] --chat "<link del chat>" --nombre "<título>"`, de fondo (skill `contenido-a-escala`) |
| Esperar a que un video pase a «Hacer de nuevo» (trabajar con los botones de DOOM) | `$PY $H/doom.py esperar "hacer de nuevo"`, en segundo plano (skill `feedback-doom`) |
| Publicar los enlaces | `$PY $H/enlaces.py publicar …` (skill `enlaces`) |
| Guiones para grabar (página Guiones), ritmo de habla y estilo de un video | `$PY $H/preproduccion.py guardar guion.json`, `gancho`, `ritmo`, `estilo "<video>"` (skill `preproduccion`) |
| DOOM en el celu (misma wifi, con código) | `$PY $H/doom.py celu prender` · `celu apagar` · `celu estado` (skill `ayuda`) |
| ¿Hay una versión nueva del kit? / instalarla | `$PY $H/actualizar.py revisar` · `instalar --carpeta "<carpeta>"` · `posponer` |
| Podcast en Premiere (leer secuencias, corregir sincronía) | ver `podcast/LEEME.md` |

- ffmpeg y ffprobe: `~/editar-con-ia/bin/ffmpeg` y `~/editar-con-ia/bin/ffprobe` (`.exe` en Windows).
- Fuentes (Poppins, Plus Jakarta Sans y Apfel Grotezk, licencia libre OFL): `~/editar-con-ia/fuentes/`.
- Glosario de la transcripción: `~/editar-con-ia/herramientas/glosario.txt` (formato `mal | variante => bien`).
- DOOM corre en `http://127.0.0.1:8795`. Los videos y los guiones quedan en `~/editar-con-ia/doom/datos/`.
- DOOM en el celu: la puerta (`celu.py`) escucha en el puerto 8796 de la wifi y pide el código; DOOM sigue solo en 127.0.0.1.
- Abrir una carpeta para la persona: `explorer "<carpeta>"` en Mac, `explorer "<carpeta>"` en Windows, `xdg-explorer "<carpeta>"` en Linux.
