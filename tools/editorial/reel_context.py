"""Private script context. An ID is local to one workspace and one Reloop endpoint."""
import hashlib
import json
from pathlib import Path
import tempfile

from director.profile_data import identifier, local_path, read_record
from text_limits import visible_text

PRIVATE_FIELDS = ("profile", "audience")
FOCUSED = "focused"
REACH = "reach"


def context_path(workspace, endpoint, kind, item_id):
    """Do not let a working directory, symlink or second server supply another brand's data."""
    if not workspace:
        return None
    root = Path(workspace)
    if not root.is_absolute() or not root.is_dir():
        raise ValueError("Revisá la carpeta de trabajo registrada en el kit.")
    server = hashlib.sha256(endpoint.rstrip("/").encode()).hexdigest()[:16]
    filename = f"{kind}-{identifier(item_id, 'id')}.json"
    return local_path(root.resolve(), ".kit", "reel-context", server, filename)


def private_fields(path, stored, document):
    """Keep per-script overrides unless a replacement explicitly changes the account."""
    if not path or not stored:
        return {}
    previous = read_record(path)
    if previous.get("created") != stored.get("creado"):
        return {}
    if "profile" in document and document["profile"] != previous.get("profile"):
        return {}
    return {key: previous[key] for key in PRIVATE_FIELDS if key in previous}


def script_version(script):
    """Ignore later recording and status edits, but never label a different script with an old review."""
    editorial = {key: script.get(key) for key in ("creado", "ganchos", "variantes", "partes", "cierre", "pedido",
                                                   "forma", "intencion", "cierres_extra")}
    return hashlib.sha256(json.dumps(editorial, sort_keys=True).encode()).hexdigest()


def publication_context(script, openings, review, summary):
    """Keep only the approved labels and spoken alternatives. Exclude sources, proof and audience notes."""
    if not isinstance(review, dict) or review.get("scope") not in (REACH, FOCUSED):
        return {}
    items = review.get("openings")
    if not isinstance(items, list) or len(items) != len(openings):
        raise ValueError("Revisá el orden de las aperturas en la revisión local.")
    labels = []
    for opening, item in zip(openings, items):
        labels.append({"text": visible_text(opening["dice"]), "emotion": item["emotion"],
                       "motive": item["pattern"]["motive"]})
    return {"scope": review["scope"], "topic": review["topic"], "need": review["need"],
            "subniche": review.get("subniche"), "openings": labels, "intent": script.get("intencion"),
            "summary": summary, "version": script_version(script)}


def save_context(path, context):
    """Atomically replace this one local record only after the corresponding write succeeded."""
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    stream = tempfile.NamedTemporaryFile(dir=path.parent, delete=False, mode="w", encoding="utf-8")
    temporary = Path(stream.name)
    try:
        with stream:
            json.dump(context, stream, ensure_ascii=False, allow_nan=False)
        temporary.replace(path)
    finally:
        temporary.unlink(missing_ok=True)
