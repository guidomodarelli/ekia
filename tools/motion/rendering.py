"""Builds the page of a movie and drives Chromium and ffmpeg (see `render.mjs`)."""
from dataclasses import dataclass
import json
import os
from pathlib import Path
import shutil
import subprocess
from tempfile import TemporaryDirectory

import ff

from . import soundtrack

ENGINE = Path(__file__).resolve().parent
RUNNER, PAGE = ENGINE / "render.mjs", ENGINE / "page.html"
FONT = "BricolageGrotesque[opsz,wdth,wght]"
WIDTH, HEIGHT, FPS = 1080, 1920, 30
BYTES_PER_PIXEL = 4
SAMPLES = 48
RAW_INPUT = ["-hide_banner", "-loglevel", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", f"{WIDTH}x{HEIGHT}", "-r", str(FPS), "-i", "pipe:0"]
#: WebGL delivers the bottom row first.
UPRIGHT = "vflip"
BT709 = "scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int,format=yuv420p,setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709"
VIDEO = ["-c:v", "libx264", "-preset", "slow", "-crf", "15", "-profile:v", "high"]
AUDIO = ["-c:a", "aac", "-b:a", "320k", "-ar", str(soundtrack.RATE)]


class RenderError(RuntimeError):
    pass


@dataclass(frozen=True)
class Renderer:
    """What drew the movie."""
    gpu: str
    software: bool


def missing_reason():
    """Why it cannot draw on this computer, or None when it can."""
    if not os.path.isfile(ff.node()):
        return f"falta el Node del kit en {ff.node()}"
    wanted = json.loads((ENGINE / "package.json").read_text(encoding="utf-8"))["dependencies"]
    return ff.outdated_package(ENGINE, wanted) or ff.chromium_missing()


def build_page(project, page):
    """Bundles the movie with the engine. `NODE_PATH` lets a project that lives anywhere import `ekia-motion` and `three`."""
    page.mkdir()
    entry = page.parent / "entry.ts"
    entry.write_text(f'import movie from {json.dumps(str(project.movie))};\nimport {{ mountMovie }} from "ekia-motion/mount";\n'
                     "Object.assign(window, { mountMovie: (canvas: HTMLCanvasElement, samples: number) => mountMovie(canvas, movie, samples) });\n",
                     encoding="utf-8")
    environment = {**ff.environment(), "NODE_PATH": os.pathsep.join(str(ENGINE / name) for name in ("library", "node_modules"))}
    result = subprocess.run([ff.bun(), "build", str(entry), "--target=browser", "--format=iife", "--minify", "--define",
                             'process.env.NODE_ENV="production"', f"--outdir={page}", "--entry-naming=movie.js"],
                            env=environment, capture_output=True, text=True, encoding="utf-8", errors="replace", cwd=page.parent)
    if result.returncode or not (page / "movie.js").is_file():
        raise RenderError(f"no se pudo compilar {project.movie}:\n{(result.stderr or result.stdout).strip()}")
    shutil.copyfile(PAGE, page / "index.html")
    shutil.copyfile(ff.font(FONT), page / "font.ttf")


def run(project, times, batches, samples, work, on_progress):
    """Draws `times` and hands them, in order, to the ffmpeg runs in `batches`."""
    reason = missing_reason()
    if reason:
        raise RenderError(f"{reason}. Cómo instalarlo está en {ENGINE / 'README.md'}")
    build_page(project, work / "page")
    job = work / "job.json"
    job.write_text(json.dumps({
        "page": str(work / "page"), "times": times, "samples": samples, "batches": batches, "ffmpeg": ff.ffmpeg(),
        "frameBytes": WIDTH * HEIGHT * BYTES_PER_PIXEL, "playwrightFrom": str(Path(ff.RELOOP) / "package.json"),
    }), encoding="utf-8")
    renderer = None
    with open(work / "render.log", "w+", encoding="utf-8") as log:
        process = subprocess.Popen([ff.node(), str(RUNNER), str(job)], stdout=subprocess.PIPE, stderr=log, text=True, encoding="utf-8",
                                   env=ff.environment())
        try:
            for line in process.stdout:
                event = json.loads(line)
                if event["event"] == "gpu":
                    renderer = Renderer(event["gpu"], event["software"])
                else:
                    on_progress(event["done"], len(times))
            code = process.wait()
        except BaseException:
            process.terminate()
            process.wait()
            raise
        if code:
            log.seek(0)
            raise RenderError(f"no se pudo dibujar {project.movie}: {log.read().strip()[-2000:]}")
    return renderer


def stills(project, times, folder, samples=SAMPLES, on_progress=lambda done, total: None):
    """One PNG per instant, exactly as it comes out in the video before compression."""
    late = [time for time in times if not 0 <= time < project.duration]
    if late:
        raise RenderError(f"la película va de 0 a {project.duration:g} s: no existe el segundo {late[0]:g}")
    folder = Path(folder).resolve()
    folder.mkdir(parents=True, exist_ok=True)
    paths = [folder / f"{time:07.3f}.png" for time in times]
    batches = [{"frames": 1, "arguments": [*RAW_INPUT, "-vf", UPRIGHT, "-pix_fmt", "rgb24", "-frames:v", "1", str(path)]} for path in paths]
    with TemporaryDirectory(prefix="ekia-motion-") as work:
        renderer = run(project, times, batches, samples, Path(work), on_progress)
    return paths, renderer


def video(project, output, samples=SAMPLES, on_progress=lambda done, total: None):
    """The finished MP4. It appears at `output` only when it is complete."""
    output = Path(output).resolve()
    output.parent.mkdir(parents=True, exist_ok=True)
    frames = round(project.duration * FPS)
    partial = output.with_name(f".{output.stem}.partial{output.suffix}")
    with TemporaryDirectory(prefix="ekia-motion-") as folder:
        work = Path(folder)
        sound = []
        if project.voice or project.sounds:
            soundtrack.write(project, work / "mix.wav")
            sound = ["-i", str(work / "mix.wav")]
        arguments = [*RAW_INPUT, *sound, "-vf", f"{UPRIGHT},{BT709}", *VIDEO, *(AUDIO if sound else []),
                     "-t", str(frames / FPS), "-movflags", "+faststart", str(partial)]
        try:
            renderer = run(project, [frame / FPS for frame in range(frames)], [{"frames": frames, "arguments": arguments}], samples, work, on_progress)
            os.replace(partial, output)
        finally:
            partial.unlink(missing_ok=True)
    return renderer
