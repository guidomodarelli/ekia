"""Public rendering stage for a trusted Slate project. Jobs cannot supply a voice override."""
from dataclasses import dataclass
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

    def finish(self, video, audio, transcript, duration):
        """Bind the measurement after the last mux, so later changes invalidate the evidence."""
        from reel_contracts import VIDEO_DIGEST, video_digest
        if self.captions:
            from visual_narrative.accessibility import include_subtitles
            include_subtitles(video, transcript, duration, ff.ffmpeg())
        audio.update(self.evidence)
        audio[VIDEO_DIGEST] = video_digest(video)


def _bind():
    """Only the director or the installed kit can choose the local engine, never a job or a media path."""
    from reloop import work_folder
    root = os.environ.get(SLATE_WORKSPACE) or work_folder()
    if not root:
        return False
    workspace = Path(root).expanduser().resolve()
    if not (workspace / "verification").exists() and not (workspace / "cutting").exists():
        return False
    from director.assembly import bind_workspace
    bind_workspace(workspace)
    return True


def prepare_studio(config, words, duration, folder):
    """Freeze the isolated voice before starting a render, including changes of engine."""
    if not words or not _bind():
        return None
    from editorial_lint.context import project_fields
    from editorial_lint.direction import reel_preferences
    from reel_contracts import version_destination
    from studio_audio import prepare_voice
    from studio_lock import has_selection
    from visual_narrative.production import before_render
    from voice_origin import STUDIO_LIFT_DB

    destination = version_destination(config["output"])
    fields = project_fields(destination)
    transcript = config.get("words")
    captions = False
    if config.get("format", "vertical") == "vertical":
        captions = bool(before_render(destination, transcript, duration, silent=False))
    if not (captions or dict(fields).get("para") or has_selection(destination)):
        return None
    dialogue = prepare_voice(config["input"], config["output"], transcript, enabled=reel_preferences(fields).studio_voice)
    if dialogue is None:
        return StudioStage(Path(config["input"]), {}, 0, captions)
    isolated = Path(folder) / "dialogue.wav"
    dialogue.write(isolated)
    return StudioStage(isolated, dialogue.record(), STUDIO_LIFT_DB if dialogue.all_human else 0, captions)
