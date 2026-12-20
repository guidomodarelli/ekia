"""Exercise the catalog and the assets delivered to both editing engines."""
from pathlib import Path

import pytest
from PIL import Image

from director.scenes import materialize, template_catalog

REPAIR = "CÓMO: revisá las plantillas y su selección en tools/director/scenes.py."


def insert(identifier, start=0.0, end=1.0):
    return {"id": identifier, "start": start, "end": end, "reason": "Mostrar el cambio."}


def test_every_state_is_a_described_template_without_a_path():
    items = template_catalog()
    names = {item["id"] for item in items}
    cases = {"suitcase_empty", "suitcase_full", "suitcase_squeezed", "suitcase_room",
             "suitcase_new_client", "suitcase_closed"}
    assert names >= cases and len(names) == len(items), (
        f"ERROR: faltan o se repiten estados. POR QUÉ: el director necesita distinguir etapas. {REPAIR}")
    assert all(set(item) == {"id", "family", "description", "kind"} and item["kind"] == "template"
               and item["family"] and 0 < len(item["description"]) <= 140 for item in items), (
        f"ERROR: el catálogo de plantillas es inválido. POR QUÉ: el modelo solo debe recibir descripciones e ids. {REPAIR}")


def test_authorized_2d_file_wins_without_creating_render_folder(tmp_path):
    source = tmp_path / "recurso con ñ.png"
    Image.new("RGBA", (20, 40), "navy").save(source)
    folder = tmp_path / "trabajo"
    files = {"suitcase_full": str(source), "original": str(source)}
    inserts = [insert("suitcase_full", 0.28, 0.56), insert("original", 1.2, 2.0)]
    result = materialize(inserts, files, folder)
    assert result == [{"start": 0.28, "end": 0.56, "path": str(source)},
                      {"start": 1.2, "end": 2.0, "path": str(source)}], (
        f"ERROR: se alteró la secuencia 2D. POR QUÉ: cambiaría el diseño autorizado por la persona. {REPAIR}")
    assert not folder.exists(), (
        f"ERROR: una ilustración existente activó el render. POR QUÉ: los archivos 2D deben ser independientes de Chromium. {REPAIR}")


@pytest.mark.parametrize("identifier", ["camera", "../../file", "constructor", "missing"])
def test_unapproved_asset_never_becomes_a_path(tmp_path, identifier):
    with pytest.raises(ValueError, match="id"):
        materialize([insert(identifier)], {}, tmp_path)


@pytest.mark.parametrize("bad", [
    [insert("suitcase_empty", -1, 0.5)],
    [insert("suitcase_full", 0.001, 0.038)],
    [insert("suitcase_full", 0.16, 0.28), insert("suitcase_empty", 0.20, 0.6)],
    [insert("suitcase_room", 1, float("nan"))],
])
def test_invalid_timeline_prevents_render(tmp_path, bad):
    folder = tmp_path / "apoyos"
    source = tmp_path / "resource.png"
    Image.new("RGB", (24, 16), "white").save(source)
    with pytest.raises(ValueError, match="tiempo|cuadro"):
        materialize(bad, {item["id"]: str(source) for item in bad}, folder)
    assert not folder.exists(), (
        f"ERROR: se inició un render inválido. POR QUÉ: el plano quedaría fuera de tiempo. {REPAIR}")


def test_missing_file_does_not_turn_into_a_template(tmp_path):
    with pytest.raises(ValueError, match="archivo"):
        materialize([insert("suitcase_full")], {"suitcase_full": str(tmp_path / "missing.png")}, tmp_path)


def test_related_documents_do_not_require_the_suitcase():
    items = {item["id"]: item["family"] for item in template_catalog()}
    names = ["folder_fat", "folder_thin", "folder_client"]
    assert [items.get(name) for name in names] == ["folder"] * 3, (
        f"ERROR: faltan estados de carpeta. POR QUÉ: la comparación debe servir sin la valija. {REPAIR}")


def test_missing_runtime_is_optional_for_auto_and_explained_for_explicit_3d(tmp_path):
    import os
    import subprocess
    import sys

    command = [sys.executable, "-c", """
from director.scenes import available, materialize
import sys
print(available())
try:
    materialize([{"id":"suitcase_full","start":0,"end":1}], {}, sys.argv[1])
except RuntimeError as error:
    print(error)
""", str(tmp_path)]
    result = subprocess.run(command, cwd=Path(__file__).resolve().parents[1], capture_output=True, text=True,
                            env={**os.environ, "EKIA_HOME": str(tmp_path)})
    assert result.stdout.startswith("False\n"), (
        f"ERROR: se ofreció 3D sin motor local. POR QUÉ: el modo automático quedaría bloqueado. {REPAIR}")
    assert result.returncode == 0 and ("Bun" in result.stdout or "Node" in result.stdout), (
        f"ERROR: falta el diagnóstico de la dependencia. POR QUÉ: el render explícito necesita el motor 3D. {REPAIR}")


@pytest.mark.parametrize("family,states", [
    ("clock", {"clock": "reloj", "clock_ringing": "despertador"}),
    ("tasks", {"tasks_pending": "pendiente", "tasks_done": "completada"}),
    ("computer", {"computer": "computadora", "computer_web": "web", "computer_lesson": "video"}),
])
def test_everyday_states_have_distinguishable_meanings_for_selection(family, states):
    choices = {item["id"]: item["description"] for item in template_catalog() if item["family"] == family}
    for name, meaning in states.items():
        assert meaning in choices.get(name, "").casefold(), (
            f"ERROR: el catálogo no explica {name}. POR QUÉ: el director debe distinguir {meaning}. {REPAIR}")


def test_project_illustration_takes_priority_over_a_clock_template(tmp_path):
    image = tmp_path / "mi-reloj.png"
    Image.new("RGB", (32, 32), "yellow").save(image)
    entries = materialize([insert("clock")], {"clock": str(image)}, tmp_path / "prueba")
    assert entries[0]["path"] == str(image) and not (tmp_path / "prueba").exists(), (
        f"ERROR: el 3D sustituyó el reloj del proyecto. POR QUÉ: la persona eligió su imagen. {REPAIR}")


def test_disabled_hyperframes_excludes_3d_and_explains_explicit_request(tmp_path, monkeypatch):
    from director.scenes import available

    monkeypatch.setenv("EKIA_HYPERFRAMES", "off")
    assert not available(), (
        f"ERROR: el sondeo ofreció 3D sin HyperFrames. POR QUÉ: se abriría un navegador al editar. {REPAIR}")
    with pytest.raises(RuntimeError, match="HyperFrames"):
        materialize([insert("clock", end=.04)], {}, tmp_path)
