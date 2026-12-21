"""Build a new local video from a fixed Reloop comparison."""

from contextlib import contextmanager
from dataclasses import dataclass
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import urllib.error
import urllib.request

import ff
from reloop import BASE


_local = urllib.request.build_opener(urllib.request.ProxyHandler({}))
# Container and video durations can differ by the final frame or AAC packet.
_DURATION_TOLERANCE_SECONDS = 0.05
_VIDEO_ID = re.compile(r"[a-f0-9]{10}")


@contextmanager
def _read(url, revision, timeout):
    """Report the specific reason a pinned revision can no longer be read."""
    try:
        with _local.open(url, timeout=timeout) as response:
            yield response
    except urllib.error.HTTPError as error:
        with error:
            body = error.read(1024)
        try:
            reason = json.loads(body).get("error")
        except (json.JSONDecodeError, UnicodeDecodeError, AttributeError):
            reason = error.reason
        raise RuntimeError(f"No pude leer la revisión {revision} de Reloop (HTTP {error.code}). {reason}") from error
    except (urllib.error.URLError, ConnectionError, TimeoutError) as error:
        raise RuntimeError(f"Se cortó la conexión con Reloop al leer la revisión {revision}. "
                           "Verificá que siga abierto y probá de nuevo.") from error


def _source(url, name, etag, revision, directory):
    """The revision endpoint also checks the ETag in the actual read from R2."""
    path = directory / name
    with _read(f"{url}/media/{name}", revision, timeout=600) as response, path.open("xb") as destination:
        if response.headers.get("etag") != f'"{etag}"':
            raise ValueError(f"Cambió el archivo {name} de la comparación. Volvé a revisar las ediciones.")
        shutil.copyfileobj(response, destination)
    return path


@dataclass(frozen=True)
class _Media:
    size: tuple[int, int]
    duration: float
    video_codec: str
    audio_codec: str | None


def _probe(path, name):
    """Measure the actual video and audio streams rather than trusting the upload form."""
    command = [ff.ffprobe(), "-v", "error", "-show_entries",
               "format=duration:stream=codec_type,codec_name,width,height,duration:stream_side_data=rotation",
               "-of", "json", path]
    try:
        result = json.loads(subprocess.check_output(command, stderr=subprocess.PIPE))
        streams = result["streams"]
        video = next(stream for stream in streams if stream["codec_type"] == "video")
        size = (video["width"], video["height"])
        if any(abs(side.get("rotation", 0)) == 90 for side in video.get("side_data_list", [])):
            size = size[::-1]
        duration = float(video.get("duration") or result["format"]["duration"])
        audio = next((stream["codec_name"] for stream in streams if stream["codec_type"] == "audio"), None)
        return _Media(size, duration, video["codec_name"], audio)
    except (subprocess.CalledProcessError, ValueError, KeyError, StopIteration) as error:
        raise ValueError(f"No pude leer el video {name} con ffprobe. Revisá el archivo antes de integrar.") from error


def _compatible(first, second, segments):
    last = max(segment["end"] for segment in segments)
    for source, media in (("A", first), ("B", second)):
        if last > media.duration + _DURATION_TOLERANCE_SECONDS:
            raise ValueError(f"El tramo supera la duración real de {source} ({media.duration} s). Revisá el fin.")
    if _intervals(segments, "picture") and first.size != second.size:
        raise ValueError("A y B no tienen el mismo tamaño. Combiná los encuadres en el proyecto editable.")
    if _intervals(segments, "mix") and not second.audio_codec:
        raise ValueError("Falta la pista de audio de B. Revisá la mezcla en el proyecto editable.")
    if not first.audio_codec and any("mix" in segment["choices"] for segment in segments):
        raise ValueError("Falta la pista de audio de A. Revisá la mezcla en el proyecto editable.")


def _intervals(segments, stream):
    """Combine adjacent uses of B so decisions about the other track do not add cuts."""
    intervals = []
    for segment in segments:
        if segment[stream] != "alternative":
            continue
        start, end = segment["start"], segment["end"]
        if intervals and intervals[-1][1] == start:
            intervals[-1] = intervals[-1][0], end
        else:
            intervals.append((start, end))
    return intervals


def _render(first, second, base, segments, output):
    """A owns the frame clock and tail. Gate picture changes by frame and audio changes by sample."""
    filters = []
    video = "0:v:0"
    audio = "0:a:0"
    picture = _intervals(segments, "picture")
    if picture:
        when = "+".join(f"gte(t,{start})*lt(t,{end})" for start, end in picture)
        filters.append(f"[0:v:0][1:v:0]overlay=enable='{when}':eof_action=pass:repeatlast=0[picture]")
        video = "[picture]"
    mix = _intervals(segments, "mix")
    if mix:
        when = "+".join(f"gte(t,{start})*lt(t,{end})" for start, end in mix)
        filters.extend([
            f"[0:a:0]aeval='if({when},0,val(ch))':c=same[original]",
            f"[1:a:0]aeval='if({when},val(ch),0)':c=same[replacement]",
            "[original][replacement]amix=inputs=2:duration=first:normalize=0[mix]",
        ])
        audio = "[mix]"
    command = [ff.ffmpeg(), "-nostdin", "-v", "error", "-xerror", "-i", first, "-i", second]
    if filters:
        command.extend(["-filter_complex", ";".join(filters)])
    command.extend(["-map", video])
    if not picture and base.video_codec == "h264":
        command.extend(["-c:v", "copy"])
    else:
        command.extend(["-c:v", "libx264", "-crf", "16", "-preset", "fast", "-pix_fmt", "yuv420p"])
    if base.audio_codec:
        command.extend(["-map", audio])
        if not mix and base.audio_codec == "aac":
            command.extend(["-c:a", "copy"])
        else:
            command.extend(["-c:a", "aac", "-b:a", "192k"])
    command.extend(["-movflags", "+faststart", output])
    subprocess.run(command, check=True)


def render_comparison(base_id, alternative_id, revision, output, *, base_url=None):
    """Render the requested revision into a new MP4 and keep its exact plan alongside it."""
    target = Path(output)
    if target.suffix.lower() != ".mp4":
        raise ValueError("Elegí un archivo de salida MP4 para la versión integrada.")
    if base_id == alternative_id or not all(isinstance(value, str) and _VIDEO_ID.fullmatch(value)
                                            for value in (base_id, alternative_id)):
        raise ValueError("Indicá dos ediciones distintas de la biblioteca.")
    if type(revision) is not int or revision <= 0:
        raise ValueError("Indicá el número de una revisión guardada.")
    report = target.with_suffix(".comparison.json")
    if target.exists() or report.exists():
        raise FileExistsError("El MP4 o su plan ya existe. Elegí otra versión para no sobrescribir nada.")
    origin = (base_url or BASE).rstrip("/")
    url = f"{origin}/api/compare/{base_id}/{alternative_id}/revisions/{revision}"
    with _read(url, revision, timeout=30) as response:
        plan = json.load(response)["manifest"]
    if plan["mode"] != "streams":
        raise ValueError("La imagen combina capas de A y B que ya están impresas. Usá el proyecto editable.")
    target.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="compare-edits-", dir=target.parent) as temporary:
        directory = Path(temporary)
        first = _source(url, "base", plan["baseEtag"], revision, directory)
        second = _source(url, "alternative", plan["alternativeEtag"], revision, directory)
        base_media = _probe(first, "A")
        _compatible(base_media, _probe(second, "B"), plan["segments"])
        staged = directory / "integrated.mp4"
        _render(first, second, base_media, plan["segments"], staged)
        measured = _probe(staged, "integrado")
        if (measured.size != base_media.size or bool(measured.audio_codec) != bool(base_media.audio_codec)
                or abs(measured.duration - base_media.duration) > _DURATION_TOLERANCE_SECONDS):
            raise ValueError("La versión integrada no conserva el tamaño, la duración o el audio de A. "
                             "Revisá los tramos en el proyecto editable.")
        manifest = directory / "comparison.json"
        manifest.write_text(json.dumps(plan, indent=2) + "\n", encoding="utf-8")
        # Linking staged files on this same volume publishes complete bytes without replacing a name.
        os.link(manifest, report)
        try:
            os.link(staged, target)
        except OSError:
            report.unlink()
            raise
    return target
