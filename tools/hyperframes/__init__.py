"""Render trusted local compositions as frame-accurate transparent layers."""
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from functools import lru_cache
import json
import logging
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import threading

import cv2
import numpy as np

import ff
import render_cache

MODULES = Path(__file__).resolve().parent / "node_modules"
CLI = MODULES / "hyperframes/bin/hyperframes.mjs"
GSAP = MODULES / "gsap/dist/gsap.min.js"
CAPTURE = Path(__file__).resolve().parent / "capture_sheets.cjs"
RELOOP = MODULES.parents[2] / "reloop"
MODE = "EKIA_HYPERFRAMES"
# Chromium captures one large page in little more time than a small one, so each page holds as many poses as fit.
PAGE_SIDE = 2048
# Chromium composes in a single process: more tabs than these wait for each other.
CAPTURE_TABS = 2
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
    """Locate the same local Chromium as the kit, without initiating downloads. Another Node or another playwright-core is
    another question, and a browser that is gone is asked for again."""
    library = RELOOP / "node_modules" / "playwright-core" / "package.json"
    entry = None
    if library.is_file() and os.path.isfile(ff.node()):
        entry = render_cache.path("browser", render_cache.key(
            *map(render_cache.identity, (__file__, ff.node(), library)), os.environ.get("PLAYWRIGHT_BROWSERS_PATH")), ".txt")
        saved = render_cache.read(entry)
        if saved and os.path.isfile(saved):
            return True, saved.decode()
    probe = """
    const [major, minor] = process.versions.node.split('.').map(Number);
    if (major < 22 || (major === 22 && minor < 19)) process.exit(1);
    if (require('node:fs').existsSync('node_modules/playwright-core'))
        console.log(require('playwright-core').chromium.executablePath());
    """
    try:
        result = subprocess.run([ff.node(), "-e", probe], cwd=RELOOP, capture_output=True,
                                text=True, encoding="utf8", timeout=15)
    except (OSError, subprocess.TimeoutExpired) as error:
        logging.getLogger(__name__).warning("No se pudo consultar Node para HyperFrames: %s", error)
        return False, ""
    browser = result.stdout.strip()
    if entry and result.returncode == 0 and os.path.isfile(browser):
        render_cache.publish(entry, lambda temporary: temporary.write_text(browser, encoding="utf8"))
    return result.returncode == 0, browser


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


def _capture_sheets(page, size, count, output, finished):
    """Draw each sheet of the page in Chromium. finished receives the number and the PNG of each one as soon as it exists."""
    request = {"page": str(page), "output": str(output), "width": size[0], "height": size[1], "sheets": count,
               "tabs": CAPTURE_TABS, "browser": str(Path(_browser()).resolve())}
    with tempfile.TemporaryFile() as errors:
        process = subprocess.Popen([ff.node(), str(CAPTURE)], cwd=RELOOP, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                   stderr=errors, text=True, encoding="utf8")
        # A browser that hangs would leave the render waiting without saying why.
        deadline = threading.Timer(120 + count * 3, process.kill)
        deadline.start()
        try:
            with process:
                process.stdin.write(json.dumps(request))
                process.stdin.close()
                done = 0
                for line in process.stdout:
                    finished(int(line), output / f"{int(line)}.png")
                    done += 1
        finally:
            deadline.cancel()
            process.kill()
        if process.returncode or done != count:
            errors.seek(0)
            detail = errors.read()[-900:].decode(errors="replace").strip() or "Chromium no terminó a tiempo."
            raise RuntimeError(f"Falló Chromium al dibujar las poses: {done} de {count} páginas. {detail}")


def _page(sheets, states, css, pose):
    """A page that draws one sheet at a time, when asked."""
    markup = "".join(f'<div class="sheet">{"".join(sheet)}</div>' for sheet in sheets)
    # text-rendering: with hinted text, each build of Chromium would place the letters differently.
    return f"""<!doctype html>
<html><head><meta charset="utf-8">
<style>html,body{{margin:0;background:transparent;overflow:hidden}}*{{text-rendering:geometricPrecision}}
.sheet{{position:absolute;inset:0;overflow:hidden;visibility:hidden}}.cell{{position:absolute;overflow:hidden}}
{css}</style>
<script src="{GSAP.as_uri()}"></script></head>
<body>{markup}
<script>
const states = {states};
const sheets = [...document.querySelectorAll('.sheet')];
function placePose(node, state) {{
{pose}
}}
window.showSheet = async (number) => {{
    sheets.forEach((sheet, index) => {{ sheet.style.visibility = index === number ? 'visible' : 'hidden'; }});
    sheets[number].querySelectorAll('.cell').forEach((node) => placePose(node, states[Number(node.dataset.cell)]));
    await document.fonts.ready;
    await Promise.all([...sheets[number].querySelectorAll('img')].map((image) => image.decode().catch(() => {{
        throw new Error('No se pudo leer una imagen de la pose.');
    }})));
}};
</script></body></html>"""


def _capture(cells, css, pose):
    places, count, size = _pack([(cell.width, cell.height) for cell in cells])
    sheets = [[] for _ in range(count)]
    for index, cell in enumerate(cells):
        page, left, top = places[index]
        sheets[page].append(f'<div class="cell" data-cell="{index}" style="left:{left}px;top:{top}px;'
                            f'width:{cell.width}px;height:{cell.height}px">{cell.markup.replace(CELL_ID, str(index))}</div>')
    states = json.dumps([cell.state for cell in cells], allow_nan=False).replace("</", "<\\/")

    def cut(number, path):
        """The cells of one sheet. OpenCV reads and writes without holding the interpreter: several sheets at a time."""
        sheet = cv2.imdecode(np.fromfile(path, np.uint8), cv2.IMREAD_UNCHANGED)
        layers = {}
        for index, cell in enumerate(cells):
            page, left, top = places[index]
            if page == number:
                box = sheet[top:top + cell.height, left:left + cell.width]
                layers[index] = cv2.imencode(".png", box, [cv2.IMWRITE_PNG_COMPRESSION, 1])[1].tobytes()
        return layers

    with tempfile.TemporaryDirectory(prefix="hyperframes-") as folder, ThreadPoolExecutor(CAPTURE_TABS) as cutters:
        page = Path(folder) / "index.html"
        page.write_text(_page(sheets, states, css, pose), encoding="utf8")
        cuts = []
        _capture_sheets(page, size, count, Path(folder), lambda number, path: cuts.append(cutters.submit(cut, number, path)))
        layers = {index: layer for finished in cuts for index, layer in finished.result().items()}
    return [layers[index] for index in range(len(cells))]


def render_cells(cells: list[Cell], *, css: str, pose: str) -> list[bytes]:
    """The PNG of each still pose, transparent and in order. Poses already rendered come from the disk cache.

    pose is JavaScript that places one cell: it receives node (its box) and state. A pose that comes from an animation
    builds its own paused timeline and seeks it, because the page never plays."""
    if not available():
        raise RuntimeError("HyperFrames está desactivado o falta la instalación local.")
    runtime = render_cache.key(*map(render_cache.identity, (__file__, CAPTURE, GSAP, _browser())))
    entries = [render_cache.path("cell", render_cache.key(runtime, css, pose, cell.width, cell.height, cell.markup,
                                                          json.dumps(cell.state, sort_keys=True)), ".png") for cell in cells]
    layers = {entry: render_cache.read(entry) for entry in dict.fromkeys(entries)}
    missing = {entry: cell for entry, cell in zip(entries, cells, strict=True) if layers[entry] is None}
    if missing:
        for entry, layer in zip(missing, _capture(list(missing.values()), css, pose), strict=True):
            render_cache.publish(entry, lambda temporary, layer=layer: temporary.write_bytes(layer))
            layers[entry] = layer
    return [layers[entry] for entry in entries]
