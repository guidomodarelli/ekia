"""Persist an editable plan separately from the measured timings and the approved catalog."""
from dataclasses import dataclass
import json
import math
from pathlib import Path
import shutil

import ff
from editorial.audience import validate_audience
from editorial.plan import build_plan
from editorial.review_copies import MODES_FIELD, review_modes
from update import sha256_of
from .animations import reserve_animations
from .assembly import check_music
from .composition import fit, reading_notices, settle
from .concepts import CASES, SCENES, resolve, scene_notices, screen_catalog, source_notices, with_scenes
from .direction import direct
from .library import ASSETS, INDEX, index_assets, load_assets
from .perception import observe
from .perspective import ROLES, review_direction
from .profile_catalog import MAX_CATALOG_SIZE
from .profile_data import AUTO_GRAPHICS, KINETIC, local_path, read_record, validate_preferences
from .profiles import apply_captions, load_profile
from .project import Project, VIDEO_SUFFIX, WORK_SUFFIX, validate_output
from .scenes import available, template_catalog

SESSION = "session.json"
DIRECTION_FIELDS = {"hook", "emotion", "cues", "inserts"}
CUE_FIELDS = {"word_index", "intent", "reason", "strength", "emotion", "automatic"}
INSERT_FIELDS = {"id", "start", "end", "reason"}


def save_json(path, data):
    """New files only, including drafts made before an interrupted render."""
    with path.open("x", encoding="utf-8") as output:
        json.dump(data, output, ensure_ascii=False, indent=2, allow_nan=False)
        output.write("\n")


def _catalog_context(context, catalog, files):
    """Keep only the permitted paths, even when a template and an image share the same name."""
    selected = catalog[:MAX_CATALOG_SIZE]
    warnings = list(context["warnings"])
    if len(catalog) > MAX_CATALOG_SIZE:
        notice = f"El catálogo alcanzó el límite de {MAX_CATALOG_SIZE} recursos. Se priorizaron los del proyecto."
        if notice not in warnings:
            warnings.append(notice)
    allowed = {item["id"]: files[item["id"]] for item in selected if item["kind"] != "template"}
    return {**context, "catalog": selected, "files": allowed, "warnings": warnings}


def _prioritize(context, additions, paths):
    reserved = {item["id"] for item in additions}
    combined = additions + [item for item in context["catalog"] if item["id"] not in reserved]
    return _catalog_context(context, combined, {**context["files"], **paths})


def _automatic_templates(context, probe_3d, progress):
    """The local graphics probe is needed only when the model can actually select a template."""
    if context["graphics"] != AUTO_GRAPHICS or len(context["catalog"]) >= MAX_CATALOG_SIZE:
        return context
    extras = [item for item in template_catalog() if item["id"] not in context["files"]]
    if not extras:
        return context
    if progress:
        progress("Comprobando el motor local de gráficos 3D")
    if not probe_3d():
        notice = "El motor 3D no está disponible. Se conservan la toma y los recursos locales autorizados."
        return {**context, "warnings": [*context["warnings"], notice]}
    return _catalog_context(context, context["catalog"] + extras, context["files"])


def context_for(workspace, profile=None, style=None, *, orientation, graphics=None, explicit_style=True):
    """The graphics mode selects a single owner for each identifier, before inference."""
    context = load_profile(workspace, profile, style, orientation=orientation, graphics=graphics)
    if explicit_style and style == KINETIC and context["engine"] != KINETIC:
        raise ValueError("El estilo kinético necesita formato vertical. Elegí --format vertical o --style ekia.")
    # These labels preserve the profile's vocabulary and ordering through a change of renderer.
    context["profile_topics"] = {item["id"]: item["description"] for item in context["catalog"]}
    if context["graphics"] == "3d":
        return _prioritize(context, template_catalog(), {})
    return context


def _restore_context(workspace, work, session):
    """Reopen just the authorized ids and kinds, with no new decisions or browser probe."""
    approved = session["catalog"]
    if not isinstance(approved["items"], dict) or not isinstance(approved["warnings"], list):
        raise ValueError(f"El catálogo de {SESSION} está incompleto. Recuperá la versión original.")
    if approved["owner"] != session["profile"]:
        raise ValueError("Los recursos del borrador no corresponden a este perfil. Recuperá la versión original.")
    context = context_for(workspace, session["profile"], session["style"], orientation=session["orientation"],
                          graphics=session["graphics"], explicit_style=session["explicit_style"])
    if "brief" in session:
        validate_preferences({"brief": session["brief"]})
        context["preferences"]["brief"] = session["brief"]
    context["on_screen"] = session.get("on_screen", {})
    if ASSETS in session or local_path(work, ASSETS).exists():
        catalog, paths = load_assets(work)
        if session.get(ASSETS) != sha256_of(local_path(work, ASSETS, INDEX)):
            raise ValueError("Cambió el índice de recursos del borrador. Recuperá la versión original.")
        context = _prioritize(context, catalog, paths)
    candidates = list(context["catalog"])
    if context["graphics"] == AUTO_GRAPHICS and "template" in approved["items"].values():
        candidates.extend(template_catalog())
    by_kind = {(item["id"], item["kind"]): item for item in candidates}
    catalog = [by_kind[pair] for pair in approved["items"].items() if pair in by_kind]
    context["warnings"] = list(dict.fromkeys([*approved["warnings"], *context["warnings"]]))
    return _catalog_context(context, catalog, context["files"])


def project_audience(context, project):
    """A different target for this piece replaces the whole audience, including its glossary."""
    path = local_path(project.root, "audience.json")
    if path.exists():
        audience = read_record(path)
        validate_audience(audience)
        return {**context, "preferences": {**context["preferences"], "audience": audience}}
    return context


@dataclass
class Draft:
    project: Project
    video: Path
    words: list
    context: dict
    orientation: str
    direction: dict
    observations: dict
    cuts: list
    explicit_style: bool
    music: Path | None
    no_music: bool

    def editorial(self):
        preferences = self.context["preferences"]
        identity = preferences.get("identity") if self.context["engine"] == KINETIC and self.context["graphics"] != "3d" else None
        return {**({"identity": identity} if identity else {}), "cues": self.direction["cues"], "emotion": self.direction["emotion"],
                **{key: preferences[key] for key in ("gap", "strength", "zoom") if key in preferences}}


def _private_file(folder, name):
    path = local_path(folder, name)
    if not path.is_relative_to(folder) or not path.is_file():
        raise ValueError(f"El material del borrador debe estar en «{folder}». Revisá {SESSION}.")
    return path


def _validate_draft(draft):
    """An edited draft can select approved media and timings, never paths or programs."""
    check_music(draft.music)
    direction = draft.direction
    title = direction["hook"]
    if (not isinstance(title, list) or not 1 <= len(title) <= 2
            or any(not isinstance(line, str) or not line.strip() for line in title)):
        raise ValueError("El gancho del borrador necesita una o dos líneas con texto en hook.")
    cues = direction["cues"]
    if not isinstance(cues, list) or any(not isinstance(cue, dict) or set(cue) - CUE_FIELDS
                                         or type(cue.get("automatic", False)) is not bool for cue in cues):
        raise ValueError("Revisá los campos de cues en el borrador.")
    duration = ff.duration(draft.video)
    build_plan(draft.words, duration, {"hook": title, "format": draft.orientation, "editorial": draft.editorial()})
    catalog = {item["id"]: item for item in draft.context["catalog"]}
    if not isinstance(direction["inserts"], list):
        raise ValueError("inserts debe ser una lista de planos.")
    previous = 0
    for index, item in enumerate(direction["inserts"]):
        if (not isinstance(item, dict) or set(item) - INSERT_FIELDS or not isinstance(item.get("id"), str)
                or item["id"] not in catalog or not isinstance(item.get("reason", ""), str)):
            raise ValueError(f"El apoyo inserts[{index}] necesita un id aprobado en el catálogo del borrador.")
        start, end = item.get("start"), item.get("end")
        if (not all(type(value) in (float, int) and math.isfinite(value) for value in (start, end))
                or not previous <= start < end <= duration
                or end - start > catalog[item["id"]].get("duration", duration)):
            raise ValueError(f"Revisá los tiempos de inserts[{index}] en el borrador.")
        previous = end


def plan_draft(model, project, clip, context, orientation, *, progress=None, explicit_style=False,
               music=None, no_music=False, assets=None, probe_3d=available):
    """Use the cut's own words and keep the original transcript separate from display preferences."""
    work = project.work
    context = project_audience(context, project)
    personal_stills = {item["id"] for item in context["catalog"] if item["kind"] == "image"}
    if assets is not None:
        additions, paths = index_assets(model, assets, work, progress=progress)
        personal_stills.difference_update(paths)
        context = _prioritize(context, additions, paths)
    video = Path(clip["video"])
    words = apply_captions(json.loads(Path(clip["words"]).read_text(encoding="utf-8")), context)
    if words:
        context = _automatic_templates(context, probe_3d, progress)
    duration = ff.duration(video)
    observations = observe(model, video, words, duration, progress=progress)
    plan = direct(model, words, duration, observations=observations, catalog=context["catalog"],
                  preferences=context["preferences"], orientation=orientation, progress=progress,
                  profile_topics=context["profile_topics"])
    if music:
        music = Path(shutil.copyfile(music, work / ("music" + music.suffix)))
    draft = Draft(project, video, words, context, orientation, plan, observations, clip["decisions"], explicit_style,
                  music, no_music)
    terms = context["animation_terms"].get(draft.editorial().get("identity"))
    reserve_animations(plan, words, terms, personal_stills)
    _validate_draft(draft)
    session = {"profile": context["profile"], "style": context["style"], "graphics": context["graphics"],
               "orientation": orientation, "explicit_style": explicit_style, "video": str(video.relative_to(work)),
               "music": music.name if music else None, "no_music": no_music, "words": words,
               "observations": observations, "cuts": clip["decisions"], "summary": plan["summary"],
               "decisions": plan["decisions"]}
    session["catalog"] = {"owner": context["profile"], "items": {item["id"]: item["kind"] for item in context["catalog"]},
                          "warnings": context["warnings"]}
    if assets is not None:
        session[ASSETS] = sha256_of(local_path(work, ASSETS, INDEX))
    if "brief" in context["preferences"]:
        session["brief"] = context["preferences"]["brief"]
    if context.get("on_screen"):
        session["on_screen"] = context["on_screen"]
    session["roles"] = [beat["role"] for beat in plan["narrative"]["beats"]]
    session["audience"] = context["preferences"].get("audience", {})
    save_json(work / "narrative.json", plan["narrative"])
    save_json(work / SESSION, session)
    save_json(work / "catalog.json", context["catalog"])
    save_json(project.draft, {**{key: plan[key] for key in sorted(DIRECTION_FIELDS)},
                              "captions": [word["word"] for word in words], MODES_FIELD: [], CASES: {}, SCENES: []})
    return draft


def read_draft(workspace, path, *, exported=False):
    """Finish an existing version under its original stem. Never replay an executable job from a JSON file.

    `exported` only reads a version that already has its video.
    """
    work = path.parent.resolve()
    project = Project(work.with_suffix(VIDEO_SUFFIX))
    if path.name != project.draft.name or work.suffix != WORK_SUFFIX:
        raise ValueError("Indicá el draft.json de una versión creada con --draft.")
    validate_output(project.output)
    if not exported and project.occupied(workspace):
        raise ValueError("Esa versión ya tiene archivos de salida. Elegí otra versión con --output al preparar un borrador.")
    session = read_record(_private_file(work, SESSION))
    edited = read_record(_private_file(work, project.draft.name))
    modes = review_modes(edited)
    edited.pop(MODES_FIELD, None)
    if set(edited) != DIRECTION_FIELDS | {"captions", CASES, SCENES}:
        raise ValueError("El borrador solo admite hook, emotion, captions, cues, inserts, cases, scenes y visual_reviews.")
    try:
        context = project_audience(_restore_context(workspace, work, session), project)
        context[MODES_FIELD] = modes
        words = session["words"]
        captions = edited.pop("captions")
        original = [word["word"] for word in words]
        if (not isinstance(captions, list) or len(captions) != len(words)
                or any(not isinstance(caption, str) or len(caption.split()) != 1 for caption in captions)):
            raise ValueError("Conservá una palabra en captions por cada tiempo del corte.")
        for word, caption in zip(words, captions):
            word["word"] = caption.strip()
        cases, scenes = edited.pop(CASES), edited.pop(SCENES)
        direction = {**edited, "summary": session["summary"], "decisions": session["decisions"]}
        draft = Draft(project, _private_file(work, session["video"]), words, context, session["orientation"],
                      direction, session["observations"], session["cuts"], session["explicit_style"],
                      _private_file(work, session["music"]) if session["music"] else None, session["no_music"])
    except (KeyError, TypeError) as error:
        raise ValueError(f"Los datos de {SESSION} están incompletos. Recuperá la carpeta de trabajo.") from error
    # The draft keeps what the person wrote. The times and the pictures come out of it, never the other way round.
    catalog = {item["id"]: item for item in context["catalog"]}
    duration = ff.duration(draft.video)
    resolved = resolve(cases, scenes, words, duration, catalog)
    settle(resolved, direction["inserts"], words, duration)
    if isinstance(direction["inserts"], list):
        direction["inserts"] = with_scenes(direction["inserts"], resolved)
    direction.update({CASES: cases, SCENES: resolved})
    context["catalog"] = [*context["catalog"], *screen_catalog(resolved)]
    context["warnings"].extend([*scene_notices(resolved, catalog), *source_notices(resolved, cases),
                                *reading_notices(resolved, context["engine"])])
    _validate_draft(draft)
    fit(draft)
    audience = context["preferences"].get("audience", {})
    roles = {}
    if original == captions and audience == session.get("audience"):
        stored = session.get("roles", [])
        if not isinstance(stored, list) or any(role is not None and role not in ROLES for role in stored):
            raise ValueError("Revisá las funciones del relato en session.json.")
        roles = dict(enumerate(stored))
    draft.direction["narrative"] = review_direction(words, direction["hook"], direction["cues"], audience, roles)
    return draft
