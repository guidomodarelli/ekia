"""Public rendering stage for a trusted Slate project. Jobs cannot supply a voice override."""
from dataclasses import dataclass
import hashlib
import os
from pathlib import Path

import ff

SLATE_WORKSPACE = "EKIA_SLATE_WORKSPACE"


@dataclass(frozen=True)
class StudioStage:
    """Isolate speech while keeping the input video, its timing and its provenance intact."""
    source: Path
    evidence: dict
    lift_db: float
    captions: bool
    source_digest: str | None = None

    @classmethod
    def original(cls, source):
        """Deliberate pass-through for sources outside a managed recording."""
        return cls(Path(source), {}, 0, False)

    def checked_source(self):
        """Fail before mixing when a file was replaced after the isolated preparation."""
        if self.source_digest is not None and (self.source.is_symlink() or not self.source.is_file()
                or hashlib.sha256(self.source.read_bytes()).hexdigest() != self.source_digest):
            raise ValueError("Voz · La pista preparada cambió antes de la mezcla. Recuperá la selección de estudio.")
        return self.source

    def finish(self, video, audio, transcript, duration):
        """Bind the measurement after the last mux, so later changes invalidate the evidence."""
        from reel_contracts import VIDEO_DIGEST, video_digest
        if self.captions:
            from visual_narrative.accessibility import include_subtitles
            include_subtitles(video, transcript, duration, ff.ffmpeg())
        audio.update(self.evidence)
        audio[VIDEO_DIGEST] = video_digest(video)


def editor_workspace():
    """Only the director or the installed kit can choose the local engine, never a job or a media path."""
    from reloop import work_folder
    root = os.environ.get(SLATE_WORKSPACE) or work_folder()
    return Path(root).expanduser().resolve() if root else None


def _bind():
    workspace = editor_workspace()
    if not workspace or not ((workspace / "verification").exists() or (workspace / "cutting").exists()):
        return False
    from director.assembly import bind_workspace
    bind_workspace(workspace)
    return True


def prepare_studio(config, words, duration, folder):
    """Freeze the isolated voice before starting a render, including changes of engine."""
    if not _bind():
        return StudioStage.original(config["input"])
    from editorial_lint.context import project_fields
    from editorial_lint.direction import reel_preferences
    from reel_contracts import version_destination
    from studio_audio import prepare_voice
    from studio_lock import has_selection
    from visual_narrative.production import before_render
    from voice_origin import STUDIO_LIFT_DB

    destination = version_destination(config["output"])
    if not words:
        if has_selection(destination):
            raise ValueError("Voz · Falta la transcripción de la locución elegida. Revisá las palabras antes de mezclar.")
        return StudioStage.original(config["input"])
    fields = project_fields(config["output"])
    transcript = config.get("words")
    captions = False
    if config.get("format", "vertical") == "vertical":
        captions = bool(before_render(destination, transcript, duration, silent=False))
    if not (captions or dict(fields).get("para") or has_selection(destination)):
        return StudioStage.original(config["input"])
    dialogue = prepare_voice(config["input"], config["output"], transcript, enabled=reel_preferences(fields).studio_voice)
    evidence = dialogue.record()
    isolated = Path(folder) / "dialogue.wav"
    with isolated.open("xb") as output:
        dialogue.write(output)
    return StudioStage(isolated, evidence, STUDIO_LIFT_DB if dialogue.all_human else 0, captions,
                       hashlib.sha256(isolated.read_bytes()).hexdigest())
