"""Pass only the editorial map and explicitly shareable participant summaries to Reloop."""
import json
from pathlib import Path
import re

OPENING = re.compile(r"G([1-9]\d*)")
SHARED_PLACE = re.compile(r"B[1-9]\d*|C|D")
MODES = ("free", "interrupted", "forced", "informed", "comparison")


def _anchor(point):
    at = point["at"]
    opening = OPENING.fullmatch(at)
    return {"field": point.get("field", "text"), "quote": point["quote"],
            **({"at": "G", "opening": int(opening[1])} if opening else {"at": at})}


def _shared(path, report, points):
    """Never copy free answers, participant IDs, account names or the metrics of a different cut."""
    if not path or not Path(path).name.endswith(".review.json"):
        return
    file = Path(path).with_name(Path(path).name.removesuffix(".review.json") + ".calibration.json")
    if not file.is_file() or file.is_symlink():
        return
    try:
        data = json.loads(file.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return
    case = data.get("case") if isinstance(data, dict) else None
    if (not isinstance(case, dict) or case.get("cut", False) is not None
            or not isinstance(case.get("account"), str) or not case["account"].strip()
            or len(case["account"].splitlines()) != 1
            or not isinstance(case.get("synthetic"), bool) or case.get("fingerprint") != report["fingerprint"]
            or data.get("critique") != report["reading"]["critique"]
            or not isinstance(data.get("participants"), list)):
        return
    label = case.get("opening")
    if not isinstance(label, str) or not OPENING.fullmatch(label) or label not in report["reading"]["firstImpressions"]:
        return
    anchors = {(entry["at"], entry["field"], entry["quote"], entry.get("opening")) for entry in points}
    for row in data["participants"]:
        share = row.get("share") if isinstance(row, dict) else None
        if (not isinstance(share, dict) or row.get("source") != "participant" or row.get("case") != case
                or row["case"]["synthetic"] is not case["synthetic"]
                or share.keys() - {"at", "field", "quote", "reason"}
                or row.get("authorized") is not True or row.get("mode") not in MODES
                or row.get("group") not in ("target", "outside")
                or not all(isinstance(share.get(k), str) and 0 < len(share[k].strip()) <= 2000
                           for k in ("at", "quote", "reason"))
                or share.get("field", "text") not in ("text", "card", "shot")
                or not (share["at"] == label or SHARED_PLACE.fullmatch(share["at"]))):
            continue
        anchor = _anchor(share)
        if (anchor["at"], anchor["field"], anchor["quote"], anchor.get("opening")) not in anchors:
            continue
        yield {**anchor, "source": "participant", "opening": int(label[1:]), "reason": share["reason"],
               "authorized": True, "mode": row["mode"], "group": row["group"], "synthetic": case["synthetic"]}


def interest_notes(report, critique, path):
    """Project only a checked critique. No names, evidence excerpts or inferred measurements."""
    if not isinstance(critique, dict):
        return {}
    points = []
    risk = critique.get("risk") or {}
    if not risk.get("none") and risk.get("at"):
        points.append({**_anchor(risk), "source": "prediction" if risk["basis"] == "hypothesis" else "reported",
                       "reason": risk["why"], "fix": risk["fix"], "effect": risk["effect"]})
    for item in critique.get("map", []):
        point = {**_anchor(item), "source": "progress", "change": item["change"],
                 "reason": item["lost"] if item["change"] != "none" else "No cambia nada para quien mira."}
        if item["question"] != "none":
            point["question"] = item["question"]
        if item["change"] == "none":
            point["fix"] = item["fix"]
        points.append(point)
    points.extend(_shared(path, report, points))
    return {**({"interest": points} if points else {}), **({"noRisk": risk["none"]} if risk.get("none") else {})}
