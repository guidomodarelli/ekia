"""Draw a comment, a message, a reply, a notice, a post or a record from the data of its case.

Everything on the screen is text the draft wrote, so another channel, name or value is another draft and never another
picture. What does not fit is refused with what to shorten: nothing is cut, covered or left out.
"""
from PIL import Image, ImageDraw, ImageOps

from editorial.b_roll import MATTE
from .screen_records import RECORDS, lay_record, record_texts, resolve_record
from .screen_text import (BODY_SIZES, GAP, MAX_HEIGHT, NAME_SIZE, NOTE_SIZE, PADDING, SHARPNESS, SOFT, WIDTH, Sheet, TooBig,
                          drawable, filled, font, plain)

SCREEN = "screen"
CHANNELS = {"instagram": ("Instagram", "#C2185B"), "whatsapp": ("WhatsApp", "#0B7A55"), "tiktok": ("TikTok", "#111820"),
            "facebook": ("Facebook", "#1259C3"), "email": ("Correo", "#7A3E00"), "web": ("Sitio web", "#4338CA")}
STATES = {"published": "Publicado", "pending": "Pendiente", "answered": "Respondido", "draft": "Borrador", "sent": "Enviado",
          "delivered": "Entregado", "read": "Leído", "received": "Recibido", "unread": "Sin leer",
          "ready": "Listo", "confirmed": "Confirmado"}
# The first state is the usual one, for a draft that does not say it.
COMPONENTS = {"comment": ("published", "pending", "answered"), "reply": ("published", "pending"),
              "message": ("received", "unread", "pending", "sent", "delivered", "read"), "notice": ("unread", "read"),
              "post": ("published", "draft"), **RECORDS}
OWN_MESSAGE = {"pending", "sent", "delivered", "read"}
FIELDS = {"name", "avatar", "channel", "text", "state", "quoted", "image"}

AVATAR = 88
PAPER, BUBBLE, OWN_BUBBLE, MARK = "#FFFFFF", "#EEF1F5", "#DDF5E8", "#FFD54A"
AVATARS = ("#5B4BDB", "#A23B00", "#0B6E8A", "#8A1C5B", "#2F6B1F")
ENTER, HIGHLIGHT, RISE = 0.24, 0.16, 28
NAMED = 0.35   # the light left on a value once the voice names the next one, so a single one leads the eye


def _option(value, allowed, label):
    if value not in allowed:
        raise ValueError(f"{label} admite {', '.join(allowed)}.")
    return value


def _picture(name, catalog, label):
    if name is not None and (not isinstance(name, str) or catalog.get(name, {}).get("kind") != "image"):
        raise ValueError(f"{label} necesita el id de una imagen de catalog.json.")
    return name


def resolve_screen(label, component, screen, case, shows, catalog):
    """The texts with their data, once they are known to fit. @raises ValueError with what to correct."""
    if component not in COMPONENTS:
        raise ValueError(f"{label} describe una pantalla. En component va {', '.join(COMPONENTS)}.")
    if not isinstance(screen, dict) or component not in RECORDS and set(screen) - FIELDS:
        raise ValueError(f"{label} admite en screen {', '.join(sorted(FIELDS))}.")
    if case is None:
        raise ValueError(f"{label} necesita en case de quién es lo que se lee en la pantalla.")
    states = COMPONENTS[component]
    state = _option(screen.get("state", states[0]), states, f"{label}, state de {component}")
    if component in RECORDS:
        resolved = {"component": component, "state": state, "image": None, **resolve_record(label, component, screen, case)}
    else:
        resolved = _resolve_message(label, component, screen, state, case, catalog)
    written = written_values(resolved)
    unseen = [name for name in shows if name not in written]
    if unseen:
        raise ValueError(f"{label} nombra {', '.join(unseen)} y la pantalla no lo escribe. Sumá {{{unseen[0]}}} en screen.")
    try:
        compose(resolved)
    except ValueError as error:
        raise ValueError(f"{label}: {error}") from error
    return resolved


def _resolve_message(label, component, screen, state, case, catalog):
    resolved = {"component": component, "state": state, "name": filled(screen.get("name"), case, f"{label}, name"),
                "text": filled(screen.get("text"), case, f"{label}, text"),
                "channel": _option(screen.get("channel"), CHANNELS, f"{label}, channel"),
                "avatar": _picture(screen.get("avatar"), catalog, f"{label}, avatar"),
                "image": _picture(screen.get("image"), catalog, f"{label}, image"), "quoted": None}
    if resolved["image"] and component != "post":
        raise ValueError(f"{label} usa image, que es de post.")
    quoted = screen.get("quoted")
    if component == "reply" or quoted is not None:
        if component not in ("reply", "message") or not isinstance(quoted, dict) or set(quoted) != {"name", "text"}:
            raise ValueError(f"{label} necesita en quoted el name y el text de lo que se responde. Es de reply y message.")
        resolved["quoted"] = {key: filled(quoted[key], case, f"{label}, quoted.{key}") for key in ("name", "text")}
    return resolved


def _texts(screen):
    if screen["component"] in RECORDS:
        return [piece for text in record_texts(screen) for piece in text]
    quoted = screen["quoted"] or {}
    return [piece for text in (screen["name"], screen["text"], quoted.get("name", []), quoted.get("text", [])) for piece in text]


def written_values(screen):
    """The names of the case data that are read on the screen."""
    return {name for _, name in _texts(screen) if name is not None}


def describe(screen):
    """One line for the catalog of the draft and the report."""
    if screen["component"] in RECORDS:
        parts = [*(f"{plain(name)}: {plain(value)}" for name, value in screen["fields"]),
                 *(plain(text) for text in (screen["text"], screen["total"], screen.get("day", []), screen.get("date_text", []), screen.get("time", [])) if text)]
        return f"{plain(screen['name'])}, {STATES[screen['state']].lower()} · {', '.join(parts)}"
    return f"{CHANNELS[screen['channel']][0]}, {STATES[screen['state']].lower()} · {plain(screen['name'])}: {plain(screen['text'])}"


def _header(sheet, screen, x, width):
    top = sheet.height
    initial = next((letter for letter in plain(screen["name"]) if letter.isalnum()), "·").upper()
    color = AVATARS[sum(map(ord, plain(screen["name"]))) % len(AVATARS)]
    sheet.shapes.append(("avatar", (x, top, x + AVATAR, top + AVATAR), color, initial, screen["avatar"]))
    left = x + AVATAR + GAP
    sheet.write(screen["name"], x=left, width=width - AVATAR - GAP, size=NAME_SIZE, weight="SemiBold")
    channel, accent = CHANNELS[screen["channel"]]
    sheet.write([(f"{channel} · {STATES[screen['state']]}", None)], x=left, width=width - AVATAR - GAP, size=NOTE_SIZE,
                color=accent)
    sheet.height = max(sheet.height, top + AVATAR) + GAP


def _quote(sheet, quoted, x, width):
    top = sheet.height
    sheet.write(quoted["name"], x=x + GAP, width=width - GAP, size=NOTE_SIZE, weight="SemiBold", color=SOFT)
    sheet.write(quoted["text"], x=x + GAP, width=width - GAP, size=BODY_SIZES[-1], color=SOFT)
    sheet.shapes.append(("box", (x, top, x + 6, sheet.height), "#9AA5B1", 3))
    sheet.height += GAP


def _bubble(sheet, screen, size):
    """My messages go to the right and the ones I get to the left, like in any chat."""
    own = screen["state"] in OWN_MESSAGE
    inset, width = 24, WIDTH - 2 * PADDING - 40
    left = PADDING + (40 if own else 0)
    top, place = sheet.height, len(sheet.shapes)
    sheet.height += inset * .7
    if screen["quoted"]:
        _quote(sheet, screen["quoted"], left + inset, width - 2 * inset)
    sheet.write(screen["text"], x=left + inset, width=width - 2 * inset, size=size)
    sheet.height += inset * .7
    sheet.shapes.insert(place, ("box", (left, top, left + width, sheet.height), OWN_BUBBLE if own else BUBBLE, 26))


def _layout(screen, size):
    sheet = Sheet()
    if screen["component"] in RECORDS:
        lay_record(sheet, screen, size, STATES[screen["state"]])
        sheet.height += PADDING
        return sheet
    inner = WIDTH - 2 * PADDING
    if screen["component"] == "reply":
        _quote(sheet, screen["quoted"], PADDING, inner)
    _header(sheet, screen, PADDING, inner)
    if screen["component"] == "post":
        sheet.shapes.append(("box", (PADDING, sheet.height, WIDTH - PADDING, sheet.height + 2), "#D5DAE1", 1))
        sheet.height += GAP
    if screen["component"] == "message":
        _bubble(sheet, screen, size)
    else:
        sheet.write(screen["text"], size=size, weight="Medium" if screen["component"] != "notice" else "SemiBold")
    if screen["image"]:
        sheet.height += GAP
        sheet.shapes.append(("picture", (PADDING, sheet.height, WIDTH - PADDING, sheet.height + 300), screen["image"]))
        sheet.height += 300
    sheet.height += PADDING
    return sheet


def sheets(screen):
    """Each size of letters whose texts fit whole, from the biggest one. @raises ValueError when none does."""
    strange = sorted({letter for text, _ in _texts(screen) for letter in text if not drawable(letter)})
    if strange:
        raise ValueError(f"la tipografía no tiene {' '.join(strange)}. Sacalo o escribilo con palabras.")
    fits = False
    for size in BODY_SIZES:
        try:
            sheet = _layout(screen, size)
        except TooBig:
            continue
        if sheet.height + 2 * RISE <= MAX_HEIGHT:
            fits = True
            yield size, sheet
    if not fits:
        raise ValueError("el texto no entra completo a un tamaño que se lea en el celular. Acortalo o repartilo en dos escenas.")


def compose(screen):
    """The screen with the letters chosen for its place in the frame, or the biggest ones before it has a place."""
    return next(sheet for size, sheet in sheets(screen) if size == screen.get("size", size))


def _scaled(box):
    return tuple(round(value * SHARPNESS) for value in box)


def _paste(image, path, box, radius):
    left, top, right, bottom = _scaled(box)
    with Image.open(path) as source:
        picture = ImageOps.fit(ImageOps.exif_transpose(source).convert("RGB"), (right - left, bottom - top), Image.Resampling.LANCZOS)
    mask = Image.new("L", picture.size)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, *(side - 1 for side in picture.size)), radius, fill=255)
    image.paste(picture, (left, top), mask)


def draw(screen, files, lit=None):
    """The screen with each value lit from 0 to 1. The size depends only on its texts."""
    sheet = compose(screen)
    height = 2 * round(sheet.height * SHARPNESS / 2)
    image = Image.new("RGB", (WIDTH * SHARPNESS, height), MATTE)
    pen = ImageDraw.Draw(image)
    pen.rounded_rectangle((0, 0, image.width - 1, height - 1), 34 * SHARPNESS, fill=PAPER)
    for kind, box, *style in sheet.shapes:
        if kind == "box":
            pen.rounded_rectangle(_scaled(box), style[1] * SHARPNESS, fill=style[0])
        elif kind == "picture":
            _paste(image, files[style[0]], box, 20 * SHARPNESS)
        elif style[2]:
            _paste(image, files[style[2]], box, AVATAR * SHARPNESS)
        else:
            pen.ellipse(_scaled(box), fill=style[0])
            center = [(first + last) / 2 * SHARPNESS for first, last in (box[::2], box[1::2])]
            pen.text(center, style[1], font=font("SemiBold", NAME_SIZE), fill=PAPER, anchor="mm")
    for name, box in sheet.marks:
        level = (lit or {}).get(name, 0)
        if level > 0:
            layer = Image.new("L", image.size)
            ImageDraw.Draw(layer).rounded_rectangle(_scaled(box), 8 * SHARPNESS, fill=round(255 * level))
            image.paste(MARK, mask=layer)
    for text, x, middle, weight, size, color in sheet.letters:
        pen.text((x * SHARPNESS, middle * SHARPNESS), text, font=font(weight, size), fill=color, anchor="lm")
    return image


def _eased(elapsed, duration):
    progress = min(1, max(0, elapsed / duration))
    return round(1 - (1 - progress) ** 3, 3)


def _light(at, moments, time):
    """Full while the voice is on the value and soft from the next one on."""
    following = next((moment for moment in moments if moment > at), None)
    left = 0 if following is None else _eased(time - following, HIGHLIGHT)
    return round(_eased(time - at, HIGHLIGHT) * (1 - (1 - NAMED) * left), 3)


def frames(screen, shows, files, start, first, count, fps):
    """One picture per frame: it rises into place and lights each value while the voice names it.

    Neither the lights nor the entrance come back to an earlier picture, so only the last one of each is worth keeping:
    all of them together would be hundreds of megabytes in a screen with many values.
    """
    still = drawn = still_state = drawn_state = None
    moments = sorted(value["at"] for value in shows)
    for index in range(first, first + count):
        time = index / fps
        lit = tuple((value["field"], _light(value["at"], moments, time)) for value in shows)
        entered = _eased(time - start + 1 / fps, ENTER)
        if lit != still_state:
            still, still_state = draw(screen, files, dict(lit)), lit
        if (lit, entered) != drawn_state:
            drawn, drawn_state = _risen(still, entered), (lit, entered)
        yield drawn


def _risen(still, entered):
    """The whole screen on its way up. The room around it never changes, so no edge is cut and it ends in the middle."""
    room = RISE * SHARPNESS
    picture = Image.new("RGB", (still.width, still.height + 2 * room), MATTE)
    picture.paste(still, (0, round((2 - entered) * room)))
    return picture
