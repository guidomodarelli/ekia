# Instalar el kit en Linux

```bash
git clone git@github.com:guidomodarelli/ekia.git
python3 ekia/tools/install.py
```

Cloná el repo donde quieras: el instalador deja `~/ekia` apuntando ahí. Tarda entre uno y varios minutos, según tu internet (baja unos 900 MB y ocupa unos 2,5 GB).

Al terminar, prendé Reloop:

```bash
~/ekia/python/bin/python ~/ekia/tools/reloop.py open
```

Para otros sistemas, seguí los pasos a mano de [README.md](README.md#-en-una-compu-nueva).

## Primera edición autónoma

El [director audiovisual](tools/director/usage.md) usa el Python del kit y la carpeta de trabajo de Slate. En la primera ejecución descarga el [motor local y los modelos](tools/director/runtime.md). Reservá unos 4 GB adicionales para esa instalación, más el espacio de cada video y sus archivos de trabajo. La selección automática de [escenas 3D](tools/director/scenes.md) comprueba si hay un navegador compatible. Si no lo encuentra, avisa y conserva los recursos locales de la edición.

## Antes de empezar

- Linux x86_64. No hace falta ser administrador.
- `git` y `python3` 3.12 o más nuevo.
- Tu clave SSH cargada en GitHub. `slate` y `ekia` son públicos, pero el comando de arriba los clona por SSH.
- `bsdtar` o `cabextract`, para sacar la fuente Arial Black de su paquete. Arch ya trae `bsdtar`; en Debian y Ubuntu, `sudo apt install cabextract`.

## Comandos

| Comando | Qué hace |
|---|---|
| `python3 tools/install.py` | Instala lo que falta y prueba que ande. Lo que ya está bien no se toca |
| `python3 tools/install.py --check` | Dice qué falta, sin cambiar nada. Sale con 1 si falta algo |
| `python3 tools/install.py --folder "<carpeta>"` | Usa otra carpeta de trabajo |

Si se corta (internet, Ctrl+C), corré el mismo comando: sigue desde el paso que faltaba.

Si `--check` indica que el modelo está incompleto, volvé a correr `python3 tools/install.py`. El instalador comprueba el SHA-256 del [paquete oficial de Parakeet](https://github.com/k2-fsa/sherpa-onnx/releases/tag/asr-models) y revisa los archivos antes de reemplazar el modelo. La distribución del 25/12/2026 incluye `encoder.int8.weights` junto a `encoder.int8.onnx`. Si el encoder que ya tenés transcribe con los pesos integrados, lo conserva.

## Qué instala y dónde

| Qué | Dónde |
|---|---|
| El enlace al kit. La carpeta de trabajo lo busca solo ahí | `~/ekia` |
| uv, Python y sus paquetes, Node, Bun, ffmpeg y ffprobe | `uv/`, `python/`, `node/`, `bun/` y `bin/`, dentro del kit. uv guarda el Python base en `~/.local/share/uv` |
| El modelo de transcripción | `model/`, dentro del kit |
| Las dependencias de Reloop | `reloop/node_modules/` |
| Las dependencias del motor de [reels 3D](tools/motion/README.md) | `tools/motion/node_modules/`. Chromium queda en `~/.cache/ms-playwright` |
| La carpeta de trabajo (repo `slate`), con `1 References`, `2 Raw` y `3 Edited` | `Editar con IA`, en tus documentos. Queda registrada en `.instalado`, dentro del kit |
| El modelo que limpia la voz al cortar | `~/.slate/models/` |
| La fuente Arial Black, que usa el estilo `kinetic` | `~/.local/share/fonts/` |

Las versiones salen de `.python-version`, `reloop/package.json` y `tools/requirements.lock`. Lo que el instalador baja directo se compara con su sha256 antes de usarse. Si cambiás la versión de Node o de Bun, sumá su sha256 en `tools/install.py`: un test te lo pide.

## Lo que tenés que hacer vos

- **Revisar las skills del kit.** Reloop busca primero las que vienen con la carpeta de trabajo en `.agents/skills` y `.claude/skills`. En Slate, `editar-reels` y `feedback-reloop` se recuperan con el proyecto. Desde su raíz comprobá ambas con `~/ekia/python/bin/python skill-rules/link_skill_rules.py --check`. Si además usabas otras skills personales, copiá las que falten de `~/.claude/skills` de tu otra compu a esa misma carpeta.
- **Traer tus videos y los datos de Reloop**, si los querés acá: `2 Raw`, `3 Edited` y `reloop/data` no van a git.
- **Prender Claude atento**, si lo usás. El instalador no lo activa, porque abre Claude solo y gasta de tu plan: `~/ekia/python/bin/python ~/ekia/tools/watcher.py install --kit --folder "<carpeta de trabajo>"`.

## Si algo falla

| Mensaje | Qué pasa y qué hacer |
|---|---|
| `~/ekia ya existe…` | Hay otra carpeta u otro enlace en ese lugar y el instalador no lo toca. Movelo si no lo usás |
| `… ya existe y no es la carpeta de trabajo del kit` | Elegí otra con `--folder` |
| `no pude clonar la carpeta de trabajo` | GitHub no aceptó tu clave, o la clave pide contraseña. Probá con `ssh -T git@github.com`, o cloná `slate` a mano con el comando que muestra el error |
| `… no es el archivo esperado: su sha256…` | La descarga vino cambiada y no se instaló. Si se repite, el archivo cambió en su origen: revisalo antes de actualizar el sha256 |
| `el que hay une clips de 60 cuadros por segundo a 25/1` | Ese ffmpeg pierde cuadros al unir clips, sin avisar (pasa con el 7.0.2 que trae `imageio-ffmpeg`). Corré el instalador: lo reemplaza por el 8.0.1 |
| `lo instalé y sigue sin andar en esta compu` | El programa se bajó bien pero no corre en este sistema, por ejemplo en uno sin glibc (Alpine) |
