"""A form, a document, a quote and a calendar carry the data of the case, and what contradicts itself is refused."""
import json

import pytest

from diagnostics import diagnostic
from director.concepts import resolve, source_notices
from director.screen_records import ACCENT, EVENT, HOUR_HEIGHT, WEEKDAYS
from director.screen_text import MAX_HEIGHT, PADDING, WIDTH
from director.screens import COMPONENTS, compose, describe, draw, resolve_screen, written_values
from test_director_screens import boxes, written

FIX = "Revisá tools/director/screen_records.py."
VALUES = {"nombre": "Cliente de ejemplo", "motivo": "Consulta por un turno", "dia": "jueves", "hora": "16 h", "fecha": "31/12/2026", "otra": "2026-12-30",
          "base": "$ 45.000", "extra": "$ 5.500,50", "total": "$ 50.500,50"}
FORM = {"name": "Pedido de turno", "fields": [{"label": "Nombre", "value": "{nombre}"}, {"label": "Día", "value": "{dia}"},
                                             {"label": "Hora", "value": "{hora}"}]}
QUOTE = {"name": "Cotización", "total": "{total}", "fields": [{"label": "Seguro", "value": "{base}"},
                                                             {"label": "Granizo", "value": "{extra}"}]}
CALENDAR = {"name": "{motivo}", "day": "{dia}", "time": "{hora}"}
DOCUMENT = {"name": "Resumen", "text": "{nombre} pide un turno.", "fields": [{"label": "Turno", "value": "{dia}, {hora}"}]}
RECORDS = {"form": FORM, "quote": QUOTE, "calendar": CALENDAR, "document": DOCUMENT}


def test_every_state_is_read_and_drawn_apart():
    for component in RECORDS:
        drawn = [draw(record(component, state=state), {}).tobytes() for state in COMPONENTS[component]]
        assert len(set(drawn)) == len(drawn), diagnostic(f"Dos estados de {component} se ven igual.", "No se distinguirían.", FIX)


def test_what_the_report_keeps_draws_the_same_screen():
    for component, changes in (("form", {}), ("quote", {}), ("calendar", {"date": "{fecha}"}), ("document", {})):
        screen = record(component, **changes)
        kept = json.loads(json.dumps(screen))
        assert draw(kept, {}).tobytes() == draw(screen, {}).tobytes(), diagnostic(
            f"{component} cambia al guardarse en el informe.", "Otro intento dibujaría otra cosa.", FIX)


def record(component, **changes):
    return resolve_screen("scenes[0]", component, {**RECORDS[component], **changes}, {"values": VALUES}, {}, {})


def shapes(sheet, color):
    return [box for _, box, *style in sheet.shapes if style[0] == color]


@pytest.mark.parametrize("weekday", range(7))
def test_the_appointment_is_under_its_day(weekday):
    name = WEEKDAYS[weekday]
    sheet = compose(record("calendar", day=name.capitalize()))
    (left, _, right, _), _ = shapes(sheet, ACCENT)
    lit = [text for text, (start, _, end, _) in boxes(sheet) if left <= start and end <= right and len(text) == 3]
    assert lit == [name[:3]], diagnostic(f"El turno del {name} marcó {lit}.", "Se leería otro día.", FIX)


@pytest.mark.parametrize("time, hour, minute", [
    ("{hora}", 16, 0), ("16:30", 16, 30), ("a las 4 de la tarde", 16, 0), ("9 h", 9, 0), ("a las 6 de la mañana", 6, 0),
    ("0:15", 0, 15), ("23 h", 23, 0), ("8 p. m.", 20, 0), ("12 h", 12, 0), ("12 a. m.", 0, 0), ("12am", 0, 0), ("12 de la noche", 0, 0), ("4pm", 16, 0), ("12:15 p. m.", 12, 15)])
def test_the_appointment_starts_at_its_hour(time, hour, minute):
    screen = record("calendar", time=time)
    sheet = compose(screen)
    (_, top, *_), = shapes(sheet, EVENT)
    row, = [middle for text, _, middle, *_ in sheet.letters if text == f"{hour}:00"]
    assert screen["clock"] == (hour, minute) and top == pytest.approx(row + minute / 60 * HOUR_HEIGHT), diagnostic(
        f"El turno de «{time}» quedó en otra hora.", "Se leería otro horario.", FIX)


def test_a_date_adds_the_numbers_of_its_week():
    sheet = compose(record("calendar", date="{fecha}"))
    text = written(sheet)
    assert "diciembre de 2026" in text and "2829303112 3".replace(" ", "") in text.replace(" ", ""), diagnostic(
        f"La semana se lee «{text}».", "El turno caería en otra fecha.", FIX)


@pytest.mark.parametrize("component, change, reason", [
    ("calendar", {"date": "{otra}"}, "el 30 de diciembre de 2026 es miércoles"), ("calendar", {"date": "31/12"}, "dato del caso"),
    ("calendar", {"day": "mañana"}, "día de la semana"), ("calendar", {"day": "jueves o viernes"}, "día de la semana"),
    ("calendar", {"time": "a las 4"}, "a la mañana o a la tarde"), ("calendar", {"time": "a la siesta"}, "hora en números"),
    ("calendar", {"time": "16 am"}, "mezcla"), ("calendar", {"time": "16:3"}, "hora en números"), ("calendar", {"time": "16:30:45"}, "hora en números"),
    ("calendar", {"time": "25 h"}, "hora en números"), ("calendar", {"time": "16:75"}, "hora en números"),
    ("quote", {"total": "$ 50.000"}, "suma otra cosa"), ("quote", {"total": None}, "total"),
    ("quote", {"fields": []}, "label y value"), ("form", {"fields": [{"label": "", "value": "{dia}"}]}, "label distinto"),
    ("form", {"fields": [{"label": "Día", "value": "{dia}"}, {"label": "dia", "value": "{hora}"}]}, "label distinto"),
    ("form", {"fields": [{"label": "Precio", "value": "{precio}"}]}, "precio"), ("form", {"channel": "web"}, "fields, name, state"),
    ("form", {"state": "read"}, "admite draft, sent"),
    ("form", {"fields": [{"label": f"Dato {number}", "value": "{nombre}"} for number in range(9)]}, "Acortalo o repartilo")])
def test_a_contradiction_says_what_to_correct(component, change, reason):
    with pytest.raises(ValueError, match=reason) as refused:
        record(component, **change)
    assert "scenes[0]" in str(refused.value), diagnostic("El error no dice qué escena es.", "Hay que buscarla.", FIX)


@pytest.mark.parametrize("change", [
    {"total": "A confirmar"}, {"total": "US$ 60"},   # another money, or no figure yet: nobody can add it up
    {"total": "$ 40.000", "fields": [{"label": "Seguro", "value": "{base}"}, {"label": "Descuento", "value": "- $ 5.000"}]}])
def test_a_quote_that_agrees_or_cannot_be_added_is_accepted(change):
    assert "Total" in written(compose(record("quote", **change))), diagnostic("Falta el total.", "No se sabría cuánto es.", FIX)


@pytest.mark.parametrize("component", RECORDS)
def test_a_record_is_read_whole_and_nothing_covers_anything(component):
    screen = record(component, name="Pedido de Maximiliano Fernández-Etchegoyen de la Santísima Trinidad")
    sheet = compose(screen)
    assert all(VALUES[name] in written(sheet) and VALUES[name] in describe(screen) for name in written_values(screen)), diagnostic(
        "Falta un dato en la pantalla o en su descripción.", "Se leería incompleto.", FIX)
    pieces = list(boxes(sheet))
    for index, (text, (left, top, right, bottom)) in enumerate(pieces):
        assert left >= PADDING and right <= WIDTH - PADDING + 1 and bottom <= sheet.height <= MAX_HEIGHT, diagnostic(
            f"«{text}» se sale de la pantalla.", "Se leería cortado.", FIX)
        for other, box in pieces[index + 1:]:
            assert right <= box[0] + 1 or box[2] <= left + 1 or bottom <= box[1] + 1 or box[3] <= top + 1, diagnostic(
                f"«{text}» tapa «{other}».", "No se leería.", FIX)


CASES = {"turno": {"concept": "un turno", "values": VALUES, "origin": "example", "identified": "Cliente de ejemplo"}}
STORY = {"case": "turno", "purpose": "Mostrar el turno", "action": "Entra", "result": "Se entiende"}
MESSAGE = {**STORY, "phrase": "te escriben el pedido", "component": "message",
           "screen": {"name": "{nombre}", "channel": "whatsapp", "text": "¿Tenés turno el {dia} a las {hora}?"}}
FILLED = {**STORY, "phrase": "nombre día y hora", "component": "form", "screen": FORM, "shows": {"dia": "día", "hora": "hora"}}
VOICE = [{"word": word, "start": index * .5, "end": index * .5 + .4}
         for index, word in enumerate("te escriben el pedido y completás nombre día y hora".split())]


def scenes(*wanted):
    return resolve(CASES, list(wanted), VOICE, 30, {})


def test_a_label_stays_when_the_voice_says_the_same_word():
    _, scene = scenes(MESSAGE, FILLED)
    text = written(compose(scene["screen"]))
    assert all(label in text for label in ("Nombre", "Día", "Hora")), diagnostic(
        f"El formulario se lee «{text}».", "No se sabría qué es cada dato.", FIX)


def test_what_a_form_copies_has_to_be_read_before():
    assert list(source_notices(scenes(MESSAGE, FILLED), CASES)) == [], diagnostic(
        "Avisó datos que ya se leyeron.", "El aviso útil se deja de leer.", "Revisá source_notices.")
    notice, = source_notices(scenes(FILLED), CASES)
    assert all(VALUES[name] in notice for name in ("nombre", "dia", "hora")), diagnostic(
        "No avisó qué datos salieron de la nada.", "El formulario se completaría solo.", "Revisá source_notices.")


def test_the_calendar_cannot_move_the_same_appointment_to_another_thursday():
    case = {"values": {**VALUES, "fecha": "18/03/2027"}}
    screen = {**CALENDAR, "date": "{fecha}"}
    original = resolve_screen("scenes[2]", "calendar", screen, case, {}, {})
    assert original["date"] == "2027-03-18" and "fecha" in written_values(original), diagnostic(
        "Se perdió la fecha del caso.", "El calendario mostraría otra semana.", FIX)
    with pytest.raises(ValueError, match="dato del caso"):
        resolve_screen("scenes[2]", "calendar", {**screen, "date": "2027-03-25"}, case, {}, {})
    assert resolve_screen("scenes[2]", "calendar", screen, case, {}, {}) == original, diagnostic(
        "No se recuperó el turno.", "Cambiaría el día al reintentar.", FIX)


def test_a_space_between_thousands_does_not_hide_a_wrong_quote():
    fields = [{"label": "Trabajo", "value": "$ 31 000"}, {"label": "Material", "value": "$ 15.000"}]
    with pytest.raises(ValueError, match="suma otra cosa"):
        record("quote", fields=fields, total="$ 45.000")
    assert record("quote", fields=fields, total="$ 46.000")["total"], diagnostic(
        "Falta el total correcto.", "No se puede leer el precio.", FIX)


def test_the_calendar_highlights_the_date_from_the_case():
    screen = record("calendar", date="{fecha}")
    assert draw(screen, {}, {"fecha": 1}).tobytes() != draw(screen, {}).tobytes(), diagnostic(
        "La fecha del turno no se ilumina.", "La voz señalaría un día sin indicarlo en el calendario.", FIX)
