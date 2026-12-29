"""What each phrase shows: one case with its data, the component that carries it and when the voice names it.

The voice can list categories while the picture shows a case. The transcript is never touched: a scene only quotes it to
find its time. Each value is written once, in its case, so the comment, the form and the closing cannot disagree.
"""
from editorial.audience import normalized
from .screen_records import COPIES
from .screens import COMPONENTS, SCREEN, describe, resolve_screen, written_values
from editorial.timing import CHANGED, KEPT, MIN_SCREEN_MS, REFERENCE_MS, UNRESOLVED, pause_ms

CASES = "cases"
SCENES = "scenes"
EXAMPLE, DOCUMENTED = "example", "documented"
CASE_FIELDS = {"concept", "values", "origin", "source", "identified", "illustrative", "entity", "changes"}
SCENE_FIELDS = {"phrase", "occurrence", "case", "shows", "component", "purpose", "action", "result", "hold", SCREEN}
REQUIRED = ("phrase", "component", "purpose", "action", "result")
# These draw an object with no letters: a value would be asked for and never seen.
WITHOUT_DATA = {"template"}
# What people write when they still have to find out. «?» has no words at all.
PLACEHOLDERS = {"", "pendiente", "a definir", "falta", "sin dato"}
LONGEST_HOLD = 60


def _text(value):
    return isinstance(value, str) and bool(value.strip())


def _check_case(name, case):
    if not isinstance(case, dict) or set(case) - CASE_FIELDS or not _text(case.get("concept")):
        raise ValueError(f"El caso «{name}» necesita concept, values y origin.")
    values, illustrative = case.get("values"), case.get("illustrative", [])
    if not isinstance(values, dict) or not values or not all(map(_text, values)):
        raise ValueError(f"El caso «{name}» necesita en values cada dato con su valor.")
    named = {}
    for field in values:
        if named.setdefault(normalized(field), field) != field:
            raise ValueError(f"En el caso «{name}», {named[normalized(field)]} y {field} son el mismo dato. Dejá uno.")
    missing = [field for field, value in values.items() if not _text(value) or normalized(value).strip() in PLACEHOLDERS]
    if missing:
        raise ValueError(f"Falta {', '.join(missing)} en el caso «{name}». Pedí el dato o elegí un valor de ejemplo y "
                         "anotalo en illustrative.")
    if case.get("origin") not in (EXAMPLE, DOCUMENTED):
        raise ValueError(f"Indicá en origin si el caso «{name}» es {EXAMPLE} o {DOCUMENTED}.")
    if not isinstance(illustrative, list) or not all(_text(field) and field in values for field in illustrative):
        raise ValueError(f"En illustrative del caso «{name}» van nombres de sus datos.")
    changes = case.get("changes", [])
    if "entity" in case and not _text(case["entity"]) or not isinstance(changes, list) or not all(
            _text(field) and field in values for field in changes):
        raise ValueError(f"En el caso «{name}», entity dice de quién son los datos y changes nombra los que cambian.")
    if case["origin"] == DOCUMENTED and not _text(case.get("source")):
        raise ValueError(f"El caso «{name}» es documentado. Anotá en source de dónde salen los datos.")
    if (case["origin"] == EXAMPLE or illustrative) and not _text(case.get("identified")):
        raise ValueError(f"El caso «{name}» tiene datos de ejemplo. Contá en identified cómo lo reconoce quien mira.")


def _find(tokens, phrase, occurrence=1, span=None):
    """The first and last word of a quote, by whole words. `span` limits the search to a phrase already found."""
    wanted = normalized(phrase).split() if isinstance(phrase, str) else []
    start, stop = span or (0, len(tokens))
    found = [index for index in range(start, stop - len(wanted) + 1)
             if [token for token, _ in tokens[index:index + len(wanted)]] == wanted] if wanted else []
    if type(occurrence) is not int or not 1 <= occurrence <= len(found):
        return None
    return found[occurrence - 1], found[occurrence - 1] + len(wanted)


def _values(scene, name, case, tokens, span):
    """Each value with the instant the voice names its category."""
    shown = []
    for field, spoken in scene["shows"].items():
        if field not in case["values"]:
            raise ValueError(f"{name} muestra «{field}», que no está en el caso «{scene['case']}». Pedí el dato.")
        named = _find(tokens, spoken, span=span)
        if named is None:
            raise ValueError(f"{name} une «{field}» con «{spoken}», que no se dice en su frase.")
        example = case["origin"] == EXAMPLE or field in case.get("illustrative", [])
        shown.append({"field": field, "value": case["values"][field], "at": tokens[named[0]][1]["start"],
                      "origin": EXAMPLE if example else DOCUMENTED})
    return shown


def _component(scene, catalog):
    """An approved resource, or a screen the kit draws with the data of the draft."""
    return {"kind": SCREEN} if SCREEN in scene else catalog[scene["component"]]


def _scene(index, scene, cases, tokens, duration, catalog):
    name = f"scenes[{index}]"
    if not isinstance(scene, dict) or set(scene) - SCENE_FIELDS or not all(_text(scene.get(field)) for field in REQUIRED):
        raise ValueError(f"{name} necesita {', '.join(REQUIRED)}.")
    span = _find(tokens, scene["phrase"], scene.get("occurrence", 1))
    if span is None:
        raise ValueError(f"{name} cita «{scene['phrase']}», que no está en la voz de este corte. Copiá la frase como se dice "
                         "y numerá occurrence desde 1 si se repite.")
    if SCREEN not in scene and scene["component"] not in catalog:
        hint = "Describí la pantalla en screen." if scene["component"] in COMPONENTS else "Sumalo con --assets o elegí otro."
        raise ValueError(f"{name} pide «{scene['component']}», que no está en catalog.json. {hint}")
    shows, hold = scene.get("shows", {}), scene.get("hold", 0)
    if type(hold) not in (int, float) or not 0 <= hold <= LONGEST_HOLD:
        raise ValueError(f"{name} necesita en hold los segundos que sigue después de la frase, hasta {LONGEST_HOLD}.")
    used = scene.get("case")
    if not isinstance(shows, dict) or ("case" in scene or shows) and (not isinstance(used, str) or used not in cases):
        raise ValueError(f"{name} necesita en case uno de los casos del borrador.")
    component = _component(scene, catalog)
    if shows and component["kind"] in WITHOUT_DATA:
        raise ValueError(f"{name} pide datos a «{scene['component']}», que es un objeto sin texto. Usá una imagen o un video "
                         "que los muestre.")
    start, said = tokens[span[0]][1]["start"], tokens[span[1] - 1][1]["end"]
    end = min(duration, said + hold)
    lasts = component.get("duration")
    if lasts is not None and end - start > lasts:
        raise ValueError(f"{name} dura {end - start:.1f} s y el video de «{scene['component']}» dura {lasts:.1f} s. Citá una "
                         "frase más corta, bajá hold o elegí otro.")
    drawn = {SCREEN: resolve_screen(name, scene["component"], scene[SCREEN], cases.get(used), shows, catalog)} if SCREEN in scene else {}
    return {**scene, "start": start, "end": end, "said": said, "insert": f"{SCREEN}-{index}" if drawn else scene["component"], **drawn,
            "shows": _values({**scene, "shows": shows}, name, cases.get(used), tokens, span)}


def _entity(case):
    return normalized(case["entity"]) if "entity" in case else None


def _quoted(scene):
    return f"«{scene['phrase']}» ({scene['start']:.1f} s)"


def _check_same_values(scenes, cases):
    """The car of the question is the car of the form. Two different cars are welcome when the draft says so."""
    latest = {}  # what was last said of each subject: a declared change replaces what came before it
    for scene in scenes:
        if "case" not in scene:
            continue
        name = scene["case"]
        case = cases[name]
        subject = _entity(case)
        for known, fields in latest.items():
            declared = subject and known[0]
            if declared and subject != known[0]:
                continue
            changes = {normalized(field) for field in case.get("changes", [])}
            for field, value in case["values"].items():
                before, earlier = fields.get(normalized(field), (value, None))
                if normalized(before) == normalized(value) or declared and normalized(field) in changes:
                    continue
                raise ValueError(
                    f"{field} es {before} en {_quoted(earlier)} y {value} en {_quoted(scene)}. Si es lo mismo, corregilo. "
                    "Si son dos distintos, poné un entity diferente en cada caso. Si el dato cambia en la historia, "
                    "usá el mismo entity y sumalo a changes.")
        latest.setdefault((subject, None if subject else name), {}).update(
            {normalized(field): (value, scene) for field, value in case["values"].items()})


def _follow(scenes, cases, catalog):
    """Say whether each scene keeps the subject of the one before. A breath in between is not a change of subject."""
    for previous, scene in zip([None, *scenes], scenes):
        entity = _entity(cases[scene["case"]]) or scene["case"] if "case" in scene else None
        scene["entity"] = entity
        if previous is None:
            continue
        same = entity is not None and entity == previous["entity"]
        pause = pause_ms(previous["end"], scene["start"])
        unknown = entity is None or previous["entity"] is None
        scene["continuity"] = {"decision": UNRESOLVED if unknown else KEPT if same else CHANGED, "pause_ms": pause}
        component = _component(previous, catalog)
        fits = component["kind"] != "video" or pause_ms(previous["start"], scene["start"]) <= pause_ms(0, component["duration"])
        if 0 < pause < (REFERENCE_MS if same else MIN_SCREEN_MS) and fits:
            previous["end"] = scene["start"]


def resolve(cases, scenes, words, duration, catalog):
    """The scenes in order with their times and values. @raises ValueError with what is missing and how to fix it."""
    if not isinstance(cases, dict) or not isinstance(scenes, list):
        raise ValueError("En el borrador, cases es un objeto y scenes una lista.")
    for name, case in cases.items():
        _check_case(name, case)
    # one written word can hold two spoken ones, or none
    tokens = [(token, word) for word in words for token in normalized(word["word"]).split()]
    resolved = [_scene(index, scene, cases, tokens, duration, catalog) for index, scene in enumerate(scenes)]
    resolved.sort(key=lambda scene: scene["start"])
    _check_same_values(resolved, cases)
    _follow(resolved, cases, catalog)
    return resolved


def with_scenes(inserts, scenes):
    """The picture of each scene joins the ones the draft already had, in the same list the engine draws."""
    planned = [{"id": scene["insert"], "start": scene["start"], "end": scene["end"], "reason": scene["purpose"]}
               for scene in scenes]
    for scene in planned:
        for other in [*inserts, *(item for item in planned if item is not scene)]:
            if isinstance(other, dict) and all(type(other.get(key)) in (int, float) for key in ("start", "end")) \
                    and other["start"] < scene["end"] and scene["start"] < other["end"]:
                raise ValueError(f"A los {max(scene['start'], other['start']):.1f} s se pisan «{scene['id']}» y "
                                 f"«{other.get('id')}». Sacá uno de inserts o acortá hold.")
    joined = [*inserts, *planned]
    # one without a time is reported by whoever checks the pictures of the draft
    if not planned or not all(isinstance(item, dict) and type(item.get("start")) in (int, float) for item in joined):
        return joined
    return sorted(joined, key=lambda item: item["start"])


def screen_catalog(scenes):
    """The screens of the draft as resources of its catalog, next to the approved ones."""
    return [{"id": scene["insert"], "kind": SCREEN, "family": scene["entity"], "description": describe(scene[SCREEN])}
            for scene in scenes if SCREEN in scene]


def _read(scene, cases):
    """What is read of a case during a scene: its own letters, or what an approved picture is said to show."""
    fields = written_values(scene[SCREEN]) if SCREEN in scene else {value["field"] for value in scene["shows"]}
    return {normalized(cases[scene["case"]]["values"][field]) for field in fields}


def source_notices(scenes, cases):
    """A form or a calendar copies what someone asked for. Say which data nobody read before."""
    read = {}
    for scene in scenes:
        if "case" not in scene:
            continue
        known = read.setdefault(scene["entity"], set())
        if SCREEN in scene and scene["component"] in COPIES:
            unknown = [cases[scene["case"]]["values"][field] for field in sorted(written_values(scene[SCREEN]))
                       if normalized(cases[scene["case"]]["values"][field]) not in known]
            if unknown:
                yield (f"[{scene['start']:.1f} s] {', '.join(unknown)} aparece en la pantalla sin haberse leído antes. Mostrá "
                       "primero de dónde sale, por ejemplo el mensaje que lo pide.")
        known |= _read(scene, cases)


def scene_notices(scenes, catalog):
    """An image is already drawn, so the kit cannot read its letters. Say which values nobody described in it."""
    for scene in scenes:
        if SCREEN in scene:
            continue  # its letters come from the case
        described = f" {normalized(catalog[scene['component']]['description'])} "
        unseen = [value["value"] for value in scene["shows"] if f" {normalized(value['value'])} " not in described]
        if unseen:
            yield (f"[{scene['start']:.1f} s] Comprobá que «{scene['component']}» muestre {', '.join(unseen)}. "
                   "Su descripción no lo dice.")
