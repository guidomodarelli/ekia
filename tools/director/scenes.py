"""Resolve approved illustrations into the clips used by the video compositor."""
from itertools import chain
import json
import logging
from math import ceil, isfinite
import os
from pathlib import Path
import subprocess
import tempfile

import ff
import hyperframes
from editorial.b_roll import MATTE, frame_range, validate
from editorial.geometry import FPS
from .screens import SCREEN, frames as screen_frames

SOURCE = Path(__file__).resolve().parent / "scenes"
# Resolve dependencies next to this source even when a worktree uses another kit's runtimes.
PROJECT = SOURCE.parents[2] / "reloop"
SUITCASE = "suitcase"
FOLDER = "folder"
CLOCK = "clock"
TASKS = "tasks"
COMPUTER = "computer"
TEMPLATES = {
    "clock": (CLOCK, "Reloj analógico en marcha para mostrar el paso del tiempo.", {"clock": True}),
    "clock_ringing": (CLOCK, "Despertador con campanas en movimiento cuando suena la alarma.", {"clock": True, "ringing": True}),
    "tasks_pending": (TASKS, "Lista de tareas pendientes con casilleros vacíos.", {"tasks": True}),
    "tasks_done": (TASKS, "Lista con las tareas completadas marcadas con tildes verdes.", {"tasks": True, "done": True}),
    "computer": (COMPUTER, "Computadora portátil encendida para trabajar o estudiar.", {"computer": True}),
    "computer_web": (COMPUTER, "Página web abierta en el navegador de la computadora.", {"computer": True, "web": True}),
    "computer_lesson": (COMPUTER, "Video educativo en la computadora, con reproducción y avance.", {"computer": True, "lesson": True}),
    "folder_fat": (FOLDER, "Carpeta gruesa de documentos y trabajo acumulado.", {"width": 1.7}),
    "folder_thin": (FOLDER, "La misma carpeta de documentos ocupa menos.", {"width": .45}),
    "folder_client": (FOLDER, "Carpeta verde de un cliente nuevo.", {"width": 1, "client": True}),
    "suitcase_empty": (SUITCASE, "Valija abierta y vacía, lista para guardar documentos.", {"empty": True}),
    "suitcase_full": (SUITCASE, "Valija abierta, llena de carpetas gruesas que no entran.", {}),
    "suitcase_squeezed": (SUITCASE, "Se intenta cerrar la valija llena pero la tapa rebota.", {"press": True}),
    "suitcase_room": (SUITCASE, "Las mismas carpetas ocupan menos espacio y queda un lugar libre.", {"compact": True}),
    "suitcase_new_client": (SUITCASE, "Entra la carpeta verde de un cliente nuevo junto a las anteriores.", {"compact": True, "client": True}),
    "suitcase_closed": (SUITCASE, "La tapa de la valija cierra por completo.", {"closed": True}),
}


def template_catalog():
    """Expose semantic states, without paths or executable rendering instructions."""
    return [{"id": name, "family": family, "description": description, "kind": "template"}
            for name, (family, description, _) in TEMPLATES.items()]


def _encode(path, source, chunks, label):
    """Keep the exact color of the drawing in a clip the compositor can read like any other."""
    command = [ff.ffmpeg(), "-nostdin", "-v", "error", "-n", *source, "-i", "pipe:0", "-an", "-c:v", "libx264",
               "-crf", "16", "-pix_fmt", "yuv420p", "-vf",
               "scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int,"
               "setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709", path]
    with subprocess.Popen(command, stdin=subprocess.PIPE) as encoder:
        for chunk in chunks:
            encoder.stdin.write(chunk)
    if encoder.returncode:
        raise RuntimeError(f"FFmpeg no pudo generar {label} (código {encoder.returncode}).")


def _draw_screen(scene, files, first, count, path):
    pictures = screen_frames(scene[SCREEN], scene["shows"], files, scene["start"], first, count, FPS)
    opening = next(pictures)
    source = ["-f", "rawvideo", "-pix_fmt", "rgb24", "-s", "{}x{}".format(*opening.size), "-framerate", str(FPS)]
    _encode(path, source, (picture.tobytes() for picture in chain([opening], pictures)),
            f"la pantalla de «{scene['phrase']}»")


def _animate(bundle, shots, folder):
    """Drive the existing WebGL models from one frame-indexed GSAP timeline."""
    samples = [{key: shot[key] for key in ("state", "previous", "offset", "frames")} for shot in shots]
    total = sum(shot["frames"] for shot in shots)
    job = {"shots": samples, "matte": MATTE, "fps": FPS, "total": total}
    controller = (SOURCE / "render.cjs").read_text(encoding="utf-8")
    script = bundle.read_text(encoding="utf-8") + "\n;" + controller + f"\nanimateShots({json.dumps(job)}, root, timeline);"
    paths = hyperframes.render_frames(folder, width=768, height=576, fps=FPS, frames=total,
                                     markup="", css="canvas{display:block}", script=script)
    start = 0
    for shot in shots:
        stop = start + shot["frames"]
        _encode(shot["path"], ["-f", "image2pipe", "-framerate", str(FPS), "-c:v", "png"],
                (path.read_bytes() for path in paths[start:stop]), f"el apoyo 3D {shot['index']}")
        start = stop


def _render(shots):
    """Compile only the kit's own scene, then stream the shots through one private browser."""
    if not Path(ff.bun_path()).is_file():
        raise RuntimeError(f"Falta Bun del kit para el render 3D. Revisá la instalación en {ff.bun_path()}.")
    if not hyperframes.available():
        raise RuntimeError("Las escenas 3D requieren HyperFrames. Revisá tools/hyperframes/README.md y "
                           "activá EKIA_HYPERFRAMES=on o elegí --graphics 2d para editar sin navegador.")
    modules = PROJECT / "node_modules"
    if not (modules / "three" / "package.json").is_file():
        raise RuntimeError(f"Falta three para el apoyo 3D. {ff.bun_install_hint(PROJECT)}.")
    environment = ff.environment()
    environment["NODE_PATH"] = str(modules)
    with tempfile.TemporaryDirectory() as staging:
        bundle = Path(staging) / "scene.js"
        try:
            subprocess.run([ff.bun(), "build", str(SOURCE / "scene.js"), "--target=browser", "--minify",
                            f"--outfile={bundle}"], cwd=PROJECT, env=environment, check=True, capture_output=True)
            _animate(bundle, shots, Path(staging))
        except (OSError, subprocess.CalledProcessError) as error:
            detail = error.stderr.decode(errors="replace")[-650:] if getattr(error, "stderr", None) else str(error)
            raise RuntimeError(f"No pude generar las escenas 3D. Revisá el motor del kit y Chromium. "
                               f"Desde reloop, corré bunx playwright-core install chromium. {detail.strip()}") from error


def materialize(inserts, files, folder, *, progress=None, screens=None):
    """Map the selected ids to approved files, preserving the timeline and personal style."""
    result, shots = [], []
    drawings = None
    previous_end = 0
    previous_state = previous_family = None
    offset = stop = 0
    for index, insert in enumerate(inserts):
        start, end = insert.get("start"), insert.get("end")
        if not (all(type(value) in (int, float) and isfinite(value) for value in (start, end))
                and previous_end <= start < end):
            raise ValueError(f"Revisá los tiempos de inserts[{index}]. Deben estar en orden y sin solapes.")
        previous_stop = stop
        first, stop = frame_range(start, end, ceil(end), FPS)
        if stop <= first:
            raise ValueError(f"El apoyo inserts[{index}] no llega a un cuadro de video. Ampliá su duración.")
        previous_end = end
        name = insert.get("id")
        item = {"start": start, "end": end}
        if isinstance(name, str) and name in files:
            path = Path(files[name])
            if not path.is_file():
                raise ValueError(f"Falta el archivo del apoyo inserts[{index}]. Revisá el catálogo de la persona.")
            item["path"] = str(path.resolve())
            previous_family = None
        elif isinstance(name, str) and name in (screens or {}):
            if drawings is None:
                if progress:
                    progress("Dibujando las pantallas")
                Path(folder).mkdir(parents=True, exist_ok=True)
                drawings = Path(tempfile.mkdtemp(prefix="screens-", dir=Path(folder).resolve()))
            item["path"] = str(drawings / f"{index:03d}.mp4")
            _draw_screen(screens[name], files, first, stop - first, item["path"])
            previous_family = None
        elif isinstance(name, str) and name in TEMPLATES:
            family, _, state = TEMPLATES[name]
            # Reset at a real cutaway; continuity is measured on the frame grid.
            if previous_family != family or previous_stop != first:
                previous_state = state
                offset = 0
            shots.append({"index": index, "state": state, "frames": stop - first,
                          "previous": previous_state, "offset": offset})
            offset += stop - first
            previous_family, previous_state = family, state
        else:
            raise ValueError(f"El id de inserts[{index}] no figura en el catálogo autorizado.")
        result.append(item)
    if shots:
        if progress:
            progress("Animando un plano de apoyo en 3D" if len(shots) == 1 else f"Animando {len(shots)} planos de apoyo en 3D")
        folder = Path(folder).resolve()
        folder.mkdir(parents=True, exist_ok=True)
        output = Path(tempfile.mkdtemp(prefix="scenes-", dir=folder))
        for shot in shots:
            shot["path"] = str(output / f"{shot['index']:03d}.mp4")
            result[shot["index"]]["path"] = shot["path"]
        _render(shots)
    if result:
        validate(result, ceil(previous_end), FPS)
    return result


def available():
    """Probe the complete local graphics path once before an implicit 3D choice."""
    try:
        with tempfile.TemporaryDirectory() as folder:
            materialize([{"id": "suitcase_empty", "start": 0, "end": 1 / FPS}], {}, folder)
    except (OSError, RuntimeError, ValueError) as error:
        logging.getLogger(__name__).warning("No se habilitó la selección automática de 3D. %s", error)
        return False
    return True
