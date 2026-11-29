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
| 🖥️ `felia/public/` | Felia: el servidor (`_worker.js`) y sus páginas. Corre en tu compu con `wrangler pages dev`, en `http://127.0.0.1:8795`. |
| 📚 `felia/public/index.html` | La biblioteca: carpetas, videos y papelera. |
| 👀 `felia/public/ver.html` | La revisión de un video: comentarios con tiempo, dibujos y estados. |
| 📝 `felia/public/preproduccion.html` | Guiones: ganchos, líneas y pregunta final. «Copiar guion» trae los 3 ganchos y una frase por párrafo, para respirar entre frases. |
| 📱 `felia/public/lite.html` | Felia en el celu, con «Leer mientras grabo». |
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
python herramientas/felia.py sandbox deploy --dry-run         # 👀 qué se pasaría a Felia real
python herramientas/felia.py sandbox deploy                   # 🚀 lo pasa, con el servidor al final
python herramientas/felia.py sandbox stop                     # 🧹 apaga la copia y borra su carpeta
```

- 🗂️ **`start`** copia `felia/public` a una carpeta temporal y la prende en un puerto libre (nunca el **8795** de Felia ni el **8796** del celu). Con `--with-my-data` le carga tus comentarios y guiones de la última copia de seguridad, sin los videos.
- 🚀 **`deploy`** pasa solo lo que cambiaste en la copia, con `_worker.js` al final, y comprueba que Felia siga respondiendo.

> [!TIP]
> ↩️ Si después de pasar los cambios Felia no se rearma o no responde, `deploy` vuelve a dejar los archivos como estaban y, si hace falta, lo reinicia solo.

> [!CAUTION]
> ✋ Si un archivo también cambió en Felia real después de prender la copia, `deploy` no lo pisa: frena y te dice cuál.

---

## ✅ Tests

```bash
cd herramientas && ../python/Scripts/python.exe -m unittest discover -s tests -v
```

Prenden una Felia propia en una carpeta temporal y otro puerto (nunca la tuya) y prueban lo que promete este README: comentarios que llegan a la vez, la papelera, los guiones sin pisotones y que un respaldo devuelva lo borrado. También que el kit ande en cualquier carpeta y la migración de `comun.js`.

---

## 💻 En una compu nueva

1. 📦 Instalá la base del kit: Python, Node, ffmpeg y los modelos en `~/ekia`.
2. ⬇️ Traé este repo encima:

   ```bash
   cd ~/ekia
   git init
   git remote add origin git@github.com:guidomodarelli/editar-con-ia-kit.git
   git fetch origin
   git reset --hard origin/main
   ```

3. 🧩 Instalá las dependencias de Felia: `cd felia` y `npm install`.
4. 🚀 Prendelo: `python herramientas/felia.py abrir`.

> [!TIP]
> 🎉 Listo: Felia abre en `http://127.0.0.1:8795` y la copia de seguridad del día se hace sola.

---

Hecho con ❤️ por Guido, para editar más rápido y mejor.
