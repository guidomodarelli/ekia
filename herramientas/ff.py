"""Shared paths of the ekia kit. Works on Mac, Windows and Linux, wherever the kit folder lives."""
import os, shutil, subprocess, sys

IS_WINDOWS = os.name == "nt"
IS_MAC = sys.platform == "darwin"
IS_LINUX = sys.platform.startswith("linux")


def kit_folder():
    """The kit root: `EKIA_HOME` when set; otherwise the folder that contains `herramientas/`.

    It is derived from this file so that renaming or moving the kit (it went from ~/editar-con-ia to ~/ekia) does not break it.
    """
    chosen = os.environ.get("EKIA_HOME")
    if chosen:
        return os.path.abspath(os.path.expanduser(chosen))
    return os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


KIT_DIR = kit_folder()
BIN = os.path.join(KIT_DIR, "bin")
MODEL_NAME = "sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8"
# On Windows the transcriber cannot open paths with accents (C:\Users\María): then the model goes to a folder without accents.
if IS_WINDOWS and not KIT_DIR.isascii():
    MODEL_DIR = os.path.join(os.environ.get("PUBLIC", r"C:\Users\Public"), "editar-con-ia", "modelo", MODEL_NAME)
else:
    MODEL_DIR = os.path.join(KIT_DIR, "modelo", MODEL_NAME)
FONTS_DIR = os.path.join(KIT_DIR, "fuentes")
TOOLS_DIR = os.path.join(KIT_DIR, "herramientas")
FELIA = os.path.join(KIT_DIR, "felia")
FELIA_WEB = os.path.join(FELIA, "web")     # Felia's sources (pages, TypeScript and web/public)
FELIA_DIST = os.path.join(FELIA, "dist")   # what Vite compiles and wrangler serves (not in git)

# On Windows the console is not always UTF-8: without this, a ✔ or an accent crashes the program.
for _s in (sys.stdout, sys.stderr):
    try:
        _s.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass


def _exe(name):
    for p in (os.path.join(BIN, name), os.path.join(BIN, name + ".exe"), shutil.which(name)):
        if p and os.path.exists(p):
            return p
    if name == "ffmpeg":
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    raise SystemExit(f"No encuentro {name}. Pedile a Claude que corra de nuevo el instalador del kit.")


def ffmpeg():
    return _exe("ffmpeg")


def ffprobe():
    return _exe("ffprobe")


def duration(path):
    """Duration in seconds of a video or audio file."""
    r = subprocess.run([ffprobe(), "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path],
                       capture_output=True, text=True, encoding="utf-8", errors="replace")
    return float(r.stdout.strip() or 0)


def font(name):
    """Path of a kit font, for example font("Poppins-Medium")."""
    for ext in (".ttf", ".otf"):
        p = os.path.join(FONTS_DIR, name + ext)
        if os.path.exists(p):
            return p
    raise SystemExit(f"Falta la fuente {name} en {FONTS_DIR}")


def node():
    """The kit's own Node.js."""
    return os.path.join(KIT_DIR, "node", "node.exe") if IS_WINDOWS else os.path.join(KIT_DIR, "node", "bin", "node")


BUN_VERSION = "1.4.5"   # the same as `packageManager` in felia/package.json
BUN_RELEASE_URL = f"https://github.com/oven-sh/bun/releases/tag/bun-v{BUN_VERSION}"


def bun_path():
    """Where the kit's own Bun goes, whether it is there or not: `bun/bun.exe` on Windows and `bun/bin/bun` on Mac and Linux.

    It is the executable from the official zip (`bun-windows-x64.zip`, `bun-darwin-aarch64.zip`, `bun-linux-x64.zip`…), like
    the kit's Node in `node/`. Felia uses it as its package manager (`bun install`) and for its scripts.
    """
    return os.path.join(KIT_DIR, "bun", "bun.exe") if IS_WINDOWS else os.path.join(KIT_DIR, "bun", "bin", "bun")


def bun():
    """The kit's own Bun. If it is missing, exits with a message that says where to download it and where to put it."""
    path = bun_path()
    if not os.path.exists(path):
        raise SystemExit(f"ff.bun: falta el Bun del kit en {path}. Bajá el zip de tu sistema de {BUN_RELEASE_URL} "
                         f"y dejá el ejecutable en esa ruta.")
    return path


def bun_install_hint(felia_dir=None):
    """What to run to install Felia's dependencies with the kit's Bun (what the error messages ask for)."""
    felia_dir = felia_dir or FELIA
    hint = f"corré «{bun_path()} install» en {felia_dir}"
    if not os.path.exists(bun_path()):
        hint = f"bajá Bun {BUN_VERSION} de {BUN_RELEASE_URL} a {bun_path()} y {hint}"
    return hint


def node_package_missing_reason(command, package_name, felia_dir=None):
    """Why `command` (from `vite()` or `wrangler()`) cannot run, or None when it can."""
    if not os.path.exists(command[0]):
        return f"falta el Node del kit en {command[0]}"
    if not os.path.exists(command[1]):
        return f"falta {package_name} en {command[1]}: {bun_install_hint(felia_dir)}"
    return None


def environment():
    """Environment for running Node, Bun and wrangler without touching the computer's setup (the kit's Node goes first in PATH)."""
    env = dict(os.environ)
    env["PATH"] = os.pathsep.join([os.path.dirname(node()), os.path.dirname(bun_path()), env.get("PATH", "")])
    env["WRANGLER_SEND_METRICS"] = "false"
    return env


def wrangler_missing_reason():
    """Why wrangler cannot start (the kit's Node or Felia's `bun install` is missing), or None when it can."""
    return node_package_missing_reason(wrangler(), "wrangler")


def wrangler(*args):
    """Command to run wrangler, the same on Mac and Windows."""
    return [node(), os.path.join(FELIA, "node_modules", "wrangler", "bin", "wrangler.js"), *args]


def vite(*args):
    """Command to run Vite (which compiles Felia), the same on Mac and Windows."""
    return [node(), os.path.join(FELIA, "node_modules", "vite", "bin", "vite.js"), *args]
