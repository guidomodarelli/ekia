"""Draw a comment, a message, a reply, a notice or a post from the data of its case.

Everything on the screen is text the draft wrote, so another channel, name or value is another draft and never another
picture. What does not fit is refused with what to shorten: nothing is cut, covered or left out.
"""
from dataclasses import dataclass, field as attribute
from functools import lru_cache
import re
import unicodedata

from PIL import Image, ImageDraw, ImageFont, ImageOps

import ff
from editorial.b_roll import MATTE

SCREEN = "screen"
CHANNELS = {"instagram": ("Instagram", "#C2185B"), "whatsapp": ("WhatsApp", "#0B7A55"), "tiktok": ("TikTok", "#111820"),
            "facebook": ("Facebook", "#1259C3"), "email": ("Correo", "#7A3E00"), "web": ("Sitio web", "#4338CA")}
STATES = {"published": "Publicado", "pending": "Pendiente", "answered": "Respondido", "draft": "Borrador", "sent": "Enviado",
          "delivered": "Entregado", "read": "Leído", "received": "Recibido", "unread": "Sin leer"}
# The first state is the usual one, for a draft that does not say it.
COMPONENTS = {"comment": ("published", "pending", "answered"), "reply": ("published", "pending"),
              "message": ("received", "unread", "pending", "sent", "delivered", "read"), "notice": ("unread", "read"),
              "post": ("published", "draft")}
OWN_MESSAGE = {"pending", "sent", "delivered", "read"}
FIELDS = {"name", "avatar", "channel", "text", "state", "quoted", "image"}

# A screen this wide is shown at about its own size between the hook and the captions of a vertical video.
WIDTH, MAX_HEIGHT, PADDING = 700, 860, 36
# On a phone, 40 px of a 1080 px frame are the smallest letters read at a glance.
BODY_SIZES, NAME_SIZE, NOTE_SIZE = (56, 52, 48, 44, 40), 42, 34
AVATAR, GAP, LEADING = 88, 22, 1.3
SHARPNESS = 2   # drawn at twice its size, so the camera can come closer
INK, SOFT, PAPER, BUBBLE, OWN_BUBBLE, MARK = "#111820", "#4B5563", "#FFFFFF", "#EEF1F5", "#DDF5E8", "#FFD54A"
AVATARS = ("#5B4BDB", "#A23B00", "#0B6E8A", "#8A1C5B", "#2F6B1F")
ENTER, HIGHLIGHT, RISE = 0.24, 0.16, 28

PLACEHOLDER = re.compile(r"\{([^{}]*)\}")
# «$ 45.000», «16 h» or «20 %» are read as one thing: a line never ends in the middle.
SYMBOL, NUMBER = re.compile(r"[$€£]|[A-Z]{2,3}\$?"), re.compile(r"[+\-]?[\d.,:/]*\d[\d.,:/]*")
UNIT = re.compile(r"(?:%|hs?|km|m|cm|kg|g|min|s|°|º|x)[.,;:!?)»]*", re.I)


def _filled(template, case, label):
    """The text as (piece, field) pairs, with each {field} replaced by the value of the case."""
    if not isinstance(template, str) or not template.strip():
        raise ValueError(f"{label} necesita un texto.")
    pieces, last = [], 0
    template = unicodedata.normalize("NFC", template)
    for match in PLACEHOLDER.finditer(template):
        name = match[1].strip()
        if name not in case["values"]:
            raise ValueError(f"{label} pide el dato «{name}», que no está en el caso. Sumalo en values.")
        pieces += [(template[last:match.start()], None), (unicodedata.normalize("NFC", case["values"][name]), name)]
        last = match.end()
    pieces.append((template[last:], None))
    if any(set(text) & set("{}") for text, name in pieces if name is None):
        raise ValueError(f"{label} tiene una llave suelta. Escribí cada dato como {{dato}}.")
    return [(text, name) for text, name in pieces if text]


def plain(pieces):
    return "".join(text for text, _ in pieces)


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
    if not isinstance(screen, dict) or set(screen) - FIELDS:
        raise ValueError(f"{label} admite en screen {', '.join(sorted(FIELDS))}.")
    if case is None:
        raise ValueError(f"{label} necesita en case de quién es lo que se lee en la pantalla.")
    states = COMPONENTS[component]
    resolved = {"component": component, "name": _filled(screen.get("name"), case, f"{label}, name"),
                "text": _filled(screen.get("text"), case, f"{label}, text"),
                "channel": _option(screen.get("channel"), CHANNELS, f"{label}, channel"),
                "state": _option(screen.get("state", states[0]), states, f"{label}, state de {component}"),
                "avatar": _picture(screen.get("avatar"), catalog, f"{label}, avatar"),
                "image": _picture(screen.get("image"), catalog, f"{label}, image"), "quoted": None}
    if resolved["image"] and component != "post":
        raise ValueError(f"{label} usa image, que es de post.")
    quoted = screen.get("quoted")
    if component == "reply" or quoted is not None:
        if component not in ("reply", "message") or not isinstance(quoted, dict) or set(quoted) != {"name", "text"}:
            raise ValueError(f"{label} necesita en quoted el name y el text de lo que se responde. Es de reply y message.")
        resolved["quoted"] = {key: _filled(quoted[key], case, f"{label}, quoted.{key}") for key in ("name", "text")}
    written = {name for _, name in _texts(resolved)}
    unseen = [name for name in shows if name not in written]
    if unseen:
        raise ValueError(f"{label} nombra {', '.join(unseen)} y la pantalla no lo escribe. Sumá {{{unseen[0]}}} en text.")
    try:
        compose(resolved)
    except ValueError as error:
        raise ValueError(f"{label}: {error}") from error
    return resolved


def _texts(screen):
    quoted = screen["quoted"] or {}
    return [piece for text in (screen["name"], screen["text"], quoted.get("name", []), quoted.get("text", [])) for piece in text]


def describe(screen):
    """One line for the catalog of the draft and the report."""
    return f"{CHANNELS[screen['channel']][0]}, {STATES[screen['state']].lower()} · {plain(screen['name'])}: {plain(screen['text'])}"


@lru_cache(maxsize=None)
def _font(weight, size):
    return ImageFont.truetype(ff.font(f"Poppins-{weight}"), size * SHARPNESS)


@lru_cache(maxsize=None)
def _drawable(character):
    font = _font("Medium", NOTE_SIZE)
    unknown = font.getmask("\U0010ffff")
    glyph = font.getmask(character)
    return character.isspace() or (glyph.size, bytes(glyph)) != (unknown.size, bytes(unknown))


def measure(text, weight, size):
    return _font(weight, size).getlength(text) / SHARPNESS


def _words(pieces):
    """Split by spaces keeping which letters belong to each value, and join a number with its symbol or unit."""
    words, current = [], []
    for text, name in pieces:
        for part in re.split(r"(\s+)", text):
            if part.isspace():
                if current:
                    words.append(current)
                    current = []
            elif part:
                current.append((part, name))
    if current:
        words.append(current)
    joined = []
    for word in words:
        text, before = plain(word), plain(joined[-1]).split(" ")[-1] if joined else ""
        if (SYMBOL.fullmatch(before.lstrip("¿¡(«")) and NUMBER.match(text)) or (NUMBER.fullmatch(before) and UNIT.fullmatch(text)):
            space = joined[-1][-1][1] if joined[-1][-1][1] == word[0][1] else None
            joined[-1] = [*joined[-1], (" ", space), *word]
        else:
            joined.append(word)
    return joined


def _lines(pieces, weight, size, width):
    """Lines of (piece, field) that fit the width. A long word is split only when it has no figures."""
    lines, line, used = [], [], 0
    space = measure(" ", weight, size)
    for word in _words(pieces):
        length = measure(plain(word), weight, size)
        if length > width:
            if any(character.isdigit() for character in plain(word)):
                return None
            letters = [(letter, name) for text, name in word for letter in text]
            if line:
                lines.append(line)
                line, used = [], 0
            for letter in letters:
                if line and measure(plain([*line, letter]), weight, size) > width:
                    lines.append(line)
                    line = []
                line.append(letter)
            used = measure(plain(line), weight, size)
            continue
        if line and used + space + length > width:
            lines.append(line)
            line, used = [], 0
        if line:
            line.append((" ", line[-1][1] if line[-1][1] == word[0][1] else None))
            used += space
        line, used = [*line, *word], used + length
    return [*lines, line] if line else lines


@dataclass
class Sheet:
    """What goes on the screen, from top to bottom. Each block starts where the one before ended, so none covers another."""
    height: float = PADDING
    shapes: list = attribute(default_factory=list)
    letters: list = attribute(default_factory=list)
    marks: list = attribute(default_factory=list)   # (field, box) of each value, to light it when the voice names it

    def write(self, pieces, *, x=PADDING, width=WIDTH - 2 * PADDING, size, weight="Medium", color=INK):
        lines = _lines(pieces, weight, size, width)
        if lines is None:
            raise _TooBig
        step = round(size * LEADING)
        for line in lines:
            left = x
            for text, name in _merged(line):
                length = measure(text, weight, size)
                if name is not None:
                    self.marks.append((name, (left - 5, self.height + size * .06, left + length + 5, self.height + step - size * .04)))
                self.letters.append((text, left, self.height + step / 2, weight, size, color))
                left += length
            self.height += step


class _TooBig(Exception):
    """The text needs smaller letters."""


def _merged(line):
    merged = []
    for text, name in line:
        if merged and merged[-1][1] == name:
            merged[-1] = (merged[-1][0] + text, name)
        else:
            merged.append((text, name))
    return merged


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


def compose(screen):
    """The biggest letters that fit whole. @raises ValueError when not even the smallest ones do."""
    strange = sorted({letter for text, _ in _texts(screen) for letter in text if not _drawable(letter)})
    if strange:
        raise ValueError(f"la tipografía no tiene {' '.join(strange)}. Sacalo o escribilo con palabras.")
    for size in BODY_SIZES:
        try:
            sheet = _layout(screen, size)
        except _TooBig:
            continue
        if sheet.height <= MAX_HEIGHT:
            return sheet
    raise ValueError("el texto no entra completo a un tamaño que se lea en el celular. Acortalo o repartilo en dos escenas.")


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
            pen.text(center, style[1], font=_font("SemiBold", NAME_SIZE), fill=PAPER, anchor="mm")
    for name, box in sheet.marks:
        level = (lit or {}).get(name, 0)
        if level > 0:
            layer = Image.new("L", image.size)
            ImageDraw.Draw(layer).rounded_rectangle(_scaled(box), 8 * SHARPNESS, fill=round(255 * level))
            image.paste(MARK, mask=layer)
    for text, x, middle, weight, size, color in sheet.letters:
        pen.text((x * SHARPNESS, middle * SHARPNESS), text, font=_font(weight, size), fill=color, anchor="lm")
    return image


def _eased(elapsed, duration):
    progress = min(1, max(0, elapsed / duration))
    return round(1 - (1 - progress) ** 3, 3)


def frames(screen, shows, files, start, first, count, fps):
    """One picture per frame: it rises into place and lights each value when the voice names it."""
    drawn = {}
    for index in range(first, first + count):
        time = index / fps
        lit = tuple((value["field"], _eased(time - value["at"], HIGHLIGHT)) for value in shows)
        entered = _eased(time - start + 1 / fps, ENTER)
        if (lit, entered) not in drawn:
            if (lit, 1) not in drawn:
                drawn[lit, 1] = draw(screen, files, dict(lit))
            if entered < 1:
                still = drawn[lit, 1]
                moved = Image.new("RGB", still.size, MATTE)
                moved.paste(still, (0, round((1 - entered) * RISE * SHARPNESS)))
                drawn[lit, entered] = moved
        yield drawn[lit, entered]
