"""A comment, a message or a post is drawn whole, with the data of its case and nothing covered."""
import json
import weakref

import numpy as np
from PIL import Image
import pytest

import ff
from diagnostics import diagnostic
from director.concepts import resolve, scene_notices, screen_catalog, with_scenes
from director.delivery import prepare_job
from director.drafts import read_draft
from director.scenes import materialize
from director.screen_records import RECORDS
from director.screen_text import BODY_SIZES, MAX_HEIGHT, NOTE_SIZE, PADDING, WIDTH, measure
from director.screens import COMPONENTS, HIGHLIGHT, MARK, STATES, compose, draw, frames, resolve_screen
from editorial.b_roll import MATTE
from editorial.geometry import FPS
from test_auto_edit_draft import planned  # noqa: F401 (the same draft, prepared by the real planner)
from test_director_concepts import CASE, SCENE, spoken_draft, words  # noqa: F401

FIX = "Revisá tools/director/screens.py."
QUESTION = "¡Hola! Soy Íñigo Núñez. ¿Cuánto sale el seguro de un {marca} {modelo} {año}? Está en la cochera, ¿sí o no?"
SCREEN = {"name": "Cliente de ejemplo", "channel": "instagram", "text": QUESTION}
VALUES = {"values": {**CASE["values"], "precio": "$ 1.250.000", "hora": "16 h"}}
LONG_NAME = "Maximiliano Fernández-Etchegoyen de la Santísima Trinidad y Asociados"
MESSAGES = [component for component in COMPONENTS if component not in RECORDS]
PICTURES = {"foto": {"id": "foto", "kind": "image", "description": "Una foto"}, "clip": {"id": "clip", "kind": "video"}}


def screen(component="comment", shows=(), **changes):
    return resolve_screen("scenes[0]", component, {**SCREEN, **changes}, VALUES, shows, PICTURES)


def written(sheet):
    rows = {}
    for text, _, middle, *_ in sheet.letters:
        rows[middle] = rows.get(middle, "") + text
    return " ".join(" ".join(rows.values()).split())


def boxes(sheet):
    """Each piece of text with the box it takes."""
    for text, left, middle, weight, size, _ in sheet.letters:
        yield text, (left, middle - size / 2, left + measure(text, weight, size), middle + size / 2)


def test_a_comment_is_read_whole_with_its_accents_and_signs():
    sheet = compose(screen())
    expected = QUESTION.format(**VALUES["values"])
    assert expected in written(sheet), diagnostic("Falta parte del comentario.", "Se leería otra cosa.", FIX)
    assert all(size >= BODY_SIZES[-1] or size in (NOTE_SIZE, 42) for *_, size, _ in sheet.letters), diagnostic(
        "Las letras quedaron más chicas que el mínimo.", "No se leería en el celular.", FIX)


@pytest.mark.parametrize("component", MESSAGES)
def test_a_long_name_and_text_never_cover_each_other_or_leave_the_screen(component):
    quoted_name = "Julia Fernández de los Álamos y Asociados del Litoral"
    quoted = {"quoted": {"name": quoted_name, "text": "¿Y el {modelo}?"}} if component == "reply" else {}
    sheet = compose(screen(component, name=LONG_NAME, text="¿Sale {precio} por un {marca} {modelo} {año} a las {hora}?", **quoted))
    pieces = list(boxes(sheet))
    if component == "reply":
        assert f"{quoted_name} ¿Y el " in written(sheet), diagnostic(
            "Falta el nombre de la cita.", "Se puede confundir con quien responde.", FIX)
    assert LONG_NAME in written(sheet), diagnostic(
        "El nombre quedó cortado.", "No se sabría quién escribe.", FIX)
    for index, (text, (left, top, right, bottom)) in enumerate(pieces):
        assert left >= PADDING and right <= WIDTH - PADDING + 1 and bottom <= sheet.height <= MAX_HEIGHT, diagnostic(
            f"«{text}» se sale de la pantalla.", "Se leería cortado.", FIX)
        for other, box in pieces[index + 1:]:
            apart = right <= box[0] + 1 or box[2] <= left + 1 or bottom <= box[1] + 1 or box[3] <= top + 1
            assert apart, diagnostic(f"«{text}» tapa «{other}».", "La pregunta no se leería.", FIX)


@pytest.mark.parametrize("figure, together", [
    ("[{hora}] después", "[16 h]"), ("“{hora}” antes", "“16 h”"), ("¿1 250?", "¿1 250?"),
    ("{precio} de contado", "$ 1.250.000"), ("{hora}, ¿dale?", "16 h"), ("US$ 45.000 final", "US$ 45.000"), ("20 % menos", "20 %"),
    ("U$S 45.000 final", "U$S 45.000"), ("-$ 500 menos", "-$ 500"), ("$ 45 mil, ¿sí?", "$ 45 mil"), ("$ 2 millones", "$ 2 millones"),
    ("$ 1 250 000 final", "$ 1 250 000"), ("16 horas antes", "16 horas"), ("30 € más", "30 €"), ("u$s 45.000 final", "u$s 45.000")])
def test_a_figure_stays_on_one_line_with_its_symbol(figure, together):
    for filler in range(1, 24):   # pushes the figure through every position of the line
        sheet = compose(screen(text=f"{'a' * filler} {figure}"))
        rows = {}
        for piece, _, middle, *_ in sheet.letters:
            rows[middle] = rows.get(middle, "") + piece
        assert any(together in row for row in rows.values()), diagnostic(
            f"«{together}» quedó en dos renglones.", "Se leería otra cifra.", FIX)


def test_what_does_not_fit_is_refused_with_what_to_do():
    with pytest.raises(ValueError, match="Acortalo o repartilo"):
        screen(text="Hola, quería saber cuánto sale. " * 20)
    with pytest.raises(ValueError, match="Acortalo"):
        screen(text="Mi número de trámite es 00012345678900012345678900012345678900")
    whole = screen(text="https://ejemplo.com/una-direccion-muy-larga-que-no-tiene-espacios-ni-cifras")
    assert "tiene-espacios-ni-cifras" in written(compose(whole)).replace(" ", ""), diagnostic(
        "Una palabra larga quedó cortada.", "Faltarían letras.", FIX)


@pytest.mark.parametrize("component, change, reason", [
    ("comment", {"text": "Un {color}"}, "color"), ("comment", {"text": "Un {marca"}, "llave"), ("comment", {"text": " "}, "text"),
    ("comment", {"name": None}, "name"), ("comment", {"channel": "fax"}, "channel admite instagram"),
    ("comment", {"state": "read"}, "state de comment admite published"), ("comment", {"avatar": "clip"}, "avatar"),
    ("comment", {"avatar": "/home/foto.png"}, "avatar"), ("comment", {"image": "foto"}, "post"), ("comment", {"html": "x"}, "admite en screen"),
    ("reply", {}, "quoted"), ("comment", {"quoted": {"name": "a", "text": "b"}}, "reply y message"), ("form2", {}, "component"),
    ("comment", {"text": "Listo 🚗"}, "tipografía no tiene 🚗")])
def test_a_wrong_screen_says_what_to_correct(component, change, reason):
    with pytest.raises(ValueError, match=reason):
        screen(component, **change)


def test_a_value_the_voice_names_has_to_be_written():
    with pytest.raises(ValueError, match="nombra precio y la pantalla no lo escribe"):
        screen(shows={"precio": "cuánto"})


def test_every_component_has_its_states_and_another_channel_is_another_picture():
    pictures = {}
    for component in MESSAGES:
        quoted = {"quoted": {"name": "Ana", "text": "¿Y?"}} if component == "reply" else {}
        for state in COMPONENTS[component]:
            drawn = screen(component, state=state, **quoted)
            assert STATES[state] in written(compose(drawn)), diagnostic("No se ve el estado.", "Un mensaje leído parecería nuevo.", FIX)
            pictures[component, state] = draw(drawn, {}).tobytes()
    assert len(set(pictures.values())) == len(pictures), diagnostic("Dos pantallas se dibujan igual.", "No se distinguirían.", FIX)
    changed, back = draw(screen(channel="whatsapp"), {}), draw(screen(), {})
    assert changed.tobytes() != back.tobytes() and back.tobytes() == pictures["comment", "published"], diagnostic(
        "Volver al canal anterior no recupera la misma pantalla.", "Deshacer dejaría otra cosa.", FIX)


def test_my_message_and_theirs_go_on_opposite_sides():
    def left(state):
        return next(box[0] for kind, box, *_ in compose(screen("message", state=state)).shapes if kind == "box")
    assert left("sent") > left("received"), diagnostic("Los dos mensajes van del mismo lado.", "No se sabría quién habla.", FIX)


def test_an_approved_picture_is_the_avatar_and_the_post(tmp_path):
    photo = tmp_path / "foto.png"
    Image.new("RGB", (400, 200), "#0000FF").save(photo)
    drawn = np.asarray(draw(screen("post", avatar="foto", image="foto"), {"foto": str(photo)}))
    blue = (drawn == (0, 0, 255)).all(axis=2)
    assert blue[:300].any() and blue[-400:].any(), diagnostic("No se ve la foto elegida.", "Saldría una inicial en su lugar.", FIX)


def resolved_scene(**scene):
    catalog = {"foto": PICTURES["foto"]}
    return resolve({"auto": CASE}, [{**SCENE, "component": "comment", "screen": SCREEN, **scene}], words(), 10, catalog)


def test_each_value_lights_up_when_the_voice_names_it():
    scene, = resolved_scene()
    first, count = round(scene["start"] * FPS), round((scene["end"] - scene["start"]) * FPS)
    pictures = list(frames(scene["screen"], scene["shows"], {}, scene["start"], first, count, FPS))
    mark = np.array([int(MARK[place:place + 2], 16) for place in (1, 3, 5)])
    lit = [int((np.abs(np.asarray(picture, int) - mark).max(axis=2) < 3).sum()) for picture in pictures]
    moments = [value["at"] for value in scene["shows"]]
    before = [lit[round((moment - scene["start"]) * FPS) - 1] for moment in moments]
    after = [lit[min(count - 1, round((moment + HIGHLIGHT - scene["start"]) * FPS) + 1)] for moment in moments]
    assert before[0] == 0 and all(after), diagnostic(
        "Un dato no se resalta cuando se lo nombra.", "La mirada iría a otro lado.", FIX)
    alone = [int((np.abs(np.asarray(draw(scene["screen"], {}, {value["field"]: 1}), int) - mark).max(axis=2) < 3).sum())
             for value in scene["shows"]]
    assert after == alone, diagnostic(
        "Dos datos quedan resaltados con la misma fuerza.", "La mirada no sabría cuál se nombra.", FIX)


def test_the_same_message_can_focus_only_on_the_year():
    full, = resolved_scene()
    year, = resolved_scene(shows={"año": "año"})
    assert year["screen"] == full["screen"] and year["shows"] == [
        value for value in full["shows"] if value["field"] == "año"
    ], diagnostic("Cambió el comentario o el instante del año.", "Se perdería la referencia al auto.", FIX)
    moment = next(value["at"] for value in full["shows"] if value["field"] == "marca")
    index = round((moment + HIGHLIGHT) * FPS)
    def picture(scene):
        return next(frames(scene["screen"], scene["shows"], {}, scene["start"], index, 1, FPS)).tobytes()
    assert picture(full) != picture(year), diagnostic(
        "La marca sigue destacada.", "La animación ignora qué dato se eligió.", FIX)


def test_the_screen_enters_whole():
    scene, = resolved_scene()
    still = np.asarray(draw(scene["screen"], {}))
    paper = (still != MATTE).any(axis=2).sum()
    for index, picture in enumerate(frames(scene["screen"], [], {}, 0, 0, FPS, FPS)):
        seen = (np.asarray(picture) != MATTE).any(axis=2).sum()
        assert seen == paper, diagnostic(
            f"En el cuadro {index} de la entrada faltan partes de la pantalla.", "Un borde cortado se ve como un error.", FIX)


def test_the_screen_becomes_a_clip_of_its_exact_length(tmp_path):
    scene, = resolved_scene()
    inserts = with_scenes([], [scene])
    shot, = materialize(inserts, {}, tmp_path, screens={scene["insert"]: scene})
    assert abs(ff.duration(shot["path"]) - (scene["end"] - scene["start"])) <= 1 / FPS, diagnostic(
        "El plano no dura lo que dura la frase.", "Se vería a destiempo.", FIX)
    entry, = screen_catalog([scene])
    assert "Audi A3 2020" in entry["description"] and not list(scene_notices([scene], {})), diagnostic(
        "Se pide comprobar a mano lo que EKIA escribió.", "El aviso no serviría.", FIX)


def test_a_component_without_its_screen_says_where_to_describe_it():
    with pytest.raises(ValueError, match="Describí la pantalla en screen"):
        resolve({"auto": CASE}, [{**SCENE, "component": "comment"}], words(), 10, {})
    with pytest.raises(ValueError, match="necesita en case"):
        resolved_scene(**{"case": None, "shows": {}})


def test_the_draft_is_exported_with_its_own_screen(tmp_path, spoken_draft):   # noqa: F811
    project, draft = spoken_draft
    draft["cases"] = {"auto": CASE}
    draft["scenes"] = [{"phrase": " ".join(draft["captions"]), "case": "auto", "component": "comment", "screen": SCREEN,
                        "purpose": "Mostrar la consulta", "action": "Entra el comentario", "result": "Se entiende qué auto es"}]
    project.draft.write_text(json.dumps(draft), encoding="utf-8")
    ready = read_draft(tmp_path, project.draft)
    job = prepare_job(ready, project.work, {"path": None, "reason": "Prueba"})
    shot, = job["b_roll"]
    assert ff.duration(shot["path"]) > 0 and job["inserts"][0]["family"] == "auto", diagnostic(
        "La pantalla no llega al motor.", "La frase quedaría sin imagen.", FIX)
    json.dumps(ready.direction["scenes"])  # it goes to the report as it is


def test_a_screen_with_many_values_does_not_keep_the_pictures_already_shown():
    shows = [{"field": field, "at": 1 + index * .5} for index, field in enumerate(("marca", "modelo", "año"))]
    resolved = screen(shows=[value["field"] for value in shows])
    alive, most = [], 0
    for picture in frames(resolved, shows, {}, 0, 0, 3 * FPS, FPS):
        if not any(known() is picture for known in alive):
            alive.append(weakref.ref(picture))
        del picture
        most = max(most, sum(known() is not None for known in alive))
    assert len(alive) > 10, diagnostic("La pantalla no cambió al nombrar los datos.", "La prueba no mediría nada.", FIX)
    assert most <= 2, diagnostic(
        f"Quedaron {most} imágenes en memoria a la vez.", "Una pantalla con muchos datos agotaría la memoria.", FIX)


@pytest.mark.parametrize("apart", [
    "Códigos 101, 102, 103, 104, 105, 106, 107, 108.", "¿Tenés talles 100, 110, 120, 130, 140, 150 y 160?",
    "Medidas: 100 200 300 400 500 600 700", "CBU 000 123 456 789 012 345 678 9"])
def test_a_list_of_numbers_is_not_one_figure(apart):
    sheet = compose(screen(text=apart))
    sizes = {letter[4] for letter in sheet.letters if any(character.isdigit() for character in letter[0])}
    assert sizes == {BODY_SIZES[0]}, diagnostic(
        f"Varios números quedaron pegados como uno, con letra {sizes}.", "Un texto que entra se achicaría o se rechazaría.",
        "Revisá _thousands en tools/director/screen_text.py.")


def test_an_accent_written_apart_is_drawn_as_one_letter():
    apart = "Soy I\u0301n\u0303igo Nu\u0301n\u0303ez, ¿cua\u0301nto sale?"
    assert "Soy Íñigo Núñez, ¿cuánto sale?" in written(compose(screen(text=apart))), diagnostic(
        "Una tilde quedó separada de su letra.", "Se vería una letra rota.", FIX)


@pytest.mark.parametrize("separator", ["\n", "\r\n", "\r"])
def test_an_explicit_line_break_keeps_the_data_on_the_requested_line(separator):
    sheet = compose(screen(text=f"Hola.{separator}¿Cuánto sale?{separator}{{marca}} {{modelo}} {{año}}"))
    rows = {}
    for text, _, y, *_ in sheet.letters:
        rows[y] = rows.get(y, "") + text
    assert list(rows.values())[-3:] == ["Hola.", "¿Cuánto sale?", "Audi A3 2020"], diagnostic(
        f"Se alteraron los renglones de la consulta {rows}.", "Se mezclarían la pregunta y los datos.", FIX)
    assert {name for name, _ in sheet.marks} >= {"marca", "modelo", "año"}, diagnostic(
        "Faltan datos destacados.", "El salto perdió la referencia al vehículo.", FIX)


def test_an_instagram_story_reply_keeps_the_story_and_the_answer_apart():
    sheet = compose(screen("message", quoted={"name": "Historia de ejemplo", "text": "¿Buscás seguro?"},
                           text="Hola! cuánto me saldría asegurar un {marca} {modelo} {año}?"))
    text = written(sheet)
    assert "Historia de ejemplo" in text and "¿Buscás seguro?" in text and (
        "Hola! cuánto me saldría asegurar un Audi A3 2020?" in text), diagnostic(
        f"La respuesta se lee «{text}».", "Se perdería el origen de la consulta.", FIX)


def test_blank_rows_take_space_and_a_long_number_still_blocks_the_screen():
    normal = compose(screen(text="Hola\n{año}"))
    spaced = compose(screen(text="Hola\n\n{año}"))
    assert spaced.height > normal.height, diagnostic(
        "Se perdió el renglón vacío.", "La separación pedida no se vería.", FIX)
    with pytest.raises(ValueError, match="Acortalo"):
        screen(text="Hola\n00012345678900012345678900012345678900")
    with pytest.raises(ValueError, match="Acortalo"):
        screen(text="Hola" + "\n" * 40 + "{año}")


@pytest.mark.parametrize("broken", ["$\n45.000", "16\nh", "45\nmil", "1\n250\n000", "¿16\nh?", "¡45\nmil!", "(20\n%)", "¿1\n250?", "ARS\n100",
                                     "“16\nh”", "[1\n250]", "«45\nmil»", '"16\nh"'])
def test_a_requested_break_cannot_split_a_figure(broken):
    with pytest.raises(ValueError, match="Mové el salto"):
        screen(text=broken)
    case = {"values": {"importe": broken}}
    with pytest.raises(ValueError, match="Mové el salto"):
        resolve_screen("scenes[0]", "comment", {**SCREEN, "text": "{importe}"}, case, (), PICTURES)


@pytest.mark.parametrize("label, value", [("HOY", "16 h"), ("IVA", "21 %"), ("DNI", "12345678")])
def test_a_capitalized_label_is_not_a_currency(label, value):
    sheet = compose(screen(text=f"{label}\n{value}"))
    rows = {y for text, _, y, *_ in sheet.letters if text in (label, value)}
    assert len(rows) == 2, diagnostic(
        "El rótulo quedó unido al valor.", "Se interpretó una sigla como moneda.", FIX)
