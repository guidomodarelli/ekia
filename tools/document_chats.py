"""How a conversation about an idea or a script reads in the terminal. The rules live in reloop/web/src/comun/document-chat.ts."""

# How a selected fragment is changed. Both guides (preproduction.py and ideas.py) print it.
REPLACE_GUIDE = """\
· Si eligió un fragmento, el cambio es solo de ese fragmento. Pasá cómo queda con --replace <mensaje> "<texto nuevo>":
  el <mensaje> es el que figura junto al fragmento y el texto reemplaza exactamente lo elegido, sin las palabras de
  al lado. Queda como propuesta y no cambia nada hasta que la persona la acepta. En --message decí qué cambiaste.
· Si sobre el fragmento pide alternativas, una crítica o te hace una pregunta, contestá en --message, sin --replace.
"""


def add_replace_option(command):
    command.add_argument("--replace", nargs=2, action="append", metavar=("MENSAJE", "TEXTO"),
                         help="propone otro texto para el fragmento que eligió ese mensaje (repetilo para varios)")


def replacements(replace):
    """What the reply sends for `--replace`: nothing when there is none."""
    return {"replace": [{"message": message, "text": text} for message, text in replace]} if replace else {}


AUTHOR_LABELS = {"person": "La persona", "claude": "Vos (Faro)"}


def print_conversation(messages, waiting):
    for message in messages:
        note = " (lo canceló, no lo respondas)" if message.get("cancelled") else (
            " (espera respuesta)" if message["id"] in waiting else "")
        print(f"  {AUTHOR_LABELS[message['author']]} ({message['at'][:16]}Z){note}: {message['text']}")
        if message.get("quote"):
            place = message.get("place")
            where = f" ({place['name']}, mensaje {message['id']})" if place else ""
            print(f"    Había elegido este fragmento{where}: «{message['quote']}»")
        if message.get("proposal"):
            print("    Le propusiste un cambio del fragmento.")
