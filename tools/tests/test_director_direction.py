"""Exercise the semantic direction with the real engine planner."""
import json

import pytest

from director.direction import direct
from director.schema import parse_answer
from editorial.plan import build_plan


def check(condition, detail):
    assert condition, (f"ERROR: {detail} POR QUÉ: la dirección automática llega al video sin aprobación previa. "
                       "CÓMO: revisá tools/director/direction.py y repetí pytest tests/test_director_direction.py.")


class RecordedReplies:
    """Fixed inference replies, parsed against the same schema as the local model."""

    def __init__(self, *replies):
        self.replies = [reply.copy() for reply in replies]

    def ask(self, system, prompt, schema, *, images=(), max_tokens=512):
        # The spoken title and report can be requested separately for the same story fixture.
        reply = {"hook": self.replies[0].pop("hook")} if schema["properties"].keys() == {"hook"} else self.replies.pop(0)
        return parse_answer(json.dumps(reply), schema)


def transcript(sentence, step=0.5):
    return [{"word": token, "start": i * step, "end": (i + 1) * step}
            for i, token in enumerate(sentence.split())]


def plan_for(words, *replies, catalog=(), preferences=None, observations=None, orientation="vertical", progress=None):
    return direct(RecordedReplies(*replies), words, words[-1]["end"] if words else 4.0,
                  observations=observations or {}, catalog=list(catalog), preferences=preferences or {},
                  orientation=orientation, progress=progress)


def story(hook="0", emotion="calm"):
    return {"summary": "Cómo ordenar los apuntes", "hook": hook, "emotion": emotion}


def test_story_opens_with_a_complete_quote_and_respects_the_voice_and_profile():
    words = transcript("Tenía dudas. Ahora entiendo.")
    result = plan_for(words, story("1"), beats((1, "focus"), (3, "result")))
    check(" ".join(result["hook"]) == "Ahora entiendo.", "El gancho inventó o cortó una frase.")
    check(result["summary"] == "Cómo ordenar los apuntes", "Falta el propósito de la edición.")
    check(result["emotion"] == "calm", "No se conservó el clima narrativo sugerido.")


def test_muted_input_can_open_with_a_title_from_the_scene():
    result = plan_for([], story("Así se mueve la luz"), observations={"visual": {"summary": "Una lámpara encendida"}})
    check(" ".join(result["hook"]) == "Así se mueve la luz", "Falta el título del video sin diálogo.")
    check(result["cues"] == [] and result["inserts"] == [], "Se inventaron marcas de voz en un video mudo.")
    check({event["layer"] for event in build_plan([], 4, result)} == {"text", "camera", "graphic", "sfx"},
          "La escena muda no se puede entregar con las cuatro capas.")


def test_opening_breaks_into_two_readable_lines_without_rewriting_the_words():
    words = transcript("Lo resolví en tres pasos sencillos.")
    result = plan_for(words, story(), beats((1, "focus")))
    check(len(result["hook"]) == 2 and " ".join(result["hook"]) == "Lo resolví en tres pasos sencillos.",
          "Una frase de 34 letras se dejaría ilegible en una sola línea.")
    check(max(map(len, result["hook"])) <= 22, "El corte del título no aprovechó las dos líneas.")


def test_unfinished_clause_cannot_be_the_title_when_a_complete_alternative_exists():
    words = transcript("El problema es... Esto lo resolví.")
    result = plan_for(words, story("0"), beats((1, "focus"), (5, "result")))
    check(" ".join(result["hook"]) == "Esto lo resolví.", "La apertura usa una frase que queda en suspenso.")


def test_invalid_shape_fails_before_consulting_the_model():
    with pytest.raises(ValueError, match="orientation"):
        plan_for(transcript("Había dudas."), story(), orientation="unknown")


def beats(*choices):
    return {f"beat_{index}": f"{intent}@{word_index}"
            for index, (word_index, intent) in enumerate(choices)}


def rendered(words, direction, preferences=None, orientation="vertical"):
    config = {"hook": direction["hook"], "format": orientation, "editorial": {
        **(preferences or {}), "cues": direction["cues"], "emotion": direction["emotion"]}}
    return build_plan(words, words[-1]["end"], config)


def test_directed_emphasis_and_expressive_pause_reach_the_renderer():
    words = transcript("Preparo los papeles. Sigo de largo. Y ahora sí.", 0.95)
    result = plan_for(words, story(), beats((0, "action"), (3, "rest"), (8, "result")))
    effects = [(event["kind"], event["word_index"]) for event in rendered(words, result) if event["layer"] == "sfx"]
    check(effects == [("whoosh", 0), ("pop", 8)], "El significado de la frase o el descanso no llegaron a la mezcla.")
    check(all(cue["reason"] and "strength" in cue for cue in result["cues"]), "Falta explicar una indicación.")
    check(bool(result["decisions"]), "El informe no explica las decisiones automáticas.")


def test_voice_wins_over_nearby_gesture_and_profile_defines_the_tone():
    words = transcript("Buscaba algo. Por fin apareció. Festejamos.", 0.5)
    profile = {"gap": 3, "strength": 0.3, "emotion": "neutral"}
    result = plan_for(words, story(), beats((0, "focus"), (4, "result"), (5, "action")),
                      observations={"voice": {"emphasis": [4]}}, preferences=profile)
    cues = [cue for cue in result["cues"] if cue["intent"] != "rest"]
    check(len(cues) == 1 and cues[0]["word_index"] == 4, "La cámara perdió la palabra que enfatizó la persona.")
    check(cues[0]["strength"] == 0.3 and result["emotion"] == "neutral", "El modelo ignoró los límites elegidos.")
    check([event["kind"] for event in rendered(words, result, profile) if event["layer"] == "graphic"] == ["check"],
          "El plan del render volvió a agregar gestos donde se decidió descansar.")


def test_whole_piece_cannot_lose_all_four_layers_if_the_model_votes_to_rest():
    words = transcript("Un día cualquiera. Nada que agregar.")
    result = plan_for(words, story(), beats((2, "rest"), (5, "rest")), observations={"voice": {"emphasis": [1]}})
    check([(cue["word_index"], cue["intent"]) for cue in result["cues"] if cue["intent"] != "rest"] == [(1, "focus")],
          "Sin sugerencias tiene que haber un acento neutro en el énfasis de la voz.")
    check({event["layer"] for event in rendered(words, result)} == {"text", "camera", "graphic", "sfx"},
          "Al descansar todas las frases se perdió una capa.")


@pytest.mark.parametrize("sentence", ["No quedó listo.", "¿Ya funciona?", "Si funciona avisame.", "Todo salió bien..."])
def test_ambiguous_claims_are_highlighted_without_issuing_a_verdict(sentence):
    words = transcript(sentence)
    result = plan_for(words, story("¿Qué pasó?" if sentence.endswith("...") else "0"), beats((1, "result")))
    check(len(result["cues"]) == 1 and result["cues"][0]["intent"] == "focus",
          "Un gesto de aprobación afirma algo incierto o incompleto.")


def asset(identifier, description, family="", kind="image", **extra):
    return {"id": identifier, "description": description, "family": family, "kind": kind, **extra}


def shots(*choices):
    return {f"plano_{index}": selected for index, selected in enumerate(choices)}


def test_selected_assets_are_timed_to_the_words_and_yes_means_illustrate():
    words = transcript("Guardé mis notas. Me sentí feliz. Hice la lista.")
    catalog = [asset("notes", "Una libreta"), asset("list", "Una lista de tareas")]
    progress = []
    result = plan_for(words, story(), beats((2, "focus"), (4, "rest"), (8, "result")),
                      shots("notes", "camera", "list"), {"clase": "literal"}, {"clase": "literal"},
                      catalog=catalog, progress=progress.append)
    check([(entry["id"], entry["start"], entry["end"]) for entry in result["inserts"]] ==
          [("notes", 0, 1.5), ("list", 3.0, 4.5)], "Los apoyos perdieron su intervalo o taparon la expresión.")
    check(all(entry["reason"] for entry in result["inserts"]) and progress, "Falta explicar la selección automática.")


def test_commas_preserve_actions_in_a_sequence_and_fill_short_camera_flashes():
    words = transcript("Abro la caja, saco todo, la cierro.")
    for word in words[3:]:
        word["start"] += 0.19
        word["end"] += 0.19
    catalog = [asset("open", "Abierta", "box"), asset("empty", "Vacía", "box"), asset("closed", "Cerrada", "box")]
    result = plan_for(words, story(), beats((2, "action")), shots("open", "empty", "closed"),
                      shots("open", "empty", "closed"), catalog=catalog)
    inserts = result["inserts"]
    check([entry["id"] for entry in inserts] == ["open", "empty", "closed"], "Las acciones quedaron agrupadas.")
    check(inserts[0]["end"] == inserts[1]["start"] == words[3]["start"],
          "Reaparece la cámara durante menos de cinco cuadros.")
    check(inserts[1]["end"] == inserts[2]["start"], "Los apoyos se solapan o cortan antes de que llegue la frase.")


@pytest.mark.parametrize("label,verdict", [
    ("contradicción", "contradiction"), ("sin_relación", "unrelated"), ("ambiguo", "uncertain")
])
def test_unconfirmed_art_is_removed_without_removing_spoken_words(label, verdict):
    words = transcript("Guardé mis notas.")
    result = plan_for(words, story(), beats((2, "focus")), shots("notes"), {"clase": label},
                      catalog=[asset("notes", "Notas")])
    check(result["inserts"] == [] and any(item.get("verdict") == verdict for item in result["decisions"]),
          "El informe no distingue la imagen descartada de la ausencia de propuestas.")
    check(len([event for event in rendered(words, result) if event["layer"] == "text"]) == len(words),
          "Se perdieron palabras al descartar una imagen.")


def test_negative_speech_cannot_turn_into_an_affirmation_even_if_the_first_review_fails():
    words = transcript("No compré el libro.")
    result = plan_for(words, story(), beats((3, "result")), shots("book"), {"clase": "literal"},
                      catalog=[asset("book", "Libro recién comprado")])
    check(not result["inserts"] and any(item.get("verdict") == "negated" for item in result["decisions"]),
          "Un objeto explícitamente negado aparece como compra realizada.")


def test_video_insert_requires_enough_frames_and_cannot_cross_a_long_pause():
    words = transcript("Veo las nubes. Sale el sol.")
    for word in words[3:]:
        word["start"] += 1
        word["end"] += 1
    catalog = [asset("sky", "Nubes", kind="video", duration=1.5), asset("sun", "Sol", kind="video", duration=0.5)]
    result = plan_for(words, story(), beats((2, "focus"), (5, "focus")), shots("sky", "sun"),
                      {"clase": "literal"}, {"clase": "literal"}, catalog=catalog)
    check([(entry["id"], entry["end"]) for entry in result["inserts"]] == [("sky", 1.5)],
          "Se extendió un clip más allá de su duración.")
    check(any(item.get("verdict") == "too_short" for item in result["decisions"]),
          "El rechazo de un clip corto no aparece en el informe.")


def test_no_external_file_can_enter_the_plan_if_the_model_suggests_a_path():
    words = transcript("Una imagen.")
    with pytest.raises(RuntimeError, match="esquema"):
        plan_for(words, story(), beats((1, "focus")), shots("../private.jpg"), catalog=[asset("safe", "Documento")])


@pytest.mark.parametrize("assets", [
    [asset("valid", "Uno"), asset("valid", "Dos")],
    [asset("camera", "Impostor")],
    [asset("", "Sin identidad")],
    [asset("bad", "Sin tipo", kind="other")],
    [asset("short", "Sin duración", kind="video")],
])
def test_catalog_requires_unique_known_resource_ids(assets):
    with pytest.raises(ValueError, match="catalog"):
        plan_for(transcript("Un proceso."), story(), beats((1, "focus")), catalog=assets)


def test_repeated_art_on_adjacent_phrases_becomes_one_continuous_insert():
    words = transcript("Vi el mapa. Lo seguí.")
    result = plan_for(words, story(), beats((2, "focus"), (4, "rest")), shots("map", "map"),
                      {"clase": "literal"}, {"clase": "acción"}, catalog=[asset("map", "Mapa")])
    check([(item["id"], item["start"], item["end"]) for item in result["inserts"]] == [("map", 0, 2.5)],
          "El mismo mapa se reinicia al cambiar de frase.")


@pytest.mark.parametrize("chosen", ["room", "camera"])
def test_a_returning_metaphor_matches_the_described_state_or_stays_on_camera(chosen):
    words = transcript("El cajón estaba lleno. Lo vacié. Repensé el método. Ahora hay lugar.")
    catalog = [asset("full", "Cajón lleno", "drawer"), asset("empty", "Cajón vacío", "drawer"),
               asset("room", "Cajón con lugar libre", "drawer"), asset("added", "Cajón con un objeto nuevo", "drawer")]
    result = plan_for(words, story(), beats((3, "warning"), (5, "focus"), (8, "rest"), (11, "result")),
                      shots("full", "empty", "camera", "camera"), shots("full", "empty"),
                      {"return_to": "3"}, {"state": chosen}, catalog=catalog)
    expected = ["full", "empty", "room"] if chosen == "room" else ["full", "empty"]
    check([entry["id"] for entry in result["inserts"]] == expected,
          "El cierre no respeta el estado verificado de la metáfora.")
    check(any(item.get("return_to") == 3 and item.get("state") == chosen for item in result["decisions"]),
          "No se registró la comprobación de continuidad.")


def test_a_video_insert_never_overruns_when_merging_a_repeated_shot():
    words = transcript("Se encendió. Siguió prendido.")
    result = plan_for(words, story(), beats((1, "focus"), (3, "rest")), shots("light", "light"),
                      {"clase": "literal"}, {"clase": "acción"},
                      catalog=[asset("light", "Bombilla", kind="video", duration=1.1)])
    check([(entry["id"], entry["end"]) for entry in result["inserts"]] == [("light", 1)],
          "Un clip demasiado corto se reinicia o se estira.")


def test_a_pause_and_a_call_to_action_do_not_replace_a_complete_opening():
    words = transcript("El problema es la demora. Comentá YA.")
    for item in words[3:]:
        item["start"] += 1
        item["end"] += 1
    result = plan_for(words, story(), beats((1, "warning"), (4, "focus"), (5, "action")))
    check(" ".join(result["hook"]) == "El problema es la demora.",
          "El título se cortó en la pausa o en el verbo de enlace.")


def test_proposed_articles_are_never_choices_for_an_accent():
    words = transcript("Ya encontré la respuesta.")
    with pytest.raises(RuntimeError, match="esquema"):
        plan_for(words, story(), beats((2, "action")))


def test_a_call_to_action_cannot_be_selected_as_the_hook():
    words = transcript("Esto me dio resultado. Comentá YA.")
    with pytest.raises(RuntimeError, match="esquema"):
        plan_for(words, story("1"), beats((1, "focus"), (4, "action")))


@pytest.mark.parametrize("sentence", ["Yo no firmé nunca.", "El contrato no está firmado.", "Receta inconclusa..."])
def test_neither_negated_nor_incomplete_shots_are_illustrated_by_a_positive_object(sentence):
    words = transcript(sentence)
    result = plan_for(words, story("¿Qué pasó?" if sentence.endswith(("nunca.", "...")) else "0"), beats((1, "focus")), shots("paper"), {"clase": "literal"},
                      catalog=[asset("paper", "Documento firmado")])
    check(not result["inserts"], "La imagen presenta una acción negada o inconclusa como un hecho.")


def test_one_illustration_cannot_return_when_the_new_state_does_not_fit_the_words():
    words = transcript("Abro la puerta. La cierro. No se rompió.")
    catalog = [asset("open", "Abierta", "door"), asset("closed", "Cerrada", "door"),
               asset("broken", "Puerta rota", "door")]
    result = plan_for(words, story(), beats((2, "action"), (4, "rest"), (7, "focus")),
                      shots("open", "closed", "camera"), shots("open", "closed"),
                      {"return_to": "2"}, {"state": "broken"}, catalog=catalog)
    check([item["id"] for item in result["inserts"]] == ["open", "closed"],
          "Una metáfora se contradice cuando vuelve en una frase negada.")


def test_missing_asset_description_has_an_actionable_failure():
    with pytest.raises(ValueError, match="catalog"):
        plan_for(transcript("Una planta."), story(), beats((1, "focus")), shots("camera"),
                 catalog=[{"id": "plant", "kind": "image"}])


def test_a_batch_of_many_clauses_preserves_its_first_and_last_words():
    words = transcript(" ".join("Un paso." for _ in range(80)), step=1.5)

    class LongSource:
        def ask(self, system, prompt, schema, *, images=(), max_tokens=512):
            choices = schema["properties"]
            if "summary" in choices:
                return story()
            check(len(choices) <= 24, "El lote exige demasiadas respuestas para el límite de contexto.")
            return {name: next(value for value in field["enum"] if value == "camera" or value.startswith("focus@"))
                    for name, field in choices.items()}

    result = direct(LongSource(), words, words[-1]["end"], observations={}, preferences={}, orientation="vertical",
                    catalog=[asset("list", "Lista de tareas")])
    check([cue["word_index"] for cue in result["cues"]] == list(range(1, 160, 2)),
          "Al cambiar de lote, la dirección apuntó a otra palabra.")
    check(len([event for event in rendered(words, result) if event["layer"] == "text"]) == len(words),
          "La dirección eliminó texto al cambiar de lote.")


def test_voice_details_and_full_signal_arrays_do_not_overflow_the_story_context():
    words = transcript("Una taza rota.")

    class ContextProbe:
        def ask(self, system, prompt, schema, *, images=(), max_tokens=512):
            check(len(prompt) < 1800, "La señal por palabra ocupa el contexto de la historia.")
            if "summary" in schema["properties"]:
                return story()
            return beats((1, "focus"))

    direct(ContextProbe(), words, 1.5,
           observations={"voice": {"pitch_hz": [250] * 1200, "levels_dbfs": [-30] * 1200, "emphasis": [1]}},
           catalog=[], preferences={}, orientation="vertical")


def test_a_negated_consequence_does_not_erase_the_action_that_was_filmed():
    words = transcript("Empujás y no se mueve.")
    result = plan_for(words, story(), beats((0, "focus")), shots("push"), {"clase": "acción"},
                      catalog=[asset("push", "Empujar un mueble")])
    check([entry["id"] for entry in result["inserts"]] == ["push"],
          "Negar el movimiento final eliminó también el gesto de empujar.")


def test_an_affirmative_resolution_is_distinct_from_its_negative_qualifier():
    words = transcript("Había un embudo. Lo despejé. Ahora fluye sin demoras.")
    catalog = [asset("full", "Tubería llena", "pipe"), asset("empty", "Tubería vacía", "pipe"),
               asset("flow", "Flujo libre", "pipe")]
    result = plan_for(words, story(), beats((2, "warning"), (4, "rest"), (6, "result")),
                      shots("full", "empty", "camera"), shots("full", "empty"),
                      {"return_to": "2"}, {"state": "flow"}, catalog=catalog)
    check([item["id"] for item in result["inserts"]] == ["full", "empty", "flow"],
          "Un complemento con sin anuló la resolución afirmativa.")


def test_a_reused_object_never_hides_a_long_pause():
    words = transcript("Miro el mapa. Miro el mapa.")
    for item in words[3:]:
        item["start"] += 2
        item["end"] += 2
    result = plan_for(words, story(), beats((2, "focus"), (5, "focus")), shots("map", "map"),
                      {"clase": "literal"}, {"clase": "literal"}, catalog=[asset("map", "Mapa")])
    check([(item["start"], item["end"]) for item in result["inserts"]] == [(0, 1.5), (3.5, 5)],
          "El mismo recurso quedó congelado sobre una pausa de la toma.")


def test_no_brief_flash_of_original_footage_when_a_video_reaches_its_last_frame():
    words = transcript("Llega el tren. Miro el mapa.")
    for item in words[3:]:
        item["start"] += 0.2
        item["end"] += 0.2
    result = plan_for(words, story(), beats((2, "focus"), (5, "focus")), shots("train", "map"),
                      {"clase": "literal"}, {"clase": "literal"},
                      catalog=[asset("train", "Tren", kind="video", duration=1.5), asset("map", "Mapa")])
    check([(entry["start"], entry["end"]) for entry in result["inserts"]] == [(0, 1.5), (1.5, 3.2)],
          "No se anticipó la imagen siguiente para cubrir el hueco entre un clip y otro plano.")


def test_opening_and_summary_cannot_be_blank_for_a_silent_video():
    with pytest.raises(RuntimeError, match="título"):
        plan_for([], story("  "), observations={"visual": {"summary": "Una puerta"}})


def test_progress_covers_each_expensive_stage_of_semantic_inference():
    words = transcript("Abrí la caja. Después la cerré.")
    progress = []
    plan_for(words, story(), beats((2, "focus"), (5, "action")), shots("first", "second"),
             {"clase": "literal"}, {"clase": "acción"},
             catalog=[asset("first", "Caja abierta"), asset("second", "Caja cerrada")], progress=progress.append)
    check(len(set(progress)) >= 4, "La selección de apoyos y su revisión dejan minutos sin progreso visible.")


@pytest.mark.parametrize("phrase", ["Y.", "Pero.", "Cuando.", "Comentá INFO.", "Seguime para más."])
def test_a_generated_hook_cannot_be_a_connector_or_a_request_for_interaction(phrase):
    with pytest.raises(RuntimeError, match="título"):
        plan_for([], story(phrase), observations={"visual": {"summary": "Una puerta"}})


def test_a_single_subframe_fragment_never_becomes_an_unrenderable_insert():
    words = [{"word": "Taza.", "start": 0.002, "end": 0.015}, {"word": "La", "start": 0.1, "end": 0.5},
             {"word": "limpié.", "start": 0.5, "end": 1.25}]
    result = plan_for(words, story(), beats((0, "focus"), (2, "result")), shots("cup", "camera"),
                      {"clase": "literal"}, catalog=[asset("cup", "Taza de café")])
    check(not result["inserts"], "Se intentó dibujar un apoyo más corto que un cuadro.")


def test_camera_rest_at_the_exact_bridge_limit_is_preserved():
    words = transcript("Elegí la primera opción. Listo.")
    words[-1].update(start=2.32, end=3.0)
    result = plan_for(words, story(), beats((2, "focus"), (4, "result")), shots("note", "tick"),
                      {"clase": "literal"}, {"clase": "literal"},
                      catalog=[asset("note", "Listado de pasos"), asset("tick", "Tilde")])
    check(result["inserts"][0]["end"] == 2, "Se tapó una pausa de ocho cuadros por redondeo del tiempo.")


def test_an_unrelated_object_cannot_cover_the_story_through_repeated_model_choices():
    words = transcript("Una idea. Otra idea. Más ideas. Cambio de tema.", 0.75)
    result = plan_for(words, story(), beats((1, "focus"), (3, "rest"), (5, "rest"), (8, "rest")),
                      shots("object", "object", "object", "object"), *[{"clase": "literal"}] * 4,
                      catalog=[asset("object", "Objeto abstracto")])
    check(sum(item["end"] - item["start"] for item in result["inserts"]) <= 5,
          "El mismo dibujo elegido en piloto automático ocupa la pieza entera.")


def test_a_rejected_insert_must_not_be_reinstated_by_the_same_family():
    words = transcript("La puerta se abrió. La cerré. Cambié de tema.")
    catalog = [asset("open", "Puerta abierta", "door"), asset("closed", "Puerta cerrada", "door"),
               asset("broken", "Puerta rota", "door")]
    result = plan_for(words, story(), beats((3, "action"), (5, "rest"), (8, "focus")),
                      shots("open", "closed", "broken"), shots("open", "closed", "camera"), {"return_to": "2"}, {"state": "broken"}, catalog=catalog)
    check([item["id"] for item in result["inserts"]] == ["open", "closed"],
          "La continuidad volvió a colocar un apoyo que la revisión había descartado.")


def test_an_opaque_file_id_can_be_chosen_and_reviewed_by_description_without_exposing_its_path():
    resource = asset("v402", "Lámpara de escritorio", kind="video", duration=2, path="unlisted/device.mp4")

    class DescriptionOnly:
        def ask(self, system, prompt, schema, *, images=(), max_tokens=512):
            check(resource["path"] not in prompt, "El modelo recibió una ruta ajena al catálogo visible.")
            fields = schema["properties"]
            if "summary" in fields:
                return story()
            if "beat_0" in fields:
                return beats((2, "action"))
            explains = resource["description"] in prompt
            if "plano_0" in fields:
                return shots("v402" if explains else "camera")
            return {"clase": "literal" if explains else "ambiguo"}

    result = direct(DescriptionOnly(), transcript("Prendo la lámpara."), 2, observations={}, catalog=[resource],
                    preferences={"purpose": "demostración"}, orientation="horizontal")
    check([item["id"] for item in result["inserts"]] == ["v402"],
          "El archivo no se pudo elegir por su descripción.")


def test_family_must_be_a_stable_identifier():
    with pytest.raises(ValueError, match="family"):
        plan_for(transcript("Una flor."), story(), beats((1, "focus")), shots("camera"),
                 catalog=[asset("flower", "Flor", family=[])])


class QuietNarrator:
    """Prefer a quiet reading unless the measured take calls for a specific accent."""

    def ask(self, system, prompt, schema, *, images=(), max_tokens=512):
        fields = schema["properties"]
        if "summary" in fields:
            return story()
        reply = {}
        for name, field in fields.items():
            choices = field["enum"]
            ordered = [entry for intent in ("rest@", "focus@") for entry in choices if entry.startswith(intent)]
            reply[name] = ordered[0]
        return parse_answer(json.dumps(reply), schema)


def spoken_cues(words, levels, gap=2.5):
    measurements = [-36.0] * len(words)
    for index, value in levels.items():
        measurements[index] = value
    voice = {"emphasis": list(levels), "levels_dbfs": measurements}
    return direct(QuietNarrator(), words, words[-1]["end"], observations={"voice": voice}, catalog=[],
                  preferences={"gap": gap}, orientation="vertical")


def test_a_quiet_proposal_keeps_the_spoken_opening_turn_and_resolution():
    words = transcript("Llovía demasiado. Una pausa. Se hizo de noche. Dejé de esperar. Volvió el sol.", 1.0)
    direction = spoken_cues(words, {0: -21, 7: -19, 12: -20, 13: -18})
    actual = [event["word_index"] for event in rendered(words, direction) if event["layer"] == "camera"]
    check(actual == [0, 7, 13], f"El plan perdió el arco de énfasis sonoros o acentuó un artículo ({actual}).")
    check([cue["intent"] for cue in direction["cues"]] == ["focus", "rest", "focus", "rest", "focus"],
          "Se perdió una pausa sin énfasis de la voz.")


def test_nearby_candidates_prioritize_the_stronger_performance_and_keep_profile_distance():
    words = transcript("Respiré hondo. Apagué la luz. Todo cambió.", 0.8)
    result = spoken_cues(words, {1: -30, 2: -20, 4: -17, 6: -16}, gap=2.5)
    actual = [cue["word_index"] for cue in result["cues"] if cue["intent"] != "rest"]
    check(actual == [2, 6], f"No se ofreció una alternativa con margen para los dos énfasis de voz ({actual}).")
    check(len([event for event in rendered(words, result) if event["layer"] == "camera"]) == 2,
          "El render perdió uno de los dos énfasis compatibles.")


def test_a_sustained_pause_has_no_forced_accent_even_with_measured_fillers():
    words = transcript("Costaba dormir. En la cocina. Al final, descansé.", 1.0)
    result = spoken_cues(words, {0: -25, 2: -22, 3: -20, 7: -23})
    actual = [cue["word_index"] for cue in result["cues"] if cue["intent"] != "rest"]
    check(actual == [0, 7], f"Una preposición o artículo desplazó el énfasis real ({actual}).")


def test_illustrating_room_for_more_never_announces_a_future_delivery_as_complete():
    words = transcript("Queda espacio para otro envío.")
    catalog = [asset("packed", "Se guardó el envío nuevo.", "shelf", "template"),
               asset("available", "Estante con espacio para un envío más.", "shelf", "template")]
    result = plan_for(words, story(), beats((1, "focus")), shots("packed"), shots("available"), catalog=catalog)
    check([item["id"] for item in result["inserts"]] == ["available"],
          "Se mostró un resultado futuro, en vez de verificar el estado frente a la alternativa.")
    check(result["inserts"][0]["reason"].endswith("Estante con espacio para un envío más."),
          "La explicación conservó el estado descartado.")


def test_the_current_object_can_have_a_different_state_or_stay_off_camera():
    words = transcript("Tengo una heladera. Saqué todo, la llené.")
    catalog = [asset("first", "Heladera con la puerta abierta.", "fridge", "template"),
               asset("empty", "Heladera vacía.", "fridge", "template"),
               asset("full", "Heladera llena.", "fridge", "template"),
               asset("vegetable", "Cajón de verdura.", "drawer", "template"),
               asset("drawer", "Un cajón vacío.", "drawer", "template")]
    result = plan_for(words, story(), beats((2, "focus"), (6, "action")),
                      shots("first", "vegetable", "drawer"), shots("camera", "empty", "full"),
                      catalog=catalog)
    check([item["id"] for item in result["inserts"]] == ["empty", "full"],
          "Se cambió de objeto al leer un verbo sin el sustantivo que introdujo la frase anterior.")


def test_final_invitation_cannot_replace_the_promised_material_with_unrelated_art():
    words = transcript("Descargá tu receta. Fijate cuánto tardás.")
    catalog = [asset("recipe", "Receta de cocina.", "recipe"),
               asset("receipt", "Factura de compra.", "receipt")]
    result = plan_for(words, story(), beats((2, "action"), (5, "focus")), shots("recipe", "receipt"),
                      {"clase": "literal"}, {"compatible": "no"}, catalog=catalog)
    check([item["id"] for item in result["inserts"]] == ["recipe"],
          "Un recurso distinto del anunciado reemplazó el material del cierre sin evidencia.")


def test_state_verification_can_keep_the_person_when_no_choice_fits():
    words = transcript("El espacio era insuficiente.")
    catalog = [asset("empty", "Cajón vacío.", "drawer", "template"),
               asset("new", "Cajón nuevo.", "drawer", "template")]
    result = plan_for(words, story(), beats((1, "warning")), shots("empty"), shots("camera"), catalog=catalog)
    check(not result["inserts"], "Si ninguna alternativa es adecuada se debe conservar la cámara.")


def test_an_opaque_return_is_decided_using_the_descriptions_of_all_states():
    catalog = [asset("project_7_c2", "Un vagón sin pasajeros.", "train"),
               asset("project_5_a3", "Tren con las puertas abiertas.", "train", kind="video", duration=2),
               asset("project_6_d2", "El vagón vuelve a llenarse.", "train")]
    class CatalogAware:
        def ask(self, system, prompt, schema, *, images=(), max_tokens=512):
            fields = schema["properties"]
            if "summary" in fields:
                return story()
            if "beat_0" in fields:
                return beats((1, "focus"), (3, "action"), (6, "rest"))
            if "plano_0" in fields:
                return shots("1", "2", "camera")
            if "match" in fields:
                return {"match": "yes"}
            if "compatible" in fields:
                return {"compatible": "sí"}
            if "option" in fields:
                return {"option": "1" if "Vagón vacío." in prompt else "2"}
            if "return_to" in fields:
                known = all(item["description"] in prompt for item in catalog)
                return {"return_to": "2" if known else "camera"}
            return {"state": "project_6_d2"}

    result = direct(CatalogAware(), transcript("Vagón vacío. Puertas abiertas. Todos volvieron adentro."), 4,
                    observations={}, catalog=catalog, preferences={}, orientation="horizontal")
    check(result["inserts"][-1]["id"] == "project_6_d2",
          "Los identificadores privados no permiten deducir el retorno sin las descripciones.")


def test_coverage_of_a_future_possibility_excludes_a_completed_event_from_the_choices():
    catalog = [asset("A", "Se entregó el documento.", "stack", "template"),
               asset("B", "Queda capacidad disponible.", "stack", "template")]
    class ResultFirst:
        def ask(self, system, prompt, schema, *, images=(), max_tokens=512):
            fields = schema["properties"]
            if "summary" in fields:
                return story()
            if "beat_0" in fields:
                return beats((1, "focus"))
            if "clase" in fields:
                return {"clase": "literal"}
            return {key: next((name for name in ("A", "B", "camera") if name in options["enum"]))
                    for key, options in fields.items()}

    result = direct(ResultFirst(), transcript("Hay capacidad para otro documento."), 3,
                    observations={}, catalog=catalog, preferences={}, orientation="vertical")
    check(result["inserts"] and result["inserts"][0]["id"] == "B",
          "El modelo todavía puede convertir capacidad en un envío concreto.")


def test_a_shared_adjective_does_not_switch_a_linked_sequence_to_another_object():
    words = transcript("Traje un equipo. Lo desarmo, lo armo de nuevo, lo enciendo.")
    catalog = [asset("off", "Equipo apagado.", "computer", "template"),
               asset("on", "Equipo de nuevo encendido.", "computer", "template"),
               asset("part", "Teclado nuevo.", "keyboard", "template"),
               asset("box", "Teclado embalado.", "keyboard", "template")]

    class LinkedShots:
        def ask(self, system, prompt, schema, *, images=(), max_tokens=512):
            fields = schema["properties"]
            if "summary" in fields:
                return story()
            if "beat_0" in fields:
                return beats((2, "focus"), (9, "action"))
            if "plano_0" in fields and len(fields["plano_0"]["enum"]) == len(catalog) + 1:
                return shots("off", "part", "part", "on")
            return {name: next(value for value in options["enum"] if value != "camera")
                    for name, options in fields.items()}

    result = direct(LinkedShots(), words, 6, observations={}, catalog=catalog, preferences={}, orientation="vertical")
    check(all(item["id"] in ("off", "on") for item in result["inserts"]),
          "El adjetivo nuevo cambió a otro objeto durante una acción encadenada.")


def test_templates_do_not_predict_a_subject_before_it_is_introduced():
    words = transcript("Me quedé pensando. El barco llegó.")
    class EarlyShot:
        def ask(self, system, prompt, schema, *, images=(), max_tokens=512):
            fields = schema["properties"]
            if "summary" in fields:
                return story()
            if "beat_0" in fields:
                return beats((2, "focus"), (4, "action"))
            return {name: "boat" for name in fields}

    result = direct(EarlyShot(), words, 3, observations={}, catalog=[
        asset("boat", "Barco en el puerto", "ship", "template"),
        asset("sailing", "Barco en el mar", "ship", "template")], preferences={}, orientation="vertical")
    check([(item["id"], item["start"]) for item in result["inserts"]] == [("boat", 1.5)],
          "El recurso ilustra la solución durante una pausa reflexiva previa a la introducción del objeto.")


def test_an_ambiguous_descriptor_is_not_an_introduction_for_an_unrelated_object():
    words = transcript("La clase estaba lista. Al fin. Esto me sorprendió. Llegó el tren.")
    catalog = [asset("class", "Clase lista.", "classroom"),
               asset("train", "Estación lista para recibir un tren.", "station", "template"),
               asset("busy", "Estación con muchos trenes.", "station", "template")]
    class AmbiguousWord:
        def ask(self, system, prompt, schema, *, images=(), max_tokens=512):
            fields = schema["properties"]
            if "summary" in fields:
                return story()
            if "beat_0" in fields:
                return beats((1, "focus"), (5, "rest"), (8, "rest"), (11, "focus"))
            if "plano_0" in fields:
                return shots("class", "camera", "train", "train")
            if "clase" in fields:
                return {"clase": "literal"}
            return {name: "train" for name in fields}
    result = direct(AmbiguousWord(), words, 6, observations={}, catalog=catalog, preferences={}, orientation="vertical")
    check([item["start"] for item in result["inserts"] if item["id"] == "train"] == [4.5],
          "Una palabra compartida por varias familias introdujo prematuramente el objeto.")


def test_a_single_asset_cannot_represent_a_completed_outcome_before_it_happens():
    words = transcript("Hay espacio para otra entrega.")
    result = plan_for(words, story(), beats((1, "focus")), shots("new"), {"clase": "literal"},
                      catalog=[asset("new", "Llegó una nueva entrega.")])
    check(not result["inserts"], "Un recurso sin familia cambió una posibilidad por un hecho consumado.")


def test_a_negated_template_is_logged_and_cannot_reappear_during_review():
    words = transcript("No llegó el paquete.")
    result = plan_for(words, story(), beats((3, "focus")), shots("pack"),
                      catalog=[asset("pack", "Paquete recién entregado.", "parcel", "template")])
    check(not result["inserts"] and any(item.get("verdict") == "negated" for item in result["decisions"]),
          "Falta en el informe el motivo por el que se descartó la acción negada.")


def test_a_literal_new_delivery_after_an_offer_is_still_eligible():
    words = transcript("Hay lugar para otra entrega. Llegó el paquete.")
    catalog = [asset("yes", "El paquete llegó.")]
    result = plan_for(words, story(), beats((1, "focus"), (7, "result")), shots("yes", "yes"),
                      {"clase": "literal"}, {"clase": "literal"}, catalog=catalog)
    check([(item["id"], item["start"]) for item in result["inserts"]] == [("yes", 2.5)],
          "Una petición de capacidad impidió mostrar el resultado confirmado en otra frase.")


def test_the_only_accent_cannot_land_on_a_filler_over_a_meaningful_word():
    words = transcript("La oportunidad llegó.")
    result = spoken_cues(words, {0: -18})
    check(result["cues"][0]["word_index"] == 1, "El único énfasis disponible terminó sobre un artículo.")


@pytest.mark.parametrize("sentence, expected_start", [
    ("Revisá el horario. Esperá tranquilo. El horario de trenes cambió.", 2.5),
    ("El horario de trenes cambió. Esperá tranquilo. Revisá el horario.", 0.0),
])
def test_repeated_static_art_is_reserved_for_the_more_specific_mention(sentence, expected_start):
    words = transcript(sentence)
    result = plan_for(words, story(), beats((2 if expected_start else 1, "action"), (3 if expected_start else 5, "rest"), (9, "focus")),
                      shots("timetable", "camera", "timetable"), {"clase": "literal"}, {"clase": "literal"},
                      catalog=[asset("timetable", "Horario de trenes")])
    check([item["start"] for item in result["inserts"]] == [expected_start],
          "Una imagen estática se repitió cuando una de las menciones era menos específica.")


@pytest.mark.parametrize("punctuation", [".", ","])
def test_a_new_synonym_in_an_enumeration_is_not_blocked_by_the_previous_noun(punctuation):
    words = transcript(f"Preparé café{punctuation} agarré el colectivo{punctuation} guardé mis gafas.")
    cues = beats((1, "action"), (4, "action"), (7, "focus")) if punctuation == "." else beats((1, "action"))
    catalog = [asset("a", "Café recién hecho", "drink"), asset("b", "Autobús rojo", "vehicle"),
               asset("c", "Anteojos sobre un escritorio", "glasses")]
    result = plan_for(words, story("Preparé café" if punctuation == "," else "0"), cues, shots("a", "b", "c"),
                      {"clase": "literal"}, {"compatible": "sí"}, {"clase": "literal"}, catalog=catalog)
    check([entry["id"] for entry in result["inserts"]] == ["a", "b", "c"],
          "Al cambiar el sustantivo se descartó su sinónimo antes de evaluarlo en contexto.")


class PrivateMediaPeer:
    """Offer semantic choices independently of opaque file ids, including one initially misplaced image."""

    def ask(self, system, prompt, schema, *, images=(), max_tokens=512):
        fields = schema["properties"]
        if "summary" in fields:
            return story()
        if "beat_0" in fields:
            return beats((1, "focus"), (4, "action"), (7, "action"))
        if "plano_0" in fields:
            numerical = all(value == "camera" or value.isdecimal() for value in fields["plano_0"]["enum"])
            if not numerical:
                return shots("camera", "camera", "camera")
            return shots("2", "2", "1")
        if "match" in fields:
            return {"match": "yes" if "café" in prompt and "Café" in prompt else "no"}
        if "compatible" in fields:
            match = ("café" in prompt and "Café" in prompt) or ("colectivo" in prompt and "Autobús" in prompt)
            return {"compatible": "sí" if match else "no"}
        return {"clase": "contradicción"}


def test_uploaded_images_and_clips_are_compared_by_description_at_the_correct_time():
    words = transcript("Preparé té. Después tomé café. Llegó el colectivo.")
    catalog = [asset("project_1_ddeeff001122", "Autobús estacionado", "project_vehiculo", "video", duration=2.5),
               asset("project_2_abcdef012345", "Café con leche", "project_taza")]
    result = direct(PrivateMediaPeer(), words, 4.0, observations={}, catalog=catalog, preferences={},
                    orientation="horizontal")
    check([(item["id"], item["start"]) for item in result["inserts"]] ==
          [("project_2_abcdef012345", 1.0), ("project_1_ddeeff001122", 2.5)],
          "Una imagen se adelantó, un id perdió su recurso o se ignoró la correspondencia entre sinónimos.")


def test_rejection_of_an_explicitly_supported_object_gets_a_standalone_semantic_check():
    words = transcript("Compré una bicicleta.")
    result = plan_for(words, story(), beats((2, "focus")), shots("bicycle"),
                      {"clase": "contradicción"}, {"match": "yes"},
                      catalog=[asset("bicycle", "Bicicleta roja", "bicycle")])
    check([item["id"] for item in result["inserts"]] == ["bicycle"],
          "Una lectura del contexto descartó un objeto explícito sin comprobar la frase aislada.")


def test_uploaded_choices_keep_the_frame_and_story_across_blocks():
    supplied = asset("project_1_122334455667", "Reloj de pared", "project_reloj")
    words = transcript("Comienza. " + "Pausa. " * 18 + "Abro la ventana. Miro el reloj.")
    visual = {"summary": "La persona ya muestra un reloj."}

    class SubjectAlreadyVisible:
        def ask(self, system, prompt, schema, *, images=(), max_tokens=512):
            fields = schema["properties"]
            if "summary" in fields:
                return story()
            if any(key.startswith("beat_") for key in fields):
                return {key: next(choice for choice in options["enum"] if choice.startswith("focus@"))
                        for key, options in fields.items()}
            if "plano_20" in fields:
                supplied_context = (visual["summary"], "explicar el montaje", "Abro la ventana.")
                return {"plano_20": "camera" if all(value in prompt for value in supplied_context) else "1"}
            if "match" in fields:
                return {"match": "yes"}
            if "compatible" in fields:
                return {"compatible": "sí"}
            return {key: "camera" for key in fields}

    result = direct(SubjectAlreadyVisible(), words, words[-1]["end"], observations={"visual": visual},
                    catalog=[supplied], preferences={"purpose": "explicar el montaje"}, orientation="vertical")
    check(not result["inserts"], "Se tapó el objeto real al perder el contexto en el segundo lote.")


@pytest.mark.parametrize("sentence", ["No tengo una foto.", "¿Tengo una foto?", "Si tuviera una foto."])
def test_a_private_resource_cannot_illustrate_a_question_negation_or_unfulfilled_condition(sentence):
    words = transcript(sentence)
    catalog = [asset("project_1_aabbccddeeff", "Foto del concierto", "project_foto")]
    result = plan_for(words, story(), beats((len(words) - 1, "focus")), shots("1"),
                      {"compatible": "sí"}, catalog=catalog)
    check(not result["inserts"], "Una coincidencia temática presentó una hipótesis como un hecho.")


def test_an_explicit_question_never_reverses_a_rejected_proposal():
    words = transcript("¿Vendió el auto?")
    result = plan_for(words, story(), beats((2, "focus")), shots("car"),
                      {"clase": "contradicción"}, {"compatible": "sí"},
                      catalog=[asset("car", "Auto vendido", "car")])
    check(not result["inserts"], "Se recuperó una imagen contradictoria por una palabra de la pregunta.")


@pytest.mark.parametrize(("sentence", "meaning", "expected"), [
    ("Me regaló un libro.", "yes", True),
    ("Lo anoté en el libro mayor.", "no", False),
    ("No recibí el libro.", "yes", False),
    ("¿Me dará un libro?", "yes", False),
])
def test_matching_nouns_are_confirmed_by_their_meaning_and_state(sentence, meaning, expected):
    words = transcript(sentence)
    resource = asset("project_4_123abcd456ef", "Libro infantil ilustrado", "project_libro")

    class MeaningPeer:
        def ask(self, system, prompt, schema, *, images=(), max_tokens=512):
            fields = schema["properties"]
            if "summary" in fields:
                return story()
            if "beat_0" in fields:
                return {"beat_0": next(option for option in fields["beat_0"]["enum"] if option.startswith("focus@"))}
            if "plano_0" in fields:
                return shots("1")
            if "match" in fields:
                return {"match": meaning}
            return {"compatible": "no"}

    result = direct(MeaningPeer(), words, words[-1]["end"], observations={}, catalog=[resource], preferences={},
                    orientation="horizontal")
    check(bool(result["inserts"]) == expected,
          "Se descartó un objeto inequívoco o se aceptó solo porque coincide una palabra.")


def choose_opening(sentence):
    words = transcript(sentence, 0.42)

    class LateOpening:
        """Choose the last offered quote, simulating bias towards the ending."""

        def ask(self, system, prompt, schema, *, images=(), max_tokens=512):
            fields = schema["properties"]
            if "hook" in fields or "summary" in fields:
                options = fields.get("hook", {}).get("enum")
                reply = story(options[-1] if options else "Una decisión difícil")
                return {name: reply[name] for name in fields}
            return {key: next(choice for choice in options["enum"] if choice.startswith("focus@"))
                    for key, options in fields.items()}

    plan = direct(LateOpening(), words, words[-1]["end"], observations={}, catalog=[], preferences={},
                  orientation="vertical")
    return " ".join(plan["hook"])


@pytest.mark.parametrize(("opening", "expected"), [
    ("En mis clases muchos se sorprenden cuando digo que no hace falta gastar.", "No hace falta gastar."),
    ("Después de examinar todas las piezas del rompecabezas descubrí que faltaba una esquina.",
     "Faltaba una esquina."),
    ("After reviewing the contents of the box I realized that the seal was missing.",
     "The seal was missing."),
])
def test_the_opening_can_quote_an_intact_statement_instead_of_a_later_object(opening, expected):
    title = choose_opening(opening + " Dos minutos después encontré la solución.")
    check(title == expected, "El título ignoró lo dicho al empezar o recortó una negación.")


def test_a_short_opening_remains_a_candidate_before_the_later_explanation():
    title = choose_opening("La llave no gira. Después de dar varias vueltas por la plaza volvimos a casa. Llegó el vecino.")
    check(title == "La llave no gira.", "La apertura anticipó un personaje que todavía no había aparecido.")


@pytest.mark.parametrize("incomplete", [
    "Todavía están ahí y todos esperan cuando digo que no.",
    "Hace demasiado tiempo que repito que no dije que la obra estaba terminada.",
    "Sería un error creer que prometo resultados inmediatos.",
    "Sigo esperando cada día mientras digo que por.",
    "Después de escuchar el pedido digo que comentá INFO.",
])
def test_a_connector_promise_denied_statement_or_request_cannot_be_framed_as_a_fact(incomplete):
    title = choose_opening(incomplete + " Cambió el escenario.")
    check(title == "Una decisión difícil",
          "Se ofreció un fragmento vacío, una afirmación sin respaldo o una frase ajena a la apertura.")


class SequencePeer:
    """A first selector omits actions. Only the joint review can reconstruct their states."""

    def __init__(self, proposed, states):
        self.proposed = proposed
        self.states = states
        self.seen = False

    def ask(self, system, prompt, schema, *, images=(), max_tokens=512):
        fields = schema["properties"]
        if "summary" in fields:
            return story()
        if any(key.startswith("beat_") for key in fields):
            return {name: next(choice for choice in options["enum"] if choice.startswith("focus@"))
                    for name, options in fields.items()}
        if "clase" in fields:
            return {"clase": "contradicción"}
        if "return_to" in fields:
            return {"return_to": "camera"}
        if not self.seen:
            self.seen = True
            return shots(*self.proposed)
        answers = {}
        for key, options in fields.items():
            desired = self.states[int(key.split("_")[-1])]
            answers[key] = desired if desired in options["enum"] else "camera"
        return answers


def shelves(kind):
    return [
        asset("full", "Estante lleno de libros.", "shelf", kind),
        asset("empty", "Estante vacío.", "shelf", kind),
        asset("press", "Los libros están apretados.", "shelf", kind),
        asset("free", "El estante conserva espacio disponible.", "shelf", kind),
        asset("added", "Se colocó un libro nuevo.", "shelf", kind),
    ]


@pytest.mark.parametrize("kind", ["image", "template"])
def test_a_family_can_explain_omitted_steps_then_reappear_only_with_available_space(kind):
    words = transcript("El estante está lleno. Lo vacío, repongo los libros, aprieto y no entra. "
                       "Respiro. Hay espacio para otro libro.", 0.33)
    peer = SequencePeer(["full", "camera", "camera", "press", "camera", "camera"],
                        ["full", "empty", "full", "press", "camera", "free"])
    plan = direct(peer, words, words[-1]["end"], observations={}, catalog=shelves(kind),
                  preferences={}, orientation="vertical")
    sequence = [(item["id"], item["start"]) for item in plan["inserts"]]
    check(sequence == [(asset_id, words[index]["start"])
                       for asset_id, index in (("full", 0), ("empty", 4), ("full", 6), ("press", 9), ("free", 14))],
          f"Se perdió el orden de las acciones o se anticipó el resultado en {kind} ({sequence}).")
    check([(event["start"], event["end"]) for event in rendered(words, plan) if event["layer"] == "text"] ==
          [(word["start"], word["end"]) for word in words], "El cambio de dibujo movió tiempos de la transcripción.")


@pytest.mark.parametrize("kind", ["image", "template"])
def test_do_not_repeat_a_fleeting_standalone_state_after_a_complete_sequence(kind):
    words = transcript("El estante está lleno. Lo vacío. Lo lleno otra vez. Respiro. Lleno.", 0.4)
    peer = SequencePeer(["full", "empty", "full", "camera", "full"], ["full", "empty", "full", "camera", "full"])
    plan = direct(peer, words, words[-1]["end"], observations={}, catalog=shelves(kind),
                  preferences={}, orientation="vertical")
    check([entry["id"] for entry in plan["inserts"]] == ["full", "empty", "full"],
          "Tras la secuencia reaparece un estado demasiado breve para leerlo.")
    check(any(entry.get("verdict") == "brief_repeat" for entry in plan["decisions"]),
          "Se omitió el motivo para conservar cámara en una mención fugaz.")


@pytest.mark.parametrize(("sentence", "reason"), [
    ("Me senté a pensar. Lo vacío, repongo los libros, aprieto todo.", "aún no se presentó el objeto"),
    ("El estante está lleno. Tomo la bici, vuelvo a casa, cambio el estante.", "la enumeración cambia de objeto"),
])
def test_skipped_clauses_require_a_spoken_reference_and_no_competing_object(sentence, reason):
    words = transcript(sentence, 0.4)
    catalog = shelves("image") + [asset("bike", "Paseo en bici", "transport")]
    peer = SequencePeer(["full", "camera", "camera", "press"], ["full", "empty", "full", "press"])
    plan = direct(peer, words, words[-1]["end"], observations={}, catalog=catalog,
                  preferences={}, orientation="vertical")
    check([entry["id"] for entry in plan["inserts"]] == ["full", "press"],
          f"Se añadió un plano sin evidencia porque {reason}.")


def test_a_confirmed_return_does_not_start_another_story_on_the_goodbye():
    words = transcript("Se llenó el estante. Quedó vacío. Hay espacio para otro libro. Hasta mañana.")
    result = plan_for(words, story(), beats((3, "focus"), (5, "rest"), (10, "focus"), (12, "rest")),
                      shots("full", "empty", "camera", "camera"), shots("full", "empty", "free"),
                      {"return_to": "3"}, {"state": "added"}, catalog=shelves("image"))
    check([item["id"] for item in result["inserts"]] == ["full", "empty", "free"],
          "La despedida muestra una incorporación posterior a la capacidad disponible ya explicada.")


def test_a_camera_step_rejected_by_the_state_review_stays_on_camera():
    words = transcript("Tengo un estante. Me río, lo ordeno.")
    peer = SequencePeer(["full", "camera", "press"], ["full", "camera", "press"])
    result = direct(peer, words, 3.5, observations={}, catalog=shelves("image"),
                    orientation="vertical", preferences={})
    check([(item["id"], item["start"], item["end"]) for item in result["inserts"]]
          == [("full", 0, 1.5), ("press", 2.5, 3.5)], "La reacción de la persona quedó tapada por otro dibujo.")


def test_a_negative_clause_and_a_pause_end_the_linked_sequence():
    for paused in (False, True):
        words = transcript("El estante se llenó. No llegó, lo ordené." if not paused else
                           "El estante se llenó. Lo miro, lo ordené.")
        if paused:
            for word in words[4:]:
                word["start"] += 1
                word["end"] += 1
        peer = SequencePeer(["full", "camera", "press"], ["full", "added", "press"])
        result = direct(peer, words, words[-1]["end"], observations={}, catalog=shelves("image"),
                        orientation="vertical", preferences={})
        check([item["id"] for item in result["inserts"]] == ["full", "press"],
              "Se presentó un resultado sobre un tramo negado o separado por una pausa.")


def test_a_later_opportunity_does_not_release_its_target_or_free_space_at_the_start():
    words = transcript("El estante está lleno. Lo ordeno, acomodo todo. Hay lugar para otra revista.")
    catalog = [asset("arrived", "Estante con revista recién recibida.", "shelf"),
               asset("ready", "Queda lugar libre en el estante.", "shelf"),
               asset("start", "Estante con libros.", "shelf")]

    class EarliestResult:
        def __init__(self):
            self.selected = False

        def ask(self, system, prompt, schema, *, images=(), max_tokens=512):
            fields = schema["properties"]
            if "summary" in fields:
                return story()
            if "beat_0" in fields:
                return beats((3, "focus"), (6, "action"), (9, "focus"))
            if not self.selected:
                self.selected = True
                return shots("start", "camera", "start", "camera")
            if "return_to" in fields:
                return {"return_to": "camera"}
            return {key: next((name for name in ("arrived", "ready", "start", "camera")
                              if name in options["enum"])) for key, options in fields.items()}

    plan = direct(EarliestResult(), words, words[-1]["end"], observations={}, catalog=catalog,
                  preferences={}, orientation="vertical")
    check([entry["id"] for entry in plan["inserts"]] == ["start", "ready"],
          "Se anticipó un beneficio posterior o se mostró un objeto que solo podría llegar.")


def test_project_choices_do_not_compete_with_style_assets_or_take_unrelated_shots():
    words = transcript("Pedí un taxi. Compré una pera. Sentí alivio.")
    uploaded = "project_2_aabbccddeeff"
    catalog = [asset(uploaded, "Coche de alquiler.", "project_car", "video", duration=2),
               asset("fruit", "Pera madura.", "fruit"), asset("car", "Auto de juguete.", "transport")]

    class DistinctPools:
        def ask(self, system, prompt, schema, *, images=(), max_tokens=512):
            fields = schema["properties"]
            if "summary" in fields:
                return story()
            if "beat_0" in fields:
                return beats((2, "focus"), (5, "action"), (7, "rest"))
            if "compatible" in fields:
                return {"compatible": "sí"}
            if "clase" in fields:
                return {"clase": "literal"}
            if "plano_1" in fields:
                options = fields["plano_1"]["enum"]
                if "1" in options and len(options) == 2:
                    return shots("1", "camera", "camera")
                if "fruit" in options and len(options) == 3:
                    return {name: {"plano_0": "car", "plano_1": "fruit", "plano_2": "camera"}[name]
                            for name in fields}
            return {name: "camera" for name in fields}

    result = direct(DistinctPools(), words, 4, observations={}, catalog=catalog, orientation="vertical", preferences={})
    check([(item["id"], item["start"]) for item in result["inserts"]] == [(uploaded, 0), ("fruit", 1.5)],
          "La biblioteca del estilo desplazó una toma propia o quedó bloqueada donde sí correspondía.")


def test_a_closer_visual_can_win_among_uploads_with_a_common_subject():
    words = transcript("Pinté tres flores.")
    identifiers = ["project_1_1a2b3c4d5e6f", "project_2_7e8f9a0b1c2d"]
    catalog = [asset(identifiers[0], "Flores en una taza de porcelana.", "project_flower"),
               asset(identifiers[1], "Cuadro con flores pintadas.", "project_flower")]

    class SameSubject:
        def ask(self, system, prompt, schema, *, images=(), max_tokens=512):
            fields = schema["properties"]
            if "summary" in fields:
                return story()
            if "beat_0" in fields:
                return beats((2, "focus"))
            if "plano_0" in fields:
                return shots("1")
            if "option" in fields:
                alternatives = (item["description"] for item in catalog)
                return {"option": "2" if all(text in prompt for text in alternatives) else "camera"}
            return {"match": "yes"}

    result = direct(SameSubject(), words, 1.5, observations={}, catalog=catalog, orientation="vertical", preferences={})
    check([item["id"] for item in result["inserts"]] == [identifiers[1]],
          "Una palabra compartida dejó en pantalla un objeto ajeno al mensaje.")


def test_style_selection_keeps_the_story_when_a_project_resource_won_an_earlier_line():
    words = transcript("Viajé en ferry. Lo vi partir.")
    catalog = [asset("project_1_12ba98673456", "Ferry en el muelle.", "project_ferry"),
               asset("departure", "Embarcación que parte.", "ship")]

    class ReferencePeer:
        def ask(self, system, prompt, schema, *, images=(), max_tokens=512):
            fields = schema["properties"]
            if "summary" in fields:
                return story()
            if "beat_0" in fields:
                return beats((2, "focus"), (5, "rest"))
            if "match" in fields:
                return {"match": "yes"}
            if "compatible" in fields:
                return {"compatible": "sí"}
            if "plano_0" in fields:
                return shots("1", "camera")
            if "plano_1" in fields:
                return {"plano_1": "departure" if "Viajé en ferry." in prompt else "camera"}
            return {"clase": "acción"}

    result = direct(ReferencePeer(), words, 3, observations={}, catalog=catalog,
                    orientation="horizontal", preferences={})
    check([item["id"] for item in result["inserts"]] == ["project_1_12ba98673456", "departure"],
          "Un pronombre quedó sin referente al elegir entre los recursos del estilo.")


def test_a_new_template_can_follow_an_implicit_action_after_its_subject():
    words = transcript("Abro el cuaderno. Lo cierro.")
    catalog = [asset("pen", "Lápiz.", "pen"),
               asset("open", "Cuaderno abierto.", "book", "template"),
               asset("closed", "Cuaderno cerrado.", "book", "template")]

    class Notebook:
        def ask(self, system, prompt, schema, *, images=(), max_tokens=512):
            fields = schema["properties"]
            if "summary" in fields:
                return story()
            if "beat_0" in fields:
                return beats((2, "focus"), (4, "rest"))
            states = {"plano_0": "open", "plano_1": "closed"}
            return {key: states[key] if states[key] in options["enum"] else "camera"
                    for key, options in fields.items()}

    result = direct(Notebook(), words, words[-1]["end"], observations={}, catalog=catalog,
                    preferences={}, orientation="vertical", profile_topics={"pen": "Lápiz."})
    check([item["id"] for item in result["inserts"]] == ["open", "closed"],
          "La segunda acción de una plantilla nueva perdió el objeto que acababa de presentarse.")


@pytest.mark.parametrize("statement", ["No esperaba descubrir esto.", "Entendí eso."])
def test_a_complete_statement_preserves_its_final_demonstrative(statement):
    check(choose_opening(statement) == statement, "La cita perdió su complemento final o cambió la negación.")


@pytest.mark.parametrize("fragment", ["Esto.", "Eso.", "Ayer salí y esto.", "Quiero saber eso…", "Quiero saber esto"])
def test_a_demonstrative_needs_a_complete_opening(fragment):
    check(choose_opening(fragment) == "Una decisión difícil", "Un demostrativo aislado o cortado se ofreció como título.")


def test_a_generated_title_uses_the_spoken_language_before_the_spanish_summary():
    words = transcript("The river crosses our town and flows into the ocean. At sunrise.")
    summary = "El río desemboca en el océano."

    class Bilingual:
        """This peer copies the language of the footage report or its preceding output."""

        def ask(self, system, prompt, schema, *, images=(), max_tokens=512):
            fields = schema["properties"]
            if "beat_0" in fields:
                return {name: options["enum"][0] for name, options in fields.items()}
            data = json.loads(prompt)
            source = data.get("visual", {}).get("summary") or data["transcript"][-1]
            answer = {}
            for name in fields:
                if name == "summary":
                    source = answer[name] = summary
                elif name == "hook":
                    if source.startswith("At"):
                        answer[name] = "Our river at"
                    else:
                        answer[name] = "Our river" if "river" in source else "Nuestro río"
                else:
                    answer[name] = "neutral"
            return parse_answer(json.dumps(answer), schema)

    result = direct(Bilingual(), words, words[-1]["end"], observations={"visual": {"summary": "Un río junto al pueblo."}},
                    catalog=[], preferences={}, orientation="horizontal")
    check((result["hook"], result["summary"]) == (["Our river"], summary),
          "El idioma del informe técnico pasó a la apertura que ve el público.")


def test_a_template_reference_expires_at_a_pause_before_an_unrelated_caption():
    words = transcript("Subí al tren. En invierno. En verano.")
    for word in words[3:]:
        word["start"] += .8
        word["end"] += .8
    proposed = ["arrival", "halt", "arrival"]
    catalog = [asset("arrival", "Tren en el andén.", "train", "template"),
               asset("halt", "Tren detenido en el campo.", "train", "template")]
    plan = direct(SequencePeer(proposed, proposed), words, words[-1]["end"], observations={}, catalog=catalog,
                  preferences={}, orientation="vertical")
    check([item["id"] for item in plan["inserts"]] == ["arrival"],
          "Una mención anterior autorizó cambios de estado ajenos a una frase posterior a la pausa.")


@pytest.mark.parametrize(("pause", "end"), [(.5, 4.5), (.8, 1.5)])
def test_a_template_does_not_restart_without_a_change_of_state(pause, end):
    words = transcript("Mostré el mapa. El mapa. El mapa.")
    for index, word in enumerate(words):
        offset = (index >= 3) * pause + (index >= 5) * pause
        word.update(start=word["start"] + offset, end=word["end"] + offset)
    proposed = ["map"] * 3
    plan = direct(SequencePeer(proposed, proposed), words, words[-1]["end"], observations={},
                  catalog=[asset("map", "Mapa de rutas.", "map", "template")], preferences={}, orientation="vertical")
    check([(item["id"], item["start"], item["end"]) for item in plan["inserts"]] == [("map", 0, end)],
          "Se reinició una animación entre pausas sin que cambiara su estado.")


@pytest.mark.parametrize(("sentence", "source", "expected"), [
    ("The radio is playing.", "Radio encendida visible en el tablero.", []),
    ("The radio is playing.", "Una persona habla a cámara.", ["playing"]),
    ("Apagué la radio.", "Una persona habla a cámara.", []),
])
def test_an_isolated_template_must_add_to_the_recorded_scene(sentence, source, expected):
    words = transcript(sentence)
    catalog = [asset("playing", "Radio encendida.", "radio", "template"),
               asset("muted", "Volumen silenciado.", "radio", "template")]

    class ScenePeer(SequencePeer):
        def ask(self, system, prompt, schema, *, images=(), max_tokens=512):
            if "clase" in schema["properties"] and source in prompt:
                return {"clase": "visible" if "tablero" in source else "literal"}
            if "match" in schema["properties"]:
                return {"match": "yes" if "playing" in prompt and catalog[0]["description"] in prompt else "no"}
            return super().ask(system, prompt, schema, images=images, max_tokens=max_tokens)

    plan = direct(ScenePeer(["playing"], ["muted"]), words, words[-1]["end"], observations={"visual": {"summary": source}},
                  catalog=catalog, preferences={}, orientation="horizontal")
    check([item["id"] for item in plan["inserts"]] == expected,
          "El control de una plantilla aislada perdió la escena original o cambió la acción.")


def test_a_distant_reference_can_reuse_an_unchanged_template():
    words = transcript("Mostré el mapa. Miramos alrededor. Recordé el mapa.")
    for word in words[5:]:
        word.update(start=word["start"] + 12, end=word["end"] + 12)
    proposed = ["map", "camera", "map"]
    plan = direct(SequencePeer(proposed, proposed), words, words[-1]["end"], observations={},
                  catalog=[asset("map", "Mapa de rutas.", "map", "template")], preferences={}, orientation="vertical")
    check([item["start"] for item in plan["inserts"]] == [0, words[5]["start"]],
          "Las repeticiones cercanas impidieron retomar una ilustración en otra parte del relato.")


def test_visual_reviewer_challenges_the_suggestion_without_the_proposers_verdict():
    class LocalJudge(RecordedReplies):
        def ask(self, system, prompt, schema, **options):
            if "clase" in schema["properties"]:
                check("contraprueba" in system and "Frase marcada" in prompt,
                      "El revisor de la propuesta no contrasta la frase con el apoyo.")
                check("dictamen anterior" not in prompt, "La opinión del proponente sesga la revisión.")
            return super().ask(system, prompt, schema, **options)

    for label, accepted in (("literal", True), ("sin_relación", False)):
        model = LocalJudge(story(), beats((2, "focus")), shots("notes"), {"clase": label})
        words = transcript("Guardé mis notas.")
        result = direct(model, words, words[-1]["end"], observations={}, catalog=[asset("notes", "Notas")],
                        preferences={}, orientation="vertical")
        check(bool(result["inserts"]) == accepted and not model.replies,
              "La contraprueba tiene que permitir conservar y descartar sin otra consulta.")
