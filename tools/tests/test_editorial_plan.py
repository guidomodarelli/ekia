"""Decisiones observables del plan de edición, sin depender de un motor de video."""
import pytest

from editorial.plan import build_plan


def transcript(sentence, step=0.4):
    return [{"word": word, "start": i * step, "end": (i + 1) * step}
            for i, word in enumerate(sentence.split())]


def layer(plan, name):
    return [event for event in plan if event["layer"] == name]


def check(condition, detail):
    assert condition, (f"ERROR: {detail} POR QUÉ: el plan dirige el render de todos los estilos. "
                       "CÓMO: corregí tools/editorial/plan.py y repetí pytest tests/test_editorial_plan.py.")


def test_voice_timing_and_four_layers():
    words = transcript("El error cuesta tiempo.")
    plan = build_plan(words, 2, {})
    check({event["layer"] for event in plan} == {"text", "camera", "graphic", "sfx"}, "Faltan capas.")
    check([event["start"] for event in plan] == sorted(event["start"] for event in plan), "Plan desordenado.")
    check([(event["word_index"], event["start"], event["end"]) for event in layer(plan, "text")] ==
          [(i, word["start"], word["end"]) for i, word in enumerate(words)], "Se corrieron los subtítulos.")
    for event in plan:
        check(0 <= event["start"] < event["end"] <= 2 and 0 < event["strength"] <= 1 and event["reason"],
              "Evento fuera de rango o sin intención.")


def test_silent_hook():
    plan = build_plan([], 1, {"hook": ["¡Atención!"]})
    check({event["layer"] for event in plan} == {"text", "camera", "graphic", "sfx"} and
          all(event["word_index"] == -1 for event in plan), "Un título sin voz necesita las cuatro capas.")
    check(layer(plan, "text")[0]["kind"] == "hook", "El gancho se confundió con voz.")


def test_missing_text_requires_a_title():
    with pytest.raises(ValueError, match="hook"):
        build_plan([], 1, {})


@pytest.mark.parametrize("sentence,index,symbol,sound", [
    ("El error sale caro.", 1, "cross", "impact"),
    ("¡Ya funciona!", 1, "check", "pop"),
    ("Y ahora probá esto.", 2, "arrow", "whoosh"),
    ("Cuesta 200 euros.", 1, "underline", "click"),
    ("El *planeta* en peligro.", 1, "underline", "click"),
    ("La respuesta no funciona.", 2, "underline", "click"),
])
def test_selection_respects_meaning(sentence, index, symbol, sound):
    words = transcript(sentence)
    plan = build_plan(words, 2.5, {})
    for name, expected in (("graphic", symbol), ("sfx", sound), ("text", "emphasis")):
        selected = [event for event in layer(plan, name) if event["kind"] == expected]
        check(len(selected) == 1 and selected[0]["word_index"] == index, f"Acento incorrecto en {name}.")
        check(selected[0]["start"] == words[index]["start"], "El acento se despegó de la palabra.")


def test_change_focus_on_new_phrase_and_avoid_repetition():
    words = transcript("Un error. Otro error. El proceso ya funciona.", 0.5)
    plan = build_plan(words, 5, {})
    check([event["kind"] for event in layer(plan, "graphic")] == ["cross", "check"],
          "Se repitió el gráfico anterior o se omitió el resultado.")
    check([event["kind"] for event in layer(plan, "camera")] == ["push", "pull"],
          "Se repitió el movimiento de cámara.")


def test_punctuation_free_transcript_can_still_have_several_ideas():
    words = transcript("El error aparece cuando hacemos una nueva copia pero esto ya funciona", 0.5)
    plan = build_plan(words, 7, {})
    check([event["kind"] for event in layer(plan, "graphic")] == ["cross", "check"],
          "El reconocimiento sin puntuación ocultó un cambio de idea.")


def test_directing_a_phrase_overrides_automatic_anchors_and_keeps_a_rest():
    words = transcript("El error cuesta tiempo. La solución es simple.", 0.6)
    cfg = {"editorial": {"cues": [
        {"word_index": 1, "intent": "rest"},
        {"word_index": 7, "intent": "action", "reason": "Mostrar el botón de la demo"},
    ]}}
    plan = build_plan(words, 6, cfg)
    check([(event["word_index"], event["kind"], event["reason"]) for event in layer(plan, "graphic")] ==
          [(7, "arrow", "Mostrar el botón de la demo")], "Se perdió el silencio o la indicación de la edición.")
    check(len(layer(plan, "text")) == len(words), "Desaparecieron subtítulos al dejar respirar una frase.")


def test_style_then_profile_then_piece():
    words = transcript("A. B. C.", 3)
    cfg = {"editorial": {"style": {"strength": 0.25, "gap": 5},
                         "profile": {"strength": 0.55},
                         "cues": [{"word_index": 2, "intent": "result", "strength": 0.75}]}}
    plan = build_plan(words, 9, cfg)
    check([event["strength"] for event in layer(plan, "sfx")] == [0.55, 0.75],
          "Se ignoró la separación del estilo, la intensidad de la persona o el ajuste puntual.")


def test_horizontal_has_more_room_for_a_reaction():
    words = transcript("Un error. Un resultado.", 1.5)
    horizontal = build_plan(words, 7, {"format": "horizontal"})
    vertical = build_plan(words, 7, {"format": "vertical"})
    check(len(layer(horizontal, "camera")) < len(layer(vertical, "camera")), "La cadencia ignoró el formato.")


def test_phrase_emotion_changes_motion_time_and_intensity():
    words = transcript("Uno. Dos.", 4)
    cfg = {"editorial": {"emotion": "calm", "cues": [{"word_index": 1, "intent": "focus", "emotion": "urgent"}]}}
    plan = build_plan(words, 8, cfg)
    first, second = layer(plan, "camera")
    check(first["strength"] < second["strength"] and first["end"] < 4 and
          first["end"] > second["end"] - second["start"], "No se adaptó el movimiento al cambio de emoción.")


def test_prioritize_a_directed_anchor_over_nearby_auto_suggestion():
    words = transcript("Error. Atención.", 0.55)
    plan = build_plan(words, 2, {"editorial": {"cues": [{"word_index": 1, "intent": "focus"}]}})
    check([event["word_index"] for event in layer(plan, "graphic")] == [1], "El plan automático desplazó el pedido.")


@pytest.mark.parametrize("editorial,key", [
    ({"profile": {"strength": 1.3}}, "strength"),
    ({"style": {"gap": -1}}, "gap"),
    ({"emotion": "inexistente"}, "emotion"),
    ({"cues": [{"word_index": 99, "intent": "result"}]}, "word_index"),
    ({"cues": [{"word_index": -1, "intent": "focus"}]}, "word_index"),
    ({"cues": [{"word_index": 1, "intent": "nada"}]}, "intent"),
    ({"cues": [{"word_index": 1, "intent": "action", "reason": ""}]}, "reason"),
    ({"cues": [{"word_index": 1, "intent": "rest"}]}, "rest"),
    ({"cues": [{"word_index": 0, "intent": "action"}, {"word_index": 1, "intent": "result"}]}, "gap"),
    ({"cues": [{"word_index": 1, "intent": "result"}, {"word_index": 1, "intent": "result"}]}, "word_index"),
])
def test_reject_invalid_direction(editorial, key):
    with pytest.raises(ValueError, match=key):
        build_plan(transcript("El resultado."), 1, {"editorial": editorial})


@pytest.mark.parametrize("start,end", [(-1, 0.3), (1.1, 1.4), (0.5, 0.5), (0.5, 1.9)])
def test_reject_invalid_timing(start, end):
    with pytest.raises(ValueError, match="words"):
        build_plan([{"word": "Uno", "start": start, "end": end}], 1, {})


def test_close_last_subtitle_at_end_of_video():
    plan = build_plan(transcript("Un resultado."), 0.7, {})
    check(layer(plan, "text")[-1]["end"] == 0.7, "El último subtítulo excedió la duración del video.")


def test_camera_sets_up_accent_before_graphic_and_sound():
    plan = build_plan(transcript("Acá hay un error."), 3, {})
    check(layer(plan, "camera")[0]["start"] < layer(plan, "graphic")[0]["start"],
          "Se dispararon todas las animaciones en el mismo cuadro.")


def test_last_frame_anchor_preserves_complete_movement_and_sound():
    plan = build_plan(transcript("¡Hay solución!"), 0.41, {})
    graphic, sound = layer(plan, "graphic")[0], layer(plan, "sfx")[0]
    check(graphic["end"] - graphic["start"] >= 0.3 and graphic["start"] == sound["start"],
          "El acento final se cortó antes de poder leerse o se despegó del sonido.")
    check(all(0 <= event["start"] < event["end"] <= 0.41 for event in plan), "El plan desbordó el video.")


def test_do_not_repeat_identical_suggestion_on_consecutive_phrases():
    plan = build_plan(transcript("Café. Leche. Agua.", 3), 10, {})
    check(len(layer(plan, "graphic")) == 2 and len(layer(plan, "sfx")) == 2, "El plan se volvió mecánico.")
    check(len(layer(plan, "camera")) == 3, "Se perdió el cambio de plano intermedio.")


def test_calm_camera_near_end_leaves_room_for_next_accent():
    words = transcript("Uno. Listo.", 1.5)
    words[-1]["end"] = 1.52
    plan = build_plan(words, 1.52,
                      {"editorial": {"emotion": "calm", "profile": {"gap": 1.5}}})
    first, second = layer(plan, "camera")
    check(first["end"] <= second["start"] and second["end"] - second["start"] >= 0.3,
          "La cámara del primer acento ocupó el tiempo del último.")


def test_honor_profile_strength_on_the_hook_without_voice():
    plan = build_plan([], 1.7, {"hook": ["Demostración"], "editorial": {"profile": {"strength": 0.35}}})
    check(layer(plan, "text")[0]["strength"] == 0.35, "Se ignoró la intensidad del perfil en el gancho.")


@pytest.mark.parametrize("sentence", [
    "No es correcto", "No hay peligro", "¿Funciona?", "Si funciona, avisame",
    "Si no está listo, esperá", "No es un error", "El resultado es un error",
    "Funciona, mejor dicho, falla", "Funciona, pero falla a veces", "Hay un error, digo una solución",
    "Funciona, me corrijo, dejó de andar", "Funciona, rectifico, dejó de andar", "Quizá sea correcto",
])
def test_do_not_assign_a_verdict_to_uncertain_speech(sentence):
    plan = build_plan(transcript(sentence), 6, {})
    check([event["kind"] for event in layer(plan, "sfx")] == ["click"],
          "Se oyó una celebración o advertencia en una frase ambigua.")
    check([event["kind"] for event in layer(plan, "graphic")] == ["underline"],
          "Se mostró un juicio de valor en una frase ambigua.")


def test_piece_controls_both_intensity_and_gap():
    cfg = {"editorial": {"style": {"gap": 1.5}, "profile": {"strength": 0.8, "gap": 2},
                         "strength": 0.35, "gap": 4}}
    plan = build_plan(transcript("Uno. Dos. Tres.", 2.5), 8, cfg)
    check([(event["word_index"], event["strength"]) for event in layer(plan, "camera")] ==
          [(0, 0.35), (2, 0.35)], "La configuración de la pieza debe prevalecer sobre perfil y estilo.")


@pytest.mark.parametrize("words,cfg,key", [
    ([None], {}, "words"),
    (None, {}, "words"),
    ({}, {}, "words"),
    ([], None, "config"),
    ([], {"hook": [None]}, "hook"),
    ([], {"hook": "Título"}, "hook"),
    ([], {"hook": ["Título"], "format": []}, "format"),
    ([], {"hook": ["Título"], "editorial": {"emotion": {}}}, "emotion"),
    ([], {"hook": ["Título"], "editorial": {"gap": 0}}, "gap"),
    ([], {"hook": ["Título"], "editorial": {"profile": {"gap": 3}, "style": {"gap": -1}}}, "gap"),
])
def test_invalid_input_has_an_actionable_failure(words, cfg, key):
    with pytest.raises(ValueError, match=key):
        build_plan(words, 1, cfg)
