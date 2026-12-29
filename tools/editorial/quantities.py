"""Read an amount the same way in digits and in words, without taking a model, an hour or a turn of phrase for one.

Slate keeps the same file in verification/script_lint. Its contract test compares both readings.
"""
from dataclasses import dataclass
import re

ONES = ("cero", "un", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve", "diez", "once", "doce", "trece",
        "catorce", "quince", "dieciseis", "diecisiete", "dieciocho", "diecinueve", "veinte", "veintiun", "veintidos",
        "veintitres", "veinticuatro", "veinticinco", "veintiseis", "veintisiete", "veintiocho", "veintinueve")
TENS = {"treinta": 30, "cuarenta": 40, "cincuenta": 50, "sesenta": 60, "setenta": 70, "ochenta": 80, "noventa": 90}
HUNDREDS = {"cien": 100, "ciento": 100, "doscientos": 200, "trescientos": 300, "cuatrocientos": 400, "quinientos": 500,
            "seiscientos": 600, "setecientos": 700, "ochocientos": 800, "novecientos": 900}
VALUES = {**{word: value for value, word in enumerate(ONES)}, "uno": 1, "una": 1, "veintiuno": 21, "veintiuna": 21,
          **TENS, **HUNDREDS, **{word[:-2] + "as": value for word, value in HUNDREDS.items() if word.endswith("os")}}
ACCENTS = str.maketrans("áéíóú", "aeiou")


def _words(names):
    return "|".join(sorted(names, key=len, reverse=True))


_BELOW_TEN = _words([*ONES[1:10], "uno", "una"])
_BELOW_HUNDRED = rf"(?:(?:{_words(TENS)})(?:\s+y\s+(?:{_BELOW_TEN}))?|{_words([*ONES, 'uno', 'una', 'veintiuno', 'veintiuna'])})"
_BELOW_THOUSAND = (rf"(?:(?:{_words([word for word in VALUES if VALUES[word] >= 100])})(?:\s+{_BELOW_HUNDRED})?"
                   rf"|{_BELOW_HUNDRED})")
SPELLED = (rf"(?:(?:{_BELOW_THOUSAND}\s+)?mil(?:\s+{_BELOW_THOUSAND})?|{_BELOW_THOUSAND})(?:\s+mill(?:on|ones)"
           rf"(?:\s+y\s+medio|\s+(?:{_BELOW_THOUSAND}\s+)?mil(?:\s+{_BELOW_THOUSAND})?)?)?\b")
# «Mil gracias» counts nothing. A year or the number of a document is a name.
IDIOM = re.compile(r"\s+(?:de\s+)?(?:amores|gracias|veces|cosas|formas|maneras|disculpas|perdones|historias|vueltas|excusas)\b")
PRAISE = re.compile(r"\bsos\s+$")
LARGE = 1_000
YEARS = range(1900, 2100)
NAMED = re.compile(r"(?:n°|nº|\b(?:numero|codigo(?:\s+postal)?|expediente|articulo|ley|decreto|modelo|ruta|interno|dni|cuit|factura|"
                   r"turno|multa|telefono|tel|cp))\s*(?:n°|nº|numero|es)?\s*[:.]?\s*$")
# «30000» alone may be an address, a phone or a model. What it does to the money or the time says it is a figure.
MEASURED_BEFORE = re.compile(r"\b(?:(?:ahorr|gan|pag|cobr|gast|recuper|factur|sum)(?:a|as|o|u?e|an|ar|ara|aras|arte|ate|amos|aste|aron|aba|abas|ando)|cuestan?|costo|costaba|"
                             r"salen?|salio|valen?|vendi[oa]?|vendes?|perdes?|perdio|perdiste)\s+"
                             r"(?:hasta\s+|casi\s+|unos\s+|mas\s+de\s+)?$")
MEASURED_AFTER = re.compile(r"\s+(?:por|al|a\s+la|cada)\s+(?:mes|semana|dia|año)\b")
GROUPED = re.compile(r"\d{1,3}(?:\.\d{3})+(?!\d)")
DIGITS = r"\d+(?:[.,]\d+)*(?:\s*(?:mil(?:\s+millones)?|mill(?:on|ones)(?:\s+y\s+medio)?)\b)?"
NUMBER = rf"(?:{DIGITS}|\bmedio\s+millon\b|\b{SPELLED})"
SECONDS = {"segundo": 1, "minuto": 60, "hora": 3600}
UNITS = {
    "%": r"%|por\s+ciento\b", "segundo": r"(?:segundos?|segs?)\b", "minuto": r"(?:minutos?|mins?)\b",
    "hora": r"(?:horas?|hs)\b", "día": r"dias?\b", "semana": r"semanas?\b", "mes": r"mes(?:es)?\b", "año": r"años?\b",
    "cliente": r"clientes?\b", "venta": r"ventas?\b", "reserva": r"reservas?\b", "turno": r"turnos?\b",
    "pedido": r"pedidos?\b", "peso": r"(?:de\s+)?(?:pesos?|ars)\b", "dólar": r"(?:de\s+)?(?:dolar(?:es)?|usd)\b",
    "euro": r"(?:de\s+)?euros?\b", "km/h": r"km/h\b", "km": r"(?:km|kilometros?)\b", "kg": r"(?:kg|kilos?)\b",
    "cm": r"(?:cm|centimetros?)\b", "metro": r"metros?\b",
}
CURRENCY = {"us$": "dólar", "usd": "dólar", "u$s": "dólar", "$": "peso", "€": "euro", "£": "libra"}
_UNIT = "|".join(f"(?P<u{index}>{pattern})" for index, pattern in enumerate(UNITS.values()))
_NOT_INSIDE = r"(?<![\w.,/:-])"
AMOUNT = re.compile(
    rf"{_NOT_INSIDE}(?:(?P<sign>us\$|u\$s|usd(?![a-z])|[$€£])\s*(?P<money>{DIGITS})|(?P<half>media\s+hora|medio\s+minuto|1/2\s+hora)\b|"
    rf"(?:entre\s+)?(?P<low>{NUMBER})(?:\s*(?:-|–|—|\by\b|\ba\b|\bo\b)\s*(?P<high>{NUMBER}))?\s*(?:{_UNIT})"
    rf"(?P<and_half>\s+y\s+(?:medi[ao]|cuarto)\b)?|(?P<large>{NUMBER}\b))")
# «Un cliente te pregunta» presents someone. «Un día» is an amount only when something takes or saves that day.
SINGLE = re.compile(r"(?:un|una|uno)\b")
COUNTED = {"cliente", "venta", "reserva", "turno", "pedido"}
LASTS = re.compile(r"(?:\ben|\bde|\bhace|\bdurante|\bmenos|\b(?:ahorr|gan|tard|dur|llev|perd|recuper)\w*)\s+$")
# «Recupera una venta» measures a result. «Una venta se cae» tells what happens and «conseguí un turno» is an errand.
RESULT = re.compile(r"\b(?:recuper|gan|ahorr|sum|consegu|consig|perd|pierd)\w*\s+$")
RESULTS = {"cliente", "venta", "reserva"}
AT_HOUR = re.compile(r"\blas?\s+$")
BARE = re.compile(rf"{_NOT_INSIDE}{DIGITS}")
BARE_WORD = re.compile(rf"\b{SPELLED}")

_HOUR = rf"(?:\d{{1,2}}(?::[0-5]\d)?(?![\d:])|(?:{_words(ONES[1:25] + ('una',))})\b)"


def _moment_named(name):
    return (rf"(?P<{name}>{_HOUR})(?P<{name}_more>\s+y\s+(?:media|cuarto)\b)?"
            rf"(?P<{name}_part>\s+de\s+la\s+(?:mañana|tarde|noche|madrugada)\b)?")


_NO_UNIT = rf"(?!\s*(?:{'|'.join(pattern for unit, pattern in UNITS.items() if unit != 'hora')}))"
HOURS_BETWEEN = re.compile(
    rf"\b(?:de|desde|entre)\s+(?:las?\s+)?{_moment_named('first')}(?:\s+(?:a|hasta|y)\s+|\s*[-–—]\s*)"
    rf"(?:las?\s+)?{_moment_named('last')}{_NO_UNIT}"
    rf"(?!\s+\w+(?:os|as|es)\b)")
AFTER_HOUR = r"(?=\s*(?:[^\w\s]|$|(?:de|del|y|en|hs|h|horas|pero|cuando|mientras|porque|no|ya)\b))"
HOUR = re.compile(rf"\b(?:es|son|era|eran|a|desde|hasta|de|sobre)\s+las?\s+{_moment_named('at')}{AFTER_HOUR}")
MINUTES_A_DAY = 24 * 60


@dataclass(frozen=True)
class Amount:
    """One stated measure. `literal` keeps the words of the script and `key` is the same for every way to write them."""
    start: int
    end: int
    literal: str
    key: tuple


def _fold(text):
    """Accents never change the length, so every place still points to the original text."""
    return text.lower().translate(ACCENTS)


def value_of(text):
    """The number a person reads, or None."""
    text = _fold(text).strip()
    if re.fullmatch(r"medio\s+millon", text):
        return 500_000.0
    whole_part = re.sub(r"(?<=\bmillon|llones)\s+y\s+medio$", "", text)
    if whole_part != text:
        whole_value = value_of(whole_part)
        return None if whole_value is None else whole_value + 500_000
    match = re.match(r"(\d+(?:[.,]\d+)*)", text)
    if match:
        digits = match[1]
        whole = re.fullmatch(r"\d{1,3}(?:\.\d{3})+(?:,\d+)?", digits)
        value = float((digits.replace(".", "") if whole else digits).replace(",", ".", 1)) if digits.count(",") < 2 \
            and (whole or digits.count(".") + digits.count(",") < 2) else None
        rest = text[match.end():].strip()
        return None if value is None else value * {"": 1, "mil": 1_000}.get(rest, 1_000_000_000 if rest.startswith("mil ") else 1_000_000)
    total = part = 0
    for word in text.split():
        if word == "mil":
            total, part = total + (part or 1) * 1_000, 0
        elif word in ("millon", "millones"):
            total, part = (total + part or 1) * 1_000_000, 0
        elif word != "y":
            if word not in VALUES:
                return None
            part += VALUES[word]
    return float(total + part)


def _is_figure(match, folded, value):
    """Whether a number without a unit is a figure and not a year, a name, an address or a turn of phrase."""
    text, before = match["large"], folded[:match.start()]
    # nobody writes the number of an invoice as «30 mil»
    if value is None or value < LARGE or PRAISE.search(before):
        return False
    if text[-1].isdigit() and NAMED.search(before) and not MEASURED_AFTER.match(folded, match.end()):
        return False
    in_words = not text[0].isdigit()
    if in_words and IDIOM.match(folded, match.end()):
        return False
    if MEASURED_BEFORE.search(before) or MEASURED_AFTER.match(folded, match.end()):
        return True
    if in_words:
        return text != "mil" and not (value in YEARS and value % 100)
    return bool(GROUPED.match(text)) or not text[-1].isdigit()


def amounts(text):
    """Every measure with its unit, in order. Small bare numbers, years, models, hours of the day and «un auto» are left out."""
    folded = _fold(text)
    found = []
    for match in AMOUNT.finditer(folded):
        unit = next((name for index, name in enumerate(UNITS) if match[f"u{index}"]), "")
        before = folded[:match.start()]
        if unit and SINGLE.fullmatch(match["low"]) and not match["high"] and (
                unit == "día" and not LASTS.search(before)
                or unit in COUNTED and not (unit in RESULTS and RESULT.search(before) or MEASURED_AFTER.match(folded, match.end()))):
            continue
        if unit == "hora" and AT_HOUR.search(before):
            continue
        if match["sign"]:
            unit, values = CURRENCY[match["sign"]], [value_of(match["money"])]
        elif match["half"]:
            unit, values = ("minuto" if "minuto" in match["half"] else "hora"), [.5]
        else:
            values = [value_of(part) for part in (match["low"] or match["large"], match["high"]) if part]
            if match["and_half"] and values[-1] is not None:
                values[-1] += .25 if "cuarto" in match["and_half"] else .5
            if match["large"] and not _is_figure(match, folded, values[0]):
                continue
        if unit in SECONDS:
            values, unit = [None if value is None else value * SECONDS[unit] for value in values], "tiempo"
        # a number nobody can read only equals itself
        values = [match[0] if value is None else value for value in values]
        found.append(Amount(match.start(), match.end(), text[match.start():match.end()], (unit, *values)))
    return found


def _measures(text):
    return {amount.key for amount in amounts(text)}


def stated(text):
    """The figures a headline commits to: its measures and any number in digits."""
    covered = amounts(text)
    return _measures(text) | {("", value_of(match[0])) for match in BARE.finditer(_fold(text))
                              if not any(one.start <= match.start() < one.end for one in covered)}


def supported(text):
    """Everything a source backs up, including the numbers it only writes in words."""
    covered = amounts(text)
    return stated(text) | {("", value_of(match[0])) for match in BARE_WORD.finditer(_fold(text))
                           if not any(one.start <= match.start() < one.end for one in covered)}


def _moment(match, name):
    text = match[name]
    hour, _, minutes = text.partition(":")
    value = int(value_of(hour)) * 60 + int(minutes or 0)
    more, part = match[f"{name}_more"], match[f"{name}_part"]
    value += 30 if more and "media" in more else 15 if more else 0
    if part and re.search("noche|madrugada", part) and 12 * 60 <= value < 13 * 60:
        value -= 12 * 60
    elif part and re.search("tarde|noche", part) and value < 12 * 60:
        value += 12 * 60
    return value, bool(part) or ":" in text


def hours_between(text):
    """The spans of the day a text states, in minutes. «De nueve a cinco» ends in the afternoon and «de 22 a 6» the next day."""
    spans = []
    for match in HOURS_BETWEEN.finditer(_fold(text)):
        (first, named), (last, exact) = _moment(match, "first"), _moment(match, "last")
        if last <= first:
            # after «de 18», «a 8» is read in the same 24 hours
            afternoon = last < 12 * 60 and not exact and last + 12 * 60 > first and (named or first < 13 * 60)
            last += 12 * 60 if afternoon else MINUTES_A_DAY
        spans.append((first, last))
    return spans


def hours_outside(text, spans):
    """Literal hours that fall outside every span. An hour that could be morning or afternoon gets the benefit of the doubt."""
    folded = _fold(text)
    taken = [match.span() for match in HOURS_BETWEEN.finditer(folded)]
    outside = []
    for match in HOUR.finditer(folded):
        if any(start < match.end() and match.start() < end for start, end in taken):
            continue
        value, exact = _moment(match, "at")
        options = [value] if exact or value >= 12 * 60 else [value, value + 12 * 60]
        if spans and not any(first <= option <= last or first <= option + MINUTES_A_DAY <= last
                             for option in options for first, last in spans):
            outside.append(text[match.start("at"):match.end()])
    return outside
