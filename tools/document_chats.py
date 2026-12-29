"""How a conversation about an idea or a script reads in the terminal. The rules live in reloop/web/src/comun/document-chat.ts."""

# How a selected fragment is changed. Both guides (preproduction.py and ideas.py) print it.
REPLACE_GUIDE = """\
· Si eligió un fragmento, el cambio es solo de ese fragmento. Pasá cómo queda con --replace <mensaje> "<texto nuevo>":
  el <mensaje> es el que figura junto al fragmento y el texto reemplaza exactamente lo elegido, sin las palabras de
  al lado. Queda como propuesta y no cambia nada hasta que la persona la acepta. En --message decí qué cambiaste.
· Respetá lo protegido, que figura junto al texto. Las palabras exactas quedan como están, también si acortás o reescribís
  todo. De cada condición, decí cómo se sigue cumpliendo con --keeps <id> "…". No se quita una protección por tu cuenta.
· Si el pedido contradice una protección, explicá el conflicto en --message y no lo resuelvas en silencio: contestá sin
  propuesta o proponé el cambio aparte con --breaks <id>. La persona decide si la desbloquea.
· Si sobre el fragmento pide alternativas, una crítica o te hace una pregunta, contestá en --message, sin --replace.
"""


def add_replace_option(command):
    command.add_argument("--replace", nargs=2, action="append", metavar=("MENSAJE", "TEXTO"),
                         help="propone otro texto para el fragmento que eligió ese mensaje (repetilo para varios)")


def add_protection_options(command):
    command.add_argument("--keeps", nargs=2, action="append", metavar=("PROTECCION", "COMO"),
                         help="cómo sigue cumpliendo tu propuesta esa condición protegida (repetilo para cada una)")
    command.add_argument("--breaks", action="append", metavar="PROTECCION",
                         help="la protección que tu propuesta no respeta, porque el pedido la contradice")


def protection_claims(keeps, breaks):
    """What the reply sends about what is protected: nothing when there is nothing to say."""
    return {**({"keeps": dict(keeps)} if keeps else {}), **({"breaks": breaks} if breaks else {})}


PART_LABELS = {"hook": "apertura", "body": "desarrollo", "closing": "cierre", "title": "título"}


def protection_line(protection, kind):
    part = "texto" if kind == "ideas" and protection["part"] == "body" else PART_LABELS.get(protection["part"], "texto")
    kept = (f"Palabras exactas: «{protection['quote']}»" if protection["mode"] == "words" else
            f"Condición: {protection['condition']} (hoy lo dice «{protection['quote']}»)")
    return f"  {protection['id']} · {part} · {kept}"


def print_protections(protections, kind):
    if protections:
        print("\nLa persona protegió esto:")
    for protection in protections:
        print(protection_line(protection, kind))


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
            print("    Le propusiste un cambio.")
