"""The observation window determines which releases may be compared."""
from datetime import date

MIN_COMPARABLE_REELS = 5


def measurement_window(values):
    """Compare equally long observation periods. Do not pool incomplete dates with unbounded reports."""
    start, end = values.get("from"), values.get("to")
    if start and end:
        return (date.fromisoformat(end) - date.fromisoformat(start)).days + 1
    return None if not start and not end else f"{start or ''}/{end or ''}"
