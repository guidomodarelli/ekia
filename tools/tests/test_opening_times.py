"""The first seconds of an opening: what is heard and seen, when the proposal appears and which clock says so."""
import json
import os
from pathlib import Path
import subprocess
import sys

import pytest

import preproduction
from diagnostics import diagnostic
from editorial.opening_times import OpeningTimesError, opening_times
from test_preproduction_recording_command import FakeReloop

TOOL = Path(__file__).resolve().parents[1] / "preproduction.py"
SCRIPT_ID = "20261229-190000"
PACE = 2.0
LONG = ("La hora está en la foto. Yo la busqué en el correo, en el chat, en la agenda, en dos planillas y en un cuaderno "
        "antes de abrirla, y recién ahí entendí que la tenía desde el primer día.")
SCRIPT = {
    "id": SCRIPT_ID, "titulo": "La hora de la foto", "forma": "demo", "editado": 1,
    "ganchos": [{"dice": LONG, "placa": "Está en la <em>foto</em>", "tomas": [{"accion": "Señalá la hora."}]}],
    "variantes": [{"dice": "¿Dónde quedó la hora?", "placa": "¿Dónde?"}],
    "partes": [{"texto": "Abrí los detalles de la imagen.", "pantalla": "Detalles", "tomas": [{"accion": "Abrí el menú."}]},
               {"texto": "Ahí figura la hora exacta en que se sacó.", "pantalla": "21:40"}],
    "cierre": "Guardalo para la próxima.",
}
MIXED = diagnostic("La medición no dice de dónde sale o mezcla dos relojes.",
                   "Una estimación presentada como voz real lleva a cortar o reescribir por un dato inventado.",
                   "Revisá opening_times en tools/editorial/opening_times.py.")

SHOWN = diagnostic("El informe no muestra lo que se oye o se ve en ese segundo.",
                   "Con otro momento u otra frase se corrige una parte del guion que estaba bien.",
                   "Revisá opening_times en tools/editorial/opening_times.py y show_opening en tools/preproduction.py.")


def spoken(text, *, start=0.0, each=0.25):
    return [{"word": word, "start": round(start + index * each, 3), "end": round(start + (index + 1) * each, 3)}
            for index, word in enumerate(text.split())]


def first(**options):
    return opening_times(SCRIPT, SCRIPT["ganchos"][0], PACE, **options)


def test_it_says_what_is_heard_and_seen_at_one_three_and_six_seconds():
    timed = first(value="está en la foto")
    assert [moment["heard"] for moment in timed["moments"]] == [
        "La hora", "La hora está en la foto.", "La hora está en la foto. Yo la busqué en el correo,"], SHOWN
    assert {(moment["card"], moment["action"]) for moment in timed["moments"]} == {("Está en la foto", "Señalá la hora.")}, SHOWN
    assert (timed["source"], timed["value"]) == ("estimated", {"quote": "está en la foto", "at": 1.0}), MIXED


def test_after_a_short_opening_the_body_is_already_heard_and_seen():
    moments = opening_times(SCRIPT, SCRIPT["variantes"][0], PACE)["moments"]
    assert [moment["card"] for moment in moments] == ["¿Dónde?", "Detalles", "21:40"], SHOWN
    assert moments[1]["heard"] == "¿Dónde quedó la hora? Abrí los", SHOWN
    assert moments[1]["action"] == "Abrí el menú.", SHOWN


def test_a_long_opening_that_gives_value_early_only_moves_with_the_place_of_the_value():
    early = first(value="La hora está en la foto")
    late = first(value="la tenía desde el primer día")
    assert early["words"] == late["words"] > 30, SHOWN
    assert (early["value"]["at"], early["seconds"]) == (0, 19.5), SHOWN
    assert late["value"]["at"] == 16.5, SHOWN


def test_a_take_measures_the_voice_from_the_first_word_of_that_opening():
    take = [*spoken("Probando sonido dale", start=0.4), *spoken(LONG, start=5, each=0.2)]
    timed = first(value="está en la foto", take=take)
    assert (timed["source"], timed["value"]["at"], timed["seconds"]) == ("measured", 0.4, 7.8), MIXED
    assert timed["moments"][0]["heard"] == "La hora está en la", SHOWN


def test_pauses_count_in_the_voice_and_not_in_the_estimate():
    take = [*spoken("La hora"), *spoken(LONG.removeprefix("La hora "), start=4)]
    timed = first(value="está en la foto", take=take)
    assert timed["value"]["at"] == 4, SHOWN
    assert timed["moments"][1]["heard"] == "La hora", SHOWN
    assert first(value="está en la foto")["value"]["at"] == 1, SHOWN


def test_a_take_with_a_changed_word_still_matches_and_a_skipped_proposal_has_no_time():
    changed = first(value="está en la foto", take=spoken(LONG.replace("busqué", "miré")))
    assert changed["value"]["at"] == 0.5, SHOWN
    skipped = first(value="en un cuaderno", take=spoken(LONG.replace(" y en un cuaderno", "")))
    assert skipped["value"] == {"quote": "en un cuaderno", "at": None}, MIXED
    started = first(value="en un cuaderno", take=spoken(LONG.replace("en un cuaderno", "en el auto")))
    assert started["value"] == {"quote": "en un cuaderno", "at": None}, MIXED


def test_camera_instructions_and_delivery_notes_do_not_take_time():
    opening = {**SCRIPT["ganchos"][0], "dice": f"[mirá a cámara] {LONG}",
               "como_decirlo": "Bajá la voz en la última frase."}
    for take in (None, spoken(LONG)):
        assert opening_times(SCRIPT, opening, PACE, value="está en la foto", take=take) == first(
            value="está en la foto", take=take), MIXED

    with pytest.raises(OpeningTimesError, match="palabras exactas"):
        opening_times(SCRIPT, opening, PACE, value="mirá a cámara")


def test_the_save_summary_uses_the_same_spoken_words_as_the_opening_report(capsys):
    opening = {"dice": "[mirá a cámara] Abrí la foto."}
    script = {"ganchos": [opening], "partes": [{"texto": "[nota: señalá el menú] Buscá la hora."}],
              "cierre": "[pausa] Guardalo."}

    preproduction.print_script_times(script, PACE, "Guion guardado", "Listo")

    summary = capsys.readouterr().out
    assert "7 palabras" in summary, MIXED
    assert "G1 · apertura ≈ 1,5 s" in summary, MIXED


def test_literal_brackets_and_quoted_camera_words_are_spoken():
    line = 'Copiá el texto «[mirá a cámara]» en la columna [N].'
    opening = {**SCRIPT["ganchos"][0], "dice": line}
    timed = opening_times(SCRIPT, opening, PACE, value="en la columna", take=spoken(line))
    assert (timed["words"], timed["seconds"]) == (10, 2.5), MIXED
    assert timed["value"]["at"] == 1.5, SHOWN


def test_a_literal_direction_quote_can_be_selected_and_timed():
    literal = "[mirá a cámara]"
    line = f"Copiá el texto «{literal}» en la columna [N]."
    opening = {**SCRIPT["ganchos"][0], "dice": line}
    script = {**SCRIPT, "ganchos": [opening]}
    assert preproduction.values_by_opening(script, [literal]) == [literal, None], SHOWN
    for take in (None, spoken(line)):
        timed = opening_times(script, opening, PACE, value=literal, take=take)
        assert timed["value"] == {"quote": literal, "at": 0.75 if take else 1.5}, SHOWN

    direction = {**opening, "dice": f"{literal} Abrí la foto."}
    with pytest.raises(OpeningTimesError, match="palabras exactas"):
        opening_times(script, direction, PACE, value=literal)


def test_measured_count_pace_and_pauses_use_only_the_opening_in_the_take():
    trimmed = LONG.replace(" y en un cuaderno", "")
    beginning, ending = trimmed.split(" Yo ", 1)
    take = [*spoken("Probando sonido", start=1), *spoken(beginning, start=5),
            *spoken(f"Yo {ending} {SCRIPT['partes'][0]['texto']}", start=8)]
    timed = first(take=take)
    assert (timed["words"], timed["seconds"], timed["pace"]) == (35, 10.25, 3.41), MIXED
    assert timed["pauses"] == [{"start": 1.5, "end": 3.0}], MIXED
    assert first()["pauses"] is None, MIXED


def test_a_take_does_not_place_the_later_lines_with_the_estimated_pace():
    body = " ".join(part["texto"] for part in SCRIPT["partes"])
    take = spoken(f"¿Dónde quedó la hora? {body}", each=1.0)
    moments = opening_times(SCRIPT, SCRIPT["variantes"][0], PACE, take=take)["moments"]
    assert [moment["card"] for moment in moments] == ["¿Dónde?", "¿Dónde?", "Detalles"], MIXED
    quick = opening_times(SCRIPT, SCRIPT["variantes"][0], PACE, take=spoken(f"¿Dónde quedó la hora? {body}"))["moments"]
    assert [moment["card"] for moment in quick] == ["Detalles", "Detalles", "Detalles"], MIXED


def test_a_changed_ending_still_belongs_to_the_opening():
    said = LONG.rsplit(" ", 1)[0]
    body = " ".join(part["texto"] for part in SCRIPT["partes"])
    whole = first(take=spoken(f"{LONG} {body}"))["seconds"]
    assert first(take=spoken(f"{said} ayer {body}"))["seconds"] == whole, SHOWN
    assert first(take=spoken(f"{said} ayer"))["seconds"] == whole, SHOWN
    assert first(take=spoken(f"{LONG} ayer nomás {body}"))["seconds"] == whole + 0.5, SHOWN
    assert first(take=spoken(f"{said} {body}"))["seconds"] == whole - 0.25, SHOWN


@pytest.mark.parametrize("take", [[], spoken("Hoy la lluvia no paró en todo el día y salimos igual.")])
def test_a_take_of_something_else_is_refused_instead_of_estimated(take):
    with pytest.raises(OpeningTimesError, match="La toma no dice esta apertura"):
        first(take=take)


def test_a_phrase_that_is_not_in_the_opening_is_refused():
    with pytest.raises(OpeningTimesError, match="palabras exactas"):
        first(value="el mejor truco")


@pytest.fixture
def service(tmp_path):
    boundary = FakeReloop(SCRIPT, pace={"valor": PACE, "fuente": "tu última toma"})
    try:
        yield boundary
    finally:
        boundary.stop()


def run(tmp_path, service, *arguments):
    result = subprocess.run([sys.executable, str(TOOL), "opening", SCRIPT_ID, *arguments], cwd=tmp_path, text=True,
                            capture_output=True, encoding="utf-8", timeout=15,
                            env={**os.environ, "RELOOP_URL": service.url, "EKIA_HOME": str(tmp_path), "NO_COLOR": "1"})
    assert {method for method, *_ in service.requests} <= {"GET"}, "ERROR: medir una apertura modificó el guion."
    return result


def test_the_command_names_its_clock_and_gives_each_opening_its_phrase(tmp_path, service):
    shown = run(tmp_path, service, "--value", "está en la foto", "--value", "Dónde quedó")
    assert shown.returncode == 0, shown.stderr
    assert "estimado sin pausas con 2,00 palabras por segundo, tu última toma" in shown.stdout, MIXED
    assert "G1 · apertura ≈ 19,5 s · propuesta a los 1,0 s" in shown.stdout, SHOWN
    assert "G2 · apertura ≈ 2,0 s · propuesta a los 0,0 s" in shown.stdout, SHOWN
    assert "1 s · se oye «La hora» · se ve placa «Está en la foto» · Señalá la hora." in shown.stdout, SHOWN


def test_the_command_measures_a_take_and_never_estimates_the_opening_it_lacks(tmp_path, service):
    (tmp_path / "toma.words.json").write_text(json.dumps(spoken(LONG)), encoding="utf-8")
    shown = run(tmp_path, service, "--take", "toma.words.json", "--value", "está en la foto")
    assert shown.returncode == 0, shown.stderr
    assert "medido en la voz de toma.words.json" in shown.stdout, SHOWN
    assert "G1 · apertura 9,8 s · propuesta a los 0,5 s" in shown.stdout, shown.stdout
    assert "G2 · La toma no dice esta apertura." in shown.stdout, MIXED
    report = json.loads(run(tmp_path, service, "--take", "toma.words.json", "--json").stdout)
    assert report["take"] == "toma.words.json", SHOWN
    assert report["openings"][0]["pace"] == 4.0, MIXED
    assert "39 palabras · 4,00 palabras por segundo" in shown.stdout, MIXED
    assert [opening.get("source") for opening in report["openings"]] == ["measured", None], SHOWN


@pytest.mark.parametrize(("said", "measured"), [
    ("Compará la fecha del documento.", [2]),
    ("Compará la firma del documento.", []),
    ("Compará la hora del documento. Compará la fecha del documento.", []),
    ("Compará la firma del documento. Compará la fecha del documento.", []),
])
def test_a_take_is_never_assigned_to_two_similar_openings(tmp_path, said, measured):
    script = {**SCRIPT, "ganchos": [{"dice": "[pausa] Compará la hora del documento."}],
              "variantes": [{"dice": "Compará la fecha del documento."}]}
    service = FakeReloop(script, pace={"valor": PACE, "fuente": "prueba"})
    try:
        (tmp_path / "toma.words.json").write_text(json.dumps(spoken(said)), encoding="utf-8")
        completed = run(tmp_path, service, "--take", "toma.words.json", "--language", "es-AR", "--json")
        assert completed.returncode == 0, completed.stderr
        report = json.loads(completed.stdout)
        rows = report["openings"]
        assert [row["opening"] for row in rows if row.get("source") == "measured"] == measured, SHOWN
        assert report["language"] == {"code": "es-AR", "source": "declared"}, SHOWN
        assert all("apertura" in row["error"] for row in rows if row["opening"] not in measured), SHOWN
        if measured:
            assert rows[1]["words"] == 5, MIXED
    finally:
        service.stop()


@pytest.mark.parametrize(("short", "long", "body", "expected"), [
    ("Compará la hora.", "Compará la hora del documento.", "Buscá la primera hoja.", [2]),
    ("Compará la hora.", "Compará la hora del documento.", "Del documento copiá el título.", []),
    ("La hora.", "Compará la hora.", "Buscá la primera hoja.", [2]),
])
def test_the_full_longer_opening_does_not_include_the_body_of_the_shorter(tmp_path, short, long, body, expected):
    script = {**SCRIPT, "ganchos": [{"dice": short}], "variantes": [{"dice": long}],
              "partes": [{"texto": body}]}
    service = FakeReloop(script, pace={"valor": PACE, "fuente": "prueba"})
    try:
        (tmp_path / "toma.words.json").write_text(json.dumps(spoken(long)), encoding="utf-8")
        completed = run(tmp_path, service, "--take", "toma.words.json", "--json")
        assert completed.returncode == 0, f"{SHOWN} {completed.stderr}"
        measured = [row["opening"] for row in json.loads(completed.stdout)["openings"]
                    if row.get("source") == "measured"]
        assert measured == expected, SHOWN
    finally:
        service.stop()


@pytest.mark.parametrize(("second", "suffix"), [
    ("Mirá el documento.", "Mirá el documento."),
    ("Mirá el documento antes de salir.", "Mirá el documento."),
    ("Mirá el documento.", "Mirá el documento. Guardá el resultado."),
])
def test_two_openings_read_in_sequence_do_not_measure_a_third(tmp_path, second, suffix):
    first = "Compará la hora."
    combined = f"Compará la hora, {suffix}"
    script = {**SCRIPT, "ganchos": [{"dice": first}],
              "variantes": [{"dice": second}, {"dice": combined}]}
    service = FakeReloop(script, pace={"valor": PACE, "fuente": "prueba"})
    try:
        (tmp_path / "toma.words.json").write_text(json.dumps(spoken(f"{first} {suffix}")), encoding="utf-8")
        completed = run(tmp_path, service, "--take", "toma.words.json", "--json")
        assert completed.returncode == 0, f"{SHOWN} {completed.stderr}"
        rows = json.loads(completed.stdout)["openings"]
        assert len(rows) == 3, SHOWN
        assert all(row.get("source") != "measured" for row in rows), SHOWN
        assert "coincide con más de una apertura" in rows[2]["error"], SHOWN
    finally:
        service.stop()


def test_the_command_records_the_declared_language_of_the_take(tmp_path, service):
    (tmp_path / "voice.words.json").write_text(json.dumps(spoken(LONG)), encoding="utf-8")
    arguments = ("--take", "voice.words.json")
    unknown = run(tmp_path, service, *arguments)
    assert "idioma sin registrar" in unknown.stdout, SHOWN
    assert json.loads(run(tmp_path, service, *arguments, "--json").stdout)["language"] is None, SHOWN
    declared = run(tmp_path, service, *arguments, "--language", "es-AR", "--json")
    assert declared.returncode == 0, declared.stderr
    report = json.loads(declared.stdout)
    assert report["language"] == {"code": "es-AR", "source": "declared"}, SHOWN
    assert report["openings"][0]["source"] == "measured", MIXED
    assert "idioma declarado es-AR" in run(tmp_path, service, *arguments, "--language", "es-AR").stdout, SHOWN


@pytest.mark.parametrize("arguments", [
    ("--language", "es"),
    ("--take", "voice.words.json", "--language", "und"),
    ("--take", "voice.words.json", "--language", "und-Latn"),
    ("--take", "voice.words.json", "--language", "zxx"),
    ("--take", "voice.words.json", "--language", "mis"),
    ("--take", "voice.words.json", "--language", "mul"),
])
def test_the_command_rejects_an_unbound_or_unknown_language(tmp_path, service, arguments):
    result = run(tmp_path, service, *arguments)
    assert result.returncode == 2 and "--language" in result.stderr, SHOWN
    assert not service.requests, "ERROR: una opción inválida inició una consulta al servidor."


def test_the_command_refuses_a_phrase_that_no_opening_says(tmp_path, service):
    shown = run(tmp_path, service, "--value", "el mejor truco")
    assert shown.returncode == 1, SHOWN
    assert "«el mejor truco» no está en ninguna apertura" in shown.stderr, SHOWN



def test_a_value_copied_with_a_direction_still_identifies_the_spoken_phrase(tmp_path):
    source = "La hora [pausa] está en la foto."
    script = {**SCRIPT, "ganchos": [{"dice": source}]}
    server = FakeReloop(script, pace={"valor": PACE, "fuente": "prueba sintética"})
    try:
        shown = run(tmp_path, server, "--value", source, "--json")
        assert shown.returncode == 0, shown.stderr
        assert json.loads(shown.stdout)["openings"][0]["value"] == {"quote": "La hora está en la foto.", "at": 0}, SHOWN
        rejected = run(tmp_path, server, "--value", "[pausa]")
        assert rejected.returncode == 1, SHOWN
        assert "ninguna apertura" in rejected.stderr, SHOWN
    finally:
        server.stop()
