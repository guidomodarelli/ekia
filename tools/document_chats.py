"""How a conversation about an idea or a script reads in the terminal. The rules live in reloop/web/src/comun/document-chat.ts."""

import json
import os
import sys

import reloop
from watcher_codex import EFFORT_ENV, MODEL_ENV

# How a selected fragment is changed. Both guides (preproduction.py and ideas.py) print it.
REPLACE_GUIDE = """\
· Si eligió un fragmento, el cambio es solo de ese fragmento. Pasá cómo queda con --replace <mensaje> "<texto nuevo>":
  el <mensaje> es el que figura junto al fragmento y el texto reemplaza exactamente lo elegido, sin las palabras de
  al lado. Queda como propuesta y no cambia nada hasta que la persona la acepta. En --message decí qué cambiaste.
· Respetá lo protegido, que figura junto al texto. Las palabras exactas quedan como están, también si acortás o reescribís
  todo. De cada condición, decí cómo se sigue cumpliendo con --keeps <id> "…". No se quita una protección por tu cuenta.
· Si el pedido contradice una protección, explicá el conflicto en --message y no lo resuelvas en silencio: contestá sin
  propuesta o proponé el cambio aparte con --breaks <id>. La persona decide si la desbloquea.
· Tené en cuenta las preferencias que figuran junto al texto, solo en ese texto. Lo que pide el mensaje y lo protegido van
  primero. Si dos se contradicen, vale la de alcance más chico. En --message decí cuál aplicaste si cambió tu propuesta.
  Las guarda solo la persona. Si ves que repite una corrección, no la des por regla: contáselo en --message.
· Si pide alternativas, mandá hasta cinco con --alternative "<enfoque>" <archivo.json>, una por enfoque y bien distintas
  entre sí. Reloop las muestra de a una, numeradas, y puede combinar partes de varias. El archivo trae solo lo que cambia,
  entero: {"partes": […]} o {"ganchos": […]} en un guion, {"body": "…"} en una idea, siempre con el --version que figura
  arriba. Si eligió un fragmento, va {"replace": [{"message": "<mensaje>", "text": "…"}]}. También admite "keeps" y "breaks".
· Si pide otra variante de una opción, mandá una sola --alternative. Se suma a las que ya tiene y no reemplaza ninguna.
· Si pide resolver comentarios, figuran debajo de su mensaje. Contestá cada uno con --resolve <id> "<cómo queda>" o con
  --leave <id> "<por qué lo dejás o qué te falta saber>". El texto reemplaza exactamente las palabras comentadas. Si varios
  piden lo mismo sobre las mismas palabras, juntalos: --resolve <id>,<id> "…". Si se contradicen, no elijas por tu cuenta:
  dejá los que no puedas cumplir y explicá el conflicto. Si las palabras ya no están, usá --leave.
· Si sobre el fragmento pide una crítica o te hace una pregunta, contestá en --message, sin cambios. Es tu opinión en la
  conversación: no cuenta como lectura independiente, no aprueba el texto ni levanta un error que encontró una lectura.
· Si pide el cambio de una observación de la lectura, resolvé el motivo aunque uses otras palabras que las sugeridas. Si el
  motivo no se sostiene, decilo en --message y no propongas nada.
"""


def reply_payload(answers, message, replace, keeps, breaks, alternative, version, resolve, leave):
    """El modelo y el esfuerzo son los pedidos por Faro para esta corrida, si los informó."""
    sent = {"answers": answers, "message": message, **replacements(replace),
            **protection_claims(keeps, breaks), **alternatives(alternative), **comment_answers(resolve, leave)}
    if version is not None:
        sent["version"] = version
    if model := os.environ.get(MODEL_ENV, "").strip():
        sent["requestedModel"] = model
        if effort := os.environ.get(EFFORT_ENV, "").strip():
            sent["requestedEffort"] = effort
    return sent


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


def add_comment_options(command):
    command.add_argument("--resolve", nargs=2, action="append", metavar=("COMENTARIOS", "TEXTO"),
                         help="cómo quedan las palabras de ese comentario, o de varios separados por coma (repetilo para otros)")
    command.add_argument("--leave", nargs=2, action="append", metavar=("COMENTARIO", "MOTIVO"),
                         help="el comentario que dejás abierto y por qué (repetilo para otros)")


def comment_answers(resolve, leave):
    """What the reply sends about the comments the person wants resolved: nothing when there is none."""
    resolved = [{"comments": [each.strip() for each in ids.split(",") if each.strip()], "text": text} for ids, text in resolve or []]
    left = [{"comment": comment, "reason": reason} for comment, reason in leave or []]
    return {**({"resolve": resolved} if resolved else {}), **({"leave": left} if left else {})}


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


REACH_LABELS = {"document": "solo este texto", "project": "proyecto", "profile": "perfil"}


def preference_lines(found):
    """One line for each confirmed preference, from the narrowest to the widest. The ones of every request go last."""
    lines = []
    for preference in found["preferences"]:
        scope = preference["scope"]
        reach = REACH_LABELS[scope] if scope == "document" else f"{REACH_LABELS[scope]} {preference['target']}"
        lines.append(f"  {preference['text']} ({reach})")
    return lines + [f"  {text} (todos los pedidos)" for text in found["everywhere"]]


def print_preferences(found):
    lines = preference_lines(found)
    if lines:
        print("\nLa persona pidió tener en cuenta:")
    for line in lines:
        print(line)


def preferences_of(kind, document_id):
    return reloop.request("GET", f"/api/preferences/{kind}/{document_id}")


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


def print_comments(ids, kind, document_id):
    """The comments to resolve, with what limits each change. One may be gone since the person asked."""
    comments = {comment["id"]: comment for comment in reloop.request("GET", f"/api/history/{kind}/{document_id}")["comments"]}
    print("    Quiere resolver estos comentarios:")
    for comment_id in ids:
        comment = comments.get(comment_id)
        if not comment or comment.get("resolved"):
            print(f"    {comment_id} · {'ya está resuelto' if comment else 'lo borró'}: no lo contestes")
            continue
        where = comment["place"]["name"] if comment["field"] else f"{comment['place']['name']} de V{comment['revision']}"
        print(f"    {comment_id} · {where} · «{comment['quote']}»: {comment['text']}")
        if comment.get("observation"):
            print(f"      Le contesta a una lectura que dijo: {comment['observation']['reason']}")
        for answer in comment["replies"]:
            print(f"      {AUTHOR_LABELS[answer['author']]}: {answer['text']}")
        if not comment["field"]:
            print("      Esas palabras ya no están así en el texto: dejalo con --leave.")
        if comment["overlaps"]:
            print(f"      Comparte palabras con {', '.join(comment['overlaps'])}.")
        if comment["protections"]:
            print(f"      Toca lo protegido en {', '.join(comment['protections'])}.")


def print_conversation(messages, waiting, kind, document_id):
    for message in messages:
        note = " (lo canceló, no lo respondas)" if message.get("cancelled") else (
            " (espera respuesta)" if message["id"] in waiting else "")
        print(f"  {AUTHOR_LABELS[message['author']]} ({message['at'][:16]}Z){note}: {message['text']}")
        if message.get("quote"):
            place = message.get("place")
            where = f" ({place['name']}, mensaje {message['id']})" if place else ""
            print(f"    Había elegido este fragmento{where}: «{message['quote']}»")
        if message.get("variantOf") and message["id"] in waiting:
            print_option(kind, document_id, message["variantOf"])
        if message.get("comments") and message["id"] in waiting:
            print_comments(message["comments"], kind, document_id)
        if message.get("proposal"):
            print("    Le propusiste un cambio.")
