"""What the published reels teach, for `preproduction.py learnings`: how each one was made (intention, format, hook and
request of its script) next to its numbers and how many times it beat the median of the account. Claude reads it before
proposing another script, so nothing here is guessed: what is not measured or not linked is said."""
import statistics

import reloop
from director.profile_data import read_record
from editorial.reel_context import context_path, script_version
from preproduction import intent_summary, is_short_text, recording_hooks
from text_limits import visible_text

CATALOG_PATH = "/api/production/catalog"
MIN_COMPARABLE_REELS = 5   # with fewer, one reel moves the median: the comparison says nothing yet
# The numbers worth reading for a reel, as `reloop/web/src/comun/outcomes.ts` names them, in the order they are printed.
METRICS = {"views": "Reproducciones", "reach": "Cuentas alcanzadas", "averageSeconds": "Tiempo medio (s)",
           "initialRetention": "Retención a los 3 s (%)", "completion": "Finalización (%)", "likes": "Me gusta",
           "comments": "Comentarios", "saves": "Guardados", "shares": "Compartidos", "follows": "Seguidores nuevos",
           "inquiries": "Consultas"}


def number(value):
    """A measurement as the person reads it: «1.234», «7,5»."""
    text = f"{value:,.1f}" if isinstance(value, float) and not value.is_integer() else f"{int(value):,}"
    return text.translate(str.maketrans(",.", ".,"))


def values_of(video):
    return video["result"]["values"]


def script_context(script_id, read, workspace, endpoint):
    """Identity follows the script. Only its reviewed version can supply editorial labels."""
    path = context_path(workspace, endpoint, "script", script_id)
    private = read_record(path) if path else {}
    script = read(f"/api/preproduction/scripts/{script_id}")
    if private.get("created") != script.get("creado"):
        private = {}
    profile = private.get("profile")
    publication = private.get("publication", {})
    if is_short_text(script):
        return {"profile": profile, "summary": intent_summary(script), "openings": []}
    if publication and publication["version"] == script_version(script):
        return {**publication, "profile": profile}
    return {"profile": profile, "summary": intent_summary(script), "openings": [
        {"text": visible_text(hook["dice"])} for hook in recording_hooks(script)]}


def scripts_by_video(assets):
    """The script id of each video: the one that lists it among its takes, or that lists another version of it (same code)."""
    videos = {asset["key"]: asset for asset in assets if asset["kind"] == "video"}
    by_key, by_code = {}, {}
    for script in (asset for asset in assets if asset["kind"] == "script"):
        script_id = script["key"].partition(":")[2]
        for key in script.get("takes") or []:
            by_key.setdefault(key, script_id)
            code = videos.get(key, {}).get("code")
            if code:
                by_code.setdefault(code, script_id)
    return {key: by_key.get(key) or by_code.get(video.get("code")) for key, video in videos.items()}


def reel_lines(video, script, median):
    """One reel: its title, how far it got, how it was made and its numbers."""
    values = values_of(video)
    views = values.get("views")
    if views is None:
        compared = " · sin reproducciones cargadas"
    elif median:
        compared = f" · {number(round(views / median, 1))} veces la mediana"
    else:
        compared = ""
    lines = [f"  {video['title']}{compared}"]
    if script:
        lines.append(f"      {intent_summary(script)}")
        lines += [f"      G{place}: {visible_text(hook.get('dice'))}" for place, hook in enumerate(recording_hooks(script), 1)]
        lines.append(f"      Guion {script['id']}")
    else:
        lines.append("      (sin guion vinculado: no se sabe con qué intención, formato ni gancho se hizo)")
    lines.append("      " + " · ".join(f"{label}: {number(values[key])}" for key, label in METRICS.items()
                                       if values.get(key) is not None))
    period = [f"{label} {values[key]}" for key, label in (("from", "desde"), ("to", "hasta")) if values.get(key)]
    lines.append(f"      Medido el {video['result']['savedAt'][:10]}{' (' + ' '.join(period) + ')' if period else ''}")
    return lines


def show_learnings():
    """Prints every reel with results: the best first when the account has enough of them, the newest measurement first otherwise."""
    reloop.ensure_running()
    catalog = reloop.request("GET", CATALOG_PATH)
    if catalog.get("unavailable"):
        print("⚠️  Reloop no pudo leer todo lo guardado: puede faltar algún reel. Volvé a probar antes de sacar conclusiones.")
    assets = catalog["assets"]
    measured = [asset for asset in assets if asset["kind"] == "video" and asset.get("result")]
    if not measured:
        print("Todavía no hay reels con resultados cargados: no hay qué aprender todavía. "
              "Se cargan en la página de cada video («Resultados»); mientras tanto, proponé con las reglas y decí que no hay datos propios.")
        return
    views = [values_of(video)["views"] for video in measured if values_of(video).get("views") is not None]
    comparable = len(views) >= MIN_COMPARABLE_REELS
    median = statistics.median(views) if comparable else None
    if comparable:
        measured.sort(key=lambda video: values_of(video).get("views", -1), reverse=True)
        print(f"Mediana de la cuenta: {number(median)} reproducciones ({len(views)} reels medidos). El que más la superó, primero.")
        print("Es una comparación, no una causa: dos reels pueden diferir en el tema, el gancho y los días publicados.\n")
    else:
        measured.sort(key=lambda video: video["result"]["savedAt"], reverse=True)
        measured_reels = "1 reel medido" if len(views) == 1 else f"{len(views)} reels medidos"
        print(f"Con {measured_reels} la comparación todavía no dice nada (hacen falta {MIN_COMPARABLE_REELS} con "
              "reproducciones). Van por fecha de medición, sin orden de mérito.\n")
    script_ids = scripts_by_video(assets)
    scripts = {}
    for video in measured:
        script_id = script_ids[video["key"]]
        if script_id and script_id not in scripts:
            scripts[script_id] = reloop.request("GET", f"/api/preproduction/scripts/{script_id}")
        print("\n".join(reel_lines(video, scripts.get(script_id), median)))
