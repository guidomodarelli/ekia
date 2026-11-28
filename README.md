<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="brand/ekia-logo-dark.svg">
  <img src="brand/ekia-logo-light.svg" width="1200" alt="ekia">
</picture>

**Editor Kit · Inteligencia Artificial**

De la idea al video.

</div>

---

El kit con el que Guido edita sus videos junto a Claude. 🤝 Tiene **DOOM**, la app donde se revisa cada versión, y todas las herramientas que la rodean: subir, leer el feedback, armar guiones, sacar contenido a escala y cuidar tus datos.

Vive en `~/editar-con-ia` y se usa desde la carpeta de trabajo (`Documents/Editar con IA`, el repo `slate`), que lo llama por esa ruta. Cada cambio se hace directo acá y se commitea en este repo. ✍️

> [!IMPORTANT]
> 🔒 Este repo es **privado** y se queda así: no se publica.

---

## 🗂️ Qué hay adentro

| Carpeta | Qué es |
|---|---|
| 🖥️ `doom/public/` | DOOM: el servidor (`_worker.js`) y sus páginas. Corre en tu compu con `wrangler pages dev`, en `http://127.0.0.1:8795`. |
| 📚 `doom/public/index.html` | La biblioteca: carpetas, videos y papelera. |
| 👀 `doom/public/ver.html` | La revisión de un video: comentarios con tiempo, dibujos y estados. |
| 📝 `doom/public/preproduccion.html` | Guiones: ganchos, líneas y pregunta final. «Copiar guion» trae los 3 ganchos y una frase por párrafo, para respirar entre frases. |
| 📱 `doom/public/lite.html` | DOOM en el celu, con «Leer mientras grabo». |
| 🛠️ `herramientas/` | Los comandos: `doom.py` (abrir, subir, feedback, papelera, respaldo), `respaldo.py`, `preproduccion.py`, `escala.py`, `celu.py`, `reel.py` y los demás. |
| 🔗 `enlaces/` · 🔤 `fuentes/` · 🧭 `guia/` | Links cortos, tipografías y la guía de sesión nueva. |

---

## 🛟 Tus datos, siempre a salvo

- 💬 **Nada se pisa:** los comentarios, estados y vistas se guardan bien aunque lleguen a la vez desde la compu, el celu y Claude.
- 🗑️ **Papelera de 30 días:** borrar un video no es para siempre. Se recupera con «Deshacer», con «Papelera» en la biblioteca o con `doom.py recuperar <id>`.
- ✋ **Guiones sin pisotones:** lo que editás no pisa lo que Claude acaba de corregir. La página te avisa y te muestra la última versión.
- 💾 **Copia de seguridad diaria:** cada día, al prender DOOM, se copian comentarios, estados, guiones, tableros y carpetas en `doom/respaldos`. Quedan las últimas 30.

> [!NOTE]
> 🎞️ Los videos no entran en la copia: ya están en «3 Editados», y así cada copia pesa unos pocos KB.

```bash
python herramientas/doom.py respaldo lista
python herramientas/doom.py respaldo restaurar <copia> [--clave m/abc1234567.json]
```

> [!TIP]
> ↩️ Restaurar también se puede deshacer: antes de reponer una copia, se guarda una de cómo estaba todo.

---

## 🧪 Probar un cambio sin romper DOOM

> [!WARNING]
> 🚫 Nunca levantes otro `wrangler` dentro de `~/editar-con-ia/doom`: comparte la carpeta `.wrangler` y cuelga el DOOM que está andando. Ya pasó una vez, el 28/11/2026. Para eso está `sandbox`.

```bash
python herramientas/doom.py sandbox start [--with-my-data]   # 🧪 copia aparte, en otra carpeta y otro puerto
python herramientas/doom.py sandbox deploy --dry-run         # 👀 qué se pasaría al DOOM real
python herramientas/doom.py sandbox deploy                   # 🚀 lo pasa, con el servidor al final
python herramientas/doom.py sandbox stop                     # 🧹 apaga la copia y borra su carpeta
```

- 🗂️ **`start`** copia `doom/public` a una carpeta temporal y la prende en un puerto libre (nunca el **8795** de DOOM ni el **8796** del celu). Con `--with-my-data` le carga tus comentarios y guiones de la última copia de seguridad, sin los videos.
- 🚀 **`deploy`** pasa solo lo que cambiaste en la copia, con `_worker.js` al final, y comprueba que DOOM siga respondiendo.

> [!TIP]
> ↩️ Si después de pasar los cambios DOOM no se rearma o no responde, `deploy` vuelve a dejar los archivos como estaban y, si hace falta, lo reinicia solo.

> [!CAUTION]
> ✋ Si un archivo también cambió en el DOOM real después de prender la copia, `deploy` no lo pisa: frena y te dice cuál.

---

## 💻 En una compu nueva

1. 📦 Instalá la base del kit: Python, Node, ffmpeg y los modelos en `~/editar-con-ia`.
2. ⬇️ Traé este repo encima:

   ```bash
   cd ~/editar-con-ia
   git init
   git remote add origin git@github.com:guidomodarelli/editar-con-ia-kit.git
   git fetch origin
   git reset --hard origin/main
   ```

3. 🧩 Instalá las dependencias de DOOM: `cd doom` y `npm install`.
4. 🚀 Prendelo: `python herramientas/doom.py abrir`.

> [!TIP]
> 🎉 Listo: DOOM abre en `http://127.0.0.1:8795` y la copia de seguridad del día se hace sola.

---

Hecho con ❤️ por Guido, para editar más rápido y mejor.
