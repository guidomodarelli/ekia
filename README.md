<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="brand/ekia-logo-dark.svg">
  <img src="brand/ekia-logo-light.svg" width="560" alt="ekia">
</picture>

**Editor Kit · Inteligencia Artificial**

De la idea al video.

</div>

---

El kit con el que Guido edita sus videos junto a Claude. 🤝 Tiene **Felia**, la app donde se revisa cada versión, y todas las herramientas que la rodean: subir, leer el feedback, armar guiones, sacar contenido a escala y cuidar tus datos.

Vive en `~/ekia` y se usa desde la carpeta de trabajo (`Documents/Editar con IA`, el repo `slate`). Cada cambio se hace directo acá y se commitea en este repo. ✍️

| | Qué hace |
|---|---|
| **ekia** · Editor Kit + IA | Creación y producción: cortar, subtitular, armar guiones y contenido a escala. |
| **felia** · Feedback Loop + IA | Revisión y retroalimentación: cada versión se comenta, se corrige y vuelve. *Cada iteración, mejor que la anterior.* |

> [!IMPORTANT]
> 🔒 Este repo es **privado** y se queda así: no se publica.

---

## 🗂️ Qué hay adentro

| Carpeta | Qué es |
|---|---|
| 🖥️ `felia/web/` | Las fuentes de Felia: una página `.html` por pantalla, el TypeScript en `web/src/` y lo estático en `web/public/` (el servidor `_worker.js`, los scripts, CSS, fuentes e íconos). Vite las compila a `felia/dist/`, que es lo que sirve `wrangler pages dev` en `http://127.0.0.1:8795`. |
| 📚 `felia/web/index.html` | La biblioteca: carpetas, videos y papelera. |
| 👀 `felia/web/ver.html` | La revisión de un video: comentarios con tiempo, dibujos y estados. |
| 📝 `felia/web/preproduccion.html` | Guiones: ganchos, líneas y pregunta final. «Copiar guion» trae los 3 ganchos y una frase por párrafo, para respirar entre frases. |
| 📱 `felia/web/lite.html` | Felia en el celu, con «Leer mientras grabo». |
| 🛠️ `herramientas/` | Los comandos: `felia.py` (abrir, subir, feedback, papelera, respaldo), `respaldo.py`, `preproduccion.py`, `escala.py`, `celu.py`, `reel.py` y los demás. |
| 🔗 `enlaces/` · 🔤 `fuentes/` · 🧭 `guia/` | Links cortos, tipografías y la guía de sesión nueva. |
| 🎨 `brand/` | Los logos de ekia y de Felia (claro y oscuro). Las letras «ia» van siempre en `#8574ED`. |

---

<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="brand/felia-logo-dark.svg">
  <img src="brand/felia-logo-light.svg" width="300" alt="felia">
</picture>

</div>

## 🔁 Felia

**Fe**edback + **L**oop + **IA**. El símbolo es un ∞: la mitad oscura es la persona, la violeta es la IA, que pasa por arriba en el cruce y sigue la flecha. La carpeta es `felia/` y el comando, `felia.py`.

Las letras: **Shrikhand** en títulos y logo, **Bricolage Grotesque** en todo lo demás. Están en `fuentes/` (licencia OFL) y Felia las sirve desde la compu, sin Google Fonts. La marca sale toda de un solo script, con la palabra pasada a curvas para que se vea igual en cualquier lado:

```bash
python/Scripts/python.exe brand/generar_logos.py   # logos claro y oscuro, símbolo, ícono de la app y PNG del celu
```

> [!IMPORTANT]
> 🗄️ Tres nombres internos quedan como estaban **a propósito**, porque ya están guardados en tus datos: el almacén de videos (`doom-videos`), la sal de las contraseñas y la cookie del celu (`doom_celu`). Cambiarlos haría desaparecer los videos o te dejaría afuera. Las preferencias viejas del navegador pasan solas a `felia_*` la primera vez que abrís Felia.

### 🏗️ Fuentes y compilación

Felia se edita en `felia/web/` y se compila con **Vite** (multi-página) + **TypeScript** estricto. `felia/dist/` lo arma la compilación: no se edita ni va a git.

```bash
python herramientas/felia.py abrir      # compila y prende Felia (si no compila, no la prende y muestra el error)
python herramientas/felia.py compilar   # con Felia prendida: compila y pasa solo lo que cambió, el servidor al final
cd felia && npm run build               # vite build directo a dist/ (con Felia apagada: vacía dist/ antes de escribir)
cd felia && npm run typecheck           # tsc estricto sobre web/src, tests y la config
cd felia && npm test                    # Vitest (happy-dom)
```

- 📜 `web/src/comun.ts` es lo que comparten todas las páginas (`esc` y la migración `doom_*` → `felia_*`). Vite lo compila a `/comun.js` como **script clásico**, no como módulo: un `type="module"` corre recién al terminar de leer la página y los scripts inline lo necesitan antes. Por eso las páginas lo cargan con `<script vite-ignore src="/comun.js">`, primero en el `<head>` (`vite-plugins/classic-script.ts` lo genera).
- 🧷 Las páginas salen iguales a las fuentes: los `<style>` no se minifican, no hay `assets/` con hash y `_worker.js` se copia tal cual. Los marcadores `{{TITLE}}`, `{{VID}}`, `{{ORIGIN}}` y `{{AR}}` de `ver.html` los reemplaza el servidor.
- 🧩 El resto de los scripts (`app.js`, `menu.js`, `proyecto.js`, …) siguen siendo JavaScript clásico en `web/public/`.

**¿El kit se mudó de carpeta?** Las herramientas se ubican solas desde donde están. Para forzar otra carpeta: `EKIA_HOME=/otra/ruta`.

---

## 🛟 Tus datos, siempre a salvo

- 💬 **Nada se pisa:** los comentarios, estados y vistas se guardan bien aunque lleguen a la vez desde la compu, el celu y Claude.
- 🗑️ **Papelera de 30 días:** borrar un video no es para siempre. Se recupera con «Deshacer», con «Papelera» en la biblioteca o con `felia.py recuperar <id>`.
- ✋ **Guiones sin pisotones:** lo que editás no pisa lo que Claude acaba de corregir. La página te avisa y te muestra la última versión.
- 💾 **Copia de seguridad diaria:** cada día, al prender Felia, se copian comentarios, estados, guiones, tableros y carpetas en `felia/respaldos`. Quedan las últimas 30.

> [!NOTE]
> 🎞️ Los videos no entran en la copia: ya están en «3 Editados», y así cada copia pesa unos pocos KB.

```bash
python herramientas/felia.py respaldo lista
python herramientas/felia.py respaldo restaurar <copia> [--clave m/abc1234567.json]
```

> [!TIP]
> ↩️ Restaurar también se puede deshacer: antes de reponer una copia, se guarda una de cómo estaba todo.

---

## 🧪 Probar un cambio sin romper Felia

> [!WARNING]
> 🚫 Nunca levantes otro `wrangler` dentro de `~/ekia/felia`: comparte la carpeta `.wrangler` y cuelga Felia que está andando. Ya pasó una vez, el 28/11/2026. Para eso está `sandbox`.

```bash
python herramientas/felia.py sandbox start [--with-my-data]   # 🧪 copia aparte, en otra carpeta y otro puerto
python herramientas/felia.py sandbox build                    # 🏗️ después de editar sus fuentes (web/), la vuelve a compilar
python herramientas/felia.py sandbox deploy --dry-run         # 👀 qué se pasaría a Felia real
python herramientas/felia.py sandbox deploy                   # 🚀 lo pasa, con el servidor al final
python herramientas/felia.py sandbox stop                     # 🧹 apaga la copia y borra su carpeta
```

- 🗂️ **`start`** copia las fuentes (`felia/web`) a una carpeta temporal, las compila en su propio `dist/` y la prende en un puerto libre (nunca el **8795** de Felia ni el **8796** del celu). Con `--with-my-data` le carga tus comentarios y guiones de la última copia de seguridad, sin los videos.
- 🏗️ **`build`** compila la copia después de editar su `web/`. `deploy` no pasa cambios que no compilaste (no los probaste).
- 🚀 **`deploy`** pasa a `felia/web` solo las fuentes que cambiaste, compila Felia real y pone al día `felia/dist` con `_worker.js` al final, y comprueba que Felia siga respondiendo. Si no compila, no toca lo que está sirviendo.

> [!TIP]
> ↩️ Si después de pasar los cambios Felia no se rearma o no responde, `deploy` vuelve a dejar los archivos como estaban y, si hace falta, lo reinicia solo.

> [!CAUTION]
> ✋ Si un archivo también cambió en Felia real después de prender la copia, `deploy` no lo pisa: frena y te dice cuál.

---

## ✅ Tests

```bash
cd herramientas && ../python/Scripts/python.exe -m unittest discover -s tests -v
```

Prenden una Felia propia, compilada, en una carpeta temporal y otro puerto (nunca la tuya) y prueban lo que promete este README: comentarios que llegan a la vez, la papelera, los guiones sin pisotones, que un respaldo devuelva lo borrado y que las páginas compiladas carguen `comun.js` primero con los marcadores del servidor reemplazados. También que el kit ande en cualquier carpeta y que la compilación no toque lo que se sirve si falla.

Los de las páginas (`comun.ts`: la migración `doom_*` → `felia_*` y `esc`) son de Vitest, junto con el chequeo de tipos:

```bash
cd felia && npm run typecheck && npm test
```

---

## 💻 En una compu nueva

1. 📦 Instalá la base del kit: Python, Node, ffmpeg y los modelos en `~/ekia`.
2. ⬇️ Traé este repo encima:

   ```bash
   cd ~/ekia
   git init
   git remote add origin git@github.com:guidomodarelli/ekia.git
   git fetch origin
   git reset --hard origin/main
   ```

3. 🧩 Instalá las dependencias de Felia (wrangler, Vite, TypeScript y Vitest): `cd felia` y `npm install`. Hace falta también después de traer una versión que cambie `felia/package.json`.
4. 🚀 Prendelo: `python herramientas/felia.py abrir` (la compila sola antes de prenderla).

> [!TIP]
> 🎉 Listo: Felia abre en `http://127.0.0.1:8795` y la copia de seguridad del día se hace sola.

---

Hecho con ❤️ por Guido, para editar más rápido y mejor.
