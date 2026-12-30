"""How Reloop cleans and measures the texts a person or Claude writes, for the tools that check them before saving: the
same spaces, the same length and the same words as the server (reloop/web/src/server/storage/document-text.ts; the parity
tests compare them). A text over its limit is refused, never cut."""
import re
import sys

# What JavaScript takes for a space (`\s`, `trim`), which is what Reloop cleans; Python's own list is another
SPACE_CHARACTERS = "\t\n\v\f\r \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"
SPACES = re.compile(f"[{SPACE_CHARACTERS}]+")


def one_line(text):
    """The text as Reloop keeps it on one line: every run of spaces is one, none at the ends."""
    return SPACES.sub(" ", text).strip(SPACE_CHARACTERS)


def paragraphs(text):
    """The text as Reloop keeps it with its lines: spaces collapse inside each one and there is one blank line at most."""
    lines = re.sub(r"\r\n?", "\n", text).split("\n")
    clean = "\n".join(re.sub(r"[ \t]+", " ", line).strip(SPACE_CHARACTERS) for line in lines)
    return re.sub(r"\n{3,}", "\n\n", clean).strip(SPACE_CHARACTERS)


def visible_text(text):
    """A script's text as the person reads it, on one line: no tags, and the escaped `&`, `<` and `>` as one character."""
    plain = re.sub(r"</?[a-z][\w-]*(?:\s[^<>]*)?\s*/?>", "", one_line(text), flags=re.I)
    return plain.replace("&lt;", "<").replace("&gt;", ">").replace("&amp;", "&").strip(SPACE_CHARACTERS)


def length_of(text):
    """How long Reloop says a text is: UTF-16 units, so an emoji is two or more."""
    return len(text.encode("utf-16-le", "surrogatepass")) // 2


def trim(text):
    """The text without spaces around it, like JavaScript's `trim`."""
    return text.strip(SPACE_CHARACTERS)


def too_long(clean, limit, field, length=None):
    """The error of a clean text over its limit (the same words as the server's), or None. `field` names it, with its place;
    `length` is how long it is when Reloop does not count it with `length_of`."""
    length = length_of(clean) if length is None else length
    if length <= limit:
        return None
    return f"{field} tiene {length} caracteres y se admiten hasta {limit}: acortá el texto"


def checked(clean, limit, field, length=None):
    """The clean text when it fits; one over its limit stops the command with `too_long`'s words."""
    error = too_long(clean, limit, field, length)
    if error:
        sys.exit(f"✗ {error}")
    return clean


def has_text(value):
    return isinstance(value, str) and bool(one_line(value))
