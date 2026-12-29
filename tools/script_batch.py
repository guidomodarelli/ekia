"""Check or save several scripts of one file. Each one goes through the same `save` as on its own, with its own review.

Nothing is shared between them: a script with a problem stays out, and the others go on. Being in the same batch as an
approved one never approves it. Each id is written back to the file before its script is sent, so repeating a batch that
was cut at any point replaces what was already saved instead of duplicating it.
"""
import json
import os
import sys

from console_ui import Console

APPROVED = ("candidate", "priority")
FIELDS = {"script", "review", "id"}
SHAPE = "Cada pieza lleva «script» con la ruta del guion y, si corresponde, «review» e «id»."


def read_batch(path, is_id):
    """The pieces with their files next to the batch. @raises ValueError with everything that does not match."""
    with open(path, encoding="utf-8") as source:
        pieces = json.load(source)
    if not isinstance(pieces, list) or not pieces:
        raise ValueError(f"El lote tiene que ser una lista de piezas. {SHAPE}")
    folder = os.path.dirname(os.path.abspath(path))
    problems, used = [], {"script": {}, "review": {}, "id": {}}
    for number, piece in enumerate(pieces, 1):
        if (not isinstance(piece, dict) or not piece.get("script") or set(piece) - FIELDS
                or not all(isinstance(value, str) and value for value in piece.values())):
            problems.append(f"Pieza {number}. {SHAPE}")
            continue
        if "id" in piece and not is_id(piece["id"]):
            problems.append(f"Pieza {number}. El id tiene que ser como 20261108-153000.")
        for field, seen in used.items():
            # a review signs one script: two pieces with the same one means one of them was not read
            value = piece.get(field)
            value = os.path.realpath(os.path.join(folder, value)) if value and field != "id" else value
            if value in seen:
                problems.append(f"Las piezas {seen[value]} y {number} repiten «{field}».")
            elif value:
                seen[value] = number
    if problems:
        raise ValueError(" ".join(problems))
    return pieces, folder


def write_batch(path, pieces):
    temporary = f"{path}.part"
    with open(temporary, "w", encoding="utf-8") as target:
        json.dump(pieces, target, ensure_ascii=False, indent=2)
        target.write("\n")
    os.replace(temporary, path)


def _attempt(save, piece, folder, check_only, **options):
    """The outcome of a piece. A refusal of one piece is not the end of the batch."""
    review = piece.get("review")
    try:
        return save(os.path.join(folder, piece["script"]), piece.get("id"),
                    review_path=os.path.join(folder, review) if review else None, check_only=check_only, **options), None
    except (SystemExit, OSError, ValueError) as refused:
        return None, str(refused) or "No se pudo guardar."


def check_batch(path, save, is_id):
    """Every report, without writing. The caller prints it as JSON."""
    pieces, folder = read_batch(path, is_id)
    reports = []
    for piece in pieces:
        report, problem = _attempt(save, piece, folder, True)
        reports.append({"script": piece["script"], **(report or {"errors": [problem]})})
    return {"pieces": reports, "observed": [report["script"] for report in reports if report["errors"]]}


def save_batch(path, save, is_id):
    """Save what passes and say which ones are approved, which are drafts and which stayed out. True when all went in."""
    pieces, folder = read_batch(path, is_id)
    # An earlier PUT may have failed before its id became visible to the server.
    reserved_ids = {piece["id"] for piece in pieces if "id" in piece}
    console, groups = Console(sys.stdout), {"ok": [], "warn": [], "error": []}
    for number, piece in enumerate(pieces, 1):
        console.write()
        console.step(number, len(pieces), piece["script"])

        def keep_id(script_id, piece=piece):
            if piece.get("id") != script_id:
                reserved_ids.add(script_id)
                piece["id"] = script_id
                write_batch(path, pieces)

        saved, problem = _attempt(save, piece, folder, False, on_id=keep_id, reserved_ids=reserved_ids)
        if problem:
            groups["error"].append(f"{piece['script']} · {problem}")
            continue
        approved = saved["decision"] in APPROVED
        groups["ok" if approved else "warn"].append(f"{piece['script']} · {saved['id']}")
    titles = {"ok": "Aprobados para grabar", "warn": "Guardados como borrador, sin una lectura que los apruebe",
              "error": "Sin guardar"}
    for state, rows in groups.items():
        if rows:
            console.summary(state, f"{titles[state]} ({len(rows)})", rows)
    return not groups["error"]
