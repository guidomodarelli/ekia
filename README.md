<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="brand/ekia-logo-dark.svg">
  <img src="brand/ekia-logo-light.svg" width="560" alt="ekia">
</picture>

**Editor Kit · Inteligencia Artificial**

De la idea al video.

</div>

---

El kit con el que Guido edita sus videos junto a Claude. 🤝 Tiene **Reloop**, la app donde se revisa cada versión, y todas las herramientas que la rodean: subir, leer el feedback, armar guiones, sacar contenido a escala y cuidar tus datos.

Vive en `~/ekia` y se usa desde la carpeta de trabajo (`Documents/Editar con IA`, el repo `slate`). Cada cambio se hace directo acá y se commitea en este repo. ✍️

| | Qué hace |
|---|---|
| **ekia** · Editor Kit + IA | Creación y producción: cortar, subtitular, armar guiones y contenido a escala. |
| **reloop** · Revisión en loop | Revisión y retroalimentación: cada versión se comenta, se corrige y vuelve. *Cada iteración, mejor que la anterior.* |

> [!IMPORTANT]
> 🌐 Este repo es **público**: cualquiera puede ver el código y su historial. Nunca subas datos personales, videos ni claves.

---

## Editar desde el crudo

Con el [kit instalado](INSTALL.md), indicá la grabación en el chat de la carpeta de trabajo y pedí **«Editá este video»**. EKIA usa el perfil y el estilo del proyecto si están definidos. Elige las tomas y el gancho, sincroniza textos, cámara, gráficos y sonido, y revisa la exportación. Si querés participar, podés agregar «quiero elegir el gancho» o «mostrame el borrador primero».

También podés ejecutar la edición local desde la carpeta de trabajo. En Linux y macOS, por ejemplo, usá el archivo que guardaste en `2 Raw`.

```bash
~/ekia/python/bin/python ~/ekia/tools/auto_edit.py "2 Raw/toma.mp4"
```

El MP4 y todo lo que lo acompaña quedan en `3 Edited/toma/vN/`, una carpeta por versión. La primera ejecución descarga el [modelo local](tools/director/runtime.md). El comando funciona sin elegir un perfil y mantiene separados los recursos de cada persona. La [guía de edición autónoma](tools/director/usage.md) explica el uso en Windows, cómo sumar clips y fotos propios y cómo retomar un borrador. Llevar la versión a Reloop para revisión es un paso aparte.

## 🗂️ Qué hay adentro

| Carpeta | Qué es |
|---|---|
| 🖥️ `reloop/web/` | Las fuentes de Reloop: una página `.html` por pantalla, el TypeScript en `web/src/` el servidor (Hono) en `web/src/server/` y lo estático en `web/public/` (los scripts, CSS, fuentes e íconos). Vite las compila a `reloop/dist/` (`client/` las páginas, `reloop/` el servidor), que es lo que sirve `wrangler dev` en `http://127.0.0.1:8795`. |
| 📚 `reloop/web/src/app/routes/library/` | La biblioteca (`/`, en la app de React): carpetas, videos, papelera, «Subir video» y «Nuevo video». |
| 👀 `reloop/web/src/app/routes/video/` | La página de un video (`/v/<id>`, en la app de React): comentarios con tiempo, dibujos, transcripción y estados. |
| 📝 `reloop/web/src/app/routes/preproduction/` | Guiones: ganchos, líneas y pregunta final. «Copiar guion» trae los 3 ganchos y una frase por párrafo, para respirar entre frases. |
| 📱 `reloop/web/src/app/routes/lite/` | Reloop Lite (`/lite`), el del celu, con «Leer mientras grabo». |
| 🛠️ `tools/` | Los comandos: `reloop.py` (open, upload, feedback, trash, backup), `backup.py`, `preproduction.py`, `scale.py`, `phone.py`, `auto_edit.py`, `reel.py`, `reel_3d.py` y los demás. Comandos y flags en inglés; la ayuda (`--help`), en castellano. |
| 🔤 `fonts/` · 🧭 `guia/` | Tipografías y la guía de sesión nueva. |
| 🎨 `brand/` | Los logos claros y oscuros de ekia y Reloop, y el generador de la marca de Reloop. |

---

<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="brand/reloop-logo-dark.svg">
  <img src="brand/reloop-logo-light.svg" width="300" alt="reloop">
</picture>

</div>

## 🔁 Reloop

**Re** + **loop**. Cada versión vuelve a pasar por la revisión hasta que queda. La R naranja tiene forma de cinta de película con un botón de reproducción en el centro. El logo horizontal la combina con letras inclinadas y el ícono de la app usa una versión compacta de la R sobre negro.

Reloop usa **Bricolage Grotesque** en toda la interfaz, con peso 800 y espaciado compacto en los títulos. La fuente está en `fonts/` (licencia OFL) y se sirve desde la compu, sin Google Fonts. El logo está dibujado en curvas y se regenera con el Python del kit y las dependencias de `brand/requirements.txt`.

```bash
python/Scripts/python.exe brand/generate_logos.py  # logos claro y oscuro, símbolo, ícono de la app y PNG del celu
```

> [!IMPORTANT]
> 🗄️ Tus datos se guardan con nombres en inglés y sin la marca (el almacén `videos`, la carpeta `reloop/data`, las copias en `reloop/backups`, el celu en `reloop/phone.json`).

### 🏗️ Fuentes y compilación

Reloop se edita en `reloop/web/` y se compila con **Vite** (multi-página) + **TypeScript** estricto. `reloop/dist/` lo arma la compilación: no se edita ni va a git.

📦 Las dependencias se instalan con **Bun** (1.4.5), el que trae el kit en `bun/` (`bun/bun.exe` en Windows, `bun/bin/bun` en Mac y Linux), nunca con npm, pnpm ni Yarn. Las versiones están fijas en `reloop/package.json` y en `reloop/bun.lock`, que va a git. Vite y wrangler siguen corriendo con el Node del kit (`node/`): poné `node/` y `bun/` primero en el `PATH` para que `bun run` use ese Node.

```bash
python tools/reloop.py open             # compila y prende Reloop (si no compila, no lo prende y muestra el error)
python tools/reloop.py build            # con Reloop prendido: compila y pasa solo lo que cambió, el servidor al final
cd reloop && bun install --frozen-lockfile   # las dependencias, tal cual dice bun.lock
cd reloop && bun run build               # vite build directo a dist/ (con Reloop apagado: vacía dist/ antes de escribir)
cd reloop && bun lint                    # oxlint (.oxlintrc.json) sobre web/src, tests, vite-plugins y las configs
cd reloop && bun check                   # tipos estrictos, como tsc, sobre lo que incluye tsconfig.json
cd reloop && bun fmt                     # formatea esas mismas rutas (bun run fmt:check solo revisa)
cd reloop && bun run test                # Vitest (jsdom); `bun test` sería el runner de Bun, no este
```

- 🧹 `bun lint`, `bun check` y `bun fmt` corren los scripts del mismo nombre de `reloop/package.json`. El Bun 1.4.5 publicado no trae linter propio (solo las versiones canary), así que `lint` usa oxlint, con la config que también lee el linter de Bun. Los `.js` clásicos de `web/public/` y los `<script>` inline de las páginas todavía no se lintean ni se formatean.

- 📜 `web/src/comun.ts` es lo que comparten todas las páginas (`esc` y los textos de Claude atento). Vite lo compila a `/comun.js` como **script clásico**, no como módulo: un `type="module"` corre recién al terminar de leer la página y los scripts inline lo necesitan antes. Por eso las páginas lo cargan con `<script vite-ignore src="/comun.js">`, primero en el `<head>` (`vite-plugins/classic-script.ts` lo genera).
- 🧷 Las páginas salen iguales a las fuentes: los `<style>` no se minifican, y no hay `assets/` con hash. El `<head>` de la página de un video (título y vista previa del link) lo arma el servidor (`videoHead` en `web/src/server/routes/pages.ts`).
- 🧩 El resto de los scripts (`mp4fix.js`, …) siguen siendo JavaScript clásico en `web/public/`. Los diálogos de proyecto de Contenido a escala ya son de la app (`web/src/app/components/project-dialogs.tsx`).

**¿El kit se mudó de carpeta?** Las herramientas se ubican solas desde donde están. Para forzar otra carpeta: `EKIA_HOME=/otra/ruta`.

---

## 🛟 Tus datos, siempre a salvo

- 💬 **Nada se pisa:** los comentarios, estados y vistas se guardan bien aunque lleguen a la vez desde la compu, el celu y Claude.
- 🗑️ **Papelera de 30 días:** borrar un video no es para siempre. Se recupera con «Deshacer», con «Papelera» en la biblioteca o con `reloop.py restore <id>`.
- ✋ **Guiones sin pisotones:** lo que editás no pisa lo que Claude acaba de corregir. La página te avisa y te muestra la última versión.
- 💾 **Copia de seguridad diaria:** cada día, al prender Reloop, se copian comentarios, estados, guiones, tableros y carpetas en `reloop/backups`. Quedan las últimas 30.

> [!NOTE]
> 🎞️ Los videos no entran en la copia: ya están en «3 Edited», y así cada copia pesa unos pocos KB.

```bash
python tools/reloop.py backup list
python tools/reloop.py backup restore <copia> [--key m/abc1234567.json]
```

> [!TIP]
> ↩️ Restaurar también se puede deshacer: antes de reponer una copia, se guarda una de cómo estaba todo.

---

## 🧪 Probar un cambio sin romper Reloop

> [!WARNING]
> 🚫 Nunca levantes otro `wrangler` dentro de `~/ekia/reloop`: comparte la carpeta `.wrangler` y cuelga el Reloop que está andando. Ya pasó una vez, el 28/11/2026. Para eso está `sandbox`.

```bash
python tools/reloop.py sandbox start [--with-my-data]   # 🧪 copia aparte, en otra carpeta y otro puerto
python tools/reloop.py sandbox build                    # 🏗️ después de editar sus fuentes (web/), la vuelve a compilar
python tools/reloop.py sandbox deploy --dry-run         # 👀 qué se pasaría a Reloop real
python tools/reloop.py sandbox deploy                   # 🚀 lo pasa, con el servidor al final
python tools/reloop.py sandbox stop                     # 🧹 apaga la copia y borra su carpeta
```

- 🗂️ **`start`** copia las fuentes (`reloop/web`) a una carpeta temporal, las compila en su propio `dist/` y la prende en un puerto libre (nunca el **8795** de Reloop ni el **8796** del celu). Con `--with-my-data` le carga tus comentarios y guiones de la última copia de seguridad, sin los videos.
- 🏗️ **`build`** compila la copia después de editar su `web/`. `deploy` no pasa cambios que no compilaste (no los probaste).
- 🚀 **`deploy`** pasa a `reloop/web` solo las fuentes que cambiaste, compila Reloop real y pone al día `reloop/dist` con el servidor compilado (`reloop/index.js`) al final, y comprueba que Reloop siga respondiendo. Si no compila, no toca lo que está sirviendo.

> [!TIP]
> ↩️ Si después de pasar los cambios Reloop no se rearma o no responde, `deploy` vuelve a dejar los archivos como estaban y, si hace falta, lo reinicia solo.

> [!CAUTION]
> ✋ Si un archivo también cambió en Reloop real después de prender la copia, `deploy` no lo pisa: frena y te dice cuál.

---

## ✅ Tests

```bash
cd tools && ../python/Scripts/python.exe -m pytest
```

Corren en paralelo, uno por núcleo de la compu (con `-n 0`, de a uno). Si falta pytest: `uv/uv.exe pip install --python python/Scripts/python.exe -r tools/tests/requirements.txt`, desde la carpeta del kit.

Prenden un Reloop propio, compilado, en una carpeta temporal y otro puerto (nunca el tuyo) y prueban lo que promete este README: comentarios que llegan a la vez, la papelera, los guiones sin pisotones, que un respaldo devuelva lo borrado y que las páginas compiladas carguen `comun.js` primero con los marcadores del servidor reemplazados. También que el kit ande en cualquier carpeta y que la compilación no toque lo que se sirve si falla.

Los de las páginas (`comun.ts`: `esc` y los textos de Claude atento) son de Vitest, junto con el lint, los tipos y el formato:

```bash
cd reloop && bun lint && bun check && bun run fmt:check && bun run test
```

---

## 💻 En una compu nueva

### 🐧 En Linux, con un comando

```bash
git clone git@github.com:guidomodarelli/ekia.git
python3 ekia/tools/install.py
```

Instala lo que falta, arma la carpeta de trabajo y prueba que todo ande. Si se corta, corré lo mismo y sigue desde ahí. Con `--check` solo dice qué falta. Los requisitos, qué instala y qué hacer si algo falla están en [INSTALL.md](INSTALL.md).

### 🪟 En Windows y Mac, a mano

1. 📦 Instalá la base del kit en `~/ekia`:
   - **Python**, en `python/`: la versión de `.python-version`, con los paquetes de `tools/requirements.txt` y `tools/requirements.lock` para fijar las versiones (`uv pip install -r tools/requirements.txt -c tools/requirements.lock`). El lock se generó en Windows: en Mac no uses `uv pip sync`, porque trae paquetes que ahí no existen.
   - **Node**, en `node/`: la versión de `engines` en `reloop/package.json`.
   - **Bun**: el zip oficial de la [versión 1.4.5](https://github.com/oven-sh/bun/releases/tag/bun-v1.4.5) para tu sistema. Su ejecutable va en `bun/bun.exe` (Windows) o `bun/bin/bun` (Mac).
   - **ffmpeg y ffprobe**, en `bin/`: el 8.0.1 que baja `static-ffmpeg`. En Linux, el 7.0.2 de `imageio-ffmpeg` une los clips de 60 cuadros por segundo a 25, sin avisar.
   - **El modelo de transcripción**, en `model/`: [`sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8`](https://github.com/k2-fsa/sherpa-onnx/releases/tag/asr-models), descomprimido.
2. ⬇️ Traé este repo encima:

   ```bash
   cd ~/ekia
   git init
   git remote add origin git@github.com:guidomodarelli/ekia.git
   git fetch origin
   git reset --hard origin/main
   ```

3. 🧩 Instalá las dependencias de Reloop (wrangler, Vite, Vitest y oxlint) con el Bun del kit: `cd reloop` y `../bun/bun.exe install --frozen-lockfile` (en Mac, `../bun/bin/bun install --frozen-lockfile`). Hace falta también después de traer una versión que cambie `reloop/package.json` o `reloop/bun.lock`.
4. 📁 Cloná la carpeta de trabajo (`slate`) en `Documents/Editar con IA` y anotala en `~/ekia/.instalado` con una línea `kit=<ruta completa>`.
5. 🚀 Prendelo: `python tools/reloop.py open` (lo compila solo antes de prenderlo).

> [!TIP]
> 🎉 Listo: Reloop abre en `http://127.0.0.1:8795` y la copia de seguridad del día se hace sola.

---

Hecho con ❤️ por Guido, para editar más rápido y mejor.
