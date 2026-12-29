"""The letters of a screen: the data that fills each text, how it breaks into lines and where each value ends up."""
from dataclasses import dataclass, field as attribute
from functools import lru_cache
import re
import unicodedata

from PIL import ImageFont

import ff

# A screen this wide is shown at about its own size between the hook and the captions of a vertical video.
WIDTH, MAX_HEIGHT, PADDING = 700, 860, 36
# On a phone, 40 px of a 1080 px frame are the smallest letters read at a glance.
BODY_SIZES, NAME_SIZE, NOTE_SIZE = (56, 52, 48, 44, 40), 42, 34
GAP, LEADING = 22, 1.3
SHARPNESS = 2   # drawn at twice its size, so the camera can come closer
INK, SOFT = "#111820", "#4B5563"

PLACEHOLDER = re.compile(r"\{([^{}]*)\}")
# «$ 45.000», «1 250 000», «45 mil» or «16 horas» are read as one thing: a line never ends in the middle.
SYMBOL = re.compile(r"[+\-−]?(?:[$€£]|[Uu]\$[SsDd]|[A-Z]{1,3}\$|ARS|USD|EUR|GBP|BRL|CLP|COP|MXN|UYU|PEN|BOB|PYG|CAD|AUD|JPY|CHF|CNY)")
OPENING_SIGNS = "¿¡(«[“‘\"'"
CLOSING_SIGNS = re.escape(".,;:!?)»]”’\"'…")
NUMBER = re.compile(r"[+\-−]?[\d.,:/]*\d")
LEADING_GROUP, NEXT_GROUP = re.compile(r"[+\-−$]?[1-9]\d{0,2}"), re.compile(r"\d{3}" rf"(?P<end>[{CLOSING_SIGNS}]*)")
MOST_GROUPS = 4   # «1 250 000 000». A longer run is a list or an account, not a figure
UNIT = re.compile(r"(?:[%€°ºx]|hs?|km|m|cm|kg|g|min|s|mil|mill(?:ón|ones)|pesos|dólares|euros|horas?|minutos?|segundos?|días?"
                  rf"|meses|mes|años?)[{CLOSING_SIGNS}]*", re.I)


def filled(template, case, label):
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


@lru_cache(maxsize=None)
def font(weight, size):
    return ImageFont.truetype(ff.font(f"Poppins-{weight}"), size * SHARPNESS)


@lru_cache(maxsize=None)
def drawable(character):
    typeface = font("Medium", NOTE_SIZE)
    unknown = typeface.getmask("\U0010ffff")
    glyph = typeface.getmask(character)
    return character.isspace() or (glyph.size, bytes(glyph)) != (unknown.size, bytes(unknown))


def measure(text, weight, size):
    return font(weight, size).getlength(text) / SHARPNESS


def _thousands(texts):
    """Which words go on with the figure before them, as «250» and «000» in «1 250 000»."""
    follows, index = set(), 0
    while index < len(texts):
        end = index + 1
        if LEADING_GROUP.fullmatch(texts[index].lstrip(OPENING_SIGNS)):
            while end < len(texts) and (group := NEXT_GROUP.fullmatch(texts[end])):
                end += 1
                if group["end"]:
                    break
            if end - index <= MOST_GROUPS:
                follows.update(range(index + 1, end))
        index = end
    return follows


def _rows(pieces):
    """Split by spaces keeping which letters belong to each value, and join a number with its symbol or unit."""
    words, current, breaks = [], [], {}
    for text, name in pieces:
        for part in re.split(r"(\s+)", text):
            if part.isspace():
                if current:
                    words.append(current)
                    current = []
                count = part.replace("\r\n", "\n").replace("\r", "\n").count("\n")
                if count:
                    breaks[len(words)] = breaks.get(len(words), 0) + count
            elif part:
                current.append((part, name))
    if current:
        words.append(current)
    rows, joined, thousands = [], [], _thousands([plain(word) for word in words])
    for index, word in enumerate(words):
        text, before = plain(word), plain(joined[-1]).split(" ")[-1].lstrip(OPENING_SIGNS) if joined else ""
        if (SYMBOL.fullmatch(before) and NUMBER.match(text)) or (
                NUMBER.fullmatch(before) and UNIT.fullmatch(text)) or index in thousands:
            if index in breaks:
                raise ValueError("Mové el salto de línea antes o después de la cifra completa, con su moneda y unidad.")
            space = joined[-1][-1][1] if joined[-1][-1][1] == word[0][1] else None
            joined[-1] = [*joined[-1], (" ", space), *word]
        else:
            for _ in range(breaks.get(index, 0)):
                rows.append(joined)
                joined = []
            joined.append(word)
    rows.append(joined)
    rows.extend([] for _ in range(breaks.get(len(words), 0)))
    return rows


def _lines(pieces, weight, size, width):
    """Wrap each requested row without losing fields or blank lines."""
    lines = []
    for row in _rows(pieces):
        wrapped = _wrap(row, weight, size, width)
        if wrapped is None:
            return None
        lines.extend(wrapped or [[]])
    return lines


def _wrap(words, weight, size, width):
    """Lines of (piece, field) that fit the width. A long word is split only when it has no figures."""
    lines, line, used = [], [], 0
    space = measure(" ", weight, size)
    for word in words:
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
    caption_fields: set = attribute(default_factory=set)  # Data in names or labels outside the body.
    marks: list = attribute(default_factory=list)   # (field, box) of each value, to light it when the voice names it

    def write(self, pieces, *, x=PADDING, width=WIDTH - 2 * PADDING, size, weight="Medium", color=INK):
        lines = _lines(pieces, weight, size, width)
        if lines is None:
            raise TooBig
        if size not in BODY_SIZES:
            self.caption_fields.update(field for _, field in pieces if field is not None)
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


class TooBig(Exception):
    """The text needs smaller letters."""


def _merged(line):
    merged = []
    for text, name in line:
        if merged and merged[-1][1] == name:
            merged[-1] = (merged[-1][0] + text, name)
        else:
            merged.append((text, name))
    return merged
