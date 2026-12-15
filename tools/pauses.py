"""Las pausas entre palabras de un reel, en Reloop: subirlas, verlas, marcarlas y dejar las marcas en su archivo.

`cutting/cut.py` (repo slate) mide y clasifica cada pausa de un corte y deja `<corte>.pauses.json` (esquema
`slate.cut_pauses/1`); las marcas de la persona y de Claude van en `<crudo>.pause_marks.json` (esquema
`slate.pause_marks/1`), en la carpeta del proyecto, y cut.py las usa al volver a cortar. Este módulo es el lado del kit:
arma lo que `reloop.py upload --pauses` le manda a Reloop (con el momento de cada pausa en el reel, sacado de
`<reel>.cuts.json`) y sincroniza las marcas: Reloop (que corre en wrangler) no puede escribir en la compu, así que
`reloop.py pauses sync` junta las de Reloop y las del archivo (una por pausa y por autor, Claude o la persona; gana la
más nueva) y escribe el resultado en los dos lados. Desde el 03/12/2026 «Claude atento» (watcher.py) corre esa
sincronización solo (`sync_all`): apenas se marca una pausa y cada minuto.
"""
import json
import os
import re
import sys
import urllib.error
import urllib.request
from dataclasses import dataclass, field

PAUSES_SUFFIX = ".pauses.json"
PAUSES_SCHEMA = "slate.cut_pauses/1"
MARKS_SUFFIX = ".pause_marks.json"
MARKS_SCHEMA = "slate.pause_marks/1"
CUTS_SUFFIXES = (".cuts.json", ".cortes.json")   # in order of preference, as slate's reel_contracts.py
PROJECT_FILES = ("project.txt", "proyecto.txt")
CUTS_FOLDER = "cortes"   # where a project keeps its crude transcripts, cuts and marks (slate's reel_contracts.py)
DECISIONS = ("ok", "keep", "shorten")
CLAUDE_AUTHOR = "claude"
LOW_CONFIDENCE = "low"
# what the person reads
KIND_LABELS = {"micro": "micropausa", "unintentional": "sin querer", "sentence": "entre oraciones", "emphasis": "énfasis",
               "action": "acción", "with_voice": "con voz adentro"}
DECISION_LABELS = {"ok": "Está bien", "keep": "Respetar", "shorten": "Achicar"}
DECIDED_BY_PERSON, DECIDED_BY_CLAUDE, DECIDED_BY_MEASURE = "la persona", "Claude", "medición"
SEGMENT_TOLERANCE_SECONDS = 0.02   # a pause that starts right at the end of a segment is still in it


class PausesError(Exception):
    """A pauses or marks file that cannot be used: the message says which one and what to do."""


class ReloopAnswer(Exception):
    """Reloop answered an error: `status` and its message for the person."""

    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


# ---------------------------------------------------------------- files
def _read_json(path, what):
    try:
        with open(path, encoding="utf-8") as handle:
            return json.load(handle)
    except (OSError, json.JSONDecodeError) as error:
        raise PausesError(f"No pude leer {what} «{path}»: {error}") from error


def _same_file(first, second):
    return os.path.normcase(os.path.abspath(first)) == os.path.normcase(os.path.abspath(second))


def _relative(path, folder):
    """`path` relative to `folder`, with «/» (as slate writes it), or absolute when it is on another drive."""
    try:
        return os.path.relpath(path, folder).replace(os.sep, "/")
    except ValueError:
        return os.path.abspath(path).replace(os.sep, "/")


def read_marks(path):
    """The marks of a `<raw>.pause_marks.json` ([] when it does not exist yet). PausesError if it is broken."""
    if not os.path.exists(path):
        return []
    document = _read_json(path, "las marcas de pausas")
    marks = document.get("marks") if isinstance(document, dict) else None
    if not isinstance(marks, list):
        raise PausesError(f"«{os.path.basename(path)}» tiene que tener «marks»: una lista de marcas. Arreglalo o borralo "
                          f"(lo vuelve a escribir reloop.py pauses sync): {path}")
    for number, mark in enumerate(marks, start=1):
        if not isinstance(mark, dict) or not isinstance(mark.get("id"), str) or mark.get("decision") not in DECISIONS \
                or not str(mark.get("author") or "").strip():
            raise PausesError(f"La marca {number} de «{os.path.basename(path)}» tiene que tener «id», «decision» "
                              f"({', '.join(DECISIONS)}) y «author»: {path}")
    return marks


def write_marks(path, source, marks):
    """Writes `<raw>.pause_marks.json` (slate.pause_marks/1) in one step: it never stays half written."""
    temporary = path + ".tmp"
    with open(temporary, "w", encoding="utf-8") as handle:
        json.dump({"schema": MARKS_SCHEMA, "source": source, "marks": marks}, handle, ensure_ascii=False, indent=1)
        handle.write("\n")
    os.replace(temporary, path)


def _pauses_document(path):
    document = _read_json(path, "las pausas")
    if not isinstance(document, dict) or document.get("schema") != PAUSES_SCHEMA or not isinstance(document.get("pauses"), list):
        raise PausesError(f"«{path}» no es una lista de pausas de cut.py (esquema {PAUSES_SCHEMA} con «pauses»). "
                          f"Volvé a cortar con cutting/cut.py, que la deja al lado del corte")
    if not isinstance(document.get("source"), str) or not document["source"]:
        raise PausesError(f"«{path}» no dice de qué crudo son las pausas («source»)")
    return document


def _raw_of(pauses_file, document):
    return os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(pauses_file)), document["source"]))


def person_of(folder):
    """The person the project is for (`para: <name>` of project.txt or proyecto.txt), or None. The cuts folder
    (`<project>/cortes`) looks in its project too."""
    folders = [folder]
    if os.path.basename(os.path.abspath(folder)) == CUTS_FOLDER:
        folders.append(os.path.dirname(os.path.abspath(folder)))
    for candidate in folders:
        for name in PROJECT_FILES:
            path = os.path.join(candidate, name)
            if os.path.exists(path):
                with open(path, encoding="utf-8") as handle:
                    for line in handle:
                        match = re.match(r"\s*para\s*:\s*(\S.*)$", line, re.IGNORECASE)
                        if match:
                            return match.group(1).strip().lower()
    return None


# ---------------------------------------------------------------- where each pause falls in the reel
def reel_pieces(video):
    """The reel's pieces from its cuts list: ([(raw, [[start, end], …], offset in the reel)], None) or ([], why not)."""
    stem = os.path.splitext(video)[0]
    manifest_path = next((stem + suffix for suffix in CUTS_SUFFIXES if os.path.exists(stem + suffix)), None)
    if not manifest_path:
        return [], f"el reel no tiene su lista de cortes ({os.path.basename(stem)}{CUTS_SUFFIXES[0]}): no se puede ubicar"
    manifest = _read_json(manifest_path, "la lista de cortes")
    folder = os.path.dirname(os.path.abspath(manifest_path))
    if isinstance(manifest, dict) and manifest.get("fuente"):
        entries, offsets_from_durations = [manifest], False
    elif isinstance(manifest, dict) and isinstance(manifest.get("piezas"), list) and all(
            isinstance(piece, dict) and piece.get("fuente") for piece in manifest["piezas"]):
        entries, offsets_from_durations = manifest["piezas"], True
    else:
        why = manifest.get("sin_cortes_verificables") if isinstance(manifest, dict) else None
        return [], f"la lista de cortes del reel no dice de qué tramos del crudo sale{f' ({why})' if why else ''}"
    pieces, offset = [], 0.0
    for entry in entries:
        segments = [[float(start), float(end)] for start, end in entry.get("segmentos") or []]
        pieces.append((os.path.normpath(os.path.join(folder, entry["fuente"])), segments, offset))
        offset += float(entry.get("duracion") or 0) if offsets_from_durations else 0.0
    return pieces, None


def reel_moment(start, raw, pieces):
    """Seconds of the reel where a pause of `raw` that starts at `start` (seconds of the raw) falls, or None."""
    for piece_raw, segments, offset in pieces:
        if not _same_file(piece_raw, raw):
            continue
        elapsed = 0.0
        for segment_start, segment_end in segments:
            if segment_start - SEGMENT_TOLERANCE_SECONDS <= start <= segment_end + SEGMENT_TOLERANCE_SECONDS:
                return round(offset + elapsed + max(0.0, start - segment_start), 3)
            elapsed += segment_end - segment_start
    return None


# ---------------------------------------------------------------- what the upload sends
def pauses_files(paths, pieces):
    """The `.pauses.json` to send: the files given, and in each folder given the ones of the reel's raw files (all of
    them when the reel has no cuts list)."""
    found = []
    for path in paths:
        if os.path.isdir(path):
            cuts_folder = os.path.join(path, CUTS_FOLDER)
            for folder in (path, cuts_folder) if os.path.isdir(cuts_folder) else (path,):
                for name in sorted(os.listdir(folder)):
                    if name.endswith(PAUSES_SUFFIX):
                        candidate = os.path.join(folder, name)
                        raw = _raw_of(candidate, _pauses_document(candidate))
                        if not pieces or any(_same_file(raw, piece_raw) for piece_raw, _, _ in pieces):
                            found.append(candidate)
        elif os.path.isfile(path):
            found.append(path)
        else:
            raise PausesError(f"No encuentro «{path}»: pasá la carpeta del proyecto o el {PAUSES_SUFFIX} del corte")
    if not found:
        raise PausesError(f"No encontré pausas ({PAUSES_SUFFIX}) en {', '.join(paths)}. Las deja cutting/cut.py al lado "
                          f"del corte: cortá con la versión que las mide")
    return found


def build_upload(video, paths):
    """What `reloop.py upload --pauses` sends to `PUT /api/pauses/<vid>`: the person and, per raw file, its pauses (with
    their moment in the reel), its marks file and the marks it already has."""
    pieces, no_moment = reel_pieces(video)
    sources, person = {}, None
    for path in pauses_files(paths, pieces):
        document = _pauses_document(path)
        raw = _raw_of(path, document)
        folder = os.path.dirname(os.path.abspath(path))
        marks_file = os.path.join(folder, os.path.splitext(os.path.basename(raw))[0] + MARKS_SUFFIX)
        person = person or person_of(folder)
        source = sources.setdefault(os.path.normcase(marks_file), {
            "raw": os.path.basename(raw), "marksFile": marks_file, "marksSource": _relative(raw, folder),
            "pausesFiles": [], "pauses": [], "marks": read_marks(marks_file)})
        source["pausesFiles"].append(os.path.abspath(path))
        known = {item["id"] for item in source["pauses"]}
        for item in document["pauses"]:
            if item.get("id") in known:
                continue
            moment = reel_moment(float(item.get("start") or 0), raw, pieces) if pieces else None
            note = None if moment is not None else (no_moment or "esta pausa no quedó en este reel (está en un tramo que se sacó)")
            source["pauses"].append(dict(item, reelAt=moment, reelNote=note))
    for source in sources.values():
        source["pauses"].sort(key=lambda item: (item["reelAt"] is None, item["reelAt"] or 0, item.get("start") or 0))
    upload = {"sources": list(sources.values())}
    if person:
        upload["person"] = person
    return upload


# ---------------------------------------------------------------- review state (the same rules as the page)
def is_claude(mark):
    return str(mark.get("author") or "").strip().lower() == CLAUDE_AUTHOR


def review_state(pause, marks):
    """How a pause is: the person's and Claude's marks, the decision that applies (person > Claude > the measure),
    who decided and whether it waits for the person (Claude asked for it, or low confidence and nobody marked it)."""
    own = [mark for mark in marks if mark.get("id") == pause["id"]]
    person = next((mark for mark in reversed(own) if not is_claude(mark)), None)
    claude = next((mark for mark in reversed(own) if is_claude(mark)), None)
    chosen = person or claude
    waits = not person and (bool(claude and claude.get("needs_review")) or (not claude and pause.get("confidence") == LOW_CONFIDENCE))
    return {"person": person, "claude": claude, "decision": chosen["decision"] if chosen else None,
            "decided_by": DECIDED_BY_PERSON if person else DECIDED_BY_CLAUDE if claude else DECIDED_BY_MEASURE,
            "waits_for_person": waits}


# ---------------------------------------------------------------- Reloop
def api(base, method, path, data=None):
    """Calls Reloop; raises ReloopAnswer with its message (never exits: sync goes on with the other videos)."""
    body = json.dumps(data).encode() if data is not None else None
    request = urllib.request.Request(base + path, data=body, method=method)
    if body is not None:
        request.add_header("content-type", "application/json")
    request.add_header("authorization", "Bearer local")
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    try:
        with opener.open(request, timeout=60) as answer:
            return json.loads(answer.read() or b"{}")
    except urllib.error.HTTPError as error:
        text = error.read()[:500].decode(errors="ignore")
        try:
            message = json.loads(text).get("error") or text
        except (ValueError, AttributeError):
            message = text
        raise ReloopAnswer(error.code, message) from error
    except (urllib.error.URLError, ConnectionError, TimeoutError) as error:
        raise ReloopAnswer(0, f"Se cortó la conexión con Reloop ({getattr(error, 'reason', error)}): fijate que esté "
                              f"prendido (reloop.py open)") from error


def sync_source(base, vid, source):
    """Merges the marks of one marks file with Reloop's and writes the result in the file. Returns True if the file
    changed. PausesError if the file is broken or its folder no longer exists."""
    path = source["marksFile"]
    if not os.path.isdir(os.path.dirname(path)):
        raise PausesError(f"La carpeta de «{os.path.basename(path)}» ya no está ({os.path.dirname(path)}): ¿se movió el "
                          f"proyecto? Volvé a subir el reel con --pauses")
    from_file = read_marks(path)
    merged = api(base, "POST", f"/api/pauses/{vid}/sync", {"marksFile": path, "marks": from_file})["marks"]
    if merged == from_file and os.path.exists(path):
        return False
    if not merged and not os.path.exists(path):
        return False
    write_marks(path, source.get("marksSource") or "", merged)
    return True


def sync_video(base, vid):
    """Syncs every marks file of a video. Returns [(marks file, changed or the error message)]."""
    results = []
    for source in api(base, "GET", f"/api/pauses/{vid}")["sources"]:
        try:
            results.append((source["marksFile"], sync_source(base, vid, source)))
        except (PausesError, OSError) as error:
            results.append((source["marksFile"], str(error)))
    return results


@dataclass
class SyncReport:
    """What a sync of every video with pauses did (`sync_all`), for Claude atento's log and status.

    `written`: [(vid, marks file, marks that arrived)] of the files that changed. `problems`: [(vid, marks file or None,
    message)] of what could not be synced; the rest went on."""
    videos: list = field(default_factory=list)
    written: list = field(default_factory=list)
    problems: list = field(default_factory=list)

    @property
    def arrived_marks(self):
        return sum(count for _, _, count in self.written)


def _mark_key(mark):
    return json.dumps(mark, sort_keys=True, ensure_ascii=False)


def arrived_count(before, after):
    """How many marks of `after` were not in `before` (new or changed): what a sync brought to the file."""
    known = {_mark_key(mark) for mark in before}
    return sum(1 for mark in after if _mark_key(mark) not in known)


def sync_all(base, vids=None):
    """Syncs every marks file of `vids` (without them, every video with pauses) and reports it (SyncReport).

    A broken file, a folder that is gone or a video Reloop no longer has goes to `problems` and the rest goes on; only a
    Reloop that does not answer at all (ReloopAnswer with status 0) stops it, because nothing else could be synced."""
    report = SyncReport(videos=list(vids) if vids else api(base, "GET", "/api/pauses")["videos"])
    for vid in report.videos:
        try:
            sources = api(base, "GET", f"/api/pauses/{vid}")["sources"]
        except ReloopAnswer as answer:
            if answer.status == 0:
                raise
            report.problems.append((vid, None, f"Reloop no dio sus pausas ({answer.status}): {answer}"))
            continue
        for source in sources:
            path = source["marksFile"]
            try:
                before = read_marks(path) if os.path.isdir(os.path.dirname(path)) else []
                if sync_source(base, vid, source):
                    report.written.append((vid, path, arrived_count(before, read_marks(path))))
            except ReloopAnswer as answer:
                if answer.status == 0:
                    raise
                report.problems.append((vid, path, f"Reloop no aceptó las marcas ({answer.status}): {answer}"))
            except (PausesError, OSError) as error:
                report.problems.append((vid, path, str(error)))
    return report


def items_of(video_pauses):
    """Each pause of a video with its raw file, marks file and review state, in the reel's order."""
    items = []
    for source in video_pauses["sources"]:
        for pause in source["pauses"]:
            items.append(dict(pause, raw=source["raw"], marksFile=source["marksFile"],
                              review=review_state(pause, source["marks"])))
    items.sort(key=lambda item: (item["reelAt"] is None, item["reelAt"] or 0, item["start"]))
    return items


def describe(item):
    """Two or three lines about a pause, for `pauses list`."""
    review = item["review"]
    flag = "⚠" if review["waits_for_person"] else "·"
    moment = f"{item['reelAt']:.2f} s del reel" if item["reelAt"] is not None else "sin ubicar en el reel"
    decision = DECISION_LABELS.get(review["decision"]) or "como dice la clase"
    lines = [f"{flag} [{item['id']}] {moment} · «{item['before']['word']} ‖ {item['after']['word']}» · "
             f"{KIND_LABELS.get(item['kind'], item['kind'])} · {item['duration']:.2f} s → {item['result_duration']:.2f} s · "
             f"{decision} ({review['decided_by']})"]
    reasons = item.get("reasons") or []
    if item.get("confidence") == LOW_CONFIDENCE:
        reasons = reasons + [f"confianza baja: {reason}" for reason in item.get("confidence_reasons") or []]
    if reasons:
        lines.append(f"    {'; '.join(reasons)}")
    for label, mark in (("persona", review["person"]), ("Claude", review["claude"])):
        if mark:
            lines.append(f"    marca de {label} ({mark['author']}): {DECISION_LABELS[mark['decision']]}"
                         f"{', para que decida la persona' if mark.get('needs_review') else ''}"
                         f"{' · ' + mark['note'] if mark.get('note') else ''}")
    return "\n".join(lines)


def print_utf8():
    """The pause words and «‖» on a Windows console that is not UTF-8."""
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except (AttributeError, ValueError):
        pass
