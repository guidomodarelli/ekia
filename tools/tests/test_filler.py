"""Spare passages of a script. They name a phrase, its cost and what to try, and nobody is blocked for being slow."""
from diagnostics import diagnostic
from editorial.filler import filler_signals, signal_lines
from editorial.narrative import review_script

PACE = 2.5
FILLER = ("Hay algo fundamental para todos los que están viendo esto ahora mismo y antes de seguir con la explicación "
          "vale la pena que nos tomemos unos segundos para pensar lo importante que es prestarle atención a este tema.")
# As long as the filler, and every sentence is needed: something to read, a limit and a pause.
READING = ("Leé la hora impresa arriba a la derecha. Dice once y cuarto. Mirala un segundo más. La foto no prueba dónde "
           "estuvo el auto antes ni después. Solo ubica ese momento. Ahora buscá el mismo dato en tu comprobante.")
OPENINGS = [{"dice": "¿Qué horario muestra esta foto?"}, {"dice": "Esta foto tiene una pista. ¿La encontrás?"}]
REVIEW = {"openings": [{"answer": "time"}, {"answer": "time"}],
          "proofs": {"time": {"at": "B2", "quote": "La foto es de las once."}}}
ISSUE = diagnostic("Una señal de relleno no ayuda a corregir el guion.", "Sin frase, motivo, efecto y alternativa no se sabe qué tocar.",
                   "Revisá filler_signals en tools/editorial/filler.py.")


def script(before="", after=""):
    return {"partes": [{"texto": f"El auto estuvo en el taller de nueve a cinco. {before}".strip()},
                       {"texto": f"La foto es de las once. {after}".strip()}], "cierre": "Guardá los dos comprobantes."}


def found(document, openings=OPENINGS, review=REVIEW):
    return filler_signals(document, openings, PACE, review)


def codes(versions):
    return [[f"{signal['at']} {signal['code']}" for signal in version["signals"]] for version in versions]


def test_the_same_filler_is_found_before_and_after_the_answer():
    assert len(FILLER.split()) == 38, ISSUE
    assert codes(found(script())) == [[], []], ISSUE
    before = found(script(before=FILLER))
    assert codes(before) == [["B1 filler.delay"], ["B1 filler.delay"]], ISSUE
    # 5 words of opening, 10 of the first line and the filler, at 2.5 words per second
    assert before[0]["signals"][0]["effect"] == "La respuesta empieza a los 21,2 s. Sin este tramo, a los 6,0 s.", ISSUE
    after = found(script(after=FILLER))
    assert codes(after) == [["B2 filler.delay"], ["B2 filler.delay"]], ISSUE
    assert after[0]["signals"][0]["effect"] == "Después de la respuesta suma 15,2 s sin algo nuevo.", ISSUE
    for version in (*before, *after):
        assert all(signal["quote"] == FILLER and signal["reason"] and signal["alternative"] for signal in version["signals"]), ISSUE


def test_a_camera_direction_does_not_delay_the_answer():
    document = script(before=FILLER)
    baseline = found(document)
    annotated = [{"dice": f"[mirá a cámara] {opening['dice']}"} for opening in OPENINGS]
    assert found(document, annotated) == baseline, ISSUE


def test_filler_times_resolve_directions_before_splitting_the_dialogue():
    document = {
        "partes": [{"texto": FILLER}, {"texto": "Repetí «[mirá a cámara] Abrí la foto» en voz alta."}],
    }
    review = {**REVIEW, "proofs": {"time": {"at": "B2", "quote": "Abrí la foto"}}}
    opening = [{"dice": "[nota: respirá. Después seguí] Mirá el comprobante."}]
    signal, = found(document, opening, review)[0]["signals"]
    assert signal["quote"] == FILLER, ISSUE
    assert signal["effect"] == "La respuesta empieza a los 18,0 s. Sin este tramo, a los 2,8 s.", ISSUE
    document["partes"][1]["texto"] = "[nota: Abrí la foto. Después seguí] " + document["partes"][1]["texto"]
    assert found(document, opening, review)[0]["signals"] == [signal], ISSUE


def test_visible_comparison_symbols_do_not_hide_the_words_between_them():
    opening = [{"dice": "Si a &lt; 3 y b &gt; 2 funciona."}]
    result = found(script(before=FILLER), opening)
    assert result[0]["signals"][0]["effect"] == "La respuesta empieza a los 22,0 s. Sin este tramo, a los 6,8 s.", ISSUE


def test_a_direction_does_not_create_a_warning_about_a_late_audience():
    document = {"intencion": "vender", "cierre": "Confirmá el pedido."}
    opening = "Si vendés por WhatsApp, perdés pedidos todos los días."
    direction = "[cámara: acercate despacio hasta la pantalla del celular y quedate ahí un momento]"
    body = [{"texto": "Buscá primero el último pedido."}]
    clean = review_script(document, [{"dice": opening}], body, 3)
    assert review_script(document, [{"dice": f"{direction} {opening}"}], body, 3) == clean, ISSUE


def test_a_passage_as_long_that_must_be_read_is_not_filler():
    assert abs(len(READING.split()) - len(FILLER.split())) <= 2, ISSUE
    for document in (script(before=READING), script(after=READING)):
        assert codes(found(document)) == [[], []], ISSUE


def test_the_shared_body_is_told_once_with_its_cost_in_each_opening():
    line, = signal_lines(found(script(before=FILLER)))
    assert line.count(FILLER) == 1 and "Gancho 1: La respuesta empieza a los 21,2 s." in line, ISSUE
    assert "Gancho 2: La respuesta empieza a los 22,0 s." in line, ISSUE
    assert "Gancho" not in signal_lines(found(script(after=FILLER)))[0], ISSUE


def test_a_deliberate_greeting_is_explained_without_silencing_the_rest():
    openings = [{"dice": f"Hola a todos, {OPENINGS[0]['dice']}"}, {"dice": f"Hola a todos, {OPENINGS[1]['dice']}"}]
    document = script(before=FILLER)
    assert codes(found(document, openings)) == [["G1 filler.greeting", "B1 filler.delay"], ["G2 filler.greeting", "B1 filler.delay"]], ISSUE
    review = {**REVIEW, "decisions": {"G1 filler.greeting": "Es el saludo del personaje que habla siempre igual."}}
    assert codes(found(document, openings, review)) == [["B1 filler.delay"], ["G2 filler.greeting", "B1 filler.delay"]], ISSUE
    review["decisions"]["G2 filler.greeting"] = "OK"
    assert codes(found(document, openings, review))[1] == ["G2 filler.greeting", "B1 filler.delay"], ISSUE


def test_the_independent_reading_can_say_what_a_passage_gives():
    def read(**mark):
        entry = {"at": "B1", "quote": "nos tomemos unos segundos", **mark}
        return codes(found(script(before=FILLER), review={**REVIEW, "critique": {"map": [entry]}}))[0]

    assert read(change="emotion") == [], ISSUE
    for kept in ({"change": "none"}, {"change": "emotion", "quote": "el auto estuvo"}, {"change": "emotion", "at": "B2"}):
        assert read(**kept) == ["B1 filler.delay"], ISSUE


def test_a_repetition_is_not_a_change_of_mind_an_answer_or_another_figure():
    def body(first, second):
        return codes(found({"partes": [{"texto": first}, {"texto": second}]}, OPENINGS[:1], None))[0]

    said = "Anotá siempre el horario exacto del comprobante."
    assert body(said, "Siempre anotá el horario exacto del comprobante impreso.") == ["B2 filler.repetition"], ISSUE
    for second in ("Nunca anotes siempre el horario exacto del comprobante.", "¿Anotá siempre el horario exacto del comprobante?",
                   "Mostrá la foto del taller cerrado."):
        assert body(said, second) == [], second
    assert body("El turno completo del taller tarda 30 minutos.", "El turno completo del taller tarda 40 minutos.") == [], ISSUE


def test_many_things_at_once_and_two_openings_alike_are_named():
    document = {"partes": [{"texto": "Sirve para fotos, turnos, mensajes, presupuestos, multas y recordatorios."}]}
    assert codes(found(document, OPENINGS, None)) == [["B1 filler.concepts"], ["B1 filler.concepts"]], ISSUE
    twins = [{"dice": "¿Qué horario muestra esta foto del estacionamiento?"},
             {"dice": "¿Qué horario muestra la foto del estacionamiento?"}]
    assert codes(found(script(), twins)) == [[], ["G2 filler.variant"]], ISSUE


def test_comparing_openings_uses_the_dialogue_and_ignores_camera_directions():
    direction = "[cámara: acercate despacio hasta la pantalla del celular mientras aparece el documento]"
    different = [{"dice": f"{direction} ¿Perdés turnos?"}, {"dice": f"{direction} Buscá la hora."}]
    assert codes(found(script(), different)) == [[], []], ISSUE

    twins = [{"dice": f"{direction} ¿Qué horario muestra esta foto del estacionamiento?"},
             {"dice": "¿Qué horario muestra la foto del estacionamiento?"}]
    assert codes(found(script(), twins)) == [[], ["G2 filler.variant"]], ISSUE


def test_a_limit_a_figure_or_a_single_transition_is_kept():
    for text in ("Antes de seguir, este tema no sirve para una moto.", "Antes de seguir, este video dura 30 segundos.",
                 "Antes de seguir, mirá la hora."):
        assert codes(found(script(before=text))) == [[], []], text


def test_an_image_nobody_planned_yet_is_left_open():
    signal = found(script(before=FILLER))[0]["signals"][0]
    assert "Todavía no hay una toma ahí" in signal["alternative"], ISSUE
    document = script(before=FILLER)
    document["partes"][0]["tomas"] = [{"accion": "Mostrá el comprobante."}]
    assert "Todavía no hay" not in found(document)[0]["signals"][0]["alternative"], ISSUE


def test_without_a_located_answer_only_its_length_is_told():
    for review in (None, [], {"openings": "x", "proofs": 3}, {"openings": [{"answer": ["time"]}]},
                   {**REVIEW, "proofs": {"time": {"at": "B2", "quote": "otra cosa"}}}):
        assert found(script(before=FILLER), review=review)[0]["signals"][0]["effect"] == "Ocupa 15,2 s.", ISSUE
