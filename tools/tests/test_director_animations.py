"""A reserved animation owns its phrase, with a precise gap on each side."""
import pytest

from director.animations import reserve_animations


def test_margin_applies_to_the_entire_phrase_and_keeps_exactly_separated_stills():
    words = [{"word": word, "start": start, "end": end} for word, start, end in (
        ("Ya,", 1.2, 1.7), ("está", 1.8, 2.2), ("¡VERIFICADO!", 2.3, 2.9))]
    stills = [{"id": name, "start": start, "end": end} for name, start, end in (
        ("before", 0, .4), ("close", .5, 1.1), ("intro", 1.2, 1.7), ("near", 3, 3.6), ("after", 3.7, 4.2))]
    plan = {"inserts": stills, "decisions": []}
    reserve_animations(plan, words, ["verificado"], {item["id"] for item in stills})
    assert plan["inserts"] == [stills[0], stills[-1]], (
        "ERROR: falló la separación de la escena. POR QUÉ: alcanzar 0,8 s de distancia es suficiente. "
        "CÓMO: revisá ambos límites de la frase completa en tools/director/animations.py.")


@pytest.mark.parametrize("text, reserved", [("¡I.A.!", True), ("dÍa", False), ("verificados", False),
                                            ("sin sumar, horas", True), ("sin sumar más horas", False),
                                            ("sin sumar. Horas", False), ("inteligéncia ARTIFICIAL", True)])
def test_literal_terms_need_contiguous_whole_words_inside_one_phrase(text, reserved):
    words = [{"word": word, "start": index * .3, "end": (index+1) * .3} for index, word in enumerate(text.split())]
    plan = {"inserts": [{"id": "page", "start": 0, "end": 1}], "decisions": []}
    reserve_animations(plan, words, ["ia", "verificado", "sin sumar horas", "inteligencia artificial"], {"page"})
    assert bool(plan["inserts"]) != reserved, (
        f"ERROR: coincidencia incorrecta en {text}. POR QUÉ: solo vale la expresión completa en una frase. "
        "CÓMO: revisá la normalización y la segmentación de tools/director/animations.py.")


@pytest.mark.parametrize("initials, pause, reserved", [
    ("I.A.", 0, True), ("i.a.", 0, True), ("I.A.", .6, False), ("I.A.?", 0, False), ("IA.", 0, False),
])
def test_initials_can_start_a_term_without_changing_the_transcript(initials, pause, reserved):
    words = [{"word": "la", "start": 0, "end": .3},
             {"word": initials, "start": .3, "end": .6},
             {"word": "generativa", "start": .6 + pause, "end": 1.2 + pause}]
    plan = {"inserts": [{"id": "page", "start": 0, "end": 1}], "decisions": []}
    reserve_animations(plan, words, ["ia generativa"], {"page"})
    assert bool(plan["inserts"]) != reserved, (
        "ERROR: la sigla y el término siguiente se agruparon mal. POR QUÉ: una sigla con puntos puede continuar "
        "dentro de la frase. CÓMO: revisá la separación local en tools/director/animations.py.")
    assert words[1]["word"] == initials, (
        "ERROR: la reserva cambió la transcripción. POR QUÉ: el subtítulo debe conservar la sigla literal. "
        "CÓMO: normalizá solo la copia local en tools/director/animations.py.")
