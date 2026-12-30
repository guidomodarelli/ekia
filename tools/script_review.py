"""Run private workspace checks on the exact recording candidates, before any upload."""
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys

import document_chats
from console_ui import Console
from script_interest import interest_notes
from text_limits import length_of
from director.profile_data import local_path

VERIFIER = "lint_script.py"
REVIEW_TIMEOUT_SECONDS = 15
VERDICT_TEXT_LIMIT = 2000  # Reloop validates the published synthesis in UTF-16 units.
OPENING_NUMBER = re.compile(r"G([1-9]\d*)")
SETUP_HINT = "Revisá la carpeta de trabajo registrada en el kit y su verificador de guiones."


class ScriptReviewError(ValueError):
    """The local preview or write could not complete its editorial review."""


def add_review_options(parser):
    """Share the review contract across the commands that change a script's words."""
    parser.add_argument("--review", metavar="ARCHIVO", help="revisión editorial local en JSON, solo para el verificador")
    parser.add_argument("--check", action="store_true", help="devuelve el informe JSON sin guardar ni subir archivos")


def _verifier(work_folder, required):
    """Never execute a verifier found in the current directory or next to user input."""
    workspace = Path(work_folder)
    if work_folder and (not workspace.is_absolute() or not workspace.is_dir()):
        raise ValueError(SETUP_HINT)
    if workspace.is_absolute():
        workspace = workspace.resolve()
        verifier = local_path(workspace, "verification", VERIFIER)
        if verifier.is_file():
            return verifier
        if (verifier.parent / "script_lint").exists():
            raise ValueError(f"Falta {VERIFIER}. {SETUP_HINT}")
    if required or Path("verification/script_lint").is_dir():
        raise ValueError(f"No hay un {VERIFIER} disponible. {SETUP_HINT}")
    return None


def _report(verifier, packet):
    """Treat a failed, missing or malformed response as a failed check."""
    process = subprocess.run([sys.executable, "-I", "-X", "utf8", str(verifier)], cwd=verifier.parent.parent,
                             input=json.dumps(packet), encoding="utf-8", capture_output=True,
                             timeout=REVIEW_TIMEOUT_SECONDS)
    if process.returncode:
        raise ValueError(f"Falló {VERIFIER} (código {process.returncode}). {SETUP_HINT}")
    report = json.loads(process.stdout)
    if (not isinstance(report, dict)
            or not isinstance(report.get("fingerprint"), str) or not report["fingerprint"].strip()
            or any(not isinstance(report.get(key), list)
                   or not all(isinstance(issue, str) and issue.strip() for issue in report[key])
                   for key in ("errors", "warnings"))):
        raise ValueError(f"El informe de {VERIFIER} está incompleto. {SETUP_HINT}")
    reading = report.get("reading")
    if (isinstance(reading, dict) and reading.get("blind") is not True
            and (reading.get("approved") is True or reading.get("decision") in ("candidate", "priority"))):
        raise ValueError("Una aprobación necesita una primera lectura a ciegas. Revisá la versión con otro lector.")
    return report


def reading_notes(reading):
    """What the page places next to each phrase. Copy only known fields, so nothing else leaves the work folder."""
    observations = []
    for sent in reading["observations"]:
        opening = OPENING_NUMBER.fullmatch(sent["at"])
        observation = {key: sent[key] for key in ("field", "quote", "kind", "reason", "fix")}
        if "severity" in sent:
            observation["severity"] = sent["severity"]
        intervals = {OPENING_NUMBER.fullmatch(label)[1]: {key: interval[key] for key in ("source", "start", "end")}
                     for label, interval in sent.get("intervals", {}).items()}
        if intervals:
            observation["intervals"] = intervals
        observations.append({**observation, **({"at": "G", "opening": int(opening[1])} if opening else {"at": sent["at"]})})
    impressions = {OPENING_NUMBER.fullmatch(at)[1]: {key: first[key] for key in ("understood", "expects", "leave")}
                   for at, first in reading["firstImpressions"].items()}
    return {"observations": observations, "impressions": impressions, "blind": reading["blind"],
            "missing": reading["pendingScores"]}


def editorial_guidance(review, critique):
    """Share only the promise of each opening and the reader's proposed priority."""
    openings = review.get("openings") if isinstance(review, dict) else None
    priority = critique.get("proposal") if isinstance(critique, dict) else None
    if not isinstance(openings, list) or not isinstance(priority, str) or not priority.strip():
        return {}
    promises = {str(number): opening["promise"].strip() for number, opening in enumerate(openings, 1)
                if isinstance(opening, dict) and isinstance(opening.get("promise"), str) and opening["promise"].strip()}
    if any(length_of(text) > VERDICT_TEXT_LIMIT for text in [priority.strip(), *promises.values()]):
        raise ScriptReviewError(f"Acortá las promesas o el cambio prioritario a {VERDICT_TEXT_LIMIT} caracteres antes de guardar.")
    return {"guidance": {"promises": promises, "priority": priority.strip()}} if promises else {}


def reading_verdict(report, review, review_path=None):
    """The outcome of a finished independent reading, without its evidence. None when nobody read it."""
    reading = report.get("reading")
    if not isinstance(reading, dict) or not reading.get("critique"):
        return None
    critique = review.get("critique") if isinstance(review, dict) else None
    best = OPENING_NUMBER.fullmatch(str((critique or {}).get("best", {}).get("at")))
    score = reading.get("score")
    evidence = hashlib.sha256(json.dumps(review, sort_keys=True).encode()).hexdigest()
    return {"fingerprint": report["fingerprint"], "evidence": evidence, "decision": reading["decision"],
            "score": None if score is None else float(score), "rubric": reading.get("rubric"), "best": int(best[1]) if best else None,
            **reading_notes(reading), **interest_notes(report, critique, review_path),
            **editorial_guidance(review, critique)}


def _hash(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def _proofs_used(opening):
    """Which proof answers each promise of an opening. Two proofs can stay the same and trade places."""
    later = opening.get("next") if isinstance(opening.get("next"), list) else []
    return [link.get("answer") for link in [opening, *later] if isinstance(link, dict)]


def _written_at(path):
    """When the review was last written: what someone protected later was not in front of the reader."""
    return datetime.fromtimestamp(Path(path).stat().st_mtime, timezone.utc).isoformat()


def reading_basis(audience, review):
    """Tell apart another audience or other sources without saying which. None when there is no review to compare.

    @param audience: the one the script is for, already read from its local profile. The name of a profile says nothing
        about what changed inside it.
    """
    if not isinstance(review, dict):
        return None
    openings = review.get("openings") if isinstance(review.get("openings"), list) else []
    shared, *own = [[owner.get(key) for key in ("proofs", "claims")] + _proofs_used(owner)
                    for owner in [review, *(opening if isinstance(opening, dict) else {} for opening in openings)]]
    return {"audience": _hash([audience, *(review.get(key) for key in ("viewer", "scope", "subniche"))]),
            "references": [_hash([shared, sources]) for sources in own]}


def verify_script(work_folder, script, openings, pace, notices, review_path, check_only, *, document_id):
    """Check in memory, never reload the script from disk or append the review to the request body.

    A preview returns the report. A write returns the local review and the verdict to keep with the saved version.
    """
    try:
        verifier = _verifier(work_folder, check_only or review_path is not None)
        if verifier is None:
            return None if check_only else (None, None)
        review = json.loads(Path(review_path).read_text(encoding="utf-8")) if review_path is not None else None
        packet = {"script": script, "openings": openings, "pace": pace, "notices": notices, "review": review}
        if isinstance(review, dict) and review.get("voice"):
            packet["documentId"] = document_id
            if document_id:
                current = document_chats.preferences_of("scripts", document_id)
                packet["preferences"] = {key: current[key] for key in ("owner", "preferences", "everywhere")}
        report = _report(verifier, packet)
    except (OSError, ValueError, KeyError, TypeError, subprocess.TimeoutExpired) as error:
        raise ScriptReviewError(f"✗ No lo guardé. Revisá el guion con {VERIFIER}.\n{error}") from error
    if check_only:
        return report
    if report["errors"]:
        message = "\n".join(report["errors"])
        raise ScriptReviewError(f"✗ Guion sin guardar. Corregí la revisión local y repetí con --check y --review.\n{message}")
    try:
        verdict = reading_verdict(report, review, review_path)
        if verdict:
            verdict["readAt"] = _written_at(review_path)
    except ScriptReviewError:
        raise
    except (AttributeError, KeyError, OSError, TypeError, ValueError) as error:
        raise ScriptReviewError(f"✗ No lo guardé. La lectura que devolvió {VERIFIER} está incompleta. {SETUP_HINT}") from error
    console = Console()
    for warning in report["warnings"]:
        console.status("warn", warning)
    return review, verdict


def verify_caption(work_folder, document_id, caption):
    """A recording edit has no review file. Personal exceptions require a full reviewed save."""
    try:
        verifier = _verifier(work_folder, False)
        if verifier is None:
            return
        owner = document_chats.preferences_of("scripts", document_id)["owner"]
        report = _report(verifier, {"caption": caption, "profile": owner, "documentId": document_id})
    except (OSError, ValueError, KeyError, TypeError, subprocess.TimeoutExpired) as error:
        raise ScriptReviewError(f"No pude revisar la descripción. {error}") from error
    if report["errors"]:
        raise ScriptReviewError("No guardé la descripción. Revisá el guion con save y --review.\n"
                                + "\n".join(report["errors"]))
    for warning in report["warnings"]:
        Console().status("warn", warning)
