"""Prepare timed transcripts and voice-preserving cuts before asking for creative decisions."""
import json
from pathlib import Path
import shutil
import subprocess
import sys

import ff
from editorial.audio import has_audio
from editorial.geometry import FRAME_SIZES
from .project import CUTS_SUFFIX, WORDS_SUFFIX


def bind_workspace(workspace):
    """Only a CLI argument or the trusted kit record can select the local editing engine."""
    required = ("cutting/auto_cut.py", "verification/checks.py", "verification/reel_contracts.py")
    if not all((workspace / name).is_file() for name in required):
        raise ValueError("Falta el motor de Slate. Actualizá la carpeta de trabajo o indicá --workspace CARPETA.")
    sys.path.insert(0, str(workspace))
    try:
        from cutting import auto_cut
    except ImportError as error:
        raise RuntimeError("No pude cargar el motor de Slate. Verificá --workspace y el Python del kit.") from error
    if Path(auto_cut.__file__).resolve() != workspace / required[0]:
        raise RuntimeError("Se cargó otro motor de Slate. Iniciá una nueva ejecución con --workspace CARPETA.")


def check_music(path):
    if path is None:
        return
    message = "No encuentro una pista de audio válida en --music. Elegí un archivo de música local."
    try:
        if not path.is_file() or not has_audio(path):
            raise ValueError(message)
    except subprocess.CalledProcessError as error:
        raise ValueError(message) from error


def _keep_clip(source, folder, join, audio):
    """An uncut visual clip needs no fake words. The joiner requires an audio stream."""
    folder.mkdir(mode=0o700, exist_ok=True)
    video = folder / ("image.mp4" if join and not audio else "image" + source.suffix)
    if join and not audio:
        subprocess.run([ff.ffmpeg(), "-v", "error", "-nostdin", "-n", "-i", str(source), "-f", "lavfi",
                        "-i", "anullsrc=r=48000:cl=stereo", "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy",
                        "-c:a", "aac", "-shortest", str(video)], check=True)
    else:
        shutil.copyfile(source, video)
    words = video.with_suffix(WORDS_SUFFIX)
    words.write_text("[]\n", encoding="utf-8")
    note = f"Se conserva el plano completo de «{source.name}» porque no se detectó diálogo."
    if join:
        # Preserve verification of the other speakers in a mixed project.
        from reel_contracts import MANIFEST_SEGMENTS_KEY, MANIFEST_SOURCE_KEY, MANIFEST_TRANSCRIPTION_KEY
        video.with_suffix(CUTS_SUFFIX).write_text(json.dumps({
            MANIFEST_SOURCE_KEY: video.name, MANIFEST_TRANSCRIPTION_KEY: words.name,
            MANIFEST_SEGMENTS_KEY: [[0, ff.duration(video)]]}), encoding="utf-8")
    return {"video": str(video), "words": str(words), "decisions": [{"reason": note, "warning": True}]}


def _prepare(model, source, folder, profile, progress, join, continues):
    audio = has_audio(source)
    if audio:
        from cutting.auto_cut import NoSpeechError, prepare_cut
        try:
            return prepare_cut(model, source, folder, profile=profile, progress=progress, continues=continues)
        except NoSpeechError:
            pass  # This recording has sound but no dialogue. Preserve both the picture and original track.
    clip = _keep_clip(source, folder, join, audio)
    if progress:
        progress(clip["decisions"][0]["reason"])
    return clip


def assemble(model, sources, folder, profile=None, progress=None, *, orientation=None):
    """Keep input order, cutting voices first and measuring joins on the resulting frame grid."""
    clips = [_prepare(model, source, folder / f"clip-{number}", profile, progress, len(sources) > 1,
                      number < len(sources)) for number, source in enumerate(sources, start=1)]
    if len(clips) == 1:
        return clips[0]
    from cutting.clip_join import ClipPiece, join_clips
    result = join_clips([ClipPiece(clip["video"]) for clip in clips], str(folder / "joined.mp4"),
                        on_step=progress, size=FRAME_SIZES.get(orientation))
    decisions = [decision for clip in clips for decision in clip["decisions"]]
    decisions.extend({"warning": True, "reason": warning} for warning in result.warnings)
    return {**result.outputs, "decisions": decisions}
