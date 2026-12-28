"""Only declared visual and audio resources of the active profile are selectable."""
import json
import subprocess

from PIL import Image
import pytest

from diagnostics import diagnostic

import ff
from director.profiles import load_profile


def save(path, data):
    path.parent.mkdir(exist_ok=True, parents=True)
    path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")


def entry(name="page.png"):
    return {"id": "page", "family": "document", "kind": "image", "description": "Página inicial", "path": name}


@pytest.fixture()
def library(tmp_path):
    save(tmp_path / "profiles/lara.director.json", {"library": "drawings"})
    folder = tmp_path / "assets/drawings"
    folder.mkdir(parents=True)
    Image.new("RGB", (8, 8), "red").save(folder / "page.png")
    return folder


def test_only_authorized_media_and_their_real_lengths_reach_the_renderer(tmp_path, library):
    subprocess.run([ff.ffmpeg(), "-v", "error", "-f", "lavfi", "-i", "color=s=32x32:d=1",
                    "-f", "lavfi", "-i", "sine=duration=1", "-c:v", "libx264", str(library / "motion.mp4")],
                   check=True)
    subprocess.run([ff.ffmpeg(), "-v", "error", "-f", "lavfi", "-i", "sine=duration=1", str(library / "music.wav")],
                   check=True)
    video = dict(entry("motion.mp4"), id="motion", kind="video", description="Cambio de página")
    save(library / "director.json", {"owner": "lara", "catalog": [entry(), video],
                                     "music": [{"path": "music.wav", "emotion": "calm"}]})
    context = load_profile(tmp_path, "lara")
    assert context["files"] == {"page": str(library / "page.png"), "motion": str(library / "motion.mp4")}, (
        "ERROR: se perdió la asociación con los archivos. POR QUÉ: el render puede cargar otro recurso. "
        "CÓMO: verificá el mapa de ids en tools/director/profiles.py.")
    assert context["catalog"] == [
        {"id": "page", "family": "document", "kind": "image", "description": "Página inicial"},
        {"id": "motion", "family": "document", "kind": "video", "description": "Cambio de página", "duration": 1.0},
    ], ("ERROR: el modelo recibe rutas o tiempos incorrectos. POR QUÉ: puede sugerir un clip demasiado corto. "
        "CÓMO: medí el video con ffprobe y separá el catálogo en tools/director/profiles.py.")
    assert context["music"] == [{"path": str(library / "music.wav"), "emotion": "calm"}], (
        "ERROR: no llegó el tema del perfil. POR QUÉ: cambia la música elegida. "
        "CÓMO: comprobá la pista en tools/director/profiles.py.")


def test_wrong_owner_even_in_another_style_never_loads_private_assets(tmp_path, library):
    save(library / "director.json", {"owner": "lara", "catalog": [entry()]})
    save(tmp_path / "profiles/june.director.json", {"library": "drawings"})
    with pytest.raises(ValueError, match="(dueño|pertenece)"):
        load_profile(tmp_path, "june", style="kinetic")


def test_missing_library_is_explicit(tmp_path, library):
    with pytest.raises(ValueError, match="director.json"):
        load_profile(tmp_path, "lara")


@pytest.mark.parametrize("path", ["../elsewhere.png", "x/../../elsewhere.png", "/image.png", "C:\\tmp\\image.png",
                                 "missing.png", "remote.jpg", "https://example.org/image.png", "redirect.png"])
def test_unauthorized_or_bad_resource_is_rejected(tmp_path, library, path):
    foreign = library.parent / "elsewhere.png"
    Image.new("RGB", (8, 8), "yellow").save(foreign)
    (library / "x").mkdir()
    (library / "remote.jpg").write_bytes(b"unexpected")
    (library / "redirect.png").symlink_to(foreign)
    save(library / "director.json", {"owner": "lara", "catalog": [entry(path)]})
    with pytest.raises(ValueError):
        load_profile(tmp_path, "lara")


@pytest.mark.parametrize("entries", [[entry(), entry()], [dict(entry(), id="camera")],
                                      [dict(entry(), description="")], [dict(entry(), description="a" * 141)],
                                      [dict(entry(), kind="template")], [dict(entry(), family="*")],
                                      [dict(entry(), kind="video")],
                                      [dict(entry(), id=f"graphic{i}") for i in range(65)]])
def test_catalog_must_be_unambiguous_and_bounded(tmp_path, library, entries):
    save(library / "director.json", {"owner": "lara", "catalog": entries})
    with pytest.raises(ValueError):
        load_profile(tmp_path, "lara")


def test_music_must_have_an_audio_track(tmp_path, library):
    save(library / "director.json", {"owner": "lara", "music": [{"path": "page.png", "emotion": "calm"}]})
    with pytest.raises(ValueError):
        load_profile(tmp_path, "lara")


def test_an_own_take_keeps_where_it_is_what_it_shows_and_where_the_text_fits(tmp_path, library):
    take = {**entry(), "place": "escritorio", "action": "escribe a mano", "clear_zone": "top"}
    save(library / "director.json", {"owner": "lara", "catalog": [take]})
    item = load_profile(tmp_path, "lara")["catalog"][0]
    assert {field: item.get(field) for field in ("place", "action", "clear_zone")} == {
        "place": "escritorio", "action": "escribe a mano", "clear_zone": "top"}, (
        "ERROR: se perdieron las etiquetas de la toma. POR QUÉ: sirven para elegirla por lugar, acción y espacio para el texto. "
        "CÓMO: revisá validate_visual en tools/director/profile_catalog.py.")


@pytest.mark.parametrize("wrong", [{"place": 5}, {"action": " "}, {"place": "x" * 61}, {"clear_zone": "arriba"}])
def test_a_wrong_label_of_a_take_says_which_one(tmp_path, library, wrong):
    save(library / "director.json", {"owner": "lara", "catalog": [{**entry(), **wrong}]})
    with pytest.raises(ValueError, match=next(iter(wrong))):
        load_profile(tmp_path, "lara")


@pytest.mark.parametrize("custom", [False, True])
def test_a_project_uses_its_own_audience_and_assets_under_one_person(tmp_path, library, custom):
    from preproduction import script_audience

    profile = "lara/taller"
    from director.profile_data import learned_path
    from director.project import reserve

    projects, resources = ("proyectos", "recursos") if custom else ("projects", "resources")
    if custom:
        save(tmp_path / "plantillas/edicion.json", {"perfil": {"proyectos": projects, "recursos": resources}})
    record = tmp_path / "profiles/lara" / projects / "taller/director.json"
    assets = tmp_path / "assets/lara" / projects / "taller" / resources
    version = reserve(tmp_path, tmp_path / "Consulta.mov", profile=profile)
    assert version.root == tmp_path / "3 Edited/lara" / projects / "taller/Consulta", diagnostic(
        "No se respetó la ubicación de la marca.",
        "la ficha y el montaje deben seguir la misma plantilla.",
        "revisá reserve en director/project.py.")
    assert learned_path(tmp_path, profile, "ekia") == tmp_path / "profiles/.learned/lara/projects/taller/ekia.json", diagnostic(
        "El almacenamiento interno cambió con el idioma de la biblioteca.",
        "se perderían los ajustes de la marca.",
        "revisá learned_path en director/profile_data.py.")
    audience = {"viewer": "Quien quiere arreglar una bicicleta"}
    save(record, {"library": "taller", "preferences": {"audience": audience}})
    save(assets / "director.json", {"owner": profile, "catalog": [entry()]})
    Image.new("RGB", (8, 8), "green").save(assets / "page.png")
    assert script_audience({"profile": profile}, tmp_path) == audience, diagnostic(
        "Se escribió para otro público.",
        "el guion pertenece al proyecto.",
        "revisá script_audience en preproduction.py.")
    context = load_profile(tmp_path, profile)
    assert context["profile"] == profile, diagnostic(
        "Cambió la identidad seleccionada.",
        "la edición perdería su ámbito.",
        "revisá load_profile en director/profiles.py.")
    assert context["preferences"]["audience"] == audience, diagnostic(
        "La edición y el guion usan públicos distintos.",
        "deben leer la misma ficha.",
        "revisá profile_path en director/profile_data.py.")
    assert context["catalog"][0]["id"] == "page", diagnostic(
        "Falta la ilustración autorizada.",
        "el catálogo vive bajo la marca.",
        "revisá load_catalog en director/profile_catalog.py.")
    assert not load_profile(tmp_path, "lara/otro")["catalog"], diagnostic(
        "Otra marca recibió recursos privados.",
        "una ficha nueva debe empezar sin ellos.",
        "revisá las rutas de director/profile_catalog.py.")
    save(assets / "director.json", {"owner": "lara", "catalog": [entry()]})
    with pytest.raises(ValueError, match="owner"):
        load_profile(tmp_path, profile)
    save(record, {"library": "drawings"})
    with pytest.raises(ValueError, match="library"):
        load_profile(tmp_path, profile)


@pytest.mark.parametrize("name", ["../otra", "otro/ambito", "/externo", ".", "", 22])
def test_a_layout_cannot_route_profiles_outside_their_scope(tmp_path, name):
    save(tmp_path / "plantillas/edicion.json", {"perfil": {"proyectos": name, "recursos": "resources"}})
    with pytest.raises(ValueError, match="proyectos"):
        load_profile(tmp_path, "lara/taller")


def test_a_project_cannot_read_its_siblings_configuration(tmp_path):
    target = tmp_path / "profiles/lara/projects/taller/director.json"
    save(target, {"style": "kinetic"})
    (target.parent.parent / "otro").symlink_to(target.parent, target_is_directory=True)
    with pytest.raises(ValueError, match="sin enlaces"):
        load_profile(tmp_path, "lara/otro")
