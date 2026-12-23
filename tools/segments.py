"""Render a reel in independent segments, one per process, and join them without compressing again.

Each process decodes, paints and encodes its own segment, so no frame ever travels between processes and the speed
grows with the cores. A paint function receives the frames as FFmpeg decodes them (yuv420p) and emits RGBA arrays:

    def paint(job, indexes, frames, emit): ...   # returns whatever the caller needs back from the segment

It must be importable (top level of a module) and draw each frame from its index alone. All it knows about the reel is
the job of its segment: that same job names the segment in the disk cache, so a correction only draws the segments it
touches, and a detail missing from the job is a detail missing from the frame, never an old frame.
"""
from collections import deque
from concurrent.futures import ProcessPoolExecutor
from concurrent.futures.process import BrokenProcessPool
from contextlib import contextmanager
from dataclasses import dataclass
from functools import cached_property, partial
import hashlib
import importlib.metadata
import io
import multiprocessing
import os
from pathlib import Path, PurePath
import pickle
import pickletools
import subprocess
import sys
import tempfile

import numpy as np

import ff
import render_cache
from video_encoder import EncodingError

WORKERS_VARIABLE = "EKIA_RENDER_WORKERS"
MAX_WORKERS = 12
# Two seconds: a keyframe there costs almost nothing, and the last segments to finish leave few cores idle.
SEGMENT_FRAMES = 50
# The fps filter picks each frame looking at its neighbors: a segment starts decoding a little earlier to choose the same.
LEAD_IN = 2
# Rounding can leave the last frames of the duration without a source frame. More than this means the file is cut.
MAX_REPEATED = 2
ERROR_TAIL = 600
# glibc returns every full frame to the system and asks for it again on the next one. Keeping that memory saves about a
# fifth of the painting time. Other systems ignore these variables.
KEEP_MEMORY = {"MALLOC_MMAP_THRESHOLD_": str(1 << 30), "MALLOC_TRIM_THRESHOLD_": str(1 << 32)}
PIPE_BYTES = 1 << 20
CACHE_VERSION = 1
READ_WHOLE_BYTES = 4 << 20
# Folders that never change a frame, and variables that only say how or where to work.
NOT_DRAWING = {"__pycache__", "node_modules", "tests"}
NOT_LOOK = {"EKIA_RENDER_CACHE", WORKERS_VARIABLE, "EKIA_VIDEO_ENCODER", "KINETIC_WORKERS", "KINETIC_CACHE_DIR"}


class SourceError(RuntimeError):
    """The source cannot provide the frames of the plan."""


@dataclass(frozen=True)
class Source:
    """What each segment decodes. filters run after fps and before fitting the size, for instance to convert HDR."""
    path: str
    filters: str
    size: tuple
    fps: int


def default_workers():
    """Each worker keeps about two cores busy: its own painting plus its decoder and its encoder."""
    configured = os.environ.get(WORKERS_VARIABLE, "").strip()
    if configured:
        if not configured.isdigit() or int(configured) < 1:
            raise ValueError(f"{WORKERS_VARIABLE} admite un número de procesos desde 1 (dice «{configured}»).")
        return int(configured)
    return max(1, min(MAX_WORKERS, (os.cpu_count() or 1) // 2))


def _tail(stream):
    stream.seek(0)
    return stream.read().decode(errors="replace").strip()[-ERROR_TAIL:]


def read_frames(source, first, stop):
    """The frames [first, stop) at source.fps, each as one flat yuv420p array, identical to those of a pass from zero."""
    width, height = source.size
    filters = [source.filters,
               f"scale={width}:{height}:force_original_aspect_ratio=increase:flags=bicubic:out_color_matrix=bt709:out_range=tv",
               f"crop={width}:{height}", "format=yuv420p"]
    return read_raw(source.path, ",".join(filter(None, filters)), width * height * 3 // 2, source.fps, first, stop)


def read_raw(path, filters, length, fps, first, stop):
    """The frames [first, stop) of any video at this rate, as flat arrays of length bytes in the format of filters."""
    lead = min(LEAD_IN, first)
    rate = f"fps={fps}" + (":start_time=0" if first == lead else "")
    with tempfile.TemporaryFile() as messages:
        decoder = subprocess.Popen(
            [ff.ffmpeg(), "-v", "error", "-nostdin", "-threads", "2", "-ss", f"{(first - lead) / fps:.6f}",
             "-i", path, "-map", "0:v:0", "-an", "-vf", f"{rate},{filters}",
             "-frames:v", str(stop - first + lead), "-f", "rawvideo", "-"], stdout=subprocess.PIPE, stderr=messages)
        _widen(decoder.stdout)
        frame, repeated = None, 0
        try:
            for index in range(first - lead, stop):
                pixels = decoder.stdout.read(length)
                if len(pixels) == length:
                    frame = np.frombuffer(pixels, np.uint8)
                else:
                    decoder.wait()
                    repeated = repeated + 1 if frame is not None else MAX_REPEATED + 1
                    if repeated > MAX_REPEATED or decoder.returncode or pixels:
                        raise SourceError(
                            f"«{path}» no tiene el cuadro {index} ({index / fps:.2f} s): el video está "
                            f"cortado o dañado, o el plan dura más que el video. {_tail(messages)}")
                if index >= first:
                    yield frame
        finally:
            decoder.stdout.close()
            decoder.kill()
            decoder.wait()


@dataclass(frozen=True)
class _Style:
    """What every segment of a render shares."""
    paint: object
    source: Source
    device_args: tuple
    video_args: tuple


def _render_segment(style, first, stop, job, entry):
    """Draw and encode [first, stop) into the cache. The report goes first: a video in the cache always has its own."""
    def write(temporary):
        report = _encode(style, first, stop, pickle.loads(job), str(temporary))
        render_cache.publish(_report_path(entry), lambda path: path.write_bytes(pickle.dumps(report)))
    render_cache.publish(entry, write)


class _EncoderStopped(Exception):
    """The encoder no longer takes frames. An OSError from the painter is something else."""


def _send(encoder, pixels=None):
    """Hand a frame to the encoder, or tell it that there are no more."""
    try:
        encoder.stdin.close() if pixels is None else encoder.stdin.write(pixels)
    except OSError as error:   # BrokenPipeError on Linux and Mac, a plain OSError on Windows
        raise _EncoderStopped from error


def _encode(style, first, stop, job, destination):
    source = style.source
    width, height = source.size
    with tempfile.TemporaryFile() as messages:
        encoder = subprocess.Popen(
            [ff.ffmpeg(), "-v", "error", "-y", *style.device_args, "-f", "rawvideo", "-pix_fmt", "rgb0",
             "-s", f"{width}x{height}", "-r", str(source.fps), "-i", "-", *style.video_args, "-threads", "2",
             "-an", "-f", "mp4", destination], stdin=subprocess.PIPE, stderr=messages)
        _widen(encoder.stdin)
        try:
            frames = read_frames(source, first, stop)
            try:
                report = style.paint(job, range(first, stop), frames, partial(_send, encoder))
            finally:
                frames.close()
            _send(encoder)
        except _EncoderStopped as error:
            encoder.wait()
            raise EncodingError(f"FFmpeg dejó de recibir cuadros. {_tail(messages)}") from error
        except BaseException:
            encoder.kill()
            raise
        finally:
            encoder.wait()
        if encoder.returncode:
            raise EncodingError(f"FFmpeg no pudo codificar los cuadros {first}–{stop} (código {encoder.returncode}). "
                                f"{_tail(messages)}")
    return report


def _report_path(entry):
    return entry.with_suffix(".report")


def _identity(path):
    """The content of a file, or the date of a big one: writing the same picture again is not a change."""
    status = os.stat(path)
    version = hashlib.sha256(Path(path).read_bytes()).hexdigest() if status.st_size <= READ_WHOLE_BYTES else status.st_mtime_ns
    return f"{os.path.abspath(path)}|{status.st_size}|{version}"


class _JobPickler(pickle.Pickler):
    """Path objects are stored by their parts: note them whole to find the files they name. Classes and functions are
    stored by name: note the modules where their code lives."""
    def __init__(self, stream):
        super().__init__(stream, protocol=5)
        self.paths = set()
        self.modules = set()

    def reducer_override(self, value):
        if isinstance(value, PurePath):
            self.paths.add(str(value))
        self.modules.add(getattr(value if hasattr(value, "__qualname__") else type(value), "__module__", None))
        return NotImplemented


def _pack(job):
    """The pickled job, the files it names (another image under the same name is another segment) and its modules."""
    stream = io.BytesIO()
    pickler = _JobPickler(stream)
    pickler.dump(job)
    data = stream.getvalue()
    names = pickler.paths | {value for _, value, _ in pickletools.genops(data)
                             if isinstance(value, str) and "\0" not in value}
    return data, sorted(_identity(name) for name in names if os.path.isfile(name)), pickler.modules


def _drawing_files(folders):
    """The code and the assets that draw, including this kit's tools."""
    files = []
    for folder in dict.fromkeys(Path(item).resolve() for item in (*folders, Path(__file__).parent)):
        for parent, children, names in os.walk(folder):
            children[:] = sorted(name for name in children if name not in NOT_DRAWING and not name.startswith("."))
            files += [os.path.join(parent, name) for name in sorted(names)]
    return files


def _module_file(name):
    path = getattr(sys.modules.get(name), "__file__", None)
    return os.path.realpath(path) if path else None


class _ProjectCode:
    """The loaded scripts and modules that are neither the engine nor installed, such as the plan of a reel.

    A plan can draw with its own classes and functions, which travel by name. A segment that names one depends on all this
    code, because one file can use another. The rest only carry data, already inside the job: editing the plan does not
    draw them again."""

    def __init__(self, drawing_files):
        installed = tuple(str(Path(prefix).resolve()) + os.sep for prefix in {sys.prefix, sys.base_prefix})
        engine = {os.path.realpath(name) for name in drawing_files}
        loaded = {_module_file(name) for name in list(sys.modules)} - engine - {None}
        self.files = {name for name in loaded if os.path.isfile(name) and not name.startswith(installed)}

    @cached_property
    def _identities(self):
        return [_identity(name) for name in sorted(self.files)]

    def used_by(self, modules):
        return self._identities if self.files & {_module_file(name) for name in modules} else []


def _shared_key(style, drawing_files):
    settings = sorted((name, value) for name, value in os.environ.items()
                      if name.startswith(("EKIA_", "KINETIC_")) and name not in NOT_LOOK)
    libraries = [importlib.metadata.version(name) for name in ("numpy", "opencv-python-headless", "pillow")]
    return render_cache.key(CACHE_VERSION, _identity(style.source.path), style.source, style.device_args, style.video_args,
                            f"{style.paint.__module__}.{style.paint.__qualname__}", settings, libraries,
                            _identity(ff.ffmpeg()), *map(_identity, drawing_files))


def _widen(pipe):
    """A frame crosses the pipe in few large steps instead of 64 KB at a time (only Linux allows it)."""
    if sys.platform.startswith("linux"):
        import fcntl
        try:
            fcntl.fcntl(pipe, fcntl.F_SETPIPE_SZ, PIPE_BYTES)
        except PermissionError:
            pass   # the user already has too much pipe memory: the default size works the same, only slower


@contextmanager
def _worker_environment():
    """A new process runs the main script again unless it cannot find it. The job already carries everything."""
    environment = {name: value for name, value in KEEP_MEMORY.items() if name not in os.environ}
    os.environ.update(environment)
    main = sys.modules["__main__"].__dict__
    saved = {name: main.pop(name) for name in ("__file__", "__spec__") if name in main}
    main["__spec__"] = None
    try:
        yield
    finally:
        main.update(saved)
        for name in environment:
            del os.environ[name]


def concat_list(parts):
    """The list of files that FFmpeg's concat reads."""
    quoted = (Path(part).resolve().as_posix().replace("'", "'\\''") for part in parts)
    return "".join(f"file '{part}'\n" for part in quoted)


def _join(parts, seconds, audio_inputs, audio_args, output):
    """Copy the segments one after another with the sound, cut where the picture ends. Not with -shortest: when the sound
    ends first, it drops the last frames of a copied video."""
    with tempfile.TemporaryDirectory(prefix="segments-") as folder:
        listing = Path(folder) / "parts.txt"
        listing.write_text(concat_list(parts), encoding="utf-8")
        result = subprocess.run(
            [ff.ffmpeg(), "-v", "error", "-nostdin", "-y", "-f", "concat", "-safe", "0", "-i", listing, *audio_inputs,
             "-map", "0:v:0", "-c:v", "copy", *audio_args, "-t", f"{seconds:.6f}", "-movflags", "+faststart", output],
            capture_output=True)
    if result.returncode:
        raise EncodingError(f"FFmpeg no pudo unir los tramos. {result.stderr.decode(errors='replace')[-ERROR_TAIL:]}")


def _draw(style, tasks, workers, done):
    """Every (first, stop, job, entry), here with one worker or in new processes."""
    if workers == 1:
        for task in tasks:
            _render_segment(style, *task)
            done(task)
        return
    with _worker_environment(), ProcessPoolExecutor(min(workers, len(tasks)), multiprocessing.get_context("spawn")) as pool:
        pending = deque((task, pool.submit(_render_segment, style, *task)) for task in tasks)
        try:
            while pending:
                task, result = pending.popleft()
                result.result()
                done(task)
        except BrokenProcessPool as error:
            raise RuntimeError("Un proceso del render se cerró de golpe (¿falta memoria?). Mirá los mensajes de "
                               f"arriba o probá con {WORKERS_VARIABLE}=1.") from error
        finally:
            for _, result in pending:
                result.cancel()


def render(job, paint, source, frame_count, *, audio_inputs, audio_args, output, device_args, video_args, code,
           workers=None, segment_frames=SEGMENT_FRAMES, progress=None):
    """Write output and return what paint returned for each segment, in order.

    job(first, stop) gives what paint needs for those frames, able to travel to another process unless workers is 1.
    code are the folders with the code and the assets of the painter. The project's own modules (a plan) count only for the
    segments whose job names something of theirs. audio_inputs and audio_args add the sound to the final join («-i», mix;
    «-map», «1:a», …). progress receives the frames already done."""
    style = _Style(paint, source, tuple(device_args), tuple(video_args))
    drawing_files = _drawing_files(code)
    shared, project_code = _shared_key(style, drawing_files), _ProjectCode(drawing_files)
    entries, tasks, finished = [], [], 0
    for first in range(0, frame_count, segment_frames):
        stop = min(first + segment_frames, frame_count)
        data, files, modules = _pack(job(first, stop))
        own_code = project_code.used_by(modules | {paint.__module__})
        entry = render_cache.path("segment", render_cache.key(shared, first, stop, data, *files, *own_code), ".mp4")
        entries.append(entry)
        if render_cache.touch(entry) and render_cache.touch(_report_path(entry)):
            finished += stop - first
        else:
            tasks.append((first, stop, data, entry))

    def done(task):
        nonlocal finished
        finished += task[1] - task[0]
        if progress:
            progress(finished)
    if finished and progress:
        progress(finished)
    if tasks:
        _draw(style, tasks, workers or default_workers(), done)
    _join(entries, frame_count / source.fps, audio_inputs, audio_args, output)
    reports = [pickle.loads(_report_path(entry).read_bytes()) for entry in entries]
    render_cache.prune()
    return reports
