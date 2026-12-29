"""Run private workspace checks on the exact recording candidates, before any upload."""
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys

from console_ui import Console
from director.profile_data import local_path

VERIFIER = "lint_script.py"
REVIEW_TIMEOUT_SECONDS = 15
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
        observations.append({**{key: sent[key] for key in ("field", "quote", "kind", "reason", "fix")},
                             **({"at": "G", "opening": int(opening[1])} if opening else {"at": sent["at"]})})
    impressions = {OPENING_NUMBER.fullmatch(at)[1]: {key: first[key] for key in ("understood", "expects", "leave")}
                   for at, first in reading["firstImpressions"].items()}
    return {"observations": observations, "impressions": impressions, "blind": reading["blind"],
            "missing": reading["pendingScores"]}


def reading_verdict(report, review):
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
            **reading_notes(reading)}


def _hash(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def reading_basis(script, review, private_fields):
    """Tell apart another audience or other sources without saying which. None when there is no review to compare."""
    if not isinstance(review, dict):
        return None
    openings = review.get("openings") if isinstance(review.get("openings"), list) else []
    shared, *own = [[owner.get(key) for key in ("proofs", "claims")]
                    for owner in [review, *(opening if isinstance(opening, dict) else {} for opening in openings)]]
    return {"audience": _hash([script.get(key) for key in private_fields]
                              + [review.get(key) for key in ("viewer", "scope", "subniche")]),
            "references": [_hash([shared, sources]) for sources in own]}


def verify_script(work_folder, script, openings, pace, notices, review_path, check_only):
    """Check in memory, never reload the script from disk or append the review to the request body.

    A preview returns the report. A write returns the local review and the verdict to keep with the saved version.
    """
    try:
        verifier = _verifier(work_folder, check_only or review_path is not None)
        if verifier is None:
            return None if check_only else (None, None)
        review = json.loads(Path(review_path).read_text(encoding="utf-8")) if review_path is not None else None
        report = _report(verifier, {"script": script, "openings": openings, "pace": pace,
                                    "notices": notices, "review": review})
    except (OSError, ValueError, subprocess.TimeoutExpired) as error:
        raise ScriptReviewError(f"✗ No lo guardé. Revisá el guion con {VERIFIER}.\n{error}") from error
    if check_only:
        return report
    if report["errors"]:
        message = "\n".join(report["errors"])
        raise ScriptReviewError(f"✗ Guion sin guardar. Corregí la revisión local y repetí con --check y --review.\n{message}")
    try:
        verdict = reading_verdict(report, review)
    except (AttributeError, KeyError, TypeError, ValueError) as error:
        raise ScriptReviewError(f"✗ No lo guardé. La lectura que devolvió {VERIFIER} está incompleta. {SETUP_HINT}") from error
    console = Console()
    for warning in report["warnings"]:
        console.status("warn", warning)
    return review, verdict
