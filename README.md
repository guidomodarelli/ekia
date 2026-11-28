# Editar con IA · el kit de Guido

El kit con el que Guido edita sus videos con Claude: DOOM, la app donde se revisa cada versión, y las herramientas que la usan (subir, leer el feedback, guiones, contenido a escala, copias de seguridad).

Vive en `~/editar-con-ia` y se usa desde la carpeta de trabajo (`Documents/Editar con IA`, repo `slate`), que lo llama por esa ruta. Cada cambio se hace directo acá y se commitea en este repo.

> Repo **privado**: no se publica.

## Qué hay

| Carpeta | Qué es |
|---|---|
| `doom/public/` | DOOM: el servidor (`_worker.js`) y sus páginas. Corre en tu compu con `wrangler pages dev`, en `http://127.0.0.1:8795`. |
| `doom/public/index.html` | La biblioteca: carpetas, videos, papelera. |
| `doom/public/ver.html` | La revisión de un video: comentarios con tiempo, dibujos y estados. |
| `doom/public/preproduccion.html` | Guiones: ganchos, líneas y pregunta final; «Copiar guion» trae los 3 ganchos y una frase por párrafo. |
| `doom/public/lite.html` | DOOM en el celu, con «Leer mientras grabo». |
| `herramientas/` | Los comandos: `doom.py` (abrir, subir, feedback, papelera, respaldo), `respaldo.py`, `preproduccion.py`, `escala.py`, `celu.py`, `reel.py` y los demás. |
| `enlaces/`, `fuentes/`, `guia/` | Links cortos, tipografías y la guía de sesión nueva. |

## Tus datos están a salvo

- Los comentarios, estados y vistas no se pisan aunque lleguen a la vez desde la compu, el celu y Claude.
- Borrar un video lo manda a la **papelera** por 30 días: se recupera con «Deshacer», con «Papelera» en la biblioteca o con `doom.py recuperar <id>`.
- En Guiones, lo que editás no pisa lo que Claude acaba de corregir: la página te avisa y te muestra lo último.
- Cada día, al prender DOOM, se hace una **copia de seguridad** de comentarios, estados, guiones, tableros y carpetas en `doom/respaldos` (quedan las últimas 30). Los videos no entran: están en «3 Editados».

```
python herramientas/doom.py respaldo lista
python herramientas/doom.py respaldo restaurar <copia> [--clave m/abc1234567.json]
```

## Qué no entra en el repo

Los videos y comentarios (`doom/datos`), las copias de seguridad (`doom/respaldos`), los logs, las claves (`doom/.dev.vars`, `doom/celu.json`) y lo que se instala aparte: Python, Node, ffmpeg, los modelos y `node_modules`. Lo que entra se elige por lista en `.gitignore`: un archivo nuevo no se sube si no se lo suma ahí.

## Probar un cambio sin romper DOOM

Nunca levantes otro `wrangler` dentro de `~/editar-con-ia/doom`: comparte la carpeta `.wrangler` y cuelga el DOOM que está andando. Para probar algo que escribe datos, copiá `doom/public` y `doom/wrangler.toml` a una carpeta temporal y corré ahí:

```
node ~/editar-con-ia/doom/node_modules/wrangler/bin/wrangler.js pages dev public --port 8899 --persist-to datos-de-prueba
```

En cualquier puerto menos 8795 (DOOM) y 8796 (la puerta del celu). Cuando anda, pasá los archivos al DOOM real: `_worker.js` al final, porque al guardarlo DOOM se rearma solo.

## En una compu nueva

1. Instalá la base del kit (Python, Node, ffmpeg y los modelos en `~/editar-con-ia`).
2. Traé este repo encima:

```
cd ~/editar-con-ia
git init
git remote add origin git@github.com:guidomodarelli/editar-con-ia-kit.git
git fetch origin
git reset --hard origin/main
```

3. Instalá las dependencias de DOOM: `cd doom` y `npm install`.
4. Prendelo: `python herramientas/doom.py abrir`.
