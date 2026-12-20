"""Project inserts use a private cache and never leak into another person's catalog."""
from pathlib import Path
import json
import os
import subprocess
import sys

import pytest
from PIL import Image

import ff
from director.drafts import context_for, plan_draft, read_draft
from director.project import reserve


def test_assets_option_is_discoverable_and_rejects_missing_folder_before_loading(tmp_path):
    cli = [sys.executable, str(Path(__file__).resolve().parents[1] / "auto_edit.py")]

    def call(*arguments):
        return subprocess.run([*cli, *arguments], capture_output=True, text=True, stdin=subprocess.DEVNULL, timeout=10)

    assert "--assets" in call("--help").stdout, (
        "ERROR: falta la carpeta de recursos en la ayuda. POR QUÉ: la persona no podría ofrecer sus archivos. "
        "CÓMO: incluí --assets en tools/auto_edit.py.")
    result = call("clip.mp4", "--workspace", tmp_path, "--assets", tmp_path / "desconocida")
    assert result.returncode == 1 and "--assets" in result.stderr and "Cargando el modelo" not in result.stderr, (
        "ERROR: se llegó a la edición con una biblioteca inexistente. POR QUÉ: la instalación puede ser pesada. "
        "CÓMO: verificá la carpeta al comienzo de tools/director/pipeline.py.")
    result = call("clip.mp4", "--workspace", tmp_path, "--brief", "  ")
    assert result.returncode == 1 and "brief" in result.stderr, (
        "ERROR: se aceptó un pedido sin contenido. POR QUÉ: la edición no se podría reanudar con el mismo brief. "
        "CÓMO: validá el pedido al comienzo de tools/director/pipeline.py.")
    assert call("finish", "draft.json", "--assets", tmp_path).returncode == 2, (
        "ERROR: se admitió reemplazar los recursos al reanudar. POR QUÉ: se perderían las decisiones aprobadas. "
        "CÓMO: reservá --assets para la preparación del plan en tools/auto_edit.py.")


class ModelPeer:
    """Produce only the external model responses consumed by this test."""
    def __init__(self):
        self.indexed = 0

    def ask(self, system, prompt, schema, *, images=(), max_tokens=512):
        fields = schema["properties"]
        if "centro" in fields or "izquierda" in fields:
            self.indexed += len(fields)
            return {key: {"description": "Hoja de papel", "family": "hoja"} for key in fields}
        if images:
            return {"summary": "Plano de estudio", "framing": "Espacio libre", "performance": "Sin movimiento"}
        if "beat_0" in fields:
            return {"beat_0": "focus@0"}
        if "plano_0" in fields:
            return {"plano_0": "1" if "1" in fields["plano_0"]["enum"] else "camera"}
        if "match" in fields:
            return {"match": "yes"}
        if "compatible" in fields:
            return {"compatible": "sí"}
        if "clase" in fields:
            return {"clase": "literal"}
        return {"summary": "Presentación", "hook": "0", "emotion": "neutral"}


@pytest.fixture
def source(tmp_path):
    # Test private assets independently of the optional browser on this machine.
    style = tmp_path / "styles" / "ekia"
    style.mkdir(parents=True)
    (style / "director.json").write_text('{"graphics":"2d"}')
    project = reserve(tmp_path, tmp_path / "entrada.mp4")
    video = project.work / "picture.mp4"
    subprocess.run([ff.ffmpeg(), "-v", "error", "-f", "lavfi", "-i", "color=s=128x72:r=25:d=2",
                    "-an", str(video)], check=True)
    words = video.with_suffix(".words.json")
    words.write_text(json.dumps([{"word": "Hoja.", "start": 0.2, "end": 1.2}]))
    clip = {"video": str(video), "words": str(words), "decisions": []}
    assets = tmp_path / "originales"
    assets.mkdir()
    Image.new("RGB", (42, 60), "white").save(assets / "ejemplo.png")
    return project, clip, assets


def test_resume_preserves_the_piece_specific_music_instruction(tmp_path, source):
    from director.soundtrack import choose_music
    project, clip, _ = source
    context = context_for(tmp_path, orientation="horizontal")
    context["preferences"]["brief"] = "solo voz"
    plan_draft(ModelPeer(), project, clip, context, "horizontal")
    saved = read_draft(tmp_path, project.draft)
    track = choose_music(saved.direction, {**saved.observations, "duration": 2}, saved.context, project.work)
    assert track["path"] is None and "pedido" in track["reason"], (
        "ERROR: finish compuso música pese al pedido de solo voz. POR QUÉ: se perdió la instrucción del proyecto. "
        "CÓMO: conservá el brief en la sesión privada de tools/director/drafts.py.")


def test_private_inputs_do_not_modify_the_source_folder_or_require_another_inference(tmp_path, source):
    project, clip, assets = source
    peer = ModelPeer()
    context = context_for(tmp_path, "persona", orientation="horizontal")
    plan_draft(peer, project, clip, context, "horizontal", assets=assets)
    original = assets / "ejemplo.png"
    content = original.read_bytes()
    original.unlink()
    resumed = read_draft(tmp_path, project.draft)
    assert resumed.direction["inserts"] and peer.indexed == 1, (
        "ERROR: falta la ilustración o se indexó dos veces. POR QUÉ: finish debe respetar la selección del borrador. "
        "CÓMO: conectá index_assets y load_assets en tools/director/drafts.py.")
    chosen = resumed.direction["inserts"][0]["id"]
    private = Path(resumed.context["files"][chosen])
    assert private.is_relative_to(project.work) and private.read_bytes() == content, (
        "ERROR: cambió la imagen o se abrió un recurso ajeno. POR QUÉ: el borrador autorizó solo esta copia. "
        "CÓMO: usá el índice privado en tools/director/drafts.py.")
    if os.name == "posix":
        assert all(folder.stat().st_mode & 0o077 == 0 for folder in (project.work, private.parent)), (
            "ERROR: otros usuarios tendrían acceso al material. POR QUÉ: las copias son privadas. "
            "CÓMO: creá los directorios en modo 700 en tools/director/project.py y tools/director/library.py.")
    assert not context["catalog"] and not context_for(tmp_path, "persona", orientation="horizontal")["catalog"], (
        "ERROR: se propagó un recurso privado a otro video. POR QUÉ: el permiso solo cubre el proyecto. "
        "CÓMO: conservá los archivos en la carpeta de trabajo en tools/director/drafts.py.")


def test_resume_requires_the_private_index_even_when_no_shot_uses_it(tmp_path, source):
    project, clip, assets = source
    plan_draft(ModelPeer(), project, clip, context_for(tmp_path, orientation="horizontal"), "horizontal", assets=assets)
    content = json.loads(project.draft.read_text())
    project.draft.write_text(json.dumps({**content, "inserts": []}))
    index = project.work / "assets/index.json"
    assert index.exists(), (
        "ERROR: falta la copia privada del índice. POR QUÉ: el modelo tendría que reanalizar los recursos. "
        "CÓMO: indexá la carpeta al preparar la versión en tools/director/drafts.py.")
    index.unlink()
    with pytest.raises(ValueError, match="recursos|copia privada"):
        read_draft(tmp_path, project.draft)


def test_resume_cannot_transfer_private_assets_to_a_different_profile(tmp_path, source):
    project, clip, assets = source
    plan_draft(ModelPeer(), project, clip, context_for(tmp_path, "ana", orientation="horizontal"), "horizontal",
               assets=assets)
    session = project.work / "session.json"
    settings = json.loads(session.read_text())
    session.write_text(json.dumps({**settings, "profile": "bea"}))
    with pytest.raises(ValueError, match="perfil"):
        read_draft(tmp_path, project.draft)


def test_project_assets_take_priority_and_reserve_their_ids_when_profile_is_full(tmp_path, source):
    from director.profile_catalog import MAX_CATALOG_SIZE
    from update import sha256_of
    project, clip, assets = source
    first = assets / "ejemplo.png"
    second = assets / "otro.png"
    Image.new("RGB", (64, 64), "red").save(second)
    conflict = "project_1_" + sha256_of(first)[:12]
    folder = tmp_path / "assets" / "taller"
    folder.mkdir(parents=True)
    (tmp_path / "profiles").mkdir()
    (tmp_path / "profiles" / "ana.director.json").write_text(json.dumps({"library": "taller"}))
    Image.new("RGB", (64, 64), "blue").save(folder / "icono.png")
    ids = [conflict, *[f"icono{index}" for index in range(1, MAX_CATALOG_SIZE)]]
    (folder / "director.json").write_text(json.dumps({
        "owner": "ana", "catalog": [{"kind": "image", "path": "icono.png", "id": name, "description": name}
                                     for name in ids]}))
    context = context_for(tmp_path, "ana", orientation="horizontal", graphics="auto")
    draft = plan_draft(ModelPeer(), project, clip, context, "horizontal", assets=assets)
    resumed = read_draft(tmp_path, project.draft)
    for version in (draft, resumed):
        selected = version.context
        assert len(selected["catalog"]) == MAX_CATALOG_SIZE and ids[-1] not in selected["files"] and selected["warnings"], (
            "ERROR: se perdió la prioridad o el aviso de límite. POR QUÉ: un perfil lleno dejaría fuera las tomas nuevas. "
            "CÓMO: combiná los recursos antes de acotar el catálogo en tools/director/drafts.py.")
        assert Path(selected["files"][conflict]).read_bytes() == first.read_bytes(), (
            "ERROR: se eligió el ícono del perfil en vez de la imagen del proyecto. POR QUÉ: compartían el mismo nombre. "
            "CÓMO: reservá los identificadores de la carpeta del proyecto en tools/director/drafts.py.")


def test_resume_rejects_a_replaced_private_index(tmp_path, source):
    project, clip, assets = source
    plan_draft(ModelPeer(), project, clip, context_for(tmp_path, orientation="horizontal"), "horizontal", assets=assets)
    index = project.work / "assets/index.json"
    record = json.loads(index.read_text(encoding="utf-8"))
    record["catalog"][0]["description"] = "Otro proyecto"
    index.write_text(json.dumps(record))
    with pytest.raises(ValueError, match="índice de recursos"):
        read_draft(tmp_path, project.draft)


def test_resume_checks_the_copied_music_before_it_can_be_announced(tmp_path, source):
    project, clip, _ = source
    music = tmp_path / "original.wav"
    subprocess.run([ff.ffmpeg(), "-v", "error", "-f", "lavfi", "-i", "sine=frequency=300:duration=2", str(music)],
                   check=True)
    draft = plan_draft(ModelPeer(), project, clip, context_for(tmp_path, orientation="horizontal"), "horizontal", music=music)
    music.unlink()
    resumed = read_draft(tmp_path, project.draft)
    assert resumed.music == draft.music and resumed.music.is_relative_to(project.work), (
        "ERROR: se depende de la pista original al retomar. POR QUÉ: el trabajo puede estar en otra máquina. "
        "CÓMO: conservá la pista local junto al borrador en tools/director/drafts.py.")
    resumed.music.write_bytes(b"")
    with pytest.raises(ValueError, match="pista"):
        read_draft(tmp_path, project.draft)


def test_only_the_approved_catalog_supplies_families_to_the_renderer(tmp_path, source):
    from copy import deepcopy
    from director.delivery import invoke, prepare_job
    project, clip, assets = source
    plan_draft(ModelPeer(), project, clip, context_for(tmp_path, orientation="horizontal"), "horizontal", assets=assets)
    draft = read_draft(tmp_path, project.draft)
    original = json.loads(project.draft.read_text(encoding="utf-8"))
    catalog = deepcopy(draft.context["catalog"])
    job = prepare_job(draft, project.work, {"path": None})
    assert job["inserts"] == [{**original["inserts"][0], "family": "project_hoja"}], (
        "ERROR: el motor perdió la familia de la ilustración. POR QUÉ: las imágenes del mismo objeto se animarían sueltas. "
        "CÓMO: resolvé cada familia por id desde el catálogo en tools/director/delivery.py.")
    assert draft.direction["inserts"] == original["inserts"] and draft.context["catalog"] == catalog, (
        "ERROR: preparar el render modificó datos ya validados. POR QUÉ: cambiaría el borrador en futuras revisiones. "
        "CÓMO: agregá family solo en la copia de los apoyos enviada al motor en tools/director/delivery.py.")
    candidate = project.work / "candidate.mp4"
    issues = invoke({**job, "output": str(candidate)}, "ekia", tmp_path)
    assert candidate.is_file() and not any(issue["severity"] == "error" for issue in issues), (
        f"ERROR: se rechazó el apoyo en el motor público ({issues}). POR QUÉ: debe funcionar con ambos motores. "
        "CÓMO: mantené el contrato de b_roll de tools/reel.py al completar los inserts en tools/director/delivery.py.")
    original["inserts"][0]["family"] = "otra"
    project.draft.write_text(json.dumps(original))
    with pytest.raises(ValueError, match="inserts"):
        read_draft(tmp_path, project.draft)


def test_families_follow_identifiers_even_in_a_different_shot_order(tmp_path, source):
    from director.delivery import prepare_job
    project, clip, assets = source
    draft = plan_draft(ModelPeer(), project, clip, context_for(tmp_path, orientation="horizontal"), "horizontal")
    draft.context["catalog"] = [{"id": "single", "kind": "image", "description": "Logo"},
                                {"id": "open", "family": "door", "kind": "image", "description": "Puerta abierta"},
                                {"id": "closed", "family": "door", "kind": "image", "description": "Puerta cerrada"}]
    draft.context["files"] = {entry["id"]: str(assets / "ejemplo.png") for entry in draft.context["catalog"]}
    draft.direction["inserts"] = [{"id": "closed", "start": 0.0, "end": 0.5},
                                   {"id": "open", "start": 0.5, "end": 1.0},
                                   {"id": "single", "start": 1.0, "end": 1.5}]
    job = prepare_job(draft, project.work, {"path": None})
    assert [item.get("family") for item in job["inserts"]] == ["door", "door", "single"], (
        "ERROR: las familias cambiaron de orden o falta la del recurso independiente. POR QUÉ: se agruparían planos ajenos. "
        "CÓMO: usá el id como familia si el recurso no tiene una en tools/director/delivery.py.")
    assert [(item["start"], item["end"]) for item in job["inserts"]] == [
        (shot["start"], shot["end"]) for shot in job["b_roll"]], (
        "ERROR: los planos y sus recursos no coinciden. POR QUÉ: el adaptador necesita los mismos tiempos en ambas listas. "
        "CÓMO: respetá el orden del borrador al construir el trabajo en tools/director/delivery.py.")


def test_animation_terms_never_remove_the_projects_own_photo(tmp_path, source):
    project, clip, assets = source
    style = tmp_path / "styles" / "kinetic"
    style.mkdir()
    (style / "director.json").write_text('{"preferences":{"identity":"pixel"},"animation_terms":{"pixel":["hoja"]}}')
    context = context_for(tmp_path, style="kinetic", orientation="vertical", graphics="2d")
    draft = plan_draft(ModelPeer(), project, clip, context, "vertical", assets=assets)
    assert draft.direction["inserts"] and draft.direction["inserts"] == read_draft(tmp_path, project.draft).direction["inserts"], (
        "ERROR: se perdió la foto del proyecto. POR QUÉ: --assets conserva prioridad sobre las animaciones del estilo. "
        "CÓMO: excluí las fotos de la pieza en tools/director/drafts.py.")
