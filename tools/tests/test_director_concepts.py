"""A phrase shows a case with data, at the time it is said, without touching the transcript."""
import json
import subprocess

import pytest

import auto_edit
from diagnostics import diagnostic
from director.concepts import resolve, scene_notices, with_scenes
from director.drafts import read_draft
from test_auto_edit_draft import planned  # noqa: F401 (the same draft, prepared by the real planner)

FIX = "Revisá tools/director/concepts.py."
SPOKEN = "Le pedís la marca, el modelo y el año. Después anotás el año."
CASE = {"concept": "El auto de la consulta", "values": {"marca": "Audi", "modelo": "A3", "año": "2020"},
        "origin": "example", "identified": "La cuenta se llama Cliente de ejemplo"}
SCENE = {"phrase": "la marca, el modelo y el año", "case": "auto",
         "shows": {"marca": "marca", "modelo": "modelo", "año": "año"}, "component": "comentario",
         "purpose": "Identificar el vehículo", "action": "Destacar cada dato", "result": "Los datos son del mismo auto"}
CATALOG = {"comentario": {"id": "comentario", "kind": "image", "description": "Comentario por un Audi A3 2020"},
           "corto": {"id": "corto", "kind": "video", "description": "Un Audi A3 2020", "duration": 2.0},
           "valija": {"id": "valija", "kind": "template", "description": "Valija abierta"}}


def words():
    return [{"word": word, "start": index * 0.5, "end": index * 0.5 + 0.4} for index, word in enumerate(SPOKEN.split())]


def plan(case=None, scene=None, **options):
    return resolve({"auto": {**CASE, **(case or {})}}, [{**SCENE, **(scene or {})}], options.get("words") or words(),
                   options.get("duration", 10), CATALOG)


def without(record, field):
    return {key: value for key, value in record.items() if key != field}


def test_the_categories_of_the_voice_show_the_values_of_one_car_in_sync():
    spoken = words()
    scene, = plan(words=spoken)
    assert (scene["start"], scene["end"]) == (1.0, 4.4), diagnostic("La escena no sigue la frase.", "Se vería a destiempo.", FIX)
    assert [(shown["field"], shown["value"], shown["at"], shown["origin"]) for shown in scene["shows"]] == [
        ("marca", "Audi", 1.5, "example"), ("modelo", "A3", 2.5, "example"), ("año", "2020", 4.0, "example")], diagnostic(
        "Un dato no entra cuando se lo nombra.", "La imagen y la voz contarían cosas distintas.", FIX)
    assert spoken == words(), diagnostic("Cambió la transcripción.", "Los subtítulos dirían algo que nadie dijo.", FIX)


def test_a_repeated_phrase_is_chosen_by_its_number_and_stays_inside_the_video():
    scene, = plan(scene={"phrase": "el año", "occurrence": 2, "shows": {"año": "año"}, "hold": 3}, duration=8)
    assert (scene["start"], scene["shows"][0]["at"]) == (5.5, 6.0), diagnostic(
        "Se eligió la primera vez que se dice.", "La imagen saldría antes.", FIX)
    assert scene["end"] == 8, diagnostic("El plano sigue después del final.", "El motor rechazaría la exportación.", FIX)


@pytest.mark.parametrize("case, reason", [
    ({"values": {"marca": "Audi", "modelo": "A3", "año": None}}, "Falta año"),
    ({"values": {"marca": "Audi", "modelo": " ", "año": None}}, "Falta modelo, año"),
    ({"values": {"marca": "Audi", "modelo": "¿?", "año": "Pendiente"}}, "Falta modelo, año"),
    ({"values": {}}, "values"), ({"values": ["Audi"]}, "values"), ({"concept": ""}, "concept"), ({"color": "rojo"}, "concept"),
    ({"origin": "real"}, "origin"), ({"origin": "ejemplo"}, "example o documented"), ({"identified": ""}, "identified"),
    ({"origin": "documented"}, "source"),
    ({"origin": "documented", "source": "Consulta del 3 de marzo", "illustrative": ["año"], "identified": None}, "identified"),
    ({"illustrative": ["precio"]}, "illustrative"),
])
def test_a_value_nobody_gave_is_asked_for_or_marked_as_an_example(case, reason):
    with pytest.raises(ValueError, match=reason):
        plan(case=case)


def test_only_the_value_that_was_completed_is_an_example():
    scene, = plan(case={"origin": "documented", "source": "Consulta del 3 de marzo", "illustrative": ["año"]})
    assert [shown["origin"] for shown in scene["shows"]] == ["documented", "documented", "example"], diagnostic(
        "Un dato de ejemplo se presenta como real.", "Quien mira lo tomaría por cierto.", FIX)


@pytest.mark.parametrize("scene, reason", [
    ({"phrase": "la patente del auto"}, "no está en la voz"), ({"phrase": "marca", "occurrence": 2}, "no está en la voz"),
    ({"phrase": "arca"}, "no está en la voz"), ({"phrase": "¿?"}, "no está en la voz"),
    ({"occurrence": True}, "no está en la voz"),
    ({"shows": {"precio": "marca"}}, "Pedí el dato"), ({"shows": {"marca": "patente"}}, "no se dice"),
    ({"shows": {"marca": "Después"}}, "no se dice"), ({"case": "moto"}, "case"), ({"shows": ["marca"]}, "case"),
    ({"component": "../foto.png"}, "catalog.json"), ({"component": "valija"}, "sin texto"),
    ({"hold": -1}, "hold"), ({"hold": float("nan")}, "hold"), ({"hold": True}, "hold"),
    ({"hold": 10 ** 400}, "hold"), ({"case": ["auto"]}, "case"), ({"component": "corto"}, r"scenes\[0\] dura 3.4 s.*dura 2.0 s"),
    ({"purpose": ""}, "purpose"), ({"path": "/tmp/foto.png"}, "purpose"),
])
def test_a_scene_that_cannot_be_shown_says_what_is_missing(scene, reason):
    with pytest.raises(ValueError, match=reason):
        plan(scene=scene)


def test_a_scene_without_data_needs_no_case_and_can_use_an_object():
    scene = {**without(without(SCENE, "case"), "shows"), "component": "valija"}
    resolved, = resolve({}, [scene], words(), 10, CATALOG)
    assert resolved["shows"] == [] and resolved["start"] == 1.0, diagnostic("Se exigió un caso sin datos.", "Sobra un paso.", FIX)


def test_scenes_join_the_pictures_in_order_and_two_never_share_an_instant():
    scenes = resolve({"auto": CASE}, [{**SCENE, "phrase": "anotás el año", "shows": {}}, SCENE], words(), 10, CATALOG)
    assert [scene["start"] for scene in scenes] == [1.0, 5.0], diagnostic("Las escenas salen desordenadas.", "El informe no sigue al video.", FIX)
    inserts = [{"id": "valija", "start": 0, "end": 1.0, "reason": "Abrir"}]
    joined = with_scenes(inserts, scenes)
    assert [(item["id"], item["start"]) for item in joined] == [("valija", 0), ("comentario", 1.0), ("comentario", 5.0)], (
        diagnostic("Se perdió un plano o su orden.", "El motor dibuja la lista en orden.", FIX))
    for clash in ([{"id": "valija", "start": 2, "end": 3}], [{"id": "valija", "start": 0, "end": 1.1}]):
        with pytest.raises(ValueError, match="se pisan"):
            with_scenes(clash, scenes)
    with pytest.raises(ValueError, match="se pisan"):
        with_scenes([], [scenes[0], {**scenes[0], "component": "valija"}])


def test_a_picture_without_a_time_is_left_for_the_draft_to_report():
    unfinished = [{"id": "valija"}, "valija"]
    assert with_scenes(unfinished, plan())[:2] == unfinished, diagnostic("Se perdió el plano incompleto.", "Nadie avisaría.", FIX)


def test_a_picture_whose_description_misses_a_value_asks_to_check_it():
    assert list(scene_notices(plan(), CATALOG)) == [], diagnostic("Aviso de más.", "Se deja de leer el que sirve.", FIX)
    other = {"comentario": {**CATALOG["comentario"], "description": "Comentario por un Audi A30 2020"}}
    notice, = scene_notices(plan(), other)
    assert "A3" in notice and "Audi" not in notice, diagnostic("No se avisó el dato sin comprobar.", "Se vería otro auto.", FIX)


@pytest.fixture
def spoken_draft(planned):  # noqa: F811
    """The prepared draft with a voice and an approved picture, as its own files keep them."""
    project, _ = planned
    session = json.loads((project.work / "session.json").read_text(encoding="utf-8"))
    said = [{"word": word, "start": index * 0.1, "end": index * 0.1 + 0.1} for index, word in enumerate("La marca y el año".split())]
    session["words"] = said
    (project.work / "session.json").write_text(json.dumps(session), encoding="utf-8")
    draft = json.loads(project.draft.read_text(encoding="utf-8"))
    assert (draft["cases"], draft["scenes"]) == ({}, []), diagnostic("El borrador no ofrece los casos.", "Nadie los usaría.", FIX)
    draft["captions"] = [word["word"] for word in said]
    return project, draft


def test_checking_a_draft_reports_it_without_a_model_or_a_render(tmp_path, spoken_draft, capsys):
    project, draft = spoken_draft
    draft["cases"] = {"auto": {**CASE, "values": {**CASE["values"], "año": None}}}
    project.draft.write_text(json.dumps(draft), encoding="utf-8")
    before = sorted(path.name for path in project.work.iterdir())
    arguments = ["finish", str(project.draft), "--check", "--workspace", str(tmp_path)]
    assert auto_edit.main(arguments) == 1, diagnostic("Se aceptó un dato ausente.", "Se exportaría un hueco.", FIX)
    assert "Falta año" in capsys.readouterr().err, diagnostic("No se nombra el dato.", "No se sabe qué pedir.", FIX)
    draft["cases"] = {"auto": CASE}
    project.draft.write_text(json.dumps(draft), encoding="utf-8")
    assert auto_edit.main(arguments) == 0, diagnostic("El borrador correcto falló.", "No se podría exportar.", FIX)
    assert json.loads(capsys.readouterr().out)["cases"] == {"auto": CASE}, diagnostic("Falta el caso.", "No se puede revisar.", FIX)
    assert sorted(path.name for path in project.work.iterdir()) == before and not project.output.exists(), diagnostic(
        "La comprobación dejó archivos.", "Comprobar no es exportar.", FIX)


@pytest.fixture
def pictured_draft(tmp_path, spoken_draft, monkeypatch):
    """The same draft with a comment for its phrase, in the library that was approved."""
    from director import drafts
    project, draft = spoken_draft
    picture = tmp_path / "comentario.png"
    subprocess.run([drafts.ff.ffmpeg(), "-v", "error", "-f", "lavfi", "-i", "color=navy:size=64x64", "-frames:v", "1",
                    str(picture)], check=True)
    restore = drafts._restore_context
    monkeypatch.setattr(drafts, "_restore_context", lambda *sent: drafts._prioritize(
        restore(*sent), [{**CATALOG["comentario"], "family": "comentario"}], {"comentario": str(picture)}))
    draft.update(cases={"auto": {**CASE}}, scenes=[{**SCENE, "phrase": "la marca y el año",
                                                "shows": {"marca": "marca", "año": "año"}}])
    project.draft.write_text(json.dumps(draft), encoding="utf-8")
    return project, draft, picture


def test_the_picture_of_a_scene_reaches_the_engine_with_its_time(tmp_path, pictured_draft):
    from director.delivery import prepare_job
    project, draft, picture = pictured_draft
    ready = read_draft(tmp_path, project.draft)
    job = prepare_job(ready, project.work, {"path": None, "reason": "Prueba"})
    shot, = job["b_roll"]
    assert (shot["path"], shot["start"], round(shot["end"], 2)) == (str(picture), 0, 0.5), diagnostic(
        "El plano no llegó al motor.", "La frase seguiría sin imagen.", FIX)
    assert [word["word"] for word in ready.words] == draft["captions"], diagnostic("Cambió la voz.", "Se cita, no se edita.", FIX)


@pytest.mark.parametrize("exporting", [False, True])
def test_a_value_nobody_described_is_warned_about_before_exporting(tmp_path, pictured_draft, monkeypatch, capsys, exporting):
    from contextlib import nullcontext
    from director import pipeline
    project, draft, _ = pictured_draft
    draft["cases"]["auto"]["values"] = {**CASE["values"], "marca": "Fiat"}
    project.draft.write_text(json.dumps(draft), encoding="utf-8")
    # the model, the engine of the workspace and the render stay out: what is checked is what the person reads before them
    monkeypatch.setattr(pipeline, "bind_workspace", lambda *_: None)
    monkeypatch.setattr(pipeline, "local_model", lambda **_: nullcontext())
    monkeypatch.setattr(pipeline, "deliver", lambda *_: {})
    arguments = ["finish", str(project.draft), "--workspace", str(tmp_path), *([] if exporting else ["--check"])]
    assert auto_edit.main(arguments) == 0, diagnostic("La exportación falló.", "Quien edita no vería el aviso.", FIX)
    told = capsys.readouterr().err
    assert "Comprobá que «comentario» muestre Fiat" in told, diagnostic("No se avisó.", "Se vería otro auto.", FIX)
    if not exporting:
        assert CASE["identified"] in told, diagnostic("No se dice cómo se reconoce el ejemplo.", "Pasaría por real.", FIX)
