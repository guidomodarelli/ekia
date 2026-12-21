"""Check the graphics decision separately from the external WebGL runtime."""
import json
from pathlib import Path
import subprocess

from PIL import Image
import pytest

import ff
from director.drafts import context_for, plan_draft, read_draft
from director.project import reserve
from director.scenes import template_catalog


class Story:
    """Mirror an external reply that picks a clock only when it is offered."""
    def __init__(self):
        self.options = []

    def ask(self, system, prompt, schema, *, images=(), max_tokens=512):
        fields = schema["properties"]
        if "centro" in fields:
            return {"centro": {"description": "Foto de un reloj grande", "family": "reloj"}}
        if images:
            return {"summary": "Toma a cámara", "framing": "Plano corto", "performance": "Calma"}
        if "beat_0" in fields:
            return {"beat_0": "focus@0"}
        if "plano_0" in fields:
            self.options = fields["plano_0"]["enum"]
            return {"plano_0": "clock" if "clock" in self.options else "camera"}
        if "clase" in fields:
            return {"clase": "literal"}
        if "match" in fields:
            return {"match": "yes" if "reloj" in prompt.casefold() else "no"}
        return {"summary": "Un reloj", "hook": "0" if "enum" in fields["hook"] else "Reloj", "emotion": "neutral"}


@pytest.fixture
def recording(tmp_path):
    project = reserve(tmp_path, tmp_path / "entrada.mp4")
    video = project.work / "picture.mp4"
    subprocess.run([ff.ffmpeg(), "-v", "error", "-f", "lavfi", "-i", "color=s=128x72:r=25:d=2", "-an", str(video)],
                   check=True)
    words = video.with_suffix(".words.json")
    words.write_text(json.dumps([{"word": "Reloj.", "start": 0.2, "end": 1.2}]))
    clip = {"video": str(video), "words": str(words), "decisions": []}
    return project, clip


def own_clock(workspace):
    library = workspace / "assets" / "custom"
    library.mkdir(parents=True)
    (workspace / "profiles").mkdir()
    (workspace / "profiles/ana.director.json").write_text('{"library":"custom"}')
    Image.new("RGB", (44, 44), "red").save(library / "watch.png")
    (library / "director.json").write_text(json.dumps({
        "owner": "ana", "catalog": [{"id": "clock", "kind": "image", "description": "Reloj", "path": "watch.png"}]}))
    return library


def forbidden_probe():
    pytest.fail("ERROR: se intentó abrir el motor 3D. POR QUÉ: la edición no lo necesita. "
                "CÓMO: comprobá el modo, las palabras y el espacio del catálogo en tools/director/drafts.py.")


@pytest.mark.parametrize("profile", [None, "nueva"])
def test_auto_accepts_a_relevant_template_only_after_verifying_the_runtime(tmp_path, recording, profile):
    project, clip = recording
    checks = []
    model = Story()

    def probe():
        checks.append(len(model.options))
        return True

    context = context_for(tmp_path, profile, orientation="horizontal")
    draft = plan_draft(model, project, clip, context, "horizontal", probe_3d=probe)
    assert checks == [0] and [entry["id"] for entry in draft.direction["inserts"]] == ["clock"], (
        "ERROR: la dirección automática no usó el reloj disponible. POR QUÉ: un perfil nuevo no debería elegir plantillas. "
        "CÓMO: comprobá el motor antes de ofrecer el catálogo al director en tools/director/drafts.py.")
    resumed = read_draft(tmp_path, project.draft)
    assert resumed.context["catalog"] == draft.context["catalog"] and resumed.direction["inserts"] == draft.direction["inserts"], (
        "ERROR: se recalcularon los apoyos de la sesión. POR QUÉ: el borrador ya tiene una propuesta aprobada. "
        "CÓMO: restaurá las plantillas de esta sesión en tools/director/drafts.py.")


def test_without_a_renderer_the_auto_mode_keeps_personal_illustrations_and_explains_why(tmp_path, recording):
    project, clip = recording
    library = own_clock(tmp_path)
    context = context_for(tmp_path, "ana", orientation="horizontal")
    model = Story()
    draft = plan_draft(model, project, clip, context, "horizontal", probe_3d=lambda: False)
    assert model.options == ["camera", "clock"] and any("3D" in notice for notice in draft.context["warnings"]), (
        "ERROR: no se explicó la disponibilidad de los gráficos. POR QUÉ: la decisión debe verse en el informe. "
        "CÓMO: al fallar la sonda mantené los archivos autorizados y registrá el aviso en tools/director/drafts.py.")
    assert draft.context["files"]["clock"] == str(library / "watch.png"), (
        "ERROR: se perdió el reloj propio. POR QUÉ: el 2D no necesita Chromium. "
        "CÓMO: conservá los recursos personales de tools/director/drafts.py.")


def test_auto_respects_the_project_then_the_person_then_the_templates(tmp_path, recording):
    project, clip = recording
    library = own_clock(tmp_path)
    assets = tmp_path / "project"
    assets.mkdir()
    Image.new("RGB", (40, 40), "green").save(assets / "analog.png")
    context = context_for(tmp_path, "ana", orientation="horizontal")
    draft = plan_draft(Story(), project, clip, context, "horizontal", assets=assets, probe_3d=lambda: True)
    catalog = draft.context["catalog"]
    assert [item["kind"] for item in catalog[:3]] == ["image", "image", "template"] and catalog[1]["id"] == "clock", (
        "ERROR: se cambió la prioridad de los recursos. POR QUÉ: la persona debe conservar su lenguaje visual. "
        "CÓMO: combiná proyecto, perfil y plantillas en ese orden en tools/director/drafts.py.")
    assert draft.context["files"]["clock"] == str(library / "watch.png") and sum(
        item["id"] == "clock" for item in catalog) == 1, (
        "ERROR: dos relojes ocupan el mismo lugar del catálogo. POR QUÉ: el automático no debe reemplazar un original. "
        "CÓMO: respetá los identificadores del perfil en tools/director/drafts.py.")


@pytest.mark.parametrize("origin", ["style", "profile", "request", "silent", "full"])
def test_only_probe_when_the_planner_can_really_offer_templates(tmp_path, recording, origin):
    project, clip = recording
    profile = None
    if origin == "style":
        (tmp_path / "styles/ekia").mkdir(parents=True)
        (tmp_path / "styles/ekia/director.json").write_text('{"graphics":"2d"}')
    if origin == "profile":
        profile = "ana"
        (tmp_path / "profiles").mkdir()
        (tmp_path / "profiles/ana.director.json").write_text('{"graphics":"2d"}')
    if origin == "silent":
        Path(clip["words"]).write_text("[]")
    if origin == "full":
        from director.profile_catalog import MAX_CATALOG_SIZE
        profile = "ana"
        library = own_clock(tmp_path)
        entries = [{"id": f"item{index}", "kind": "image", "description": "Reloj", "path": "watch.png"}
                   for index in range(MAX_CATALOG_SIZE)]
        (library / "director.json").write_text(json.dumps({"owner": "ana", "catalog": entries}))
    graphics = "2d" if origin == "request" else None
    context = context_for(tmp_path, profile, orientation="horizontal", graphics=graphics)
    draft = plan_draft(Story(), project, clip, context, "horizontal", probe_3d=forbidden_probe)
    assert not any(item["kind"] == "template" for item in draft.context["catalog"]), (
        "ERROR: se agregaron plantillas sin permiso o espacio. POR QUÉ: el modo automático debe respetar la edición. "
        "CÓMO: limitá los candidatos en tools/director/drafts.py.")


def test_resume_does_not_allow_an_id_first_added_after_planning(tmp_path, recording):
    project, clip = recording
    model = Story()
    context = context_for(tmp_path, "ana", orientation="horizontal")
    plan_draft(model, project, clip, context, "horizontal", probe_3d=lambda: False)
    own_clock(tmp_path)
    proposed = json.loads(project.draft.read_text())
    proposed["inserts"] = [{"id": "clock", "start": 0, "end": 1.0}]
    project.draft.write_text(json.dumps(proposed))
    with pytest.raises(ValueError, match="inserts|catálogo"):
        read_draft(tmp_path, project.draft)


def test_cannot_switch_profiles_even_when_their_illustration_ids_match(tmp_path, recording):
    project, clip = recording
    library = own_clock(tmp_path)
    context = context_for(tmp_path, "ana", orientation="horizontal", graphics="2d")
    plan_draft(Story(), project, clip, context, "horizontal", probe_3d=forbidden_probe)
    (tmp_path / "profiles/bea.director.json").write_text('{"library":"custom"}')
    manifest = library / "director.json"
    manifest.write_text(json.dumps({**json.loads(manifest.read_text()), "owner": "bea"}))
    saved = project.work / "session.json"
    saved.write_text(json.dumps({**json.loads(saved.read_text()), "profile": "bea"}))
    with pytest.raises(ValueError, match="perfil"):
        read_draft(tmp_path, project.draft)


def test_a_corrupt_catalog_record_is_an_actionable_error_before_render(tmp_path, recording):
    project, clip = recording
    context = context_for(tmp_path, orientation="horizontal")
    plan_draft(Story(), project, clip, context, "horizontal", probe_3d=lambda: True)
    saved = project.work / "session.json"
    session = json.loads(saved.read_text())
    session["catalog"]["items"] = []
    saved.write_text(json.dumps(session))
    with pytest.raises(ValueError, match="session.json|catálogo"):
        read_draft(tmp_path, project.draft)


def test_a_profile_file_cannot_be_replaced_by_a_template_on_resume(tmp_path, recording):
    project, clip = recording
    library = own_clock(tmp_path)
    context = context_for(tmp_path, "ana", orientation="horizontal")
    draft = plan_draft(Story(), project, clip, context, "horizontal", probe_3d=lambda: True)
    assert draft.direction["inserts"][0]["id"] == "clock" and "clock" in draft.context["files"], (
        "ERROR: falta el recurso personal elegido. POR QUÉ: se necesita el archivo de este perfil. "
        "CÓMO: conservá la asignación original en tools/director/drafts.py.")
    (library / "director.json").write_text('{"owner":"ana","catalog":[]}')
    with pytest.raises(ValueError, match="inserts|catálogo"):
        read_draft(tmp_path, project.draft)


def test_explicit_3d_uses_the_template_even_when_automatic_probing_is_disabled(tmp_path, recording):
    project, clip = recording
    own_clock(tmp_path)
    context = context_for(tmp_path, "ana", orientation="horizontal", graphics="3d")
    draft = plan_draft(Story(), project, clip, context, "horizontal", probe_3d=forbidden_probe)
    restored = read_draft(tmp_path, project.draft)
    for step in (draft, restored):
        assert [item["id"] for item in step.direction["inserts"]] == ["clock"] and "clock" not in step.context["files"], (
            "ERROR: se reemplazó el 3D solicitado. POR QUÉ: la persona pidió explícitamente esa animación. "
            "CÓMO: mantené la prioridad de la plantilla en tools/director/drafts.py.")


@pytest.mark.parametrize("graphics", ["auto", "3d"])
def test_templates_keep_profile_topics_and_fill_only_unexplained_lines(tmp_path, recording, graphics):
    project, clip = recording
    library = own_clock(tmp_path)
    descriptions = {"tasks_done": "Lista con los recados resueltos.", "tasks_pending": "Lista de recados pendientes."}
    rendered = {entry["id"]: entry["description"] for entry in template_catalog() if entry["id"] in descriptions}
    entries = [{"id": name, "description": text, "family": "tasks", "kind": "image", "path": "watch.png"}
               for name, text in descriptions.items()]
    (library / "director.json").write_text(json.dumps({"owner": "ana", "catalog": entries}))
    words = "Lista pendiente. Tildo todo. Reloj.".split()
    Path(clip["words"]).write_text(json.dumps([
        {"word": word, "start": i * .4, "end": (i + 1) * .4} for i, word in enumerate(words)]))

    class ProfileStory(Story):
        """Recognize personal vocabulary, then verify each state against the actual rendering choices."""

        def ask(self, system, prompt, schema, *, images=(), max_tokens=512):
            fields = schema["properties"]
            if "beat_0" in fields:
                return {key: field["enum"][0] for key, field in fields.items()}
            if not any(key.startswith("plano_") for key in fields):
                return super().ask(system, prompt, schema, images=images, max_tokens=max_tokens)
            options = next(iter(fields.values()))["enum"]
            if "clock" in options:
                # A competing catalog loses track of the initial subject.
                return {key: "clock" if key == "plano_2" and len(fields) == 1 else "camera" for key in fields}
            if len(fields) == 3:
                if options == ["camera", *descriptions] and all(text in prompt for text in descriptions.values()):
                    return {"plano_0": "tasks_pending", "plano_1": "tasks_done", "plano_2": "camera"}
            elif all(text in prompt for text in (descriptions if graphics == "auto" else rendered).values()):
                return {"plano_0": "tasks_pending", "plano_1": "tasks_done"}
            return {key: "camera" for key in fields}

    context = context_for(tmp_path, "ana", orientation="horizontal", graphics=graphics)
    draft = plan_draft(ProfileStory(), project, clip, context, "horizontal", probe_3d=lambda: True)
    for version in (draft, read_draft(tmp_path, project.draft)):
        inserts = version.direction["inserts"]
        assert [item["id"] for item in inserts] == ["tasks_pending", "tasks_done", "clock"], (
            "ERROR: se perdió la secuencia propia o el objeto posterior. POR QUÉ: ampliar el catálogo no debe "
            "cambiar el tema de una explicación. CÓMO: separá la elección de temas del control de estados "
            "en tools/director/illustrations.py.")
        assert ("tasks_done" in version.context["files"]) == (graphics == "auto"), (
            "ERROR: cambió la fuente del apoyo. POR QUÉ: cada modo tiene un único recurso por identificador. "
            "CÓMO: usá el catálogo autorizado al revisar los estados en tools/director/drafts.py.")


def test_3d_review_can_use_a_real_state_absent_from_the_profile(tmp_path, recording):
    project, clip = recording
    own_clock(tmp_path)
    Path(clip["words"]).write_text(json.dumps([
        {"word": "Reloj.", "start": 0, "end": .8}, {"word": "Suena.", "start": .8, "end": 1.8}]))

    class Alarm(Story):
        def ask(self, system, prompt, schema, *, images=(), max_tokens=512):
            fields = schema["properties"]
            if "beat_0" in fields:
                return {"beat_0": "focus@0", "beat_1": "focus@1"}
            if "plano_0" in fields:
                ringing = "clock_ringing" in fields["plano_1"]["enum"]
                return {"plano_0": "clock", "plano_1": "clock_ringing" if ringing else "clock"}
            return super().ask(system, prompt, schema, images=images, max_tokens=max_tokens)

    context = context_for(tmp_path, "ana", orientation="horizontal", graphics="3d")
    plan = plan_draft(Alarm(), project, clip, context, "horizontal", probe_3d=forbidden_probe)
    assert [item["id"] for item in plan.direction["inserts"]] == ["clock", "clock_ringing"], (
        "ERROR: se perdió un cambio de estado. POR QUÉ: el perfil puede tener una sola imagen de un objeto animado. "
        "CÓMO: verificá la familia completa de la plantilla seleccionada en tools/director/illustrations.py.")


def animation_style(workspace, terms, identity="pixel"):
    folder = workspace / "styles" / "kinetic"
    folder.mkdir(parents=True)
    (folder / "director.json").write_text(json.dumps({"preferences": {"identity": identity},
                                                      "animation_terms": terms}))


@pytest.mark.parametrize("expression", ["reloj", "¡RELÓJ!"])
def test_animation_reserves_only_the_automatic_image_and_keeps_the_manual_choice(tmp_path, recording, expression):
    project, clip = recording
    own_clock(tmp_path)
    animation_style(tmp_path, {"pixel": [expression]})
    context = context_for(tmp_path, "ana", "kinetic", orientation="vertical", graphics="2d")
    plan_draft(Story(), project, clip, context, "vertical")
    saved = json.loads(project.draft.read_text())
    assert saved["inserts"] == [], (
        "ERROR: la ilustración tapa la animación. POR QUÉ: la identidad activa reserva la frase del reloj. "
        "CÓMO: filtrá la propuesta automática en tools/director/drafts.py.")
    saved["inserts"] = [{"id": "clock", "start": 0.2, "end": 1.2}]
    project.draft.write_text(json.dumps(saved))
    resumed = read_draft(tmp_path, project.draft)
    assert resumed.direction["inserts"] == saved["inserts"], (
        "ERROR: se perdió el cambio manual. POR QUÉ: el reloj sigue autorizado. "
        "CÓMO: aplicá la reserva solo en plan_draft en tools/director/drafts.py.")
    assert any(item.get("verdict") == "reserved_animation" and item["id"] == "clock"
               for item in resumed.direction["decisions"]), (
        "ERROR: falta el motivo de la omisión. POR QUÉ: el borrador debe explicar la propuesta original. "
        "CÓMO: guardá la decisión en tools/director/drafts.py.")


@pytest.mark.parametrize("terms", [None, [], {"other": ["reloj"]}, {"pixel": "reloj"}, {"pixel": ["..."]},
                                   {"pixel": [True]}])
def test_invalid_animation_terms_fail_before_inference(tmp_path, terms):
    animation_style(tmp_path, terms)
    with pytest.raises(ValueError, match="animation_terms"):
        context_for(tmp_path, "ana", "kinetic", orientation="vertical")


def test_large_catalog_stays_available_when_the_style_has_precedence(tmp_path, recording):
    project, clip = recording
    library = own_clock(tmp_path)
    entries = [{"id": name, "kind": "image", "description": "Reloj", "path": "watch.png"}
               for name in ["clock", *(f"item_{index}" for index in range(49))]]
    (library / "director.json").write_text(json.dumps({"owner": "ana", "catalog": entries}))
    animation_style(tmp_path, {"pixel": ["reloj"]})
    context = context_for(tmp_path, "ana", "kinetic", orientation="vertical")
    draft = plan_draft(Story(), project, clip, context, "vertical", probe_3d=lambda: True)
    assert not draft.direction["inserts"] and len(draft.context["files"]) == 50, (
        "ERROR: cambió el catálogo o se tapó la animación. POR QUÉ: el tamaño de la biblioteca no modifica la reserva. "
        "CÓMO: revisá la prioridad de las imágenes en tools/director/drafts.py.")


@pytest.mark.parametrize("source", ["horizontal", "3d", "classic", "video", "template"])
def test_animation_reservation_respects_engine_identity_and_moving_footage(tmp_path, recording, source):
    from shutil import copyfile

    project, clip = recording
    if source != "template":
        library = own_clock(tmp_path)
        if source == "video":
            copyfile(clip["video"], library / "watch.mp4")
            video = {"id": "clock", "kind": "video", "description": "Reloj", "path": "watch.mp4"}
            (library / "director.json").write_text(json.dumps({"owner": "ana", "catalog": [video]}))
    animation_style(tmp_path, {"pixel": ["reloj"]}, "classic" if source == "classic" else "pixel")
    orientation = "horizontal" if source == "horizontal" else "vertical"
    graphics = {"3d": "3d", "template": "auto"}.get(source, "2d")
    context = context_for(tmp_path, "ana", orientation=orientation, style="kinetic", graphics=graphics,
                          explicit_style=False)
    draft = plan_draft(Story(), project, clip, context, orientation, probe_3d=lambda: True)
    assert [item["id"] for item in draft.direction["inserts"]] == ["clock"], (
        f"ERROR: se perdió el reloj en {source}. POR QUÉ: solo se reservan imágenes personales con identidad activa. "
        "CÓMO: comprobá el origen del recurso y el motor en tools/director/drafts.py.")
