"""Describe repeated opening patterns within a single editorial goal, without estimating causality."""
from collections import defaultdict
from datetime import date
from statistics import median

from editorial.reel_context import REACH

MIN_COMPARABLE_REELS = 5
MIN_EXAMPLES = 2
RATE_SCALE = 1000
GOALS = {"vender": "inquiries", "educar": "saves", "inspirar": "comments", "entretener": "completion"}
RATES = {"inquiries", "saves", "comments"}
# they happen outside the network: without an origin nobody knows whether they came from the video
ORIGIN_METRICS = {"inquiries", "conversions"}


def measurement_window(values):
    """Compare equally long observation periods. Do not pool incomplete dates with unbounded reports."""
    start, end = values.get("from"), values.get("to")
    if start and end:
        return (date.fromisoformat(end) - date.fromisoformat(start)).days + 1
    return None if not start and not end else f"{start or ''}/{end or ''}"


def attributed(values, metric):
    """How many came from this video for sure: none needs no proof, and without an origin it is unknown."""
    if metric not in ORIGIN_METRICS or not values.get(metric):
        return values.get(metric)
    return ((values.get("origins") or {}).get(metric) or {}).get("count")


def _score(values, metric):
    value = attributed(values, metric)
    if metric in RATES:
        views = values.get("views")
        return RATE_SCALE * value / views if views and value is not None else None
    return value


def hypothesis(group):
    """Suggest a single retest only with independent scripts, repeat support and a clear contrast."""
    metric = "reach" if group["scope"] == REACH else GOALS.get(group["intent"])
    if not metric or not group["profile"] or not isinstance(group["days"], int):
        return None
    patterns = defaultdict(list)
    seen = set()
    for row in group["reels"]:
        motive = (row["opening"] or {}).get("motive")
        score = _score(row["values"], metric)
        if not motive or score is None:
            continue
        if row["scriptId"] in seen:
            return None
        seen.add(row["scriptId"])
        patterns[motive].append(score)
    if len(seen) < MIN_COMPARABLE_REELS:
        return None
    ranked = sorted(((median(scores), motive) for motive, scores in patterns.items()), reverse=True)
    best, motive = ranked[0]
    others = [score for label, scores in patterns.items() if label != motive for score in scores]
    if len(patterns[motive]) < MIN_EXAMPLES or len(others) < MIN_EXAMPLES or best <= ranked[1][0]:
        return None
    return {"metric": f"{metric}PerThousand" if metric in RATES else metric, "motive": motive,
            "sample": len(patterns[motive]), "total": len(seen), "median": best, "others": median(others)}
