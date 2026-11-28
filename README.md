# 🎬 Editar con IA · el kit de Guido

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

## 🙈 Qué no entra en el repo

Los videos y comentarios (`doom/datos`), las copias de seguridad (`doom/respaldos`), los logs, las claves (`doom/.dev.vars`, `doom/celu.json`) y todo lo que se instala aparte: Python, Node, ffmpeg, los modelos y `node_modules`.

> [!NOTE]
> 📋 Lo que entra se elige por lista en `.gitignore`: un archivo nuevo no se sube si no se lo suma ahí a propósito.

---

## 🧪 Probar un cambio sin romper DOOM

> [!WARNING]
> 🚫 Nunca levantes otro `wrangler` dentro de `~/editar-con-ia/doom`: comparte la carpeta `.wrangler` y cuelga el DOOM que está andando. Ya pasó una vez, el 28/11/2026.

Para probar algo que escribe datos, copiá `doom/public` y `doom/wrangler.toml` a una carpeta temporal y corré ahí:

```bash
node ~/editar-con-ia/doom/node_modules/wrangler/bin/wrangler.js pages dev public --port 8899 --persist-to datos-de-prueba
```

> [!CAUTION]
> 🔌 Usá cualquier puerto menos **8795** (DOOM) y **8796** (la puerta del celu).

Cuando anda en la copia, pasá los archivos al DOOM real. ✅ `_worker.js` va al final, porque al guardarlo DOOM se rearma solo.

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
