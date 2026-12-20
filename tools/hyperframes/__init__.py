"""Render trusted local compositions as frame-accurate transparent layers."""
from functools import lru_cache
import logging
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

import ff

MODULES = Path(__file__).resolve().parent / "node_modules"
CLI = MODULES / "hyperframes/bin/hyperframes.mjs"
GSAP = MODULES / "gsap/dist/gsap.min.js"
MODE = "EKIA_HYPERFRAMES"


@lru_cache(maxsize=1)
def _local_runtime():
    """Locate the same local Chromium as the kit, without initiating downloads."""
    project = MODULES.parents[2] / "reloop"
    probe = """
    const [major, minor] = process.versions.node.split('.').map(Number);
    if (major < 22 || (major === 22 && minor < 19)) process.exit(1);
    if (require('node:fs').existsSync('node_modules/playwright-core'))
        console.log(require('playwright-core').chromium.executablePath());
    """
    try:
        result = subprocess.run([ff.node(), "-e", probe], cwd=project, capture_output=True,
                                text=True, encoding="utf8", timeout=15)
    except (OSError, subprocess.TimeoutExpired) as error:
        logging.getLogger(__name__).warning("No se pudo consultar Node para HyperFrames: %s", error)
        return False, ""
    return result.returncode == 0, result.stdout.strip()


def _browser():
    return os.environ.get("HYPERFRAMES_BROWSER_PATH") or _local_runtime()[1]


def available():
    """Auto uses local dependencies only. Explicit on makes missing assets fatal."""
    mode = os.environ.get(MODE, "auto").lower()
    if mode == "off":
        return False
    if mode not in {"auto", "on"}:
        raise ValueError(f"{MODE} admite auto, on u off.")
    ready = (all(path.is_file() for path in (Path(ff.node()), CLI, GSAP))
             and _local_runtime()[0] and Path(_browser()).is_file())
    if not ready and mode == "on":
        raise RuntimeError("Se necesita Node 22.19+, HyperFrames y Chromium. Revisá tools/hyperframes/README.md.")
    return ready


def render_frames(folder: Path, *, width: int, height: int, fps: int, frames: int,
                  markup: str, css: str, script: str) -> list[Path]:
    """Build one isolated project per batch. Callers own the parent and escape all user data."""
    if not available():
        raise RuntimeError("HyperFrames está desactivado o falta la instalación local.")
    if any(type(value) is not int or value <= 0 for value in (width, height, fps, frames)):
        raise ValueError("HyperFrames requiere dimensiones, cuadros y fps enteros positivos.")
    folder = Path(folder).resolve()
    folder.mkdir(parents=True, exist_ok=True)
    batch = Path(tempfile.mkdtemp(dir=folder, prefix="layers-"))
    project = batch / "project"
    project.mkdir()
    output = batch / "frames"
    shutil.copyfile(GSAP, project / "gsap.min.js")
    duration = frames / fps
    (project / "index.html").write_text(f"""<!doctype html>
<html><head><meta charset="utf-8">
<style>html,body{{margin:0;background:transparent}}#stage{{position:relative;overflow:hidden;width:{width}px;height:{height}px}}
{css}</style>
<script src="gsap.min.js"></script></head>
<body><div id="stage" data-composition-id="stage" data-start="0" data-duration="{duration}"
data-width="{width}" data-height="{height}">{markup}</div>
<script src="animation.js"></script></body></html>""", encoding="utf8")
    (project / "animation.js").write_text(f"""(() => {{
const root = document.getElementById("stage");
const timeline = gsap.timeline({{paused:true}});
{script}
timeline.to({{}}, {{duration:{duration}}}, 0);
window.__timelines = {{stage:timeline}};
}})();
""", encoding="utf8")
    environment = ff.environment()
    environment.pop("HYPERFRAMES_PLUGIN_CWD", None)
    environment.update(HYPERFRAMES_BROWSER_PATH=str(Path(_browser()).resolve()), HYPERFRAMES_NO_TELEMETRY="1",
                       HYPERFRAMES_NO_AUTO_INSTALL="1", HYPERFRAMES_NO_UPDATE_CHECK="1")
    environment["PATH"] = os.path.dirname(ff.ffmpeg()) + os.pathsep + environment["PATH"]
    try:
        subprocess.run([ff.node(), str(CLI), "render", ".", "--format", "png-sequence",
                        "--fps", str(fps), "--workers", "1", "--no-browser-gpu", "--output", str(output)],
                       cwd=project, env=environment, check=True, capture_output=True,
                       timeout=120 + frames * 3)
    except (OSError, subprocess.SubprocessError) as error:
        detail = (getattr(error, "stderr", None) or getattr(error, "stdout", None) or b"")[-900:]
        raise RuntimeError(f"Falló HyperFrames al generar {frames} cuadros. {detail.decode(errors='replace')}") from error
    paths = sorted(output.glob("*.png"))
    if len(paths) != frames:
        raise RuntimeError(f"HyperFrames generó {len(paths)} cuadros de {frames} esperados.")
    return paths
