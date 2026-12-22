"""Only declared visual and audio resources of the active profile are selectable."""
import json
import subprocess

from PIL import Image
import pytest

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
