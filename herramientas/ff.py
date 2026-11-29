"""Rutas comunes del kit ekia. Funciona en Mac, Windows y Linux, viva donde viva la carpeta del kit."""
import os, shutil, subprocess, sys

ES_WINDOWS = os.name == "nt"
ES_MAC = sys.platform == "darwin"
ES_LINUX = sys.platform.startswith("linux")


def carpeta_del_kit():
    """La raíz del kit: `EKIA_HOME` si está definida; si no, la carpeta que contiene `herramientas/`.

    Se deduce de este archivo para que renombrar o mover el kit (pasó de ~/editar-con-ia a ~/ekia) no lo rompa.
    """
    elegida = os.environ.get("EKIA_HOME")
    if elegida:
        return os.path.abspath(os.path.expanduser(elegida))
    return os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


EIA = carpeta_del_kit()
BIN = os.path.join(EIA, "bin")
NOMBRE_MODELO = "sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8"
# En Windows el transcriptor no abre rutas con acentos (C:\Users\María): en ese caso el modelo va a una carpeta sin acentos.
if ES_WINDOWS and not EIA.isascii():
    MODELO = os.path.join(os.environ.get("PUBLIC", r"C:\Users\Public"), "editar-con-ia", "modelo", NOMBRE_MODELO)
else:
    MODELO = os.path.join(EIA, "modelo", NOMBRE_MODELO)
FUENTES = os.path.join(EIA, "fuentes")
HERRAMIENTAS = os.path.join(EIA, "herramientas")
FELIA = os.path.join(EIA, "felia")
FELIA_WEB = os.path.join(FELIA, "web")     # las fuentes de Felia (páginas, TypeScript y web/public)
FELIA_DIST = os.path.join(FELIA, "dist")   # lo que compila Vite y sirve wrangler (no va a git)

# En Windows la consola no siempre es UTF-8: sin esto, un ✔ o un acento rompen el programa.
for _s in (sys.stdout, sys.stderr):
    try:
        _s.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass


def _exe(nombre):
    for p in (os.path.join(BIN, nombre), os.path.join(BIN, nombre + ".exe"), shutil.which(nombre)):
        if p and os.path.exists(p):
            return p
    if nombre == "ffmpeg":
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    raise SystemExit(f"No encuentro {nombre}. Pedile a Claude que corra de nuevo el instalador del kit.")


def ffmpeg():
    return _exe("ffmpeg")


def ffprobe():
    return _exe("ffprobe")


def duracion(path):
    """Duración en segundos de un video o audio."""
    r = subprocess.run([ffprobe(), "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path],
                       capture_output=True, text=True, encoding="utf-8", errors="replace")
    return float(r.stdout.strip() or 0)


def fuente(nombre):
    """Ruta de una fuente del kit, por ejemplo fuente("Poppins-Medium")."""
    for ext in (".ttf", ".otf"):
        p = os.path.join(FUENTES, nombre + ext)
        if os.path.exists(p):
            return p
    raise SystemExit(f"Falta la fuente {nombre} en {FUENTES}")


def node():
    """El Node.js propio del kit."""
    return os.path.join(EIA, "node", "node.exe") if ES_WINDOWS else os.path.join(EIA, "node", "bin", "node")


BUN_VERSION = "1.4.5"   # la misma que `packageManager` en felia/package.json
BUN_RELEASE_URL = f"https://github.com/oven-sh/bun/releases/tag/bun-v{BUN_VERSION}"


def bun_path():
    """Dónde va el Bun propio del kit, esté o no: `bun/bun.exe` en Windows y `bun/bin/bun` en Mac y Linux.

    Es el ejecutable del zip oficial (`bun-windows-x64.zip`, `bun-darwin-aarch64.zip`, `bun-linux-x64.zip`…), igual que
    el Node del kit en `node/`. Felia lo usa como gestor de paquetes (`bun install`) y para sus scripts.
    """
    return os.path.join(EIA, "bun", "bun.exe") if ES_WINDOWS else os.path.join(EIA, "bun", "bin", "bun")


def bun():
    """El Bun propio del kit. Si no está, sale con un mensaje que dice dónde bajarlo y dónde dejarlo."""
    path = bun_path()
    if not os.path.exists(path):
        raise SystemExit(f"ff.bun: falta el Bun del kit en {path}. Bajá el zip de tu sistema de {BUN_RELEASE_URL} "
                         f"y dejá el ejecutable en esa ruta.")
    return path


def bun_install_hint(felia_dir=None):
    """Qué correr para instalar las dependencias de Felia con el Bun del kit (lo que piden los errores)."""
    felia_dir = felia_dir or FELIA
    hint = f"corré «{bun_path()} install» en {felia_dir}"
    if not os.path.exists(bun_path()):
        hint = f"bajá Bun {BUN_VERSION} de {BUN_RELEASE_URL} a {bun_path()} y {hint}"
    return hint


def node_package_missing_reason(command, package_name, felia_dir=None):
    """Por qué no se puede correr `command` (de `vite()` o `wrangler()`), o None si se puede."""
    if not os.path.exists(command[0]):
        return f"falta el Node del kit en {command[0]}"
    if not os.path.exists(command[1]):
        return f"falta {package_name} en {command[1]}: {bun_install_hint(felia_dir)}"
    return None


def entorno():
    """Variables para correr Node, Bun y wrangler sin tocar nada de la compu (el Node del kit va primero en el PATH)."""
    env = dict(os.environ)
    env["PATH"] = os.pathsep.join([os.path.dirname(node()), os.path.dirname(bun_path()), env.get("PATH", "")])
    env["WRANGLER_SEND_METRICS"] = "false"
    return env


def wrangler_missing_reason():
    """Por qué no se puede prender wrangler (falta el Node del kit o el `bun install` de Felia), o None si se puede."""
    return node_package_missing_reason(wrangler(), "wrangler")


def wrangler(*args):
    """Comando para correr wrangler, igual en Mac y en Windows."""
    return [node(), os.path.join(FELIA, "node_modules", "wrangler", "bin", "wrangler.js"), *args]


def vite(*args):
    """Comando para correr Vite (el que compila Felia), igual en Mac y en Windows."""
    return [node(), os.path.join(FELIA, "node_modules", "vite", "bin", "vite.js"), *args]
