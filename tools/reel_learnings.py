"""Connect measured publications to one verified opening and its account, never to the other drafts."""
from collections import defaultdict
from contextlib import nullcontext
import json
import statistics
import sys

import reloop
from console_ui import ACCENT, BOLD, Console
from director.profile_data import read_record
from editorial.audience import normalized
from editorial.reel_context import FOCUSED, REACH, context_path, script_version
from editorial.reel_results import MIN_COMPARABLE_REELS, ORIGIN_METRICS, attributed, hypothesis, measurement_window
from preproduction import intent_summary, is_short_text, recording_hooks, work_folder
from text_limits import visible_text

CATALOG_PATH = "/api/production/catalog"
SCOPES = {REACH: "Alcance", FOCUSED: "Subnicho"}
GOAL_LABELS = {"reach": "cuentas alcanzadas", "completion": "% de finalización",
               "inquiriesPerThousand": "consultas con origen comprobable cada 1.000 reproducciones",
               "commentsPerThousand": "comentarios cada 1.000 reproducciones",
               "savesPerThousand": "guardados cada 1.000 reproducciones"}
DISTRIBUTIONS = {"organic": "orgánica", "paid": "con publicidad", "mixed": "orgánica y con publicidad, sin separar"}
METRICS = {"views": "Reproducciones", "reach": "Cuentas alcanzadas", "averageSeconds": "Tiempo medio (s)",
           "initialRetention": "Retención a los 3 s (%)", "completion": "Finalización (%)", "likes": "Me gusta",
           "comments": "Comentarios", "saves": "Guardados", "shares": "Compartidos", "profileVisits": "Visitas al perfil", "follows": "Seguidores nuevos",
           "ctr": "CTR (%)", "inquiries": "Consultas", "conversions": "Conversiones", "conversion": "Conversión (%)"}


def number(value):
    """A measurement as the person reads it: «1.234», «7,5»."""
    text = f"{value:,.1f}" if isinstance(value, float) and not value.is_integer() else f"{int(value):,}"
    return text.translate(str.maketrans(",.", ".,"))


def scripts_by_video(assets):
    """Prefer a direct recording link. A code shared by scripts cannot disambiguate versions."""
    videos = {asset["key"]: asset for asset in assets if asset["kind"] == "video"}
    by_key, by_code = defaultdict(set), defaultdict(set)
    for script in (asset for asset in assets if asset["kind"] == "script"):
        script_id = script["key"].partition(":")[2]
        for key in script.get("takes") or []:
            by_key[key].add(script_id)
            code = videos.get(key, {}).get("code")
            if code:
                by_code[code].add(script_id)
    links = {}
    for key, video in videos.items():
        matches = by_key.get(key) or by_code.get(video.get("code"))
        if matches and len(matches) == 1:
            links[key] = (next(iter(matches)), bool(by_key.get(key)))
    return links


def matching_opening(transcript, openings):
    """Require a whole opening at the start. Reject overlapping alternatives and consecutive raw takes."""
    if not transcript or transcript.get("status") != "done":
        return None
    text = transcript.get("text") or " ".join(segment["t"] for segment in transcript.get("segments", []))
    spoken = normalized(text).split()
    choices = [normalized(item["text"]).split() for item in openings]
    matches = [index for index, words in enumerate(choices) if words and spoken[:len(words)] == words]
    if len(matches) != 1:
        return None
    index = matches[0]
    rest = spoken[len(choices[index]):]
    if any(words and rest[:len(words)] == words for words in choices):
        return None
    return {"number": index + 1, **openings[index]}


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


def build_report(catalog, read, workspace="", endpoint="", profile=None):
    """Group comparable measurements while keeping unknown accounts out of filtered reports."""
    assets = catalog["assets"]
    links = scripts_by_video(assets)
    cache, groups = {}, {}
    for video in assets:
        if (video["kind"] != "video" or not video.get("result") or video.get("stage") != "published"
                or not video.get("publication", {}).get("published")):
            continue
        video_id = video["key"].partition(":")[2]
        path = context_path(workspace, endpoint, "video", video_id)
        linked = read_record(path) if path else {}
        script_id, direct = links.get(video["key"], (None, False))
        if linked:
            script_id = linked["scriptId"]
            context = linked["snapshot"]
        else:
            if script_id and script_id not in cache:
                cache[script_id] = script_context(script_id, read, workspace, endpoint)
            context = cache.get(script_id, {})
        if profile and profile != context.get("profile"):
            continue
        opening = None
        if context.get("openings"):
            transcript = read(f"/api/meta/{video_id}").get("tx")
            opening = matching_opening(transcript, context["openings"])
        if not (linked or direct or opening):
            if profile:
                continue
            context, script_id = {}, None
        result = video["result"]
        values = result["values"]
        identity = {key: context.get(key) for key in ("profile", "scope", "subniche", "intent")}
        # the same number means another thing in another network, another account or an ad
        identity.update((key, values.get(key)) for key in ("platform", "account", "distribution", "campaign", "audience"))
        identity["days"] = measurement_window(values)
        group = groups.setdefault(tuple(identity.values()), {**identity, "reels": []})
        group["reels"].append({"id": video_id, "title": video["title"], "scriptId": script_id,
                               "summary": context.get("summary"), "opening": opening,
                               "topic": context.get("topic"), "need": context.get("need"),
                               "savedAt": result["savedAt"], "values": values})
    partial = bool(catalog.get("unavailable"))
    for group in groups.values():
        reels = group["reels"]
        views = [row["values"]["views"] for row in reels if row["opening"] and row["values"].get("views") is not None]
        comparable = not partial and group["profile"] and group["scope"] and len(views) >= MIN_COMPARABLE_REELS
        group["medianViews"] = statistics.median(views) if comparable else None
        group["hypothesis"] = None if partial else hypothesis(group)
        reels.sort(key=lambda row: row["savedAt"], reverse=True)
    return {"partial": partial, "groups": list(groups.values())}


def origin_note(values, key):
    """Say how many inquiries or sales came from the video for sure."""
    if key not in ORIGIN_METRICS or not values[key]:
        return ""
    count = attributed(values, key)
    return " (sin atribución)" if count is None else f" ({number(count)} con origen comprobable)"


def reel_lines(row, median):
    """Show the opening heard in the final cut only. Do not infer a reaction from the expected emotion."""
    values = row["values"]
    opening = row["opening"]
    compared = ""
    if values.get("views") is None:
        compared = " · sin reproducciones cargadas"
    elif opening and median:
        compared = f" · {number(round(values['views'] / median, 1))} × la mediana"
    lines = [f"  {row['title']}{compared}"]
    if row["scriptId"]:
        lines.append(f"      {row['summary']} · Guion {row['scriptId']}")
    else:
        lines.append("      Sin guion vinculado de forma inequívoca.")
    if row["topic"]:
        lines.append(f"      {row['topic']} · {row['need']}")
    if opening:
        lines.append(f"      G{opening['number']}: {opening['text']}")
        if opening.get("emotion"):
            lines.append(f"      Motivo · {opening['motive']} · Emoción esperada · {opening['emotion']}")
    else:
        lines.append("      Gancho sin confirmar · fuera de la comparación.")
    lines.append("      " + " · ".join(f"{label}: {number(values[key])}{origin_note(values, key)}" for key, label in METRICS.items()
                                       if values.get(key) is not None))
    period = [f"{label} {values[key]}" for key, label in (("from", "desde"), ("to", "hasta")) if values.get(key)]
    lines.append(f"      Medido el {row['savedAt'][:10]}{' (' + ' '.join(period) + ')' if period else ''}")
    return lines


def print_report(report, console):
    """Use the terminal's normal color policy and keep stdout readable when piped."""
    if report["partial"]:
        console.status("warn", "Reloop no pudo leer todo el catálogo. Volvé a consultar antes de comparar.")
    if not report["groups"]:
        console.note("Todavía no hay reels con resultados cargados para esta selección. Usá las reglas del perfil.")
        return
    for group in report["groups"]:
        period = f"{group['days']} días" if isinstance(group["days"], int) else "período incompleto"
        labels = [group["profile"] or "Sin perfil", SCOPES.get(group["scope"]), group["subniche"],
                  group["intent"], group["platform"], group["account"],
                  DISTRIBUTIONS.get(group["distribution"]), group["campaign"], group["audience"], period]
        console.write(console.paint(" · ".join(filter(None, labels)), ACCENT, BOLD))
        suggestion = group["hypothesis"]
        if suggestion:
            console.status("changed", f"Hipótesis · volvé a probar el motivo «{suggestion['motive']}» "
                           f"({suggestion['sample']} de {suggestion['total']} piezas).")
            console.note(f"Medianas · {number(suggestion['median'])} {GOAL_LABELS[suggestion['metric']]} "
                         f"y {number(suggestion['others'])} en las demás. La diferencia puede tener otras causas.")
        median = group["medianViews"]
        if median is not None:
            console.note(f"Mediana del grupo · {number(median)} reproducciones")
        else:
            console.note(f"Sin comparación. Se necesitan {MIN_COMPARABLE_REELS} publicaciones comparables de un perfil.")
        for row in group["reels"]:
            console.write("\n".join(reel_lines(row, median)))


def show_learnings(profile=None, as_json=False):
    """Read the latest results at proposal time without writing to a profile or a social network."""
    console = Console(sys.stdout)
    with (nullcontext() if as_json else console.spinner("Revisando publicaciones y aperturas")):
        reloop.ensure_running()
        catalog = reloop.request("GET", CATALOG_PATH)
        report = build_report(catalog, lambda path: reloop.request("GET", path), work_folder(), reloop.BASE, profile)
    if as_json:
        print(json.dumps(report, ensure_ascii=False, allow_nan=False))
    else:
        print_report(report, console)
