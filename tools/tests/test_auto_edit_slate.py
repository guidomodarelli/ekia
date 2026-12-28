"""Exercise the installed private engine when available. The public checkout has no Slate code."""
from pathlib import Path
import subprocess

import pytest

from diagnostics import diagnostic

import ff
from reloop import work_folder
from director.assembly import assemble, bind_workspace
from director.delivery import check_attempt, invoke, prepare_job
from director.drafts import context_for, plan_draft
from director.project import reserve

WORKSPACE = Path(work_folder()).resolve() if work_folder() else None
pytestmark = pytest.mark.skipif(not WORKSPACE or not (WORKSPACE / "cutting" / "auto_cut.py").is_file(),
                                reason="El recorrido con Slate requiere la carpeta privada del kit.")


class Description:
    """Controlled replies across the model boundary; actual cuts, sampling, encoding and Slate checks."""
    def ask(self, system, prompt, schema, *, images=(), max_tokens=512):
        if "problem" in schema["properties"]:
            return {"problem": "clear", "frame": "clear"}
        if images:
            return {"summary": "Placa a color", "performance": "Sin personas", "framing": "Plano completo"}
        return {"summary": "Láminas", "emotion": "calm", "hook": "Formas"}


@pytest.mark.parametrize("count", [1, 2])
def test_voice_free_edit_verifies_each_new_media_file(tmp_path, count):
    bind_workspace(WORKSPACE)
    source = tmp_path / "clip.mp4"
    subprocess.run([ff.ffmpeg(), "-v", "error", "-f", "lavfi", "-i", "testsrc2=s=192x320:r=25:d=1.4",
                    "-an", str(source)], check=True)
    model = Description()
    project = reserve(tmp_path, source)
    clip = assemble(model, [source] * count, project.work)
    draft = plan_draft(model, project, clip, context_for(WORKSPACE, orientation="vertical"), "vertical")
    assert abs(ff.duration(draft.video) - 1.4 * count) < 0.05, (
        "ERROR: la línea de tiempo recortó un plano mudo. POR QUÉ: su imagen cuenta la historia. "
        "CÓMO: revisá las duraciones en tools/director/assembly.py.")
    candidate = project.work / "result.mp4"
    job = prepare_job(draft, project.work, {"path": None})
    job["output"] = str(candidate)
    issues = invoke(job, "ekia", WORKSPACE)
    checks, cuts = check_attempt(draft, candidate, issues)
    assert checks and cuts and candidate.with_suffix(".cuts.json").is_file(), (
        "ERROR: falta la revisión del archivo final. POR QUÉ: se podrían perder capas o cortes. "
        "CÓMO: conectá verify_reel desde tools/director/delivery.py.")
    assert not any(item["severity"] == "error" for item in issues), (
        f"ERROR: se rechazó un clip sin voz ({issues}). POR QUÉ: la imagen es válida aunque falte voz. "
        "CÓMO: revisá las pistas de salida en tools/director/delivery.py.")


def test_finish_commits_only_after_review_without_running_the_original_direction(tmp_path):
    import io
    import json
    from console_ui import Console
    from director.drafts import read_draft
    from director.pipeline import deliver
    bind_workspace(WORKSPACE)
    source = tmp_path / "test.mp4"
    subprocess.run([ff.ffmpeg(), "-v", "error", "-f", "lavfi", "-i", "testsrc2=s=320x192:r=25:d=1.5",
                    "-an", str(source)], check=True)
    project = reserve(tmp_path, source)
    model = Description()
    cut = assemble(model, [source], project.work)
    plan_draft(model, project, cut, context_for(WORKSPACE, orientation="horizontal"), "horizontal", no_music=True)
    plan = json.loads(project.draft.read_text(encoding="utf-8"))
    plan["hook"] = ["Un título elegido"]
    project.draft.write_text(json.dumps(plan))
    draft = read_draft(WORKSPACE, project.draft)
    result = deliver(model, draft, WORKSPACE, Console(io.StringIO()), 4)
    assert result.get("video") and project.output.is_file() and result.get("report"), (
        "ERROR: no se entregó el video o su informe. POR QUÉ: faltaría la edición revisada. "
        "CÓMO: comprobá la promoción en tools/director/pipeline.py.")
    report = json.loads(Path(result["report"]).read_text(encoding="utf-8"))
    assert report.get("output") == str(project.output) and report.get("counts") == {
        "words": 0, "inserts": 0, "reviews": 1}, (
        "ERROR: faltan las cantidades y el destino final. POR QUÉ: se necesita auditar la edición. "
        "CÓMO: registrá el resultado en tools/director/pipeline.py.")
    assert report.get("export", {}).get("true_peak_dbtp") is not None and "preferences" in report, (
        "ERROR: faltan las medidas y las opciones utilizadas. POR QUÉ: no se pueden comparar dos ediciones. "
        "CÓMO: persistí las medidas de la salida en tools/director/pipeline.py.")
    assert report["direction"]["hook"] == ["Un título elegido"] and not report["music"]["path"], (
        "ERROR: se reemplazó la decisión de la persona. POR QUÉ: el modo participativo debe conservarla. "
        "CÓMO: revisá el uso del draft en tools/director/pipeline.py.")
    assert report["attempts"] and all(issue["severity"] != "error" for issue in report["attempts"][-1]["issues"]), (
        "ERROR: la entrega tiene defectos pendientes. POR QUÉ: no pasó el control técnico. "
        "CÓMO: exigí una revisión sin errores en tools/director/delivery.py.")


def test_an_untrimmed_horizontal_word_is_also_checked_at_the_end(tmp_path):
    import json
    from director.drafts import Draft
    bind_workspace(WORKSPACE)
    video = tmp_path / "horizontal.mp4"
    subprocess.run([ff.ffmpeg(), "-v", "error", "-f", "lavfi", "-i", "testsrc2=s=320x192:r=25:d=1.5",
                    "-f", "lavfi", "-i", "sine=frequency=400:duration=1.5",
                    "-c:v", "libx264", "-c:a", "aac", str(video)], check=True)
    project = reserve(tmp_path, video)
    captions = [{"word": "final", "start": 1.2, "end": 1.49}]
    video.with_suffix(".words.json").write_text(json.dumps(captions))
    video.with_suffix(".cuts.json").write_text(json.dumps({"sin_cortes_verificables": "Tramo de prueba"}))
    draft = Draft(project, video, captions, {}, "horizontal", {}, {}, [], False, None, True)
    issues = []
    check_attempt(draft, video, issues)
    assert ("ending", "error") in [(item["code"], item["severity"]) for item in issues], (
        "ERROR: se omitió el final del horizontal. POR QUÉ: también puede terminar en mitad de una palabra. "
        "CÓMO: verificá la pista final en tools/director/delivery.py.")


def test_mixed_orientations_keep_the_whole_shot(tmp_path):
    from PIL import Image
    import io
    bind_workspace(WORKSPACE)
    sources = []
    for size in ("160x90", "90x160"):
        clip = tmp_path / (size + ".mp4")
        subprocess.run([ff.ffmpeg(), "-v", "error", "-f", "lavfi", "-i", f"color=red:s={size}:r=25:d=0.8",
                        "-an", str(clip)], check=True)
        sources.append(clip)
    project = reserve(tmp_path, sources[0])
    assembled = assemble(None, sources, project.work, orientation="vertical")
    png = subprocess.check_output([ff.ffmpeg(), "-v", "error", "-i", assembled["video"], "-frames:v", "1",
                                   "-f", "image2pipe", "-vcodec", "png", "-"])
    with Image.open(io.BytesIO(png)) as image:
        assert image.height > image.width and image.getpixel((0, 0))[0] < 30, (
            "ERROR: la unión estiró el plano para llenar el vertical. POR QUÉ: se pierde la geometría de la toma. "
            "CÓMO: pasá el tamaño de salida a join_clips en tools/director/assembly.py.")


def test_production_review_repairs_an_overlap_and_retains_attempts(tmp_path):
    import io
    import json
    from console_ui import Console
    from director.drafts import Draft
    from director.pipeline import deliver
    bind_workspace(WORKSPACE)
    source = tmp_path / "first.mp4"
    subprocess.run([ff.ffmpeg(), "-v", "error", "-f", "lavfi", "-i", "color=c=blue:s=320x192:d=1.5",
                    "-f", "lavfi", "-i", "sine=frequency=470:duration=1,apad=pad_dur=0.5",
                    "-c:v", "libx264", "-c:a", "aac", str(source)], check=True)
    project = reserve(tmp_path, source)
    words = [{"word": "Título", "start": 0, "end": 0.9}]
    source.with_suffix(".cuts.json").write_text(json.dumps({"sin_cortes_verificables": "Fuente entera de prueba"}))
    context = context_for(WORKSPACE, orientation="horizontal")
    context["render"].update(hook_y=250, sub_y=250)
    draft = Draft(project, source, words, context, "horizontal",
                  {"hook": ["Título"], "emotion": "neutral", "inserts": [], "cues": []}, {}, [], False, None, True)
    output = io.StringIO()
    result = deliver(Description(), draft, WORKSPACE, Console(output), 4)
    assert len(result["warnings"]) == 1 and "1 aviso en el informe." in output.getvalue(), (
        f"ERROR: el resumen no usa singular ({output.getvalue()}). POR QUÉ: se informa una sola advertencia. "
        "CÓMO: revisá el conteo de avisos de tools/director/pipeline.py.")
    report = json.loads(Path(result["report"]).read_text(encoding="utf-8"))
    attempts = report["attempts"]
    assert report["direction"]["narrative"]["beats"][0]["start"] == 0, (
        "ERROR: falta la revisión del guion. POR QUÉ: un borrador manual también se revisa después de repararlo. "
        "CÓMO: usá el gancho y las indicaciones finales en tools/director/pipeline.py.")
    assert len(attempts) == 2 and any(issue["code"] == "overlap" for issue in attempts[0]["issues"]), (
        "ERROR: no se conservó la causa de la segunda exportación. POR QUÉ: el título se superpone con la voz escrita. "
        "CÓMO: registrá cada fallo en tools/director/pipeline.py antes de corregirlo.")
    for attempt in attempts:
        assert Path(attempt["job"]).with_name("review.json").is_file(), (
            "ERROR: falta la revisión de una versión. POR QUÉ: se debe poder auditar cada corrección. "
            "CÓMO: guardá review.json en tools/director/pipeline.py.")
    assert report.get("corrections") and "hook_y" in report["corrections"][0]["fields"], (
        "ERROR: se perdió qué se ajustó. POR QUÉ: importa saber por qué cambió el render. "
        "CÓMO: indicá los campos corregidos en tools/director/pipeline.py.")
    assert project.output.is_file() and not any(item["severity"] == "error" for item in attempts[1]["issues"]), (
        "ERROR: no se publicó la versión corregida. POR QUÉ: hay que entregar solo la última aprobada. "
        "CÓMO: revisá la condición de salida en tools/director/delivery.py.")


def test_three_frame_camera_flash_is_repaired_and_explained(tmp_path):
    import io
    import json
    from PIL import Image
    from console_ui import Console
    from director.pipeline import deliver
    bind_workspace(WORKSPACE)
    source = tmp_path / "color.mp4"
    subprocess.run([ff.ffmpeg(), "-v", "error", "-f", "lavfi", "-i", "color=c=blue:s=320x192:d=1.5",
                    "-an", str(source)], check=True)
    project = reserve(tmp_path, source)
    model = Description()
    draft = plan_draft(model, project, assemble(model, [source], project.work), context_for(WORKSPACE, orientation="horizontal"),
                       "horizontal", no_music=True)
    graphic = tmp_path / "shape.png"
    Image.new("RGB", (70, 70), "#f99a70").save(graphic)
    draft.context["catalog"] = [{"id": "shape", "family": "geometry", "kind": "image", "description": "Cuadrado"}]
    draft.context["files"] = {"shape": str(graphic)}
    draft.direction["inserts"] = [{"id": "shape", "start": 0.0, "end": 0.6},
                                   {"id": "shape", "start": 0.72, "end": 1.28}]
    result = deliver(model, draft, WORKSPACE, Console(io.StringIO()), 4)
    report = json.loads(Path(result["report"]).read_text(encoding="utf-8"))
    assert report["corrections"][0]["causes"] == ["camera_flash"], (
        "ERROR: se corrigió un regreso fugaz sin informar el motivo. POR QUÉ: el cambio afecta el relato. "
        "CÓMO: incluí camera_flash al corregir el plano en tools/director/pipeline.py.")
    assert report["direction"]["inserts"][0]["end"] == 0.72, (
        "ERROR: el corte corregido no se refleja en el informe. POR QUÉ: el registro debe reproducir lo entregado. "
        "CÓMO: usá los tiempos del último intento en tools/director/pipeline.py.")
    assert [item.get("family") for item in report["direction"]["inserts"]] == ["geometry", "geometry"], (
        "ERROR: se perdieron las familias al corregir un regreso fugaz a cámara. POR QUÉ: cambiaría la animación. "
        "CÓMO: conservá los inserts del último intento en tools/director/pipeline.py.")


def test_visual_preflight_and_selected_copies_survive_finish(tmp_path):
    import io
    import json
    from console_ui import Console
    from director.drafts import read_draft
    from director.pipeline import deliver

    bind_workspace(WORKSPACE)
    source = tmp_path / "video.mp4"
    subprocess.run([ff.ffmpeg(), "-v", "error", "-f", "lavfi", "-i", "testsrc2=s=192x320:r=25:d=2",
                    "-an", str(source)], check=True)
    project = reserve(tmp_path, source)
    model = Description()
    clip = assemble(model, [source], project.work)
    draft = plan_draft(model, project, clip, context_for(WORKSPACE, orientation="vertical"), "vertical", no_music=True)
    with pytest.raises(ValueError, match="story.json"):
        deliver(model, draft, WORKSPACE, Console(io.StringIO()), 4)
    assert not project.output.exists() and not list(project.work.glob("render-*")), diagnostic(
        "Se inició una exportación sin validar el relato.",
        "la corrección debe llegar antes de renderizar.",
        "revisá el orden de director/pipeline.py.")
    story = json.loads((WORKSPACE / "plantillas" / "relato.json").read_text(encoding="utf-8"))
    story["scenes"] = [story["scenes"][0]]
    story["hooks"][0]["silent_reason"] = "Ejercicio visual sin locución."
    story["scenes"][0]["text"] = [dict(id="hook", value="Formas", role="identificativo", source="rotulo",
                                       glance=True, substitutes=False, competes=False, purpose="Nombra la figura.",
                                       without="Quedan los colores.", simplify="Una palabra.")]
    path = project.output.with_suffix(".story.json")
    path.write_text(json.dumps(story), encoding="utf-8")
    record = json.loads(project.draft.read_text(encoding="utf-8"))
    record.update(visual_reviews=["autonomy", "independence"], hook=["Formas"])
    project.draft.write_text(json.dumps(record), encoding="utf-8")
    draft = read_draft(WORKSPACE, project.draft)
    result = deliver(model, draft, WORKSPACE, Console(io.StringIO()), 4)
    assert project.output.is_file() and any("independiente" in warning for warning in result["warnings"]), diagnostic(
        "Falta el aviso de revisión independiente.",
        "un borrador técnico aún requiere otra mirada.",
        "revisá el informe en director/pipeline.py.")
    saved = json.loads(Path(result["report"]).read_text(encoding="utf-8"))
    pending = [warning for warning in saved["warnings"] if "independiente" in warning]
    assert len(pending) == 1 and pending[0] in result["warnings"], diagnostic(
        "El informe perdió la revisión independiente pendiente.",
        "al retomar el borrador se podría confundir una medición con una aprobación.",
        "registrá la advertencia antes de publish en director/pipeline.py.")
    from visual_narrative.media import proof_path
    for mode in record["visual_reviews"]:
        assert proof_path(project.output, mode).is_file(), diagnostic(
            "Falta una prueba autorizada.",
            "la revisión necesita ambas copias de esta versión.",
            "revisá publish en director/delivery.py.")


def test_director_keeps_the_chosen_voice_in_the_public_renderer(tmp_path):
    """A camera or format change cannot turn the input into the mix's voice."""
    import json
    bind_workspace(WORKSPACE)
    from reel_contracts import MANIFEST_SOURCE_KEY, MANIFEST_SEGMENTS_KEY, video_digest
    from studio_lock import remember_selection
    from voice_origin import MASTER_DIGEST, voice_sources, studio_path
    from studio_match import verify_mix
    from sound_checks import check_listening
    from results import OK

    source = tmp_path / "talk.mov"
    voice = tmp_path / "listen.wav"
    for output, brightness in ((source, ".035"), (voice, ".085")):
        visual = ["-f", "lavfi", "-i", "testsrc2=size=320x192:rate=25:duration=2"] if output == source else []
        subprocess.run([ff.ffmpeg(), "-v", "error", *visual, "-f", "lavfi", "-i",
                        f"aevalsrc=0.10*sin(2*PI*271*t)+{brightness}*sin(2*PI*1805*t):s=48000:d=2",
                        "-c:a", "pcm_s16le", str(output)], check=True)
    project = reserve(tmp_path, source)
    transcript = source.with_suffix(".words.json")
    transcript.write_text(json.dumps([{"word": "Mirá", "start": 0.1, "end": 1.9}]))
    folder = project.output.parent
    fields = folder / "project.txt"
    fields.write_text(f"para: presentador\nvoz: real | {video_digest(source)}\n")
    manifest = {MANIFEST_SOURCE_KEY: str(source), MANIFEST_SEGMENTS_KEY: [[0, 2]]}
    source.with_suffix(".cuts.json").write_text(json.dumps(manifest))
    selection = remember_selection(project.output, source, voice_sources(source, project.output),
                                   transcript, voice, video_digest(voice))
    fields.write_text(fields.read_text() + selection + "\n")
    candidate = project.work / "render-prueba" / "attempt-1" / project.output.name
    candidate.parent.mkdir(parents=True)
    job = dict(input=str(source), words=str(transcript), output=str(candidate), format="horizontal",
               hook=["En orden"], editorial={"zoom": .7})
    invoke(job, "ekia", WORKSPACE)
    candidate.with_suffix(".cuts.json").write_text(json.dumps(manifest))
    assert candidate.with_suffix(".words.json").read_bytes() == transcript.read_bytes(), diagnostic(
        "Cambió la transcripción.",
        "su huella vincula la locución con el corte elegido.",
        "revisá la copia de palabras en reel.py.")
    report = json.loads(candidate.with_suffix(".editorial.json").read_text())
    assert report["audio"][MASTER_DIGEST] == video_digest(voice), diagnostic(
        "El informe indica otra voz.",
        "debe identificar la selección original.",
        "revisá la evidencia en editorial/studio.py.")
    assert verify_mix(candidate, voice) > 0, diagnostic(
        "La exportación carece de voz comprobable.",
        "la mezcla puede haber omitido la pista elegida.",
        "revisá el diálogo en editorial/audio.py.")
    result = check_listening(candidate, studio_enabled=True, editorial=True)
    assert result.status == OK, result.detail
    from editorial.studio import prepare_studio
    with pytest.raises(ValueError, match="transcripción"):
        prepare_studio(job, [], 2, candidate.parent)
    studio_path(project.output).write_bytes(source.read_bytes())
    rejected = project.work / "render-prueba" / "attempt-2" / project.output.name
    rejected.parent.mkdir()
    with pytest.raises(RuntimeError, match="máster"):
        invoke({**job, "output": str(rejected)}, "ekia", WORKSPACE)
    assert not rejected.exists(), diagnostic(
        "Se exportó pese al reemplazo de la voz.",
        "una reserva sustituida debe detener el motor.",
        "revisá prepare_studio en editorial/studio.py.")


def test_director_compares_the_published_voice_with_preparation_instead_of_removed_noise(tmp_path):
    import io
    import json
    from console_ui import Console
    from director.drafts import Draft
    from director.pipeline import deliver
    from director.voice_match import compare_speech
    bind_workspace(WORKSPACE)
    from reel_contracts import MANIFEST_SOURCE_KEY, MANIFEST_SEGMENTS_KEY, MANIFEST_TRANSCRIPTION_KEY, video_digest
    from voice_origin import processed_path

    source = tmp_path / "camera.mov"
    # Low-frequency noise dominates the original, but the studio treatment removes it.
    signal = "0.22*sin(2*PI*32*t)+0.075*sin(2*PI*273*t)+0.04*sin(2*PI*1307*t)"
    subprocess.run([ff.ffmpeg(), "-v", "error", "-f", "lavfi", "-i", "color=c=blue:s=320x192:d=2",
                    "-f", "lavfi", "-i", f"aevalsrc={signal}:s=48000:d=1.6,apad=pad_dur=0.4",
                    "-c:v", "libx264", "-c:a", "pcm_s16le", str(source)], check=True)
    project = reserve(tmp_path, source)
    words = [{"word": "Mirá", "start": 0.12, "end": 1.48}]
    source.with_suffix(".words.json").write_text(json.dumps(words))
    metadata = {MANIFEST_SOURCE_KEY: source.name, MANIFEST_TRANSCRIPTION_KEY: source.with_suffix(".words.json").name,
                MANIFEST_SEGMENTS_KEY: [[0, 2]]}
    source.with_suffix(".cuts.json").write_text(json.dumps(metadata))
    (project.output.parent / "project.txt").write_text(f"para: presentador\nvoz: real | {video_digest(source)}\n")
    context = context_for(WORKSPACE, orientation="horizontal")
    draft = Draft(project, source, words, context, "horizontal",
                  {"hook": ["En orden"], "emotion": "neutral", "inserts": [], "cues": []}, {}, [], False, None, True)
    result = deliver(Description(), draft, WORKSPACE, Console(io.StringIO()), 4)
    report = json.loads(Path(result["report"]).read_text())
    isolated = processed_path(project.output)
    assert isolated.is_file() and project.output.is_file(), diagnostic(
        "Falta la referencia de la locución o el video.", "se deben poder revisar juntos.",
        "revisá la entrega de los adjuntos en director/delivery.py.")
    assert compare_speech(source, project.output, words) == ("voice_masked", 0.12), diagnostic(
        "El caso ya no distingue el ruido de la voz.", "debe reproducir el falso positivo del micrófono.",
        "revisá la señal de cámara en tests/test_auto_edit_slate.py.")
    assert compare_speech(isolated, project.output, words) is None, diagnostic(
        "La voz publicada difiere del estudio.", "se perdió señal preparada.",
        "compará las pistas en director/voice_match.py.")
    assert not any(issue["code"] == "voice_masked" for attempt in report["attempts"] for issue in attempt["issues"]), diagnostic(
        "Se marcó voz tapada pese al tratamiento.", "se usó la cámara como referencia.",
        "propagá la pista aislada en director/pipeline.py.")
