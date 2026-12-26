"""Shared paths of the ekia kit. Works on Mac, Windows and Linux, wherever the kit folder lives."""
import json, os, re, shutil, subprocess, sys

IS_WINDOWS = os.name == "nt"
IS_MAC = sys.platform == "darwin"
IS_LINUX = sys.platform.startswith("linux")


def kit_folder():
    """The kit root: `EKIA_HOME` when set; otherwise the folder that contains `tools/`.

    Always its real path: ~/ekia can be a link to the clone, and Node runs (and shows up in the process list) with the real one.
    It is derived from this file so that renaming or moving the kit (it went from ~/editar-con-ia to ~/ekia) does not break it.
    """
    chosen = os.environ.get("EKIA_HOME")
    if chosen:
        return os.path.realpath(os.path.expanduser(chosen))
    return os.path.dirname(os.path.dirname(os.path.realpath(__file__)))


KIT_DIR = kit_folder()
# El intérprete, las fuentes y los modelos quedan en el kit de solo lectura.
# Las herramientas de un pedido usan la misma raíz aunque cambien de directorio.
FARO_WORKSPACE = os.environ.get("RELOOP_FARO_WORKSPACE") if os.environ.get("RELOOP_FARO_TASK") == "1" else None
EDITORIAL_DATA = os.path.join(FARO_WORKSPACE, ".editorial") if FARO_WORKSPACE else KIT_DIR
BIN = os.path.join(KIT_DIR, "bin")
MODEL_NAME = "sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8"
# On Windows the transcriber cannot open paths with accents (C:\Users\María): then the model goes to a folder without accents.
if IS_WINDOWS and not KIT_DIR.isascii():
    MODEL_DIR = os.path.join(os.environ.get("PUBLIC", r"C:\Users\Public"), "editar-con-ia", "model", MODEL_NAME)
else:
    MODEL_DIR = os.path.join(KIT_DIR, "model", MODEL_NAME)
FONTS_DIR = os.path.join(KIT_DIR, "fonts")
TOOLS_DIR = os.path.join(KIT_DIR, "tools")
RELOOP = os.path.join(KIT_DIR, "reloop")
RELOOP_WEB = os.path.join(RELOOP, "web")     # Reloop's sources (pages, TypeScript and web/public)
RELOOP_DIST = os.path.join(RELOOP, "dist")   # what Vite compiles and wrangler serves (not in git)
RELOOP_DATA_FOLDER = "data"                  # Reloop's store and the person's lists, inside reloop/ (wrangler --persist-to)
RELOOP_DATA = os.path.join(RELOOP, RELOOP_DATA_FOLDER)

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


BUN_VERSION = "1.5.0"   # the same as `packageManager` in reloop/package.json
BUN_RELEASE_URL = f"https://github.com/oven-sh/bun/releases/tag/bun-v{BUN_VERSION}"


def bun_path():
    """Where the kit's own Bun goes, whether it is there or not: `bun/bun.exe` on Windows and `bun/bin/bun` on Mac and Linux.

    It is the executable from the official zip (`bun-windows-x64.zip`, `bun-darwin-aarch64.zip`, `bun-linux-x64.zip`…), like
    the kit's Node in `node/`. Reloop uses it as its package manager (`bun install`) and for its scripts.
    """
    return os.path.join(KIT_DIR, "bun", "bun.exe") if IS_WINDOWS else os.path.join(KIT_DIR, "bun", "bin", "bun")


def bun():
    """The kit's own Bun. If it is missing, exits with a message that says where to download it and where to put it."""
    path = bun_path()
    if not os.path.exists(path):
        raise SystemExit(f"ff.bun: falta el Bun del kit en {path}. Bajá el zip de tu sistema de {BUN_RELEASE_URL} "
                         f"y dejá el ejecutable en esa ruta.")
    return path


def bun_install_hint(reloop_dir=None):
    """What to run to install Reloop's dependencies with the kit's Bun (what the error messages ask for)."""
    reloop_dir = reloop_dir or RELOOP
    hint = f"corré «{bun_path()} install» en {reloop_dir}"
    if not os.path.exists(bun_path()):
        hint = f"bajá Bun {BUN_VERSION} de {BUN_RELEASE_URL} a {bun_path()} y {hint}"
    return hint


def node_package_missing_reason(command, package_name, reloop_dir=None):
    """Why `command` (from `vite()` or `wrangler()`) cannot run, or None when it can."""
    if not os.path.exists(command[0]):
        return f"falta el Node del kit en {command[0]}"
    if not os.path.exists(command[1]):
        return f"falta {package_name} en {command[1]}: {bun_install_hint(reloop_dir)}"
    return None


def environment():
    """Environment for running Node, Bun and wrangler without touching the computer's setup (the kit's Node goes first in PATH)."""
    env = dict(os.environ)
    env["PATH"] = os.pathsep.join([os.path.dirname(node()), os.path.dirname(bun_path()), env.get("PATH", "")])
    env["WRANGLER_SEND_METRICS"] = "false"
    return env


def wrangler_missing_reason():
    """Why wrangler cannot start (the kit's Node or Reloop's `bun install` is missing), or None when it can."""
    return node_package_missing_reason(wrangler(), "wrangler")


def wrangler(*args):
    """Command to run wrangler, the same on Mac and Windows."""
    return [node(), os.path.join(RELOOP, "node_modules", "wrangler", "bin", "wrangler.js"), *args]


def vite(*args):
    """Command to run Vite (which compiles Reloop), the same on Mac and Windows."""
    return [node(), os.path.join(RELOOP, "node_modules", "vite", "bin", "vite.js"), *args]


def listening_pids(port):
    """The processes listening on TCP `port` on this computer (an empty set if none or if it cannot be found out)."""
    port = str(port)
    if IS_WINDOWS:
        r = subprocess.run(["netstat", "-ano", "-p", "TCP"], capture_output=True, text=True, errors="replace")
        # the state is translated to Windows' language («ESCUCHANDO»): recognize it by the empty remote address
        return {int(c[-1]) for c in (l.split() for l in r.stdout.splitlines()) if len(c) >= 5 and c[1].endswith(":" + port) and c[2] in ("0.0.0.0:0", "[::]:0") and c[-1].isdigit()}
    if shutil.which("lsof"):
        r = subprocess.run(["lsof", "-t", "-iTCP:" + port, "-sTCP:LISTEN"], capture_output=True, text=True)
        return {int(x) for x in r.stdout.split()}
    # on Linux without lsof: ss, which is always there (… users:(("workerd",pid=1234,fd=3)))
    r = subprocess.run(["ss", "-ltnpH", f"sport = :{port}"], capture_output=True, text=True, errors="replace")
    return {int(x) for x in re.findall(r"pid=(\d+)", r.stdout)}


def stop_process_command(pid):
    """The exact command that stops process `pid` and its children, for a person to copy (Windows or Mac and Linux)."""
    return f"taskkill /PID {int(pid)} /T /F" if IS_WINDOWS else f"kill {int(pid)}"


def outdated_package(folder, wanted):
    """Which of the `wanted` packages (name: exact version) is missing from the node_modules of `folder`, or None."""
    for name, version in wanted.items():
        try:
            with open(os.path.join(folder, "node_modules", *name.split("/"), "package.json"), encoding="utf-8") as handle:
                found = json.load(handle)["version"]
        except (OSError, ValueError, KeyError):
            found = "nada"
        if found != version:
            return f"de {name} hace falta {version} y hay {found}"
    return None


def chromium_missing():
    """Why the Chromium of Reloop's playwright-core cannot be used, or None when it is there."""
    script = "process.stdout.write(require('playwright-core').chromium.executablePath())"
    try:
        result = subprocess.run([node(), "-e", script], cwd=RELOOP, env=environment(), capture_output=True, text=True, encoding="utf-8")
    except OSError as error:
        return f"no se pudo buscar Chromium con el Node del kit: {error}"
    if result.returncode:
        return "falta playwright-core, que viene con las dependencias de Reloop"
    return None if os.path.isfile(result.stdout) else "falta el Chromium de playwright-core"
