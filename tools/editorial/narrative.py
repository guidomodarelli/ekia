"""Early, non-blocking Spanish editorial signals, shared by scripts and timed transcripts."""
from collections import defaultdict
from itertools import repeat
import re

from .audience import normalized, unexplained, validate_audience

OPENING_SECONDS = 3
SIGNALS = {
    "viewer": r"te (?:cuestan?|llego|llegaron|pasan?|quedan?|preocupan?|faltan?|cobran?|parecen?|animas|gustarian?)|"
              r"se te|si (?:sos|tenes|trabajas)|"
              r"(?:pagar|comprar|aceptar|perder|gastar|trabajar|invertir|har|podr|querr)ias|queres|quieres|"
              r"tenes|tienes|perdes|perdiste|pagas|seguis|cansad[oa]|no (?:sabes|podes|llegas)|tu (?:negocio|tiempo|plata|trabajo)",
    "benefit": r"ahorra[rs]?|evita[rs]?|ganas|recuperas|podes|te ayuda|sin (?:tener|perder|hacer|pagar|empezar|copiar)|"
               r"mas (?:rapido|clientes)|menos (?:tiempo|plata|trabajo)|list[oa] para|ya no",
    "proof": r"mira (?:esta|este|como|lo que|la pantalla)|te muestro|en pantalla|por ejemplo|de ejemplo|compara|"
             r"antes y despues|en mi caso|en su caso|caso real",
    "action": r"toca|hace clic|hace click|el boton|en el link|escribime|mandame|comenta|seguime|compra|reserva ahora|"
              r"entra (?:al|en)|pedi (?:una|tu)|suscribite|guardalo|compartilo",
    "feature": r"herramienta|software|plataforma|aplicacion|formato|estructura|funcionalidades|interfaz|algoritmo",
    "filler": r"hoy te voy a (?:mostrar|contar)|acabo de encontrar|en este video|la mejor herramienta|hola a todos",
    "guarantee": r"(?:te )?garantiz(?:o|amos)|garantizad[ao]s?|si o si|sin ningun riesgo|100 por ciento seguro",
}
PATTERNS = {key: re.compile(rf"\b(?:{value})\b") for key, value in SIGNALS.items()}
VALUE = r"\d+(?:[.,]\d+)*"
UNIT = (r"(?:%|(?:por ciento|d[ií]as?|horas?|minutos?|segundos?|semanas?|mes(?:es)?|años?|"
        r"clientes?|ventas?|reservas?|turnos?|pedidos?|pesos?|d[oó]lar(?:es)?|euros?|ars|usd|"
        r"mil|mill[oó]n(?:es)?|km(?:/h)?|kg|cm|metros?)\b)")
CURRENCY = r"(?:US\$|[$€£])"
NUMBER = re.compile(rf"{VALUE}\s*{UNIT}|{CURRENCY}\s*{VALUE}", re.I)
QUANTITY = re.compile(rf"(?:{CURRENCY}\s*)?{VALUE}(?:\s*{UNIT})?", re.I)
TAG = re.compile(r"<[^>]+>")


def quantities(text):
    """Retain explicit units and currency, never an arbitrary word adjacent to a bare number."""
    return {re.sub(r"\s+", "", value.casefold()) for value in QUANTITY.findall(text)}


def signals_in(text):
    clean = normalized(text)
    result = {}
    for name, pattern in PATTERNS.items():
        for match in pattern.finditer(clean):
            before = clean[:match.start()].split()
            if name == "guarantee" and {"no", "nunca", "tampoco", "sin"}.intersection(before[-3:]):
                continue
            result[name] = len(before)
            break
    return result


DIRECT_CONDITION = re.compile(r"^si (ten[eé]s [^,;.!?]+),\s*(.+)", re.I)


def audience_question(text):
    """Only recast an explicit audience condition followed by an invitation, never a conditional outcome."""
    match = DIRECT_CONDITION.match(text.strip())
    if match and "action" in signals_in(match[2]) and not re.search(r"\b(?:no|pero|salvo|aunque)\b", match[1], re.I):
        return f"¿{match[1][:1].upper()}{match[1][1:]}?"
    return None


def _segment(text, times):
    """Map normalized tokens back to voice time even for punctuation-only words."""
    offsets = [start for token, start in zip(text.split(), times) for _ in normalized(token).split()]
    return {"text": text, "start": times[0], "times": offsets,
            "signals": {key: offsets[index] for key, index in signals_in(text).items()}}


def _first(lines, key):
    return next((line for line in lines if key in line["signals"]), None)


def _issues(lines, audience, title, sales, needs_action):
    if not lines:
        return
    opening = lines[0]
    signals = opening["signals"]
    if sales and title:
        if "guarantee" in signals_in(title):
            yield "guarantee", 0, "Revisá la garantía en la placa y limitá el texto a lo comprobable."
        if NUMBER.search(title):
            yield "figure", 0, "Verificá la cifra de la placa contra la fuente del dato."
    previous = set()
    for line in lines:
        text = line["text"]
        start = line["start"]
        if normalized(text) in previous and len(text.split()) >= 3:
            yield "repetition", start, "Esta frase ya apareció. Conservála solo si el remate necesita la repetición."
        previous.add(normalized(text))
        if sales and "guarantee" in line["signals"]:
            yield "guarantee", start, "Revisá la garantía. Mostrá qué podés comprobar y qué depende de terceros."
        if sales and NUMBER.search(text):
            yield "figure", start, "Comprobá la cifra y su alcance. Distinguí un caso real de un resultado general."
    title_terms = set()
    for term, plain, _ in unexplained(title, audience):
        title_terms.add(term)
        yield "jargon", 0, f"En la placa probá «{plain}» en lugar de «{term}»."
    if audience.get("jargon"):
        times = [time for line in lines for time in line["times"]]
        for term, plain, index in unexplained(" ".join(line["text"] for line in lines), audience):
            if term not in title_terms:
                yield "jargon", times[index], f"Antes de «{term}», explicá «{plain}». Respetá la voz si ya está grabada."
    if not sales:
        return
    viewer = _first(lines, "viewer")
    if viewer is None:
        yield "audience", 0, "No detecté a quién le pasa. Abrí con una situación que pueda reconocer."
    elif viewer["signals"]["viewer"] > OPENING_SECONDS:
        question = audience_question(viewer["text"])
        suggestion = viewer["text"][:130]
        if question:
            suggestion = viewer["text"].split(",", 1)[0] + "» como «" + question
        yield "late-audience", viewer["signals"]["viewer"], f"Probá abrir con la situación de «{suggestion}»."
    if "filler" in signals or signals.get("feature", float("inf")) < signals.get("viewer", float("inf")):
        yield "product-first", 0, "La apertura presenta el producto o el video. Probá empezar por el problema."
    if "action" in signals:
        yield "cta-first", signals["action"], "Probá mostrar qué cambia antes de pedirle algo al público."
    if not _first(lines, "benefit"):
        yield "benefit", 0, "Traducí una función al cambio concreto para quien mira."
    if not any("proof" in line["signals"] and "action" not in line["signals"] for line in lines):
        yield "proof", 0, "No detecté una demostración. Mostrá un ejemplo comprobable con datos autorizados."
    calls = [line for line in lines if "action" in line["signals"]]
    if len(calls) > 1:
        yield "cta-repeat", calls[1]["signals"]["action"], "Revisá si alcanza con una invitación al final."
    if needs_action and not calls:
        yield "action", lines[-1]["start"], "Verificá que quede claro el próximo paso."


def _review(lines, audience, title, sales, needs_action):
    findings = [{"code": "story." + code, "time": round(time, 3), "advice": advice}
                for code, time, advice in _issues(lines, audience, title, sales, needs_action)]
    return {"findings": findings, "beats": [{"start": line["start"], "signals": line["signals"]}
                                            for line in lines]}


def review_cut(words, groups, audience, title):
    """Keep real timestamps. A silent clip has no claims to evaluate."""
    validate_audience(audience)
    lines = []
    for group in groups:
        if not group:
            continue
        text = " ".join(words[index]["word"] for index in group)
        times = [time for index in group for time in repeat(words[index]["start"], len(words[index]["word"].split()))]
        lines.append(_segment(text, times))
    return _review(lines, audience, title, audience.get("intent") == "vender", bool(audience.get("action")))


def _script_segments(values, pace):
    lines = []
    count = 0
    for value in values:
        text = TAG.sub(" ", str(value or "")).strip()
        if text:
            length = len(text.split())
            lines.append(_segment(text, [index / pace for index in range(count, count + length)]))
            count += length
    return lines


def review_script(document, hooks, parts, pace):
    """Review each alternative independently without treating other hooks as repeated dialogue."""
    audience = document.get("audience", {})
    validate_audience(audience)
    sales = document.get("intencion") == "vender"
    request = document.get("pedido")
    needs_action = isinstance(request, dict) and request.get("tipo") in ("mensaje", "comenta", "enlace")
    notices = defaultdict(list)
    endings = [document.get("cierre"), *(document.get("cierres_extra") or [])]
    for number, hook in enumerate(hooks, 1):
        body = [hook.get("dice"), *(part.get("texto") for part in parts)]
        card = TAG.sub(" ", str(hook.get("placa") or ""))
        shared = set()
        for index, ending in enumerate(endings, 1):
            lines = _script_segments([*body, ending], pace)
            for code, time, advice in _issues(lines, audience, card, sales, needs_action):
                if index > 1 and (code, time, advice) in shared:
                    continue
                if index == 1 and ending and time < lines[-1]["start"]:
                    shared.add((code, time, advice))
                variant = f", cierre {index}" if len(endings) > 1 and (code, time, advice) not in shared else ""
                notices["story." + code, advice].append(f"gancho {number}{variant} ≈ {time:.1f} s")
    return [f"[{code}] {', '.join(labels)} · {advice}" for (code, advice), labels in notices.items()]
