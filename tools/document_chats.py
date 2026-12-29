"""How a conversation about an idea or a script reads in the terminal. The rules live in reloop/web/src/comun/document-chat.ts."""

import json
import sys

import reloop

# How a selected fragment is changed. Both guides (preproduction.py and ideas.py) print it.
REPLACE_GUIDE = """\
· Si eligió un fragmento, el cambio es solo de ese fragmento. Pasá cómo queda con --replace <mensaje> "<texto nuevo>":
  el <mensaje> es el que figura junto al fragmento y el texto reemplaza exactamente lo elegido, sin las palabras de
  al lado. Queda como propuesta y no cambia nada hasta que la persona la acepta. En --message decí qué cambiaste.
· Respetá lo protegido, que figura junto al texto. Las palabras exactas quedan como están, también si acortás o reescribís
  todo. De cada condición, decí cómo se sigue cumpliendo con --keeps <id> "…". No se quita una protección por tu cuenta.
· Si el pedido contradice una protección, explicá el conflicto en --message y no lo resuelvas en silencio: contestá sin
  propuesta o proponé el cambio aparte con --breaks <id>. La persona decide si la desbloquea.
· Si pide alternativas, mandá hasta cinco con --alternative "<enfoque>" <archivo.json>, una por enfoque y bien distintas
  entre sí. Reloop las muestra de a una, numeradas, y puede combinar partes de varias. El archivo trae solo lo que cambia,
  entero: {"partes": […]} o {"ganchos": […]} en un guion, {"body": "…"} en una idea, siempre con el --version que figura
  arriba. Si eligió un fragmento, va {"replace": [{"message": "<mensaje>", "text": "…"}]}. También admite "keeps" y "breaks".
· Al explorar desde una versión, usá --alternative solo con "partes" o "body". Respetá apertura, cierre, hechos y público.
  Recomendá una opción en --message y explicá con qué escena se comprueba. Si suena a tutorial, cambiá el modo de
  mostrar la decisión. Conservá las salvedades y comprobá los enlaces con el comienzo y el cierre. Si prometés dos
  títulos y se ve uno, señalá dónde falta el segundo. No inventes una prueba ni conviertas un rechazo en preferencia.
  Una tarea sin utilidad para quien mira vuelve a revisión. Si pertenece a la preparación, sacala del texto hablado.
  Cuando pidan cinco enfoques, distinguí explicación, humor, animación, relato y oferta. Aclará si cambia la intención.
· Si pide otra variante de una opción, mandá una sola --alternative. Se suma a las que ya tiene y no reemplaza ninguna.
· Si sobre el fragmento pide una crítica o te hace una pregunta, contestá en --message, sin cambios.
"""


def add_replace_option(command):
    command.add_argument("--replace", nargs=2, action="append", metavar=("MENSAJE", "TEXTO"),
                         help="propone otro texto para el fragmento que eligió ese mensaje (repetilo para varios)")


def add_alternative_option(command):
    command.add_argument("--alternative", nargs=2, action="append", metavar=("ENFOQUE", "ARCHIVO"),
                         help="una opción entera, con su enfoque y un JSON con lo que cambia (repetilo para varias)")


def alternatives(sent):
    """What the reply sends for `--alternative`: nothing when there is none. Exits 1 when a file cannot be read."""
    options = []
    for approach, path in sent or []:
        try:
            with open(path, encoding="utf-8") as file:
                change = json.load(file)
        except (OSError, ValueError) as error:
            sys.exit(f"✗ No pude leer la alternativa «{approach}» ({path}): {error}")
        if not isinstance(change, dict):
            sys.exit(f"✗ La alternativa «{approach}» ({path}) tiene que ser un objeto JSON con lo que cambia.")
        options.append({**change, "approach": approach})
    return {"alternatives": options} if options else {}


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


def print_option(kind, document_id, candidate_id):
    """The option the person wants another take on. It may be gone with its document."""
    option = reloop.request("GET", f"/api/history/{kind}/{document_id}/candidates/{candidate_id}")
    name = (option.get("option") or {}).get("approach")
    print(f"    Quiere otra variante de esta opción{f' («{name}»)' if name else ''}:")
    print("    " + json.dumps(option["content"], ensure_ascii=False))


def print_conversation(messages, waiting, kind, document_id):
    for message in messages:
        note = " (lo canceló, no lo respondas)" if message.get("cancelled") else (
            " (espera respuesta)" if message["id"] in waiting else "")
        print(f"  {AUTHOR_LABELS[message['author']]} ({message['at'][:16]}Z){note}: {message['text']}")
        if message.get("quote"):
            place = message.get("place")
            where = f" ({place['name']}, mensaje {message['id']})" if place else ""
            print(f"    Había elegido este fragmento{where}: «{message['quote']}»")
        if message.get("exploreFrom") and message["id"] in waiting:
            number = message["exploreFrom"]
            revision = reloop.request("GET", f"/api/history/{kind}/{document_id}/{number}")
            print(f"    Explorá desde V{number}. Usá esta versión aunque haya otra más reciente:")
            print("    " + json.dumps(revision["content"], ensure_ascii=False))
        if message.get("variantOf") and message["id"] in waiting:
            print_option(kind, document_id, message["variantOf"])
        if message.get("proposal"):
            print("    Le propusiste un cambio.")
