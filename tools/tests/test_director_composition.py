"""What a vertical piece shows can be read on a phone, and what could not is refused before rendering."""
import json
import subprocess

import numpy as np
import pytest

import auto_edit
import ff
from diagnostics import diagnostic
from director import composition
from director.composition import FOCUS_SECONDS, MIN_LABEL, MIN_TEXT, fit, reading_notices, settle
from director.concepts import resolve
from director.delivery import invoke, prepare_job
from director.drafts import read_draft
from director.screens import NAMED, _light, compose, draw
from editorial.geometry import BUTTONS_LEFT, BUTTONS_TOP, CAPTION_TOP, TOP_MARGIN, VERTICAL, boxes_overlap, in_safe_area
from test_auto_edit_draft import planned  # noqa: F401 (the same draft, prepared by the real planner)

FIX = "Revisá tools/director/composition.py."
VALUES = {"marca": "Audi", "modelo": "A3", "año": "2020"}
CASE = {"concept": "El auto de la consulta", "values": VALUES, "origin": "example", "identified": "Dice Cliente de ejemplo"}
SHORT = "Tengo un {marca} {modelo} {año}. ¿Cuánto sale?"
LONG = " ".join(["Hola, tengo un {marca} {modelo} {año} y quiero saber cuánto sale el seguro completo."] * 3)
TOO_LONG = LONG + " Vivo en Córdoba y lo guardo en una cochera con portón."
SPOKEN = "Le pedís la marca, el modelo y el año. Después anotás todo."
SECONDS = 9


def spoken(gap=0.0):
    """Half a second per word, with a silence after the first sentence."""
    words = [{"word": word, "start": index * 0.5, "end": index * 0.5 + 0.4} for index, word in enumerate(SPOKEN.split())]
    return words[:9] + [{**word, "start": word["start"] + gap, "end": word["end"] + gap} for word in words[9:]]


def scene(text=SHORT, phrase="Le pedís la marca, el modelo y el año.", **changes):
    return {"phrase": phrase, "case": "auto", "component": "comment", "purpose": "Conocer el auto", "action": "Entra",
            "result": "Se sabe qué auto es", "screen": {"name": "Cliente de ejemplo", "channel": "instagram", "text": text},
            "shows": {"marca": "marca", "modelo": "modelo", "año": "año"}, **changes}


@pytest.fixture
def piece(tmp_path, planned):  # noqa: F811
    """A vertical draft nine seconds long. `write` saves what the person edits and returns its file."""
    project, _ = planned
    video = project.work / "picture.mp4"
    subprocess.run([ff.ffmpeg(), "-v", "error", "-y", "-f", "lavfi", "-i", f"color=navy:size=144x256:rate=25:duration={SECONDS}",
                    "-f", "lavfi", "-i", f"sine=frequency=220:duration={SECONDS}", "-c:v", "libx264", "-c:a", "aac", str(video)],
                   check=True)

    def write(*scenes, words=None, cues=(), hook=("El dato que falta",)):
        session = json.loads((project.work / "session.json").read_text(encoding="utf-8"))
        session["words"] = words or spoken()
        (project.work / "session.json").write_text(json.dumps(session), encoding="utf-8")
        draft = json.loads(project.draft.read_text(encoding="utf-8"))
        draft.update(captions=[word["word"] for word in session["words"]], cases={"auto": CASE}, scenes=list(scenes),
                     cues=list(cues), hook=list(hook))
        project.draft.write_text(json.dumps(draft), encoding="utf-8")
        return project.draft

    return tmp_path, project, write


CLOSE = [{"word_index": 3, "intent": "result", "strength": 1}]


@pytest.mark.parametrize("cues", [(), CLOSE])
@pytest.mark.parametrize("text", [SHORT, SHORT + " Vivo en Córdoba y lo guardo en una cochera."])
def test_the_message_and_its_data_are_read_in_the_safe_area(piece, text, cues):
    folder, _, write = piece
    ready, = read_draft(folder, write(scene(text), cues=cues)).direction["scenes"]
    box = ready["layout"]
    right = BUTTONS_LEFT if box["y"] + box["height"] > BUTTONS_TOP else VERTICAL[0]
    assert box["text"] >= MIN_TEXT and box["label"] >= MIN_LABEL, diagnostic(
        f"Las letras quedaron en {box['text']} y {box['label']} px.", "No se leerían en el celular.", FIX)
    assert box["y"] >= TOP_MARGIN and box["x"] + box["width"] <= right and box["y"] + box["height"] <= CAPTION_TOP, diagnostic(
        "La pantalla queda debajo de los controles.", "La red taparía la consulta.", FIX)


def test_a_text_too_long_for_the_phone_stops_before_rendering(piece, capsys, monkeypatch):
    from director import pipeline
    folder, project, write = piece
    draft = write(scene(TOO_LONG), hook=("El dato que falta", "para cotizar"), cues=CLOSE)
    monkeypatch.setattr(pipeline, "local_model", lambda **_: pytest.fail("Se preparó el modelo para un borrador ilegible."))
    monkeypatch.setattr(pipeline, "bind_workspace", lambda *_: None)
    before = sorted(path.name for path in project.work.iterdir())
    for extra in (["--check"], []):
        assert auto_edit.main(["finish", str(draft), "--workspace", str(folder), *extra]) == 1, diagnostic(
            "Se aceptó una pantalla que no se lee.", "Se descubriría después de exportar.", FIX)
        told = capsys.readouterr().err
        assert "«Le pedís la marca, el modelo y el año.»" in told and "px" in told and "dos escenas" in told, diagnostic(
            f"El error no dice qué corregir: {told}", "Quien edita tendría que adivinar.", FIX)
    assert sorted(path.name for path in project.work.iterdir()) == before and not project.output.exists(), diagnostic(
        "Quedaron archivos de una edición que no empezó.", "Comprobar no es exportar.", FIX)


def test_the_letters_are_chosen_for_the_room_that_is_left(piece):
    """With a title above, big letters would make the whole screen shrink. Smaller ones end up easier to read."""
    folder, _, write = piece
    ready = read_draft(folder, write(scene(LONG[:len(LONG) * 2 // 3]), cues=CLOSE)).direction["scenes"][0]
    chosen = ready["screen"]
    biggest = compose({key: value for key, value in chosen.items() if key != "size"})
    assert compose(chosen).height < biggest.height and ready["layout"]["label"] >= MIN_LABEL, diagnostic(
        "Se conservó la letra que no entra a su tamaño.", "La pantalla entera se achicaría.", FIX)
    drawn = draw(chosen, {})
    assert abs(drawn.height / 2 - compose(chosen).height) <= 1, diagnostic(
        "Se dibuja con otra letra.", "Lo comprobado no sería lo que se ve.", FIX)


def _ready(piece, **options):
    folder, _, write = piece
    return read_draft(folder, write(scene(), cues=CLOSE, **options))


def test_a_screen_under_the_buttons_or_over_the_captions_is_refused(piece, monkeypatch):
    ready = _ready(piece)
    fit(ready)
    for room, reason in (((700, 500, (500, 500)), "controles de la red"), ((150, 1000, (690, 460)), "se pisa")):
        with monkeypatch.context() as broken:
            broken.setattr(composition, "viewport", lambda *_, room=room: room)
            with pytest.raises(ValueError, match=reason):
                fit(ready)


def test_a_screen_the_camera_pushes_under_the_controls_is_refused(piece, monkeypatch):
    """At rest it is inside. With the camera close it is not, and that is how it is seen."""
    ready = _ready(piece)
    monkeypatch.setattr(composition, "viewport", lambda *_: (132, 500, (700, 500)))
    with pytest.raises(ValueError, match="controles de la red"):
        fit(ready)


def test_captions_moved_into_the_screen_leave_no_room_and_say_so(piece):
    ready = _ready(piece)
    ready.context["render"] = {**ready.context["render"], "sub_y": 700}
    with pytest.raises(ValueError, match="px|lugar"):
        fit(ready)


def test_a_horizontal_piece_keeps_its_own_layout(piece):
    ready = _ready(piece)
    ready.orientation = "horizontal"
    ready.direction["scenes"][0].pop("layout")
    fit(ready)
    assert "layout" not in ready.direction["scenes"][0], diagnostic(
        "Se midió una pieza horizontal con las zonas del celular.", "Se rechazaría algo correcto.", FIX)


def test_a_glimpse_is_refused(piece):
    folder, _, write = piece
    words = [{**word, "start": word["start"] / 10, "end": word["end"] / 10} for word in spoken()]
    draft = write(scene(phrase="el modelo", shows={}), words=words)
    with pytest.raises(ValueError, match="menos de lo que tarda"):
        read_draft(folder, draft)


def resolved(*scenes, words, inserts=(), duration=SECONDS):
    ready = resolve({"auto": CASE}, list(scenes), words, duration, {})
    settle(ready, list(inserts), words, duration)
    return ready


def test_a_screen_stays_through_the_silence_only_as_long_as_it_takes_to_read():
    text = SHORT + " Vivo en Córdoba y lo guardo en una cochera."
    kept, = resolved(scene(text), words=spoken(gap=3), duration=12)
    assert kept["said"] < kept["end"] < 7.5 and kept["reading"]["lasts"] >= kept["reading"]["needs"], diagnostic(
        f"La pantalla terminó a los {kept['end']} s.", "Se iría antes de leerla o taparía de más.", FIX)
    covered, = resolved(scene(text), words=spoken(gap=.1), duration=12)
    assert covered["end"] == pytest.approx(4.6), diagnostic(
        "La pantalla sigue sobre otra frase.", "Taparía lo que se dice después.", FIX)
    beside, = resolved(scene(text), words=spoken(gap=3), inserts=[{"id": "foto", "start": 4.9, "end": 6}], duration=12)
    assert beside["end"] == 4.9, diagnostic("La pantalla pisa otro plano.", "El motor rechazaría la exportación.", FIX)


def test_no_camera_flash_is_left_between_two_pictures():
    free, = resolved(scene(), words=spoken(gap=3))
    needed = free["reading"]["needs"]
    almost, = resolved(scene(), words=spoken(gap=3), inserts=[{"id": "foto", "start": needed + .1, "end": 8}])
    assert almost["end"] == needed + .1, diagnostic("Quedó un destello de la cámara.", "Parece un error de montaje.", FIX)


def test_the_last_value_named_is_seen_lit():
    ready, = resolved(scene("{año}", phrase="Le pedís la marca, el modelo y el año.", shows={"año": "año"}), words=spoken(gap=3))
    named = ready["shows"][0]["at"]
    assert ready["end"] - named >= FOCUS_SECONDS - .01, diagnostic("El dato se apaga al nombrarlo.", "No llegaría a verse.", FIX)


def test_a_short_reading_time_is_warned_with_a_hold_that_solves_it():
    text = SHORT + " Vivo en Córdoba y lo guardo en una cochera con portón y cámaras."
    ready = resolved(scene(text), words=spoken())
    notice, = reading_notices(ready, "ekia")
    assert "Subí hold a" in notice and f"{ready[0]['reading']['needs']:.1f} s" in notice, diagnostic(
        f"El aviso no propone un tiempo: {notice}", "Habría que probar a ciegas.", FIX)
    hold = float(notice.split("Subí hold a ")[1].split()[0])
    assert not list(reading_notices(resolved(scene(text, hold=hold), words=spoken()), "ekia")), diagnostic(
        "El hold sugerido no alcanza.", "La corrección volvería a fallar.", FIX)
    tight = resolved(scene(text), words=spoken(), inserts=[{"id": "foto", "start": 4.5, "end": 8}])
    assert "hold" not in next(reading_notices(tight, "ekia")), diagnostic(
        "Se sugiere un tiempo que ocupa otro plano.", "La edición se detendría.", FIX)
    assert not list(reading_notices(resolved(scene("{marca} {modelo} {año}"), words=spoken()), "ekia")), diagnostic(
        "Aviso de más.", "Se deja de leer el que sirve.", FIX)


def test_the_kinetic_style_says_it_places_the_screen_itself():
    notice = next(reading_notices(resolved(scene("{marca} {modelo} {año}"), words=spoken()), "kinetic"))
    assert "kinético" in notice, diagnostic("No se avisa lo que quedó sin medir.", "Parecería comprobado.", FIX)


def test_one_value_leads_and_the_others_stay_soft():
    moments = [1.0, 2.0]
    levels = [(_light(1.0, moments, time), _light(2.0, moments, time)) for time in (0.9, 1.5, 2.5)]
    assert levels == [(0, 0), (1, 0), (NAMED, 1)], diagnostic(
        f"Las luces quedaron en {levels}.", "La mirada tendría que elegir entre dos datos.", "Revisá _light en director/screens.py.")
    assert _light(1.0, [1.0, 1.0], 5) == 1, diagnostic("Dos datos dichos juntos se apagan.", "No se vería ninguno.", FIX)


def _frame(path, seconds):
    size = "x".join(map(str, VERTICAL))
    raw = subprocess.check_output([ff.ffmpeg(), "-v", "error", "-ss", str(seconds), "-i", str(path), "-frames:v", "1", "-vf",
                                   f"scale={size.replace('x', ':')}", "-pix_fmt", "rgb24", "-f", "rawvideo", "-"])
    return np.frombuffer(raw, np.uint8).reshape(VERTICAL[1], VERTICAL[0], 3).astype(int)


def test_the_wordless_copy_keeps_the_data_and_the_delivery_keeps_its_captions(piece):
    """The diagnosis is another file. The video the person publishes loses neither its captions nor its data."""
    folder, project, write = piece
    ready = read_draft(folder, write(scene(), cues=CLOSE))
    job = {**prepare_job(ready, project.work, {"path": None, "reason": "Prueba"}), "visual_reviews": ["independence"],
           "output": str(project.work / "reel_v1.mp4")}
    invoke(job, "ekia", folder)
    moment = 4.2   # the voice says the year and the screen shows it lit
    complete, wordless = (_frame(path, moment) for path in (
        job["output"], project.work / "review" / "previews" / "independence.mp4"))
    box = ready.direction["scenes"][0]["layout"]
    report = json.loads((project.work / "reel_v1.editorial.json").read_text(encoding="utf-8"))
    captions = [entry for entry in report["boxes"] if entry["layer"] == "text"]
    assert len(captions) == len(ready.words), diagnostic("El video perdió subtítulos.", "Sin audio no se seguiría.", FIX)
    caption = next(entry for entry in captions if entry["start"] <= moment < entry["end"])

    def bright(picture, place):
        part = picture[place["y"]:place["y"] + place["height"], place["x"]:place["x"] + place["width"]]
        return (part.min(axis=2) > 200).mean()
    assert bright(complete, caption) > .1 > .01 > bright(wordless, caption), diagnostic(
        "Los subtítulos no están donde corresponde.", "El diagnóstico va sin palabras y la entrega, con ellas.", FIX)
    for name, picture in (("la entrega", complete), ("el diagnóstico", wordless)):
        lit = (abs(picture - (255, 213, 74)).max(axis=2) < 40).sum()
        assert bright(picture, box) > .5 and lit > 500, diagnostic(
            f"A {name} le falta la pantalla o el dato resaltado.", "Se perdería lo que hay que entender.", FIX)


def test_the_check_measures_where_the_renderer_draws(piece):
    """The box of the plan is the box of the frame, and no caption or title touches it."""
    folder, project, write = piece
    ready = read_draft(folder, write(scene(), hook=("El dato que falta", "para cotizar")))
    job = {**prepare_job(ready, project.work, {"path": None, "reason": "Prueba"}), "output": str(project.work / "reel_v1.mp4")}
    invoke(job, "ekia", folder)
    box = ready.direction["scenes"][0]["layout"]
    paper = (_frame(job["output"], 2.2)[:1300].min(axis=2) > 235)
    paper[:470] = False   # the title
    rows, columns = np.flatnonzero(paper.sum(axis=1) > 300), np.flatnonzero(paper.sum(axis=0) > 100)
    seen = (columns[0], rows[0], columns[-1] + 1, rows[-1] + 1)
    planned_box = (box["x"], box["y"], box["x"] + box["width"], box["y"] + box["height"])
    assert max(abs(first - second) for first, second in zip(seen, planned_box)) <= 12, diagnostic(
        f"Se calculó {planned_box} y se dibujó {tuple(map(int, seen))}.", "El control aprobaría otra composición.", FIX)
    report = json.loads((project.work / "reel_v1.editorial.json").read_text(encoding="utf-8"))
    assert in_safe_area(box, *VERTICAL) and not any(boxes_overlap(box, entry) for entry in report["boxes"]), diagnostic(
        "Una letra pisa la pantalla.", "La consulta no se leería.", FIX)


def test_reading_includes_the_contact_when_the_voice_points_to_it():
    contact = "María de los Ángeles Fernández González"
    case = {**CASE, "values": {"nombre": contact}}
    request = scene(phrase="nombre", component="message", shows={"nombre": "nombre"},
                    screen={"channel": "instagram", "name": "{nombre}", "text": "¿Turno?"})
    words = [{"word": "nombre", "start": 0., "end": .56}]
    ready = resolve({"auto": case}, [request], words, .56, {})
    settle(ready, [], words, .56)
    assert ready[0]["reading"]["needs"] >= len(contact) / composition.READING_SPEED, diagnostic(
        "Se contó solo la pregunta.", "El nombre se iría antes de poder leerlo.", FIX)
    assert list(reading_notices(ready, "ekia")), diagnostic(
        "Falta el aviso de lectura.", "El turno no deja tiempo para identificar al contacto.", FIX)
