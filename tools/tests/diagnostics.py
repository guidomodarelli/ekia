"""The message of a failed check, for whoever has to fix it (AGENTS.md, «Los errores se convierten en chequeos»)."""


def diagnostic(error, why, how):
    return f"ERROR: {error} POR QUÉ: {why} CÓMO: {how}"
