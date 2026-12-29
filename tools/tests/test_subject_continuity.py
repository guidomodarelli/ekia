"""The same subject survives a breath, and a second one is not confused with the first however short the pause."""
import pytest

from diagnostics import diagnostic
from director.concepts import resolve
from director.direction import direct
from editorial.geometry import FPS, frame_range
from editorial.plan import MIN_GRAPHIC_SECONDS
from editorial.timing import MIN_SCREEN_MS, REFERENCE_MS, pause_ms
from test_director_direction import SequencePeer, asset, transcript

FIX = "Revisá tools/director/illustrations.py, tools/director/concepts.py y tools/editorial/timing.py."
PAUSES = (319, 320, 321, 349, 350, 351, 390, 450, 600)
STARTS = (0, 1, 2)
QUERY = "Abrís la consulta de este auto"
CAR = {"concept": "El auto de la consulta", "values": {"modelo": "A3", "año": "2020"}, "origin": "example",
       "identified": "La cuenta se llama Cliente de ejemplo"}
CATALOG = {name: {"id": name, "kind": "image", "description": f"{name} de un A3 2020"} for name in ("consulta", "ficha")}


def spoken(first, second, pause, start=0):
    """Two phrases with an exact pause between their voices, from any moment of the video."""
    words = transcript(first + " " + second)
    for index, word in enumerate(words):
        shift = start + (pause / 1000 if index >= len(first.split()) else 0)
        word.update(start=round(word["start"] + shift, 3), end=round(word["end"] + shift, 3))
    return words


def directed(words, catalog, proposed):
    return direct(SequencePeer(proposed, proposed), words, words[-1]["end"], observations={}, catalog=catalog,
                  preferences={}, orientation="vertical")


def scene(phrase, component, case="auto", **fields):
    return {"phrase": phrase, "component": component, "case": case, "purpose": "Seguir el auto", "action": "Mostrarlo",
            "result": "Es el mismo auto", **fields}


def followed(second, pause, start=0, case="auto", cases=None, first=QUERY):
    words = spoken(first, second, pause, start)
    return resolve(cases or {"auto": CAR}, [scene(first, "consulta", shows={"modelo": "auto"} if first == QUERY else {}),
                                            scene(second, "ficha", case)], words, words[-1]["end"], CATALOG)


FORMS = [asset("open", "Consulta abierta.", "consulta"), asset("filed", "Consulta pasada a la ficha.", "consulta")]


@pytest.mark.parametrize("start", STARTS)
@pytest.mark.parametrize("pause", PAUSES)
def test_a_breath_keeps_the_same_query_and_its_picture(pause, start):
    plan = directed(spoken("Abrís la consulta.", "Y la completás.", pause, start), FORMS, ["open", "filed"])
    turn = round(start + 1.5 + pause / 1000, 3)
    assert [(item["id"], item["start"], item["end"]) for item in plan["inserts"]] == [
        ("open", start, turn), ("filed", turn, round(turn + 1.5, 3))], diagnostic(
        f"Con {pause} ms desde {start} s cambió la continuidad.", "Quien mira tiene que ubicar otra vez la consulta.", FIX)
    decision = next(item for item in plan["decisions"] if "continuity" in item)
    assert (decision["continuity"], decision["pause_ms"]) == ("kept", pause), diagnostic(
        "No quedó registrado por qué sigue el mismo plano.", "No se puede revisar la decisión.", FIX)


@pytest.mark.parametrize("start", STARTS)
def test_a_template_follows_a_pronoun_through_a_breath_and_forgets_it_after_a_long_pause(start):
    states = [{**item, "kind": "template"} for item in FORMS]
    shown = {pause: [item["id"] for item in directed(
        spoken("Abrís la consulta.", "Y listo.", pause, start), states, ["open", "filed"])["inserts"]]
        for pause in (*PAUSES, REFERENCE_MS - 1, REFERENCE_MS)}
    assert shown.pop(REFERENCE_MS) == ["open"], diagnostic(
        "Una pausa larga conservó la referencia.", "Un dibujo aparecería en otro tema.", FIX)
    assert set(map(tuple, shown.values())) == {("open", "filed")}, diagnostic(
        "Una respiración borró la referencia.", "La misma consulta desaparece por cruzar un umbral.", FIX)


@pytest.mark.parametrize("pause", (0, 100, 450))
def test_another_car_never_reuses_the_picture_of_the_first(pause):
    car = [asset("car", "Auto estacionado.", "car"), asset("moving", "Auto en marcha.", "car")]
    shown = directed(spoken("Mirá el auto.", "Comparalo con otro auto.", pause), car, ["car", "car"])
    assert [(item["id"], item["end"]) for item in shown["inserts"]] == [("car", 1.5)], diagnostic(
        "El primer auto siguió en pantalla al nombrar otro.", "Parecería que los dos son el mismo.", FIX)
    assert shown["decisions"][-1]["continuity"] == "unresolved", diagnostic(
        "No se avisa que falta la imagen del segundo.", "Nadie sabría por qué quedó la cámara.", FIX)
    longer = directed(spoken("Mirá el auto. Comparalo con otro auto.", "Este anda.", pause), car, ["car"] * 3)
    assert [item["end"] for item in longer["inserts"]] == [1.5], diagnostic(
        "El primer auto volvió al seguir hablando del segundo.", "Se mostraría el que no es.", FIX)
    again = directed(spoken("Mirá el auto.", "Miralo otra vez.", pause), car, ["car", "car"])
    assert len(again["inserts"]) == 1 and again["inserts"][0]["end"] > 1.5, diagnostic(
        "«Otra vez» se tomó por otro auto.", "La imagen se corta sin motivo.", FIX)


def test_the_camera_stays_while_the_voice_is_on_the_second_one():
    catalog = [*FORMS, asset("map", "Mapa del recorrido.", "mapa"), asset("map2", "Mapa terminado.", "mapa")]
    for third, resource, start in (("La completás.", "filed", None), ("Mirá el mapa.", "map", 2.6)):
        words = spoken("Abrís la consulta. Otra consulta.", third, 100)
        shown = directed(words, catalog, ["open", "open", resource])["inserts"]
        assert shown[0]["end"] == 1.5, diagnostic(
            "La primera consulta tapó la frase de la segunda.", "Parecería que las dos son la misma.", FIX)
        assert [item["start"] for item in shown[1:]] == ([start] if start else []), diagnostic(
            f"«{third}» no quedó donde corresponde.", "Se mostraría la que no es o se perdería otro tema.", FIX)


def test_a_new_subject_is_followed_after_a_second_query_without_a_picture():
    catalog = [*FORMS, asset("map", "Mapa del recorrido.", "mapa"), asset("map2", "Mapa terminado.", "mapa")]
    words = spoken("Abrís la consulta. Otra consulta. Mirá el mapa.", "Y listo el mapa.", 100)
    shown = directed(words, catalog, ["open", "open", "map", "map2"])["inserts"]
    assert [item["id"] for item in shown] == ["open", "map", "map2"], diagnostic(
        "El segundo mapa se perdió por la consulta de antes.", "La duda queda pegada a un tema que ya cambió.", FIX)


@pytest.mark.parametrize("second, kept", [
    ("Le agregás otro dato.", True), ("Sumás otra foto.", True), ("Le ponés otra fecha.", True),
    ("Mirá otra consulta.", False), ("Este otro es nuevo.", False), ("Ahora mirá otro pedido.", False),
    ("Le agregás otro dato de otra consulta.", False),
])
def test_one_more_detail_is_not_another_query(second, kept):
    query = [asset("open", "Consulta abierta.", "consulta"), asset("filed", "Consulta pasada a la ficha.", "consulta")]
    shown = directed(spoken("Abrís la consulta.", second, 100), query, ["open", "open"])["inserts"]
    assert len(shown) == 1 and (shown[0]["end"] > 1.5) is kept, diagnostic(
        f"«{second}» se leyó al revés.", "Se corta la misma consulta o se muestra la que no es.", FIX)
    message = [{**query[0], "description": "Mensaje recibido."}, {**query[1], "description": "Mensaje respondido."}]
    shown = directed(spoken("Abrís el mensaje.", "Llega otro mensaje.", 100), message, ["open", "open"])["inserts"]
    assert [item["end"] for item in shown] == [1.5], diagnostic(
        "El segundo mensaje usó la imagen del primero.", "Parecería el mismo.", FIX)


def test_a_pronoun_with_two_possible_cars_stays_on_the_person():
    cars = [asset("red", "Coupé estacionada.", "coupe"), asset("red2", "Coupé en marcha.", "coupe"),
            asset("blue", "Camioneta estacionada.", "camioneta"), asset("blue2", "Camioneta en marcha.", "camioneta")]
    plan = directed(spoken("Hay una coupé y una camioneta.", "La anotás.", 100), cars, ["camera", "red"])
    assert plan["inserts"] == [], diagnostic("Se eligió un auto por cercanía.", "La ficha podría ser la del otro.", FIX)
    later = directed(spoken("Hay una coupé y una camioneta.", "La anotás.", REFERENCE_MS), cars, ["camera", "red"])
    assert [item["id"] for item in later["inserts"]] == ["red"], diagnostic(
        "La duda siguió después de una pausa larga.", "La revisión de estados no llegaría a decidir.", FIX)


@pytest.mark.parametrize("pause", (100, 450))
def test_a_short_step_back_to_a_previous_state_is_part_of_the_same_action(pause):
    plan = directed(spoken("Abrís la consulta. La completás.", "Abrila.", pause), FORMS, ["open", "filed", "open"])
    assert [item["id"] for item in plan["inserts"]] == ["open", "filed", "open"], diagnostic(
        "Se omitió un paso por la respiración anterior.", "La acción quedaría incompleta.", FIX)


@pytest.mark.parametrize("start", STARTS)
@pytest.mark.parametrize("pause", PAUSES)
def test_the_accepted_plan_carries_the_same_car_from_the_query_to_the_form(pause, start):
    query, form = followed("y la pasás a la ficha", pause, start)
    assert (query["entity"], form["entity"], form["continuity"]) == (
        "auto", "auto", {"decision": "kept", "pause_ms": pause}), diagnostic(
        "La pausa cambió de auto.", "La ficha dejaría de ser la de la consulta.", FIX)
    assert query["end"] == form["start"], diagnostic(
        "Quedó un hueco entre los dos planos.", "Se vería un destello de cámara.", FIX)


@pytest.mark.parametrize("pause", (*PAUSES, 100))
def test_a_declared_second_car_is_a_change_with_any_pause(pause):
    cases = {"auto": {**CAR, "entity": "el A3"}, "otro": {**CAR, "values": {"modelo": "Gol", "año": "2018"}, "entity": "el Gol"}}
    first, second = followed("comparalo con este otro auto", pause, case="otro", cases=cases)
    assert second["continuity"]["decision"] == "changed" and second["entity"] == "el gol", diagnostic(
        "Dos autos declarados quedaron como uno.", "La comparación pierde sentido.", FIX)
    assert (first["end"] == second["start"]) == (pause < MIN_SCREEN_MS), diagnostic(
        "La pausa para volver a cámara no se respetó.", "O destella la cámara o se tapa a la persona.", FIX)


def test_a_scene_without_a_case_leaves_the_subject_open_and_a_short_clip_is_not_stretched():
    words = spoken(QUERY, "y la pasás a la ficha", 450)
    loose = {key: value for key, value in scene("y la pasás a la ficha", "ficha").items() if key != "case"}
    clip = {**CATALOG, "consulta": {**CATALOG["consulta"], "kind": "video", "duration": 3.1}}
    first, second = resolve({"auto": CAR}, [scene(QUERY, "consulta"), loose], words, 9, clip)
    assert (second["entity"], second["continuity"]["decision"]) == (None, "unresolved"), diagnostic(
        "Se supuso de quién es la ficha.", "Se mostraría un dato que nadie eligió.", FIX)
    first, _ = resolve({"auto": CAR}, [scene(QUERY, "consulta"), scene("y la pasás a la ficha", "ficha")], words, 9, clip)
    assert first["end"] == 3, diagnostic("Un clip se estiró más que su duración.", "El motor no tendría cuadros.", FIX)


FORM = {**CAR, "concept": "La ficha", "values": {"modelo": "A3", "año": "2019"}}


def test_a_contradictory_year_names_both_scenes():
    with pytest.raises(ValueError) as error:
        followed("y la pasás a la ficha", 450, case="ficha", cases={"auto": CAR, "ficha": FORM})
    message = str(error.value)
    assert all(part in message for part in ("año es 2020", QUERY, "(0.0 s)", "2019", "y la pasás a la ficha", "(3.5 s)")), \
        diagnostic(f"El aviso no ubica las dos escenas: {message}", "No se sabe cuál corregir.", FIX)


@pytest.mark.parametrize("ours, theirs, accepted", [
    ({}, {"values": {"modelo": "a3", "año": "2020"}}, True),
    ({"entity": "A3"}, {"entity": "Gol"}, True),
    ({"entity": "A3"}, {}, False),
    ({"entity": "A3"}, {"entity": "a3"}, False),
    ({"entity": "A3"}, {"entity": "A3", "changes": ["año"]}, True),
    ({"entity": "A3"}, {"entity": "A3", "changes": ["modelo"]}, False),
    ({}, {"changes": ["año"]}, False),
    ({}, {"values": {"Modelo": "A3", "Año": "2019"}}, False),
    ({"entity": "A3"}, {"entity": "A3", "values": {"modelo": "A3", "ano": "2019"}}, False),
    ({"entity": "A3"}, {"entity": "A3", "values": {"modelo": "A3", "Año": "2019"}, "changes": ["Año"]}, True),
])
def test_only_a_declared_difference_is_accepted(ours, theirs, accepted):
    cases = {"auto": {**CAR, **ours}, "ficha": {**FORM, **theirs}}
    if accepted:
        assert len(followed("y la pasás a la ficha", 450, case="ficha", cases=cases)) == 2, diagnostic(
            "Se rechazó una diferencia declarada.", "No se podría comparar.", FIX)
    else:
        with pytest.raises(ValueError, match="(?i)a[ñn]o es 2020"):
            followed("y la pasás a la ficha", 450, case="ficha", cases=cases)


@pytest.mark.parametrize("last, accepted", [("completa", True), ("vacía", False), ("enviada", False)])
def test_a_later_scene_follows_the_last_declared_change(last, accepted):
    phrases = ("abrís la ficha", "la completás", "y la guardás")
    words = transcript(" ".join(phrases))
    states = [{"values": {"estado": "vacía"}}, {"values": {"estado": "completa"}, "changes": ["estado"]},
              {"values": {"estado": last, "año": "2020"}}]
    cases = {str(index): {**CAR, "entity": "la ficha", **state} for index, state in enumerate(states)}
    scenes = [scene(phrase, "ficha", str(index)) for index, phrase in enumerate(phrases)]
    if accepted:
        assert len(resolve(cases, scenes, words, words[-1]["end"], CATALOG)) == 3, diagnostic(
            "Se pidió declarar otra vez un cambio ya declarado.", "La historia no se podría contar en tres escenas.", FIX)
    else:
        with pytest.raises(ValueError, match="estado es completa en «la completás»"):
            resolve(cases, scenes, words, words[-1]["end"], CATALOG)


def test_going_back_to_an_old_value_has_to_be_declared():
    phrases = ("abrís la ficha", "la completás", "y la guardás")
    words = transcript(" ".join(phrases))
    cases = {"vacía": {**CAR, "entity": "la ficha", "values": {"estado": "vacía"}},
             "completa": {**CAR, "entity": "la ficha", "values": {"estado": "completa"}, "changes": ["estado"]}}
    scenes = [scene(phrase, "ficha", case) for phrase, case in zip(phrases, ("vacía", "completa", "vacía"))]
    with pytest.raises(ValueError, match="estado es completa en «la completás».* y vacía en «y la guardás»"):
        resolve(cases, scenes, words, words[-1]["end"], CATALOG)
    cases["otra vez vacía"] = {**cases["vacía"], "changes": ["estado"]}
    scenes[2]["case"] = "otra vez vacía"
    assert len(resolve(cases, scenes, words, words[-1]["end"], CATALOG)) == 3, diagnostic(
        "Se rechazó una vuelta declarada.", "No se podría contar que la ficha se borró.", FIX)


def test_the_same_name_twice_in_a_case_is_refused():
    with pytest.raises(ValueError, match="año y Año son el mismo dato"):
        followed("y la pasás a la ficha", 450, cases={"auto": {**CAR, "values": {**CAR["values"], "Año": "2019"}}})


@pytest.mark.parametrize("fields", [{"entity": ""}, {"entity": 3}, {"changes": "año"}, {"changes": ["precio"]}])
def test_the_identity_has_a_closed_shape(fields):
    with pytest.raises(ValueError, match="entity"):
        followed("y la pasás a la ficha", 450, cases={"auto": {**CAR, **fields}})


@pytest.mark.parametrize("pause", PAUSES)
def test_moving_both_shots_never_changes_the_answer_or_leaves_a_flash_after_rounding(pause):
    assert MIN_SCREEN_MS == MIN_GRAPHIC_SECONDS * 1000, diagnostic("Hay dos mínimos.", "Los controles difieren.", FIX)
    for start in range(0, 4000, 40):
        end = start / 1000
        assert pause_ms(end, (start + pause) / 1000) == pause, diagnostic(
            f"{pause} ms desde {end} s midieron otra cosa.", "La decisión depende del momento del video.", FIX)
    for start in STARTS:
        first, second = followed("y la pasás a la ficha", pause, start)
        left, right = (frame_range(shot["start"], shot["end"], 20, FPS) for shot in (first, second))
        assert left[1] == right[0], diagnostic("El redondeo dejó cuadros entre planos.", "Se vería un destello.", FIX)
