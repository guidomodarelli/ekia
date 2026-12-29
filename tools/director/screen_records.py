"""A form, a document, a quote or a calendar: what a system writes down, filled with the data of the case.

A label is always drawn, also when the voice says the same word: without it nobody knows what the value is.
"""
from datetime import date, datetime, timedelta
from decimal import Decimal
import re

from editorial.audience import normalized
from .screen_text import BODY_SIZES, GAP, INK, NAME_SIZE, NOTE_SIZE, PADDING, SOFT, WIDTH, filled, measure, plain

# The first state is the usual one, like in the messages.
RECORDS = {"form": ("draft", "sent"), "document": ("ready", "draft"), "quote": ("draft", "sent"),
           "calendar": ("confirmed", "pending")}
# These copy what someone asked for, so it has to be read before in the video.
COPIES = {"form", "calendar"}
RECORD_FIELDS = {"form": {"name", "state", "fields"}, "document": {"name", "state", "text", "fields"},
                 "quote": {"name", "state", "fields", "total"}, "calendar": {"name", "state", "day", "time", "date"}}

WEEKDAYS = ("lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo")
MONTHS = ("enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre")
CLOCK = re.compile(r"(?:a (?:la|las) )?(\d{1,2})(?:[:.](\d{2}))?\s*(?:h(?:oras?)?\.?)?"
                   r"\s*(?:(?P<period>[ap])\.?\s?m\.?|(?:de la )?(?P<part>mañana|madrugada|tarde|noche))?", re.I)
FIRST_CLEAR_HOUR = 7   # «a las 4» can be two different hours, and «a las 9» rarely is
AMOUNT = re.compile(r"(?P<minus>[-−]?)\s*(?P<symbol>[^\d\s,.\-−]*)\s*(?P<figure>\d{1,3}(?:[. \u00a0\u202f]\d{3})+(?:,\d+)?|\d+(?:,\d+)?)")
LINE, INPUT, ACCENT, EVENT = "#D5DAE1", "#F4F6F9", "#1D4ED8", "#DCE7FF"
HOUR_HEIGHT, HOURS_WIDTH = 96, 110


def _day(pieces, label):
    words = normalized(plain(pieces)).split()
    found = [index for index, name in enumerate(WEEKDAYS) if normalized(name) in words]
    if len(found) != 1:
        raise ValueError(f"{label} necesita en day un día de la semana, como jueves.")
    return found[0]


def _time(pieces, label):
    text = plain(pieces)
    match = CLOCK.fullmatch(text.strip())
    if not match or int(match[1]) > 23 or int(match[2] or 0) > 59:
        raise ValueError(f"{label} necesita en time una hora en números, como 16 h o 16:30.")
    hour, minute = int(match[1]), int(match[2] or 0)
    period = (match["period"] or match["part"] or "").lower()
    if period:
        if not 1 <= hour <= 12:
            raise ValueError(f"{label} mezcla una hora de 24 horas con una de 12. Corregí time.")
        after_noon = period in ("p", "tarde") or (period == "noche" and hour != 12)
        hour = hour % 12 + (12 if after_noon else 0)
    elif hour < FIRST_CLEAR_HOUR and ":" not in text:
        raise ValueError(f"{label} dice «{text}» en time, y puede ser a la mañana o a la tarde. Escribila como 16 h.")
    return hour, minute


def _date(value, case, weekday, label):
    if value is None:
        return None, []
    pieces = filled(value, case, f"{label}, date")
    if len(pieces) != 1 or pieces[0][1] is None:
        raise ValueError(f"{label} necesita en date un dato del caso como {{fecha}}.")
    text = plain(pieces)
    try:
        chosen = datetime.strptime(text, "%d/%m/%Y").date() if "/" in text else date.fromisoformat(text)
    except ValueError:
        raise ValueError(f"{label} necesita en date una fecha completa como 18/03/2027.") from None
    if chosen.weekday() != weekday:
        raise ValueError(f"{label} dice {WEEKDAYS[weekday]}, y el {chosen.day} de {MONTHS[chosen.month - 1]} de {chosen.year} es "
                         f"{WEEKDAYS[chosen.weekday()]}. Corregí day o date.")
    return chosen.isoformat(), pieces


def _amount(pieces):
    match = AMOUNT.fullmatch(plain(pieces).strip())
    if match is None:
        return None
    figure = Decimal("".join(match["figure"].split()).replace(".", "").replace(",", "."))
    return match["symbol"], -figure if match["minus"] else figure


def _check_total(fields, total, label):
    """Someone will add it up. Only when every line is an amount in the same money can it be checked."""
    amounts = [_amount(value) for _, value in fields]
    expected = _amount(total)
    if expected is None or None in amounts or {symbol for symbol, _ in amounts} != {expected[0]}:
        return
    if sum(figure for _, figure in amounts) != expected[1]:
        raise ValueError(f"{label} suma otra cosa que «{plain(total)}». Corregí total o el valor de una línea.")


def _fields(value, case, label):
    if not isinstance(value, list) or not value or not all(isinstance(item, dict) and set(item) == {"label", "value"} for item in value):
        raise ValueError(f"{label} necesita en fields una lista con label y value.")
    names = [item["label"].strip() if isinstance(item["label"], str) else "" for item in value]
    if not all(names) or len({normalized(name) for name in names}) != len(names):
        raise ValueError(f"{label} necesita un label distinto en cada dato.")
    return [([(name, None)], filled(item["value"], case, f"{label}, {name}")) for name, item in zip(names, value)]


def resolve_record(label, component, screen, case):
    """The data of the record, checked against itself. @raises ValueError with what to correct."""
    allowed = RECORD_FIELDS[component]
    if set(screen) - allowed:
        raise ValueError(f"{label} admite en screen de {component} {', '.join(sorted(allowed))}.")
    resolved = {"name": filled(screen.get("name"), case, f"{label}, name"), "text": [], "fields": [], "total": []}
    if component == "calendar":
        day, time = (filled(screen.get(key), case, f"{label}, {key}") for key in ("day", "time"))
        weekday = _day(day, label)
        chosen, date_text = _date(screen.get("date"), case, weekday, label)
        return {**resolved, "day": day, "time": time, "weekday": weekday, "clock": _time(time, label),
                "date": chosen, "date_text": date_text}
    if component != "document" or "fields" in screen:
        resolved["fields"] = _fields(screen.get("fields"), case, label)
    if component == "document":
        resolved["text"] = filled(screen.get("text"), case, f"{label}, text")
    if component == "quote":
        resolved["total"] = filled(screen.get("total"), case, f"{label}, total")
        _check_total(resolved["fields"], resolved["total"], label)
    return resolved


def record_texts(screen):
    pairs = [text for field in screen["fields"] for text in field]
    return [screen["name"], screen["text"], *pairs, screen["total"], screen.get("day", []), screen.get("time", []), screen.get("date_text", [])]


def _title(sheet, screen, state):
    sheet.write(screen["name"], size=NAME_SIZE, weight="SemiBold")
    sheet.write([(state, None)], size=NOTE_SIZE, color=SOFT)
    sheet.height += GAP


def _rule(sheet):
    sheet.shapes.append(("box", (PADDING, sheet.height, WIDTH - PADDING, sheet.height + 2), LINE, 1))
    sheet.height += GAP / 2


def _inputs(sheet, screen, size):
    for name, value in screen["fields"]:
        sheet.write(name, size=NOTE_SIZE, color=SOFT)
        top, place = sheet.height, len(sheet.shapes)
        sheet.height += 8
        sheet.write(value, x=PADDING + 20, width=WIDTH - 2 * PADDING - 40, size=size)
        sheet.height += 8
        sheet.shapes.insert(place, ("box", (PADDING, top, WIDTH - PADDING, sheet.height), INPUT, 14))
        sheet.height += GAP / 2


def _lines(sheet, screen, size):
    for name, value in screen["fields"]:
        _rule(sheet)
        sheet.write(name, size=NOTE_SIZE, color=SOFT)
        sheet.write(value, size=size)
        sheet.height += GAP / 2


def _week(sheet, screen):
    column = (WIDTH - 2 * PADDING) / len(WEEKDAYS)
    height = 64 if screen["date"] is None else 112
    today = screen["date"] and date.fromisoformat(screen["date"])
    for index, name in enumerate(WEEKDAYS):
        chosen = index == screen["weekday"]
        left = PADDING + index * column
        if chosen:
            sheet.shapes.append(("box", (left + 3, sheet.height, left + column - 3, sheet.height + height), ACCENT, 16))
        rows = [name[:3]]
        if chosen and today:
            bottom = sheet.height + height
            sheet.marks.append((screen["date_text"][0][1], (left + column * .2, bottom - 12, left + column * .8, bottom - 5)))
        if today:
            rows.append(str((today + timedelta(days=index - screen["weekday"])).day))
        for row, text in enumerate(rows):
            weight = "SemiBold" if chosen else "Medium"
            sheet.letters.append((text, left + (column - measure(text, weight, NOTE_SIZE)) / 2, sheet.height + 32 + row * 46, weight,
                                  NOTE_SIZE, "#FFFFFF" if chosen else SOFT))
    sheet.height += height + GAP


def _hours(sheet, screen, size):
    """The hour before, the one of the appointment and the next ones it covers, with the appointment where it starts."""
    hour, minute = screen["clock"]
    sheet.height += NOTE_SIZE / 2
    top = sheet.height
    first = max(0, hour - 1)
    block = top + (hour - first + minute / 60) * HOUR_HEIGHT
    inner = {"x": PADDING + HOURS_WIDTH + 20, "width": WIDTH - 2 * PADDING - HOURS_WIDTH - 40}
    place = len(sheet.shapes)
    sheet.height = block + 10
    sheet.write([*screen["day"], (" · ", None), *screen["time"]], size=size, weight="SemiBold", **inner)
    bottom = sheet.height + 10
    last = first
    while top + (last - first) * HOUR_HEIGHT < bottom:
        last += 1
    for index in range(first, last + 1):
        line = top + (index - first) * HOUR_HEIGHT
        sheet.shapes.insert(place, ("box", (PADDING + HOURS_WIDTH, line, WIDTH - PADDING, line + 2), LINE, 1))
        sheet.letters.append((f"{index % 24}:00", PADDING, line, "Medium", NOTE_SIZE, SOFT))
    sheet.shapes.append(("box", (PADDING + HOURS_WIDTH, block, WIDTH - PADDING, bottom), EVENT, 14))
    sheet.shapes.append(("box", (PADDING + HOURS_WIDTH, block, PADDING + HOURS_WIDTH + 8, bottom), ACCENT, 4))
    sheet.height = top + (last - first) * HOUR_HEIGHT + NOTE_SIZE / 2


def lay_record(sheet, screen, size, state):
    """Put the record on the sheet, from top to bottom."""
    if screen["component"] == "calendar" and screen["date"]:
        today = date.fromisoformat(screen["date"])
        state = f"{state} · {MONTHS[today.month - 1]} de {today.year}"
    _title(sheet, screen, state)
    if screen["component"] == "calendar":
        _week(sheet, screen)
        _hours(sheet, screen, size)
        return
    if screen["text"]:
        sheet.write(screen["text"], size=size, color=INK)
        sheet.height += GAP
    (_inputs if screen["component"] == "form" else _lines)(sheet, screen, size)
    if screen["total"]:
        _rule(sheet)
        sheet.write([("Total", None)], size=NOTE_SIZE, weight="SemiBold")
        sheet.write(screen["total"], size=BODY_SIZES[0] if size > BODY_SIZES[-1] else size, weight="SemiBold")
