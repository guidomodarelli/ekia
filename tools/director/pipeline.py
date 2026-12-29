"""Coordinate a single local model across assembly, direction and review."""
from contextlib import ExitStack
from pathlib import Path
import tempfile

import ff
from .assembly import assemble, bind_workspace, check_music
from .drafts import context_for, plan_draft, read_draft, save_json
from .delivery import (UnsuitableShot, check_attempt, invoke, measurements, prepare_job, prepare_public_review,
                       publish, review_preflight, speech_reference)
from .library import validate_folder
from .profile_data import DEFAULT_STYLE, KINETIC, validate_preferences
from .perspective import notices, review_direction
from .project import PROJECT_FILE, REPORT_SUFFIX, orientation, project_settings, reserve, validate_output
from .runtime import local_model
from .screens import SCREEN


def on_screen(options):
    """What this piece shows besides its captions, as the kinetic engine takes it."""
    counter = dict(zip(("day", "total"), options.series_day or ()))
    return {**({"comment": {"text": options.comment}} if options.comment else {}),
            **({"series_counter": counter} if counter else {})}


def check_on_screen(fixed, engine):
    """The base engine would leave them out without saying it."""
    if fixed and engine != KINETIC:
        raise ValueError("--comment y --series-day necesitan un video vertical con --style kinetic, que es el que los dibuja.")


def _prepare(options, console):
    validate_output(options.output)
    if options.brief is not None:
        validate_preferences({"brief": options.brief})
    if options.assets is not None:
        options.assets = options.assets.expanduser()
        validate_folder(options.assets)
    options.sources = [path.expanduser().resolve() for path in options.sources]
    formats = [orientation(path) for path in options.sources]
    selected = options.format or formats[0]
    bind_workspace(options.workspace)
    project = reserve(options.workspace, options.sources[0], options.output, profile=options.profile)
    profile, style = project_settings(project, options.profile, options.style)
    context = context_for(options.workspace, profile, style, orientation=selected,
                          graphics=options.graphics, explicit_style=options.style is not None)
    context["on_screen"] = on_screen(options)
    check_on_screen(context["on_screen"], context["engine"])
    if options.brief:
        context["preferences"]["brief"] = options.brief
    for warning in context["warnings"]:
        console.status("warn", warning)
    metadata = f"para: {profile or ''}\nestilo: {context['style']}\n"
    (project.work / PROJECT_FILE).write_text(metadata, encoding="utf-8")
    if not options.output and not (project.root / PROJECT_FILE).exists():
        with (project.root / PROJECT_FILE).open("x", encoding="utf-8") as record:
            record.write(metadata)
    return project, context, selected


def check(options, console):
    """Read a draft and say what each phrase will show. No model, no picture and no file is touched."""
    draft = read_draft(options.workspace, options.draft_file.expanduser())
    for scene in draft.direction["scenes"]:
        seen = [f"letras de {scene['layout']['text']:.0f} px"] if "layout" in scene else []
        console.status("ok", f"{scene['start']:.1f} a {scene['end']:.1f} s · «{scene['phrase']}» · {scene['component']}",
                       " · ".join([*(f"{value['field']} {value['value']} ({value['origin']})" for value in scene["shows"]), *seen]))
    for case in draft.direction["cases"].values():
        if case.get("identified"):
            console.status("ok", f"{case['concept']} es un ejemplo", f"Quien mira lo reconoce porque: {case['identified']}")
    warnings = [*draft.context["warnings"], *notices(draft.direction["narrative"])]
    for warning in warnings:
        console.status("warn", warning)
    console.summary("warn" if warnings else "ok", "El borrador se puede exportar", [str(draft.project.draft)])
    return {"draft": str(draft.project.draft), "cases": draft.direction["cases"], "scenes": draft.direction["scenes"],
            "inserts": draft.direction["inserts"], "warnings": warnings}


def edit(options, console):
    """Plan once, or resume only the deliberate choices in an existing draft."""
    resume = options.command == "finish"
    if resume and options.check:
        return check(options, console)
    stop_before_render = not resume and options.draft
    total = (2 if resume else 4) + (0 if stop_before_render else 2)
    console.step(1, total, "Comprobar la edición")
    if options.music:
        options.music = options.music.expanduser().resolve()
    check_music(options.music)
    if resume:
        draft = read_draft(options.workspace, options.draft_file.expanduser())
        bind_workspace(options.workspace)
        project = draft.project
    else:
        project, context, selected = _prepare(options, console)
    console.status("ok", f"Carpeta privada · {project.work}")
    console.step(2, total, "Preparar el modelo local")
    with ExitStack() as session:
        with console.spinner("Preparando la inferencia local") as spinner:
            model = session.enter_context(local_model(progress=spinner.update))
        console.status("ok", "Modelo disponible")
        if not resume:
            console.step(3, total, "Montar las tomas")
            with console.spinner("Preparando el corte") as spinner:
                clip = assemble(model, options.sources, project.work, context["profile"], spinner.update, orientation=selected)
            console.status("ok", "Montaje de una toma" if len(options.sources) == 1 else
                           f"Montaje de {len(options.sources)} tomas")
            console.step(4, total, "Dirigir la edición")
            with console.spinner("Preparando el plan") as spinner:
                draft = plan_draft(model, project, clip, context, selected, progress=spinner.update,
                                   explicit_style=options.style is not None, music=options.music,
                                   no_music=options.no_music, assets=options.assets)
            for warning in draft.context["warnings"]:
                if warning not in context["warnings"]:
                    console.status("warn", warning)
            console.status("ok", f"Palabras ({len(draft.words)}) · Planos de apoyo ({len(draft.direction['inserts'])})")
        guidance = notices(draft.direction["narrative"])
        if resume:
            guidance = [*draft.context["warnings"], *guidance]
        for notice in guidance:
            console.status("warn", notice)
        if stop_before_render:
            hints = (["Antes de terminar, validá el relato visual junto al destino y elegí las copias autorizadas."]
                     if draft.orientation == "vertical" else [])
            console.summary("ok", "Borrador listo", [str(project.draft), *hints,
                            f'Para terminar, usá auto_edit.py finish "{project.draft}" --workspace "{options.workspace}"'])
            return {"draft": str(project.draft), "summary": draft.direction["summary"], "hook": draft.direction["hook"],
                    "warnings": guidance}
        if resume and (options.music or options.no_music):
            draft.music, draft.no_music = options.music, options.no_music
        try:
            return deliver(model, draft, options.workspace, console, total)
        except (ValueError, OSError, RuntimeError) as error:
            raise RuntimeError(f'{error} Para retomar el plan usá auto_edit.py finish "{project.draft}" '
                               f'--workspace "{options.workspace}".') from error


MAX_ATTEMPTS = 3


def _music(draft, folder, progress):
    if draft.no_music:
        return {"path": None, "reason": "La persona eligió una edición sin acompañamiento."}
    if draft.music is not None:
        return {"path": str(draft.music), "reason": "Pista local elegida para esta pieza."}
    from .soundtrack import choose_music
    audio = {**draft.observations, "source": str(draft.video), "duration": ff.duration(draft.video), "words": draft.words}
    return choose_music(draft.direction, audio, draft.context, folder, progress=progress)


def _render_and_review(model, draft, job, workspace, folder, report, progress, scenes=None):
    from .inspection import inspect_render, repair_job
    engine = draft.context["engine"]
    for number in range(1, MAX_ATTEMPTS + 1):
        stage = folder / f"attempt-{number}"
        stage.mkdir(mode=0o700)
        candidate = stage / draft.project.output.name
        job = {**job, "output": str(candidate)}
        if scenes and engine != KINETIC:
            prepare_public_review(job, scenes)
        progress(f"Render {number} de {MAX_ATTEMPTS} · {engine}")
        attempt = {"engine": engine, "job": str(stage / "job.json")}
        report["attempts"].append(attempt)
        try:
            issues = invoke(job, engine, workspace)
        except UnsuitableShot as error:
            if draft.explicit_style or draft.context.get("on_screen") or number == MAX_ATTEMPTS:
                raise
            warning = f"{error} Se cambia al motor {DEFAULT_STYLE} para esta toma."
            progress(warning)
            report["warnings"].append(warning)
            attempt["issues"] = [{"code": "unsuitable", "severity": "warning", "message": warning}]
            save_json(stage / "review.json", attempt)
            engine = DEFAULT_STYLE
            continue
        checks, cuts = check_attempt(draft, candidate, issues, progress)
        if engine != KINETIC and any(SCREEN in scene for scene in draft.direction.get("scenes", [])):
            from .screen_export import compare_screens
            progress("Comparando las pantallas del MP4 con el borrador")
            attempt["screens"] = compare_screens(draft, job, candidate)
            issues.extend(attempt["screens"]["issues"])
        current = {**draft.direction, "hook": job["hook"], "cues": job["editorial"]["cues"], "inserts": job["inserts"]}
        issues.extend(inspect_render(model, candidate, draft.words, current,
                                     {**draft.observations, "source": str(speech_reference(draft, candidate))},
                                     progress=progress))
        export = measurements(draft, candidate, issues)
        attempt.update(checks=checks, issues=issues, export=export)
        save_json(stage / "review.json", attempt)
        corrected = repair_job(job, issues) if issues and number < MAX_ATTEMPTS else None
        if not corrected or corrected == job:
            # A caller can supply a hand-edited Draft, without any previous semantic classification.
            beats = draft.direction.get("narrative", {}).get("beats", [])
            roles = {index: beat["role"] for index, beat in enumerate(beats)}
            current["narrative"] = review_direction(draft.words, current["hook"], current["cues"],
                                                     draft.context["preferences"].get("audience", {}), roles)
            report["warnings"].extend(notices(current["narrative"]))
            counts = {"words": len(draft.words), "inserts": len(current["inserts"]), "reviews": number}
            settings = {key: value for key, value in job["editorial"].items() if key != "cues"}
            if job.get("music"):
                settings["music_level_db"] = job["music_level_db"]
            report.update(direction=current, engine=engine, export=export, counts=counts, preferences=settings,
                          output=str(draft.project.output))
            publish(draft.project, candidate, report, cuts, workspace=workspace)
            return
        fields = sorted(key for key in corrected.keys() | job.keys() if corrected.get(key) != job.get(key))
        causes = {issue["code"] for issue in issues if issue["severity"] == "error"
                  or issue["code"] == "camera_flash" and "b_roll" in fields}
        report["corrections"].append({"attempt": number, "fields": fields, "causes": sorted(causes)})
        progress("Corrigiendo el intento anterior según su revisión")
        job = corrected


def deliver(model, draft, workspace, console, total):
    """Review each attempt in isolation and only expose a final file after a clean review."""
    project = draft.project
    scenes = review_preflight(draft)
    folder = Path(tempfile.mkdtemp(dir=project.work, prefix="render-"))
    console.step(total - 1, total, "Preparar los apoyos y el sonido")
    with console.spinner("Resolviendo recursos autorizados") as spinner:
        music = _music(draft, folder, spinner.update)
        job = prepare_job(draft, folder, music, spinner.update)
    console.status("ok", music["reason"])
    console.step(total, total, "Exportar y revisar")
    report = {"profile": draft.context["profile"], "style": draft.context["style"], "format": draft.orientation,
              "graphics": draft.context["graphics"], "music": music, "cuts": draft.cuts,
              "observations": draft.observations, "warnings": list(draft.context["warnings"]), "attempts": [],
              "corrections": []}
    if scenes:
        report["warnings"].append("Borrador para revisión independiente. Verificá autonomía y experiencia completa antes de entregar.")
    with console.spinner("Componiendo el video") as spinner:
        _render_and_review(model, draft, job, workspace, folder, report, spinner.update, scenes)
    warnings = [issue["message"].removeprefix("ERROR: ") for issue in report["attempts"][-1]["issues"]]
    warnings.extend(report["warnings"])
    warnings.extend(item["reason"] for item in draft.cuts if item.get("warning"))
    path = str(project.output.with_suffix(REPORT_SUFFIX))
    warnings = list(dict.fromkeys(warnings))
    label = "aviso" if len(warnings) == 1 else "avisos"
    note = [f"{len(warnings)} {label} en el informe."] if warnings else []
    console.summary("warn" if warnings else "ok", "Borrador para revisar" if scenes else "Edición lista", [str(project.output), path, *note])
    return {"video": str(project.output), "report": path, "warnings": warnings}
