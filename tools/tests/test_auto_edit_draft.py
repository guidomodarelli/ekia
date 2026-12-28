"""Real image sampling and strict draft validation at the model boundary."""
import json
import subprocess

from PIL import Image
import pytest

from diagnostics import diagnostic

import ff
from director.drafts import context_for, plan_draft, read_draft
from director.project import reserve


class Responses:
    """A deterministic external model peer for CPU-only CI, without model weights."""
    def __init__(self):
        self.sheets = []

    def ask(self, system, prompt, schema, *, images=(), max_tokens=512):
        if images:
            self.sheets.extend(images)
            return {"summary": "Toma abstracta", "framing": "Plano entero", "performance": "Patrón"}
        return {"summary": "Movimiento", "hook": "El patrón", "emotion": "calm"}


@pytest.fixture
def planned(tmp_path):
    project = reserve(tmp_path, tmp_path / "clip.mp4")
    video = project.work / "picture.mp4"
    commands = [ff.ffmpeg(), "-v", "error", "-f", "lavfi", "-i", "testsrc2=size=144x256:rate=25:duration=1",
                "-an", "-c:v", "libx264", str(video)]
    subprocess.run(commands, check=True)
    words = project.work / "picture.words.json"
    words.write_text("[]")
    clip = {"video": str(video), "words": str(words), "decisions": [{"reason": "Clip sin voz"}]}
    model = Responses()
    context = context_for(tmp_path, orientation="vertical")
    plan_draft(model, project, clip, context, "vertical")
    return project, model


def test_a_draft_preserves_choices_without_render_and_resumes_with_changes(tmp_path, planned):
    project, model = planned
    assert project.draft.is_file() and not project.output.exists(), (
        "ERROR: no se reservó un borrador previo al MP4. POR QUÉ: la persona debe poder intervenir. "
        "CÓMO: separá trabajo y resultado en tools/director/drafts.py.")
    original = json.loads(project.draft.read_text(encoding="utf-8"))
    assert original["hook"] == ["El patrón"] and original["emotion"] == "calm", (
        "ERROR: se perdió el plan propuesto. POR QUÉ: la persona necesita un punto de partida. "
        "CÓMO: persistí la respuesta validada en tools/director/drafts.py.")
    original["hook"] = ["Mi propuesta"]
    project.draft.write_text(json.dumps(original))
    resumed = read_draft(tmp_path, project.draft)
    assert resumed.direction["hook"] == ["Mi propuesta"] and len(model.sheets) == 1 and model.sheets[0].startswith(b"\xff\xd8"), (
        "ERROR: se recalculó la historia o faltaron las muestras. POR QUÉ: se perderían los cambios. "
        "CÓMO: conservá el corte en tools/director/drafts.py y validá solo la propuesta guardada.")


@pytest.mark.parametrize("changes", [
    {"input": "cambiar.mp4"}, {"hook": [""]}, {"emotion": "otro"},
    {"cues": [{"word_index": 0, "intent": "focus"}]},
    {"inserts": [{"path": "/externo.mp4", "start": 0, "end": 0.5}]},
    {"inserts": [{"id": "suitcase_room", "start": 0, "end": 0.5}]},
    {"captions": ["Texto inventado"]},
])
def test_edited_draft_cannot_reference_files_or_material_outside_its_scope(tmp_path, planned, changes):
    project, _ = planned
    assert project.draft.is_file(), (
        "ERROR: el borrador no está disponible. POR QUÉ: debe poder revisarse antes del render. "
        "CÓMO: revisá tools/director/drafts.py.")
    content = json.loads(project.draft.read_text(encoding="utf-8"))
    project.draft.write_text(json.dumps({**content, **changes}))
    with pytest.raises(ValueError):
        read_draft(tmp_path, project.draft)
    assert not project.output.exists(), (
        "ERROR: se publicó un plan inválido. POR QUÉ: se salteó la revisión. "
        "CÓMO: validá el borrador en tools/director/drafts.py.")


def test_template_replaces_only_matching_files_in_explicit_3d_mode(tmp_path):
    library = tmp_path / "assets" / "prueba"
    library.mkdir(parents=True)
    (tmp_path / "profiles").mkdir()
    (tmp_path / "profiles" / "ana.director.json").write_text(json.dumps({"library": "prueba"}))
    for name in ["suitcase_empty", "custom"]:
        Image.new("RGB", (64, 64), "blue").save(library / f"{name}.png")
    (library / "director.json").write_text(json.dumps({
        "owner": "ana", "catalog": [{"kind": "image", "path": f"{name}.png", "id": name, "description": name}
                                     for name in ("suitcase_empty", "custom")]}))
    for graphics, kind in [("2d", "image"), ("3d", "template")]:
        context = context_for(tmp_path, "ana", orientation="vertical", graphics=graphics)
        assert context.get("catalog") and bool(context["files"].get("suitcase_empty")) == (kind == "image"), (
            "ERROR: se mezclaron la imagen y la plantilla. POR QUÉ: se reemplaza la preferencia visual. "
            "CÓMO: filtrá los identificadores duplicados en tools/director/drafts.py.")
        assert "custom" in context["files"] and [
            entry["kind"] for entry in context["catalog"] if entry["id"] == "suitcase_empty"] == [kind], (
            "ERROR: no se preservó el catálogo al elegir 3D. POR QUÉ: se pierden recursos de la persona. "
            "CÓMO: revisá la selección por identificador en tools/director/drafts.py.")


def test_implicit_kinetic_profile_keeps_the_horizontal_engine_on_resume(tmp_path, planned):
    project, _ = planned
    session = project.work / "session.json"
    metadata = json.loads(session.read_text(encoding="utf-8"))
    metadata.update(orientation="horizontal", style="kinetic", explicit_style=False)
    session.write_text(json.dumps(metadata))
    resumed = read_draft(tmp_path, project.draft)
    assert resumed.context["engine"] == "ekia" and resumed.context["warnings"], (
        "ERROR: se cambió el motor al retomar un borrador horizontal. POR QUÉ: el estilo era implícito. "
        "CÓMO: revisá la lectura del perfil en tools/director/drafts.py.")


def test_render_receives_the_same_approved_cues_and_music_level(tmp_path, planned):
    from director.delivery import prepare_job
    project, _ = planned
    draft = read_draft(tmp_path, project.draft)
    draft.context["preferences"].update(zoom=0.6, music_level_db=-25)
    draft.direction["hook"] = ["Cierre elegido"]
    job = prepare_job(draft, project.work, {"path": "/music.wav", "reason": "Música permitida"})
    assert job.get("hook") == ["Cierre elegido"] and job["editorial"]["zoom"] == 0.6, (
        "ERROR: se perdieron las decisiones del borrador. POR QUÉ: cambian el sentido de la pieza. "
        "CÓMO: revisá la traducción del plan en tools/director/delivery.py.")
    assert job.get("music") == "/music.wav" and job.get("music_level_db") == -25, (
        "ERROR: la mezcla perdió el nivel elegido. POR QUÉ: la corrección no llega al render. "
        "CÓMO: revisá prepare_job en tools/director/delivery.py.")


@pytest.mark.parametrize("path", [None, "/music.wav"])
def test_automatic_mix_has_a_level_only_when_requested(path, tmp_path, planned):
    from director.delivery import prepare_job
    project, _ = planned
    job = prepare_job(read_draft(tmp_path, project.draft), project.work, {"path": path, "reason": "Prueba"})
    if path:
        assert job.get("music_level_db") == -20, (
            "ERROR: falta el nivel de acompañamiento. POR QUÉ: se necesita un margen bajo la voz. "
            "CÓMO: ajustá el default de mezcla en tools/director/delivery.py.")
    else:
        assert job.get("input") and "music" not in job and "music_level_db" not in job, (
            "ERROR: se agregó una pista que la persona quitó. POR QUÉ: se debe conservar el silencio. "
            "CÓMO: revisá la preparación de la música en tools/director/delivery.py.")


@pytest.mark.parametrize("engine,brief,expected", [
    ("kinetic", "[cristal] Explicá los pasos", True),
    ("kinetic", "Hablamos de cristal", False),
    ("ekia", "[cristal]", False),
])
def test_glass_finish_requires_an_explicit_kinetic_brief(tmp_path, planned, engine, brief, expected):
    from director.delivery import prepare_job
    project, _ = planned
    draft = read_draft(tmp_path, project.draft)
    draft.context["engine"] = engine
    draft.context["preferences"]["brief"] = brief
    job = prepare_job(draft, project.work, {"path": None})
    assert job.get("premium", False) is expected, (
        "ERROR: acabado incorrecto. POR QUÉ: se pierde la elección visual del encargo. "
        "CÓMO: revisá la transmisión del brief en director/delivery.py.")


def test_audience_override_and_identity_reach_a_resumed_plan_without_exposing_the_brief(tmp_path, planned):
    project, _ = planned
    session = project.work / "session.json"
    metadata = json.loads(session.read_text(encoding="utf-8"))
    metadata.update(style="kinetic", profile="demo", graphics="2d")
    metadata["catalog"]["owner"] = "demo"
    session.write_text(json.dumps(metadata))
    (tmp_path / "profiles").mkdir()
    (tmp_path / "profiles/demo.director.json").write_text(json.dumps({
        "preferences": {"identity": "pixel", "audience": {"viewer": "Especialistas"}}}))
    (project.root / "audience.json").write_text(json.dumps({"viewer": "Familias"}))
    resumed = read_draft(tmp_path, project.draft)
    assert resumed.context["preferences"]["audience"] == {"viewer": "Familias"}, (
        "ERROR: se perdió el público de la pieza. POR QUÉ: cada borrador debe conservar el alcance de sus opciones. "
        "CÓMO: revisá project_audience y Draft.editorial en tools/director/drafts.py.")
    assert resumed.editorial()["identity"] == "pixel", (
        "ERROR: se perdió la identidad del perfil. POR QUÉ: cada borrador debe conservar el alcance de sus opciones. "
        "CÓMO: revisá project_audience y Draft.editorial en tools/director/drafts.py.")
    assert "audience" not in resumed.editorial(), (
        "ERROR: el motor recibió datos privados. POR QUÉ: cada borrador debe conservar el alcance de sus opciones. "
        "CÓMO: revisá project_audience y Draft.editorial en tools/director/drafts.py.")


ON_SCREEN = {"comment": {"text": "¿Y si no tengo tiempo?"}, "series_counter": {"day": 8, "total": 22}}


def test_the_comment_and_the_day_of_the_series_survive_the_draft_and_reach_the_kinetic_engine(tmp_path):
    from director.delivery import prepare_job
    project = reserve(tmp_path, tmp_path / "clip.mp4")
    video = project.work / "picture.mp4"
    subprocess.run([ff.ffmpeg(), "-v", "error", "-f", "lavfi", "-i", "testsrc2=size=144x256:rate=25:duration=1",
                    "-an", "-c:v", "libx264", str(video)], check=True)
    words = project.work / "picture.words.json"
    words.write_text("[]")
    context = {**context_for(tmp_path, style="kinetic", orientation="vertical"), "on_screen": ON_SCREEN}
    plan_draft(Responses(), project, {"video": str(video), "words": str(words), "decisions": []}, context, "vertical",
               explicit_style=True)
    resumed = read_draft(tmp_path, project.draft)
    job = prepare_job(resumed, project.work, {"path": None})
    assert {field: job.get(field) for field in ON_SCREEN} == ON_SCREEN, (
        "ERROR: se perdió el comentario o el día de la serie. POR QUÉ: finish exportaría otro video que el pedido. "
        "CÓMO: guardá on_screen en session.json (director/drafts.py) y sumalo en prepare_job (director/delivery.py).")


def test_a_draft_without_them_sends_neither(tmp_path, planned):
    from director.delivery import prepare_job
    project, _ = planned
    job = prepare_job(read_draft(tmp_path, project.draft), project.work, {"path": None})
    assert not set(ON_SCREEN) & set(job), (
        "ERROR: se agregó un comentario o un día que nadie pidió. CÓMO: revisá prepare_job en director/delivery.py.")


def test_authorized_review_modes_reach_the_renderer_without_accepting_paths(tmp_path, planned):
    from director.delivery import prepare_job
    project, _ = planned
    record = json.loads(project.draft.read_text())
    assert record["visual_reviews"] == [], diagnostic(
        "El borrador pide pruebas extra.",
        "requieren una decisión explícita.",
        "revisá visual_reviews en director/drafts.py.")
    record["visual_reviews"] = ["autonomy", "independence"]
    project.draft.write_text(json.dumps(record))
    draft = read_draft(tmp_path, project.draft)
    job = prepare_job(draft, project.work, {"path": None})
    assert job["visual_reviews"] == record["visual_reviews"], diagnostic(
        "La orden cambia las pruebas elegidas.",
        "se exportaría otro alcance.",
        "revisá prepare_job en director/delivery.py.")
    for invalid in ("autonomy", ["previews/otro.mp4"], ["autonomy", "autonomy"], ["autonomia"], [None], [[]]):
        record["visual_reviews"] = invalid
        project.draft.write_text(json.dumps(record))
        with pytest.raises(ValueError, match="visual_reviews"):
            read_draft(tmp_path, project.draft)
