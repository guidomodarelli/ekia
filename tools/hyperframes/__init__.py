"""Render trusted local compositions as frame-accurate transparent layers."""
from dataclasses import dataclass
from functools import lru_cache
import io
import json
import logging
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

from PIL import Image

import ff
import render_cache

MODULES = Path(__file__).resolve().parent / "node_modules"
CLI = MODULES / "hyperframes/bin/hyperframes.mjs"
GSAP = MODULES / "gsap/dist/gsap.min.js"
MODE = "EKIA_HYPERFRAMES"
# Chromium captures one large page in little more time than a small one, so each page holds as many poses as fit.
PAGE_SIDE = 2048
CELL_FPS = 25
# Write it in the ids of a cell's markup (gradients, masks): each cell gets its own, and equal cells still share a cache entry.
CELL_ID = "@cell@"


@dataclass(frozen=True)
class Cell:
    """One still pose. markup goes inside a box of this size and state reaches the pose script as JSON."""
    width: int
    height: int
    markup: str
    state: dict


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


def _pack(sizes):
    """Shelves of decreasing height: (page, left, top) for each size, and how many pages they take."""
    places, page, left, top, shelf = {}, 0, 0, 0, 0
    width = max(PAGE_SIDE, *(size[0] for size in sizes))
    height = max(PAGE_SIDE, *(size[1] for size in sizes))
    for index in sorted(range(len(sizes)), key=lambda item: (-sizes[item][1], item)):
        cell_width, cell_height = sizes[index]
        if left + cell_width > width:
            left, top, shelf = 0, top + shelf, 0
        if top + cell_height > height:
            page, left, top, shelf = page + 1, 0, 0, 0
        places[index] = page, left, top
        left += cell_width
        shelf = max(shelf, cell_height)
    return places, page + 1, (width, height)


def _capture(cells, css, pose):
    places, pages, (width, height) = _pack([(cell.width, cell.height) for cell in cells])
    sheets = [[] for _ in range(pages)]
    for index, cell in enumerate(cells):
        page, left, top = places[index]
        sheets[page].append(f'<div class="cell" data-cell="{index}" style="left:{left}px;top:{top}px;'
                            f'width:{cell.width}px;height:{cell.height}px">{cell.markup.replace(CELL_ID, str(index))}</div>')
    states = json.dumps([cell.state for cell in cells], allow_nan=False).replace("</", "<\\/")
    script = f"const states = {states};" + """
    root.querySelectorAll('.cell').forEach((node) => {
        const state = states[Number(node.dataset.cell)];
        POSE
    });
    root.querySelectorAll('.sheet').forEach((sheet, index) => {
        timeline.set(sheet, {visibility: 'visible'}, index / RATE);
        timeline.set(sheet, {visibility: 'hidden'}, (index + 1) / RATE);
    });
    """.replace("POSE", pose).replace("RATE", str(CELL_FPS))
    layout = (".sheet{position:absolute;inset:0;visibility:hidden}"
              ".cell{position:absolute;overflow:hidden}")
    with tempfile.TemporaryDirectory(prefix="hyperframes-") as folder:
        paths = render_frames(Path(folder), width=width, height=height, fps=CELL_FPS, frames=pages, css=layout + css,
                              markup="".join(f'<div class="sheet">{"".join(sheet)}</div>' for sheet in sheets), script=script)
        layers = [None] * len(cells)
        for page, path in enumerate(paths):
            with Image.open(path) as image:
                sheet = image.convert("RGBA")
            for index, cell in enumerate(cells):
                if places[index][0] == page:
                    left, top = places[index][1:]
                    stream = io.BytesIO()
                    sheet.crop((left, top, left + cell.width, top + cell.height)).save(stream, "PNG", compress_level=1)
                    layers[index] = stream.getvalue()
    return layers


def render_cells(cells: list[Cell], *, css: str, pose: str) -> list[bytes]:
    """The PNG of each still pose, transparent and in order. Poses already rendered come from the disk cache.

    pose is JavaScript that places one cell: it receives node (its box) and state. A pose that comes from an animation
    builds its own paused timeline and seeks it, because the page never plays."""
    runtime = (MODULES.parent / "package.json").read_bytes()
    entries = [render_cache.path("cell", render_cache.key(runtime, css, pose, cell.width, cell.height, cell.markup,
                                                          json.dumps(cell.state, sort_keys=True)), ".png") for cell in cells]
    layers = {entry: render_cache.read(entry) for entry in dict.fromkeys(entries)}
    missing = {entry: cell for entry, cell in zip(entries, cells, strict=True) if layers[entry] is None}
    if missing:
        for entry, layer in zip(missing, _capture(list(missing.values()), css, pose), strict=True):
            render_cache.publish(entry, lambda temporary, layer=layer: temporary.write_bytes(layer))
            layers[entry] = layer
    return [layers[entry] for entry in entries]
