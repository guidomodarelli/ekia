"""Render into isolated attempts. Publish the checked media and its companions, video last."""
import json
import os
from pathlib import Path
import subprocess
import sys

import ff
from editorial.studio import SLATE_WORKSPACE
from editorial.review_copies import AUTONOMY, MODES_FIELD, companions, link_copies, review_modes
from .concepts import SCENES
from .drafts import save_json
from .learning import MUSIC_REFERENCE_DB
from .scenes import materialize
from .screens import SCREEN
from .profile_data import KINETIC
from .project import CUTS_SUFFIX, EDITORIAL_SUFFIX, RENDER_SIDECARS, REPORT_SUFFIX, WORDS_SUFFIX

PUBLIC_RENDERER = Path(__file__).resolve().parents[1] / "reel.py"
KINETIC_RENDERER = Path("styles") / KINETIC / "automatic.py"
UNSUITABLE = 3


class UnsuitableShot(RuntimeError):
    """A talking-head edit was requested but there is no speech or no trackable face."""


def invoke(job, engine, workspace):
    """Execute only a known renderer. Technical issues remain structured for the next pass."""
    candidate = Path(job["output"])
    config = candidate.parent / "job.json"
    save_json(config, job)
    program = workspace / KINETIC_RENDERER if engine == KINETIC else PUBLIC_RENDERER
    if not program.is_file():
        raise RuntimeError(f"Falta el motor {program.name}. Actualizá el kit y la carpeta de trabajo.")
    environment = {**os.environ, SLATE_WORKSPACE: str(workspace)}
    result = subprocess.run([sys.executable, str(program), str(config)], env=environment,
                            stdin=subprocess.DEVNULL, capture_output=True,
                            text=True, encoding="utf-8", errors="replace")
    issues = []
    if engine != KINETIC and candidate.with_suffix(EDITORIAL_SUFFIX).is_file():
        measurement = json.loads(candidate.with_suffix(EDITORIAL_SUFFIX).read_text(encoding="utf-8"))
        issues = measurement["issues"]
    if result.returncode and not any(item["severity"] == "error" for item in issues):
        detail = " ".join((result.stderr or result.stdout).split())[-450:]
        message = f"{program.name} terminó con código {result.returncode}. {detail}"
        if engine == KINETIC and result.returncode == UNSUITABLE:
            raise UnsuitableShot(message)
        raise RuntimeError(message)
    if AUTONOMY in review_modes(job) and not companions(candidate, workspace)[AUTONOMY].is_file():
        raise RuntimeError(f"Falta la copia de autonomía pedida a {program.name}. Revisá {config}.")
    if not candidate.is_file():
        raise RuntimeError(f"{program.name} no entregó el MP4. Revisá {config}.")
    return issues


def publish(project, render, report, cuts, *, workspace=None):
    """Hard-link the exact bytes already checked on this same volume. Never replace an existing name."""
    for issue in report["attempts"][-1]["issues"]:
        if issue["severity"] == "error":
            raise RuntimeError(issue["message"])
    if project.occupied(workspace):
        raise ValueError("Se creó un archivo de esta versión durante la revisión. Elegí otra versión de salida.")
    published = []
    try:
        for suffix in RENDER_SIDECARS:
            source = render.with_suffix(suffix)
            if suffix != CUTS_SUFFIX and source.is_file():
                target = project.output.with_suffix(suffix)
                os.link(source, target)
                published.append(target)
        link_copies(render, project.output, published, workspace)
        for suffix, data in ((CUTS_SUFFIX, cuts), (REPORT_SUFFIX, report)):
            target = project.output.with_suffix(suffix)
            save_json(target, data)
            published.append(target)
        os.link(render, project.output)
    except BaseException:
        for path in published:
            path.unlink(missing_ok=True)
        raise


def prepare_job(draft, folder, music, progress=None):
    """Build a renderer request from validated data, with no model-generated file paths."""
    captions = folder / "captions.json"
    original = draft.video.with_suffix(WORDS_SUFFIX)
    if original.is_file() and json.loads(original.read_text(encoding="utf-8-sig")) == draft.words:
        with captions.open("xb") as stream:
            stream.write(original.read_bytes())
    else:
        save_json(captions, draft.words)
    families = {entry["id"]: entry.get("family") or entry["id"] for entry in draft.context["catalog"]}
    inserts = [{**item, "family": families[item["id"]]} for item in draft.direction["inserts"]]
    shots = materialize(inserts, draft.context["files"], folder, progress=progress,
                        screens={scene["insert"]: scene for scene in draft.direction.get(SCENES, []) if SCREEN in scene})
    job = {
        **draft.context["render"],
        "input": str(draft.video), "words": str(captions), "format": draft.orientation,
        "hook": draft.direction["hook"], "editorial": draft.editorial(), "b_roll": shots, "inserts": inserts,
    }
    brief = draft.context["preferences"].get("brief") or ""
    if draft.context["engine"] == KINETIC and brief.lstrip().casefold().startswith("[cristal]"):
        job["premium"] = True
    # the comment it answers and the day of the series: only the kinetic engine draws them (pipeline.check_on_screen)
    job.update(draft.context.get("on_screen", {}))
    if modes := review_modes(draft.context):
        job[MODES_FIELD] = modes
    if music["path"]:
        job["music"] = str(music["path"])
        job["music_level_db"] = draft.context["preferences"].get("music_level_db", MUSIC_REFERENCE_DB)
    return job


SLATE_CODES = {
    "Música": "music_level", "Efectos de interfaz": "sfx_level", "Booms": "sfx_level",
    "Encimados": "overlap", "Bordes": "safe_area", "Instagram": "safe_area",
    "Volumen": "loudness", "Peso": "file_size", "Formato": "format", "Cara": "face",
    "Final": "ending", "Legible": "contrast", "Capas": "missing_layer",
}


def review_preflight(draft):
    """Use the same visual board as the final check before spending time on music and 3D assets."""
    modes = review_modes(draft.context)
    if draft.orientation != "vertical":
        if modes:
            raise ValueError("Las copias para revisión de reels necesitan un montaje vertical.")
        return None
    from reel_contracts import versioned_reel
    from visual_narrative.plan import story_path
    from visual_narrative.production import check_recording, read_record

    video = draft.project.output
    path = story_path(video)
    if not (modes or path.is_file() or versioned_reel(video)):
        return None
    if not path.is_file():
        raise ValueError(f"Prepará {path.name} con la plantilla de relato, las acciones y las capas de la pieza.")
    return check_recording(read_record(path), draft.words, ff.duration(draft.video), silent=not draft.words)


def prepare_public_review(job, scenes):
    """The public renderer draws a single hook and a transcription over the original clips."""
    from visual_narrative.plan import COMPLETE, clean, text_inventory, text_visible
    inventory = text_inventory(scenes)
    hook = inventory.get("hook")
    actual = clean(" ".join(job["hook"]).replace("*", ""))
    if not hook or not text_visible(hook, COMPLETE) or clean(hook["value"]) != actual:
        raise ValueError("Revisá el gancho actual en la historia. Usá el identificador hook para su texto.")
    job["keep_review_hook"] = text_visible(hook, AUTONOMY)
    for item in inventory.values():
        if (item["id"] != "hook" and item["source"] not in ("transcripcion", "subtitulo")
                and text_visible(item, COMPLETE) and not text_visible(item, AUTONOMY)
                and AUTONOMY in review_modes(job)):
            raise ValueError(f"Prepará la toma desde sus capas originales para quitar {item['id']} en autonomía.")


def check_attempt(draft, candidate, issues, progress=None):
    """Keep the actual cut manifest and verify it on the candidate before rebasing paths for publication."""
    from checks import ERROR, WARNING, check_cuts_and_room, check_ending, load_cuts_manifest, verify_reel
    from cut_manifest import attach_to_reel
    from reel_contracts import MANIFEST_UNVERIFIABLE_KEY, rebase_cuts_manifest

    manifest = candidate.with_suffix(CUTS_SUFFIX)
    if not manifest.exists():
        if draft.words or draft.video.with_suffix(CUTS_SUFFIX).exists():
            attach_to_reel(str(candidate), str(draft.video))
        else:
            save_json(manifest, {MANIFEST_UNVERIFIABLE_KEY: "Toma completa sin palabras reconocidas ni cortes."})
    if draft.orientation == "vertical":
        results, _ = verify_reel(str(candidate), on_step=progress)
    else:
        # reel.py already decoded the MP4 and checked its layers. Slate's format and safe area are reel-only.
        results = check_cuts_and_room(str(manifest))
        if draft.words:
            results.append(check_ending(str(candidate), ff.duration(candidate), str(candidate.with_suffix(WORDS_SUFFIX))))
            from editorial_lint.context import project_fields
            from editorial_lint.direction import reel_preferences
            from sound_checks import check_listening
            from studio_lock import has_selection
            fields = project_fields(candidate)
            if dict(fields).get("para") or has_selection(candidate):
                results.append(check_listening(candidate, studio_enabled=reel_preferences(fields).studio_voice,
                                               editorial=candidate.with_suffix(EDITORIAL_SUFFIX).is_file()))
    checks = []
    for item in results:
        checks.append({"name": item.name, "status": item.status, "message": item.detail})
        if item.status not in (ERROR, WARNING) or any(item.detail == issue["message"] for issue in issues):
            continue
        issues.append({"code": SLATE_CODES.get(item.name, "slate"), "check": item.name,
                       "severity": "error" if item.status == ERROR else "warning",
                       "message": f"{item.name} · {item.detail}"})
    cuts = rebase_cuts_manifest(load_cuts_manifest(str(manifest)), str(candidate.parent),
                                str(draft.project.output.parent))
    return checks, cuts


def speech_reference(draft, candidate):
    """Use only a verified stem from this attempt or its approved master for speech comparison.

    Keep the camera as the reference for untreated speech only. The job and the
    model never supply a replacement reference.
    """
    if not draft.words:
        return draft.video
    from editorial_lint.context import project_fields
    from editorial_lint.direction import reel_preferences
    from sound_checks import voice_record
    from studio_lock import has_selection, verify_narration
    from voice_origin import processed_path
    from visual_narrative.plan import story_path

    fields = project_fields(candidate)
    if not (dict(fields).get("para") or story_path(draft.project.output).is_file()
            or has_selection(candidate) or processed_path(candidate).is_file()):
        return draft.video
    enabled = reel_preferences(fields).studio_voice
    record = voice_record(candidate, editorial=candidate.with_suffix(EDITORIAL_SUFFIX).is_file())
    prepared = verify_narration(candidate, record, enabled)
    return prepared if prepared is not None else draft.video


def measurements(draft, candidate, issues):
    """Reuse the public renderer's audio measurements, or inspect the kinetic MP4 using the same targets."""
    from editorial.geometry import FRAME_SIZES, FPS
    from editorial.quality_export import inspect_export

    path = candidate.with_suffix(EDITORIAL_SUFFIX)
    if path.exists():
        evidence = json.loads(path.read_text(encoding="utf-8"))
    else:
        width, height = FRAME_SIZES[draft.orientation]
        evidence = {"width": width, "height": height, "fps": FPS, "duration": ff.duration(draft.video),
                    "audio": {"has_source_audio": bool(draft.words)}}

        def add(code, problem, reason, fix, severity="error"):
            issues.append({"code": code, "severity": severity,
                           "message": f"ERROR: {problem}. POR QUÉ: {reason}. CÓMO: {fix}."})

        inspect_export(candidate, evidence, add)
    return {**evidence["export"], "duration": ff.duration(candidate), "size_bytes": candidate.stat().st_size}
