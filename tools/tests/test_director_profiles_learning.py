"""Exercise the learning path with a constrained model response and real on-disk preferences."""
import json

import pytest

from diagnostics import diagnostic

from director.learning import learn
from director.profiles import load_profile


class Advice:
    """Supply one possible JSON response at the inference boundary."""
    def __init__(self, **suggestions):
        self.suggestions = suggestions

    def ask(self, system, prompt, schema, **options):
        return {key: self.suggestions.get(key, "keep") for key in schema["properties"]}


def test_feedback_changes_next_edit_only_for_requested_style_and_person(tmp_path):
    result = learn(Advice(zoom="less", music="less", pauses="more", graphics="2d"), tmp_path, "ana", "kinetic",
                   feedback="Menos zoom y música más baja, más pausas y sin 3D.")
    loaded = load_profile(tmp_path, "ana", "kinetic")
    assert loaded["preferences"].get("zoom", 1) < 1 and "strength" not in loaded["preferences"], (
        "ERROR: no cambió solo la cámara. POR QUÉ: reducir el zoom no debe afectar los sonidos. "
        "CÓMO: separá zoom y strength en tools/director/learning.py.")
    assert loaded["preferences"]["music_level_db"] < -20 and loaded["preferences"]["gap"] > 2.5, (
        "ERROR: no se aplicó el ajuste de ritmo o música. POR QUÉ: el pedido se pierde en el siguiente video. "
        "CÓMO: revisá la continuidad del aprendizaje en tools/director/learning.py.")
    assert loaded["graphics"] == "2d" and load_profile(tmp_path, "ana", "kinetic", graphics="3d")["graphics"] == "3d", (
        "ERROR: la elección del proyecto no tiene prioridad. POR QUÉ: la preferencia debe poder variarse. "
        "CÓMO: ajustá la prioridad de graphics en tools/director/profiles.py.")
    assert result["style"] == "kinetic" and result["changes"]["graphics"] == "2d" and result["reason"], (
        "ERROR: no se explican los cambios. POR QUÉ: la persona necesita saber qué se aplicará. "
        "CÓMO: devolvé los campos aprendidos en tools/director/learning.py.")
    for profile, style in [("ana", "ekia"), ("sol", "kinetic"), (None, "kinetic")]:
        assert not load_profile(tmp_path, profile, style)["preferences"], (
            "ERROR: otra persona o estilo heredó los ajustes. POR QUÉ: se contaminan dos ediciones independientes. "
            "CÓMO: aislá los registros por perfil y estilo en tools/director/profile_data.py.")


def test_reset_reverts_to_style_configuration_and_history_stays_local(tmp_path):
    styles = tmp_path / "styles" / "custom"
    styles.mkdir(parents=True)
    (styles / "director.json").write_text('{"graphics":"3d", "preferences":{"gap":3.5}}')
    profiles = tmp_path / "profiles"
    profiles.mkdir()
    (profiles / "ana.director.json").write_text('{"style":"custom"}')
    learn(Advice(pauses="less", music="off", graphics="2d"), tmp_path, "ana", None,
          feedback="Dato privado. Menos pausas, sin música y 2D.")
    first = load_profile(tmp_path, "ana")
    assert first["graphics"] == "2d" and first["preferences"] == {"gap": 3.0, "music": "off"}, (
        "ERROR: el cambio no se acumuló sobre el estilo habitual. POR QUÉ: se edita con parámetros equivocados. "
        "CÓMO: partí de los valores efectivos en tools/director/learning.py.")
    learn(Advice(music="reset", pauses="reset", graphics="reset"), tmp_path, "ana", None,
          feedback="Olvidá cambios de música, pausas y gráficos.")
    final = load_profile(tmp_path, "ana")
    assert final["preferences"] == {"gap": 3.5} and final["graphics"] == "3d", (
        "ERROR: no se pudo volver al estilo base. POR QUÉ: la corrección quedó fija. "
        "CÓMO: quitá preferencias al reiniciar en tools/director/profile_data.py.")
    record = profiles / ".learned" / "ana" / "custom.json"
    history = json.loads(record.read_text())["history"]
    assert len(history) == 2 and history[0]["at"].endswith("Z") and "Dato privado" not in record.read_text(), (
        "ERROR: se guardó el comentario privado o se perdió el historial. POR QUÉ: solo se necesitan los cambios. "
        "CÓMO: conservá fecha UTC, fuente y valores en tools/director/learning.py.")


def test_ambiguous_feedback_does_not_write(tmp_path):
    result = learn(Advice(), tmp_path, "ana", "kinetic", feedback="No sé qué cambiar.")
    assert result["reason"] and not result["changes"] and not list(tmp_path.rglob("*.json")), (
        "ERROR: una sugerencia sin decisión alteró el perfil o no dio aviso. POR QUÉ: debe quedar claro qué se aplicó. "
        "CÓMO: revisá las acciones keep en tools/director/learning.py.")


@pytest.mark.parametrize("profile,feedback,metrics", [(None, "hola", None), ("../persona", "hola", None),
                                                       ("ana", "", None), ("ana", None, None),
                                                       ("ana", "dos entradas", {})])
def test_input_requires_one_identified_source(tmp_path, profile, feedback, metrics):
    with pytest.raises(ValueError):
        learn(Advice(), tmp_path, profile, "ekia", feedback=feedback, metrics=metrics)


def test_model_cannot_choose_an_arbitrary_parameter_value(tmp_path):
    with pytest.raises(ValueError):
        learn(Advice(graphics="../otra"), tmp_path, "ana", "ekia", feedback="Cambiar gráficos")
    assert not list(tmp_path.rglob("*.json")), (
        "ERROR: una respuesta inválida escribió en el perfil. POR QUÉ: las rutas no las decide el modelo. "
        "CÓMO: limitá las opciones permitidas en tools/director/learning.py.")


def test_learning_directory_cannot_redirect_writes(tmp_path):
    other = tmp_path / "foreign"
    other.mkdir()
    folder = tmp_path / "profiles"
    folder.mkdir()
    (folder / ".learned").symlink_to(other, target_is_directory=True)
    with pytest.raises(ValueError):
        learn(Advice(zoom="less"), tmp_path, "ana", "ekia", feedback="Menos zoom.")
    assert not list(other.rglob("*")), (
        "ERROR: se escribió fuera del almacén privado. POR QUÉ: se alteran datos ajenos. "
        "CÓMO: validá la ruta en tools/director/profile_data.py.")


def comparison(**overrides):
    return {"field": "gap", "baseline": {"value": 2.5, "retention": 0.41},
            "variant": {"value": 3.5, "retention": 0.52}, **overrides}


def test_retention_applies_only_an_observed_gain_without_claiming_causation(tmp_path):
    result = learn(None, tmp_path, "ana", "ekia", metrics=comparison())
    assert result["changes"] == {"gap": 3.5} and "causa" in result["reason"], (
        "ERROR: se perdió el resultado observado o su limitación. POR QUÉ: una diferencia no prueba causalidad. "
        "CÓMO: revisá la comparación de retención en tools/director/learning.py.")
    context = load_profile(tmp_path, "ana", "ekia")
    assert context["preferences"]["gap"] == 3.5 and not load_profile(tmp_path, "sol")["preferences"], (
        "ERROR: la retención se aplicó al perfil incorrecto. POR QUÉ: otro video cambia sin fundamento. "
        "CÓMO: revisá el historial de tools/director/learning.py.")
    record = json.loads((tmp_path / "profiles/.learned/ana/ekia.json").read_text())
    assert record["history"][-1]["comparison"] == comparison(), (
        "ERROR: no quedó la evidencia. POR QUÉ: no se puede auditar la elección. "
        "CÓMO: guardá ambos valores comprobados en tools/director/learning.py.")
    duplicate = learn(None, tmp_path, "ana", "ekia", metrics=comparison())
    assert not duplicate["changes"], (
        "ERROR: se aplicó de nuevo una comparación desactualizada. POR QUÉ: ya no coincide con el estilo actual. "
        "CÓMO: compará la base con el ajuste vigente en tools/director/learning.py.")


@pytest.mark.parametrize("retention", [0.28, 0.41])
def test_a_drop_or_tie_cannot_create_a_preference(tmp_path, retention):
    tests = comparison(variant={"value": 3.5, "retention": retention})
    response = learn(None, tmp_path, "ana", "ekia", metrics=tests)
    assert not response["changes"] and response["reason"] and not list(tmp_path.rglob("*.json")), (
        "ERROR: se alteró un ajuste sin mejora. POR QUÉ: la comparación no lo respalda. "
        "CÓMO: rechazá pérdidas y empates en tools/director/learning.py.")


def test_persons_explicit_correction_wins_until_reset(tmp_path):
    learn(Advice(strength="less"), tmp_path, "ana", "ekia", feedback="Suavizá los efectos.")
    metrics = comparison(field="strength", baseline={"value": 0.5, "retention": 0.2},
                         variant={"value": 0.9, "retention": 0.8})
    result = learn(None, tmp_path, "ana", "ekia", metrics=metrics)
    assert not result["changes"] and "explícit" in result["reason"], (
        "ERROR: una métrica contradijo el pedido explícito. POR QUÉ: se pierde el control de la persona. "
        "CÓMO: respetá el origen del ajuste en tools/director/learning.py.")
    learn(Advice(strength="reset"), tmp_path, "ana", "ekia", feedback="Restaurá la intensidad original.")
    metrics["baseline"]["value"] = 0.6
    learn(None, tmp_path, "ana", "ekia", metrics=metrics)
    assert load_profile(tmp_path, "ana")["preferences"]["strength"] == 0.9, (
        "ERROR: el reinicio no liberó el ajuste. POR QUÉ: impide probar la variante más vista. "
        "CÓMO: revisá el historial en tools/director/profile_data.py.")


@pytest.mark.parametrize("metrics", [True, {}, comparison(field="style"), comparison(notes="externo"),
                                      comparison(variant={"value": 2, "retention": 90}),
                                      comparison(variant={"value": 2, "retention": True}),
                                      comparison(variant={"value": 2, "retention": float("nan")}),
                                      comparison(variant={"value": 0, "retention": 0.9}),
                                      comparison(variant={"value": 2, "retention": 0.9, "note": "privado"}),
                                      comparison(variant={"value": 2, "retention": 0.9}, baseline=None)])
def test_unknown_or_invalid_metrics_cannot_be_stored(tmp_path, metrics):
    with pytest.raises(ValueError, match="metrics"):
        learn(None, tmp_path, "ana", "kinetic", metrics=metrics)
    assert not list(tmp_path.rglob("*.json")), (
        "ERROR: entró una métrica inválida. POR QUÉ: produce ajustes sin información confiable. "
        "CÓMO: controlá el formato antes de escribir en tools/director/learning.py.")


def test_feedback_respects_each_orientations_existing_cadence(tmp_path):
    for request, expected in [("more", (3.0, 4.5)), ("more", (3.5, 5)), ("less", (3.0, 4.5))]:
        learn(Advice(pauses=request), tmp_path, "ana", "ekia", feedback="Ajustá las pausas.")
        values = tuple(load_profile(tmp_path, "ana", orientation=orientation)["preferences"]["gap"]
                       for orientation in ("vertical", "horizontal"))
        assert values == expected, (
            f"ERROR: se aplicaron intervalos {values} en lugar de {expected}. POR QUÉ: cada formato tiene un "
            "ritmo inicial diferente. CÓMO: calculá gap por orientación en tools/director/learning.py.")


@pytest.mark.parametrize("settings,actions", [
    ({}, {"zoom": "more"}),
    ({"zoom": 0.1}, {"zoom": "less"}),
    ({"strength": 0.05}, {"strength": "less"}),
    ({"gap": 1.5}, {"pauses": "less"}),
    ({"music_level_db": -40}, {"music": "less"}),
    ({"music": "off"}, {"music": "less"}),
])
def test_blocked_adjustment_reports_limit_without_writing(tmp_path, settings, actions):
    folder = tmp_path / "profiles"
    folder.mkdir()
    (folder / "ana.director.json").write_text(json.dumps({"preferences": settings}))
    result = learn(Advice(**actions), tmp_path, "ana", "ekia", feedback="Ajustá mi preferencia.")
    assert not result["changes"] and "límite" in result["reason"] and not (folder / ".learned").exists(), (
        "ERROR: se registró un cambio imposible. POR QUÉ: puede comunicar un ajuste falso o contrario al pedido. "
        "CÓMO: comprobá el sentido de cada intervalo y avisá el límite en tools/director/learning.py.")


def test_retention_changes_only_the_measured_orientation(tmp_path):
    learn(None, tmp_path, "ana", "ekia", metrics=comparison())
    original = load_profile(tmp_path, "ana", orientation="horizontal")
    assert original["preferences"].get("gap", 4) == 4, (
        "ERROR: una medición vertical alteró el ritmo horizontal. POR QUÉ: cambia un formato sin datos propios. "
        "CÓMO: aplicá métricas de ritmo por formato en tools/director/learning.py.")
    learn(None, tmp_path, "ana", "ekia", metrics=comparison(orientation="horizontal",
          baseline={"value": 4, "retention": 0.40}, variant={"value": 5, "retention": 0.53}))
    horizontal = load_profile(tmp_path, "ana", orientation="horizontal")
    assert horizontal["preferences"]["gap"] == 5 and load_profile(tmp_path, "ana")["preferences"]["gap"] == 3.5, (
        "ERROR: falta el ritmo aprendido para uno de los formatos. POR QUÉ: se perdió una medición. "
        "CÓMO: preservá el intervalo sin cambios al actualizar el otro en tools/director/learning.py.")


def test_automatic_graphics_can_be_learned_without_overwriting_the_style(tmp_path):
    style = tmp_path / "styles" / "news"
    style.mkdir(parents=True)
    (style / "director.json").write_text('{"graphics": "2d"}')
    result = learn(Advice(graphics="auto"), tmp_path, "ana", "news", feedback="Elegí los gráficos según el contenido")
    assert result["changes"] == {"graphics": "auto"} and load_profile(tmp_path, "ana", "news")["graphics"] == "auto", (
        "ERROR: se perdió la indicación de elegir gráficos automáticamente. POR QUÉ: se respetaría una decisión anterior. "
        "CÓMO: admití auto en el aprendizaje de tools/director/learning.py.")
    assert load_profile(tmp_path, "sol", "news")["graphics"] == "2d", (
        "ERROR: se trasladó una preferencia a otra persona. POR QUÉ: el estilo original eligió 2D para todos. "
        "CÓMO: aislá la decisión por perfil en tools/director/profiles.py.")


def test_a_project_learns_only_for_the_qualified_owner_and_project(tmp_path):
    learn(Advice(zoom="less"), tmp_path, "ana/taller", "kinetic", feedback="Menos zoom")
    assert load_profile(tmp_path, "ana/taller", "kinetic")["preferences"]["zoom"] < 1, diagnostic(
        "El proyecto no aplicó el ajuste.",
        "se perdería el pedido de menos zoom.",
        "revisá learn en director/learning.py.")
    assert (tmp_path / "profiles/.learned/ana/proyectos/taller/kinetic.json").is_file(), diagnostic(
        "Falta el historial de la marca.",
        "sus preferencias son privadas.",
        "revisá learned_path en director/profile_data.py.")
    for other in ("ana", "ana/tienda", "eva/taller"):
        assert "zoom" not in load_profile(tmp_path, other, "kinetic")["preferences"], diagnostic(
            "El ajuste se propagó a otra ficha.",
            "cada marca debe aprender por separado.",
            "comprobá learned_path en director/profile_data.py.")
