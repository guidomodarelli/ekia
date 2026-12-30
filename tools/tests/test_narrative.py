"""Contract between script review, the cut and the exported direction report."""
import pytest

import preproduction
from director.direction import direct
from director.profiles import load_profile
from editorial.plan import build_plan


def diagnostic(detail):
    return (f"ERROR: {detail} POR QUÉ: el aviso guía la grabación y la dirección de la pieza. "
            "CÓMO: revisá editorial/narrative.py y repetí pytest tests/test_narrative.py desde tools.")


def script(hook, lines, **overrides):
    return dict(
        {"titulo": "Turnos", "gancho": hook, "lineas": lines,
         "intencion": "vender", "forma": "demo", "pedido": {"tipo": "enlace"},
         "cierre": "Tocá el enlace y mirá cómo funciona."}, **overrides)


def warnings(document):
    errors, notices = preproduction.check_script(document)
    assert not errors, diagnostic("El guion de prueba no pasó la validación inicial.")
    return "\n".join(notices)


def test_review_suggests_a_grounded_opening_and_a_proof_before_saving():
    document = script("Encontré la mejor herramienta de este año.",
                      ["Incluye una interfaz y un formato especial.", "Te cuesta organizar los turnos."])
    advice = warnings(document)
    assert "story.late-audience" in advice and "Te cuesta organizar los turnos" in advice, diagnostic("Falta la cita del problema que apareció tarde.")
    assert "story.product-first" in advice and "story.proof" in advice, diagnostic("Se aceptó una apertura centrada en la herramienta y sin ejemplo.")
    assert "story.benefit" in advice, diagnostic("Las funciones se confundieron con el beneficio.")
    assert "story." not in warnings(script(
        "¿Perdés turnos por olvidos?", ["Mirá esta reserva y el mensaje de confirmación.",
                                         "Ahorrás tiempo sin llamar a cada paciente."])), diagnostic("Se marcó una venta que sí muestra el cambio.")


@pytest.mark.parametrize("claim", ["Ahorrás $ 500 por día.", "Ahorrás 50 % cada mes."])
def test_review_retains_quantity_symbols_apart_from_the_number(claim):
    advice = warnings(script("¿Perdés turnos por olvidos?", [claim, "Mirá esta reserva."]))
    assert "story.figure" in advice, diagnostic("El símbolo separado dejó pasar una cifra de venta sin revisar.")


def test_grounding_questions_negation_alternatives_and_non_sales():
    body = ["Mirá este pedido.", "Ahorrás tiempo sin copiar a mano."]
    text = warnings(script("¿Te cuesta ordenar tus pedidos?", body,
                           ganchos_extra=["Te garantizo duplicar ventas en 2 días."]))
    assert "story.guarantee" in text and "gancho 2" in text and "story.figure" in text, diagnostic("Se omitieron las cifras o la promesa del gancho alternativo.")
    assert "story.guarantee" not in warnings(script("¿Te cuesta ordenar tus pedidos?", [
        "No te garantizo resultados.", "Mirá este ejemplo."])), diagnostic("Una negación se interpretó como una promesa.")
    assert "story." not in warnings(script("El principio de una historia.", ["Había una luna.", "La luna salía."],
                                          intencion="entretener", pedido={"tipo": "ninguno"}, cierre="")), diagnostic("Se exigió vender en un relato de entretenimiento.")


@pytest.mark.parametrize("opening", [
    "¿Te llegó un aviso?", "Te llegaron dos avisos del mismo turno.", "Te cuestan estos pasos.",
    "¿Te pasan estas cosas?", "¿Te preocupan los vencimientos?", "Te faltan clientes.",
    "¿Te parecen caros los repuestos?", "¿Te gustarían dos opciones?", "¿Te cobra el banco por transferencia?",
])
def test_a_recognizable_situation_can_address_the_viewer_in_singular_and_plural(opening):
    body = ["Mirá este ejemplo.", "Podés comparar las fechas."]
    text = warnings(script(opening, body, ganchos_extra=["Llegaron dos avisos al sistema."]))
    findings = [line for line in text.splitlines() if "story.audience" in line or "story.late-audience" in line]
    assert len(findings) == 1 and "gancho 2" in findings[0] and "gancho 1" not in findings[0], diagnostic(
        "Una situación dirigida a la persona se confundió con la descripción impersonal de otra apertura.")


def test_repeated_call_to_action_and_redundant_line():
    text = warnings(script("¿Se te acumulan los pedidos?", [
        "Tocá el enlace.", "Mirá este pedido.", "Mirá este pedido."]))
    assert "story.repetition" in text and "story.cta-repeat" in text, diagnostic("Se pasó por alto una frase o una invitación repetida.")


def test_pixel_identity_is_explicit_isolated_and_validated(tmp_path):
    folder = tmp_path / "profiles"
    folder.mkdir()
    (folder / "one.director.json").write_text('{"preferences":{"identity":"pixel"}}')
    assert load_profile(tmp_path, "one")["preferences"]["identity"] == "pixel", diagnostic("Se perdió la identidad elegida por la persona.")
    assert "identity" not in load_profile(tmp_path)["preferences"], diagnostic("Una elección personal se aplicó a un video ajeno.")
    with pytest.raises(ValueError, match="identity"):
        build_plan([], 2, {"hook": ["Algo"], "editorial": {"identity": "unknown"}})


def test_specialist_language_needs_a_plain_first_mention_for_this_viewer_only():
    audience = {"viewer": "Familias", "jargon": {"copago": "parte que pagás vos"}}
    document = script("¿Conocés el copago?", ["Te explico el cálculo.", "Mirá este ejemplo."],
                      intencion="educar", audience=audience)
    assert "story.jargon" in warnings(document) and "parte que pagás vos" in warnings(document), diagnostic("Falta el reemplazo comprensible del tecnicismo.")
    assert "story.jargon" not in warnings({**document, "audience": {"viewer": "Especialistas"}}), diagnostic("La advertencia se filtró a otro público.")
    document["gancho"] = {"dice": "La parte que pagás vos se llama copago."}
    assert "story.jargon" not in warnings(document), diagnostic("Se avisó después de explicar el término.")
    document["gancho"]["placa"] = "COPAGO"
    assert "story.jargon" in warnings(document), diagnostic("El texto de la placa escapó a la revisión.")


def test_bad_audience_is_rejected_up_front():
    assert any("jargon" in error for error in preproduction.check_script(
        script("Una prueba", ["A", "B"], audience={"jargon": {"sigla": 12}}))[0]), diagnostic("El diccionario acepta una explicación que no es texto.")


class EditorialPeer:
    """The inference boundary only ever proposes transcript indexes and alternatives for human review."""

    def ask(self, system, prompt, schema, **options):
        import json
        from director.schema import parse_answer
        keys = schema["properties"]
        if "line_0" in keys:
            response = {"line_0": "feature", "line_1": "problem", "line_2": "benefit", "line_3": "action"}
        elif "beat_0" in keys:
            response = {"beat_0": "focus@1", "beat_1": "rest@4", "beat_2": "focus@7", "beat_3": "action@9"}
        else:
            response = {"hook": "0", "summary": "Resolver la espera", "emotion": "neutral"}
        return parse_answer(json.dumps(response), schema)


def test_cut_reports_exact_evidence_without_inventing_the_missing_proof():
    text = "Una plataforma. ¿Te cuesta conseguir turno? Ahorrás tiempo reservando. Tocá el enlace."
    words = []
    for index, token in enumerate(text.split()):
        start = index * .3 + (3 if index >= 2 else 0)
        words.append({"word": token, "start": start, "end": start + .2})
    result = direct(EditorialPeer(), words, 10, observations={}, catalog=[],
                    preferences={"audience": {"intent": "vender", "viewer": "Pacientes"}},
                    orientation="vertical")
    assert "narrative" in result, diagnostic("El informe omite la revisión del relato.")
    review = result["narrative"]
    assert review["evidence"]["problem"] == {"start": 3.6, "quote": "¿Te cuesta conseguir turno?"}, diagnostic("La evidencia se aparta del texto o del tiempo real.")
    assert "proof" not in review["evidence"], diagnostic("Apareció una demostración sin frase de origen.")
    assert any(item["code"] == "story.late-audience" and item["time"] == 3.6 for item in review["findings"]), diagnostic("Falta el segundo real de identificación del público.")
    assert all("intent" in item for item in review["beats"]), diagnostic("Falta la intención de un tramo.")
    assert [beat["role"] for beat in review["beats"]] == ["feature", "problem", "benefit", "action"], diagnostic("Las funciones no coinciden con las frases.")
    assert "story.proof" in {item["code"] for item in review["findings"]}, diagnostic("Se omitió el aviso de falta de ejemplo.")


def test_profile_supplies_audience_but_script_can_target_a_different_viewer(tmp_path):
    profile = tmp_path / "profiles"
    profile.mkdir()
    (profile / "demo.director.json").write_text('{"preferences":{"audience":{"jargon":{"CRM":"agenda de clientes"}}}}')
    source = script("¿Tenés un CRM?", ["Mirá esta reserva.", "Ahorrás tiempo."], profile="demo")
    import os
    previous = os.getcwd()
    try:
        os.chdir(tmp_path)
        assert "agenda de clientes" in warnings(source), diagnostic("No se leyó el vocabulario del perfil.")
        assert "agenda de clientes" not in warnings({**source, "audience": {"viewer": "Especialistas"}}), diagnostic("La audiencia de la pieza no reemplazó la anterior.")
    finally:
        os.chdir(previous)


def test_first_mention_is_timed_on_a_multi_word_transcript_and_no_title_claims_slip_through():
    source = script("¿Te cuesta sacar un turno?", ["Mirá esta reserva.", "Ahorrás tiempo."])
    source["gancho"] = {"dice": source["gancho"], "placa": "50% de ahorro garantizado"}
    advice = warnings(source)
    assert "story.figure" in advice and "story.guarantee" in advice, diagnostic("Se omitió una cifra o una garantía en la placa.")
    from editorial.narrative import review_cut
    review = review_cut([{"word": "¿Qué es?", "start": .1}, {"word": "CRM", "start": 1.2}],
                        [range(2)], {"jargon": {"crm": "agenda"}}, "")
    assert review["findings"][0]["time"] == 1.2, diagnostic("La primera mención quedó desfasada.")


def test_sale_opening_suggestion_omits_embedded_call_to_action():
    source = script("Esta es una plataforma con muchas funciones para gente muy ocupada.",
                    ["Si tenés un problema, tocá el enlace.", "Mirá este ejemplo."])
    advice = warnings(source)
    assert "Si tenés un problema" in advice and "tocá el enlace" not in advice, diagnostic("La sugerencia de apertura repite la invitación a actuar.")


def test_sales_title_uses_the_customer_question_without_redirect_or_truncated_numbers():
    from director.direction import _story
    class CutoffPeer:
        def ask(self, system, prompt, schema, **options):
            if set(schema["properties"]) == {"hook"}:
                return {"hook": "La mejor agenda para tu negocio de 20"}
            return {"summary": "Reservas para el taller.", "emotion": "neutral", "hook": "0"}
    result = _story(CutoffPeer(), ["Encontré la mejor agenda para cualquier negocio de todo 2027.",
                                   "Si tenés un taller, tocá el enlace."], [6, 10], {},
                    {"audience": {"intent": "vender"}}, "vertical", {})
    assert " ".join(result["hook"]) == "¿Tenés un taller?", diagnostic("Se conservó una cifra truncada o un cierre en el gancho.")


def test_suggested_opening_cannot_invent_a_figure_or_guarantee_from_the_brief():
    from director.direction import _story
    class FakeClaim:
        def ask(self, system, prompt, schema, **options):
            return {"hook": "50% de ganancia garantizada", "summary": "Una agenda", "emotion": "calm"}
    with pytest.raises(RuntimeError, match="gancho"):
        _story(FakeClaim(), ["Una agenda para llevar la cuenta de todas las citas del mes."], [4], {},
               {"audience": {"intent": "vender"}}, "vertical", {})


def test_simple_hook_card_and_optional_closings_are_reviewed_before_recording():
    document = script({"dice": "¿Perdés tiempo esperando?", "placa": "CRM"},
                      ["Mirá esta agenda.", "Te ayuda a organizar turnos."],
                      audience={"jargon": {"CRM": "agenda de clientes"}},
                      cierres_extra=["Tocá el enlace y ahorrá un 95% garantizado."])
    advice = warnings(document)
    assert "story.jargon" in advice and "agenda de clientes" in advice, diagnostic("El gancho en formato simple perdió su placa.")
    assert "story.figure" in advice and "story.guarantee" in advice and "cierre 2" in advice, diagnostic("Una promesa en otro cierre pasó inadvertida.")
    assert "story.cta-repeat" not in advice, diagnostic("Dos cierres alternativos se leyeron como uno.")


def test_sale_hook_prefers_the_customer_to_a_short_product_introduction():
    from director.direction import _story

    class FirstChoice:
        def ask(self, system, prompt, schema, **options):
            return {"hook": "0", "summary": "Turnos", "emotion": "neutral"}

    story = _story(FirstChoice(), ["Esta es mi plataforma.", "Si tenés un taller, tocá el enlace."],
                   [2, 8], {}, {"audience": {"intent": "vender"}}, "vertical", {})
    assert " ".join(story["hook"]) == "¿Tenés un taller?", diagnostic("Una presentación desplazó la pregunta del público.")


@pytest.mark.parametrize("title", ["Ahorrá el 30%", "Ganás $30", "Ahorro sí o sí"])
def test_generated_title_cannot_change_the_unit_or_turn_a_figure_into_a_promise(title):
    from director.direction import _story

    class MixedClaim:
        def ask(self, system, prompt, schema, **options):
            return {"hook": title, "summary": "Turnos", "emotion": "neutral"}

    with pytest.raises(RuntimeError, match="gancho"):
        _story(MixedClaim(), ["Nuestra agenda facilita administrar las 30 reservas del día."], [6], {},
               {"audience": {"intent": "vender"}}, "vertical", {})


def test_cta_only_in_a_conditional_opening_is_not_a_customer_story():
    document = script("Si tenés un negocio, tocá el enlace.",
                      ["Mirá este pedido.", "Te ayuda a cobrar."])
    assert "story.cta-first" in warnings(document), diagnostic("El pedido inicial queda sin revisar.")


@pytest.mark.parametrize("question", [
    "¿Pagarías por un turno que nunca pediste?",
    "¿Aceptarías perder una mañana en una fila?",
    "¿Querés ordenar los pedidos de tu local?",
    "¿Te gustaría terminar antes?",
])
def test_a_direct_question_can_identify_the_viewer_without_an_explicit_pronoun(question):
    advice = warnings(script(question, ["Mirá este ejemplo.", "Ahorrás tiempo."]))
    assert "story.audience" not in advice, diagnostic("La pregunta directa se confundió con una introducción impersonal.")


@pytest.mark.parametrize("source, headline", [
    ("En 2026 abrí mi taller y aprendí a organizar los turnos.", "Mi taller en 2026"),
    ("Primero había 3 y después tuve que reorganizar todo el trabajo.", "Al principio eran 3"),
    ("Necesitaba 30 minutos antes de preparar cada pedido.", "30 minutos por pedido"),
    ("La primera consulta del mes salió $ 250 y la pagué en efectivo.", "Una consulta de $250"),
])
def test_generated_headline_preserves_quantities_without_anchoring_an_unrelated_next_word(source, headline):
    from director.direction import _story

    class Rephrasing:
        def ask(self, system, prompt, schema, **options):
            return {"hook": headline, "summary": "El taller", "emotion": "neutral"}

    story = _story(Rephrasing(), [source], [6], {}, {}, "vertical", {})
    assert " ".join(story["hook"]) == headline, diagnostic("Una palabra vecina se confundió con la unidad de la cifra.")


@pytest.mark.parametrize("figure", ["30 minutos", "treinta minutos", "media hora"])
def test_the_same_figure_is_noticed_in_any_spelling(figure):
    advice = warnings(script(f"¿Querés ahorrar {figure}?", ["Mirá este ejemplo con un auto.", "Es un Audi A3 2020."]))
    assert advice.count("story.figure") == 1 and f"«{figure}»" in advice, diagnostic(
        "Una cifra escrita con palabras pasó sin pedir respaldo, o un modelo se tomó por una cifra.")


@pytest.mark.parametrize("headline, refused", [
    ("Media hora por pedido", False), ("30 minutos por pedido", False), ("Tres pasos por pedido", False),
    ("3 pasos por pedido", False), ("Cuarenta minutos por pedido", True), ("30 clientes por pedido", True),
])
def test_a_headline_can_respell_a_figure_and_never_change_it(headline, refused):
    from director.direction import _story

    class Respelled:
        def ask(self, system, prompt, schema, **options):
            return {"hook": headline, "summary": "El taller", "emotion": "neutral"}

    def compose():
        return _story(Respelled(), ["Son tres pasos y necesitaba treinta minutos para cada pedido."], [6], {}, {}, "vertical", {})

    if refused:
        with pytest.raises(RuntimeError, match="cifra"):
            compose()
    else:
        assert " ".join(compose()["hook"]) == headline, diagnostic("Se rechazó la misma cifra escrita de otra forma.")
