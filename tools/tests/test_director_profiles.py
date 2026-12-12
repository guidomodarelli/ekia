"""Local workspace behavior at the boundary between profiles, assets and the renderer."""
import json
import pytest

from director.profiles import apply_captions, load_profile


def save(path, data):
    path.parent.mkdir(exist_ok=True, parents=True)
    path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")


def test_guest_ignores_other_people_and_uses_neutral_direction(tmp_path):
    save(tmp_path / "profiles" / "lara.director.json", {"style": "kinetic", "graphics": "3d"})
    context = load_profile(tmp_path)
    assert (context.get("style"), context.get("engine"), context.get("graphics")) == ("ekia", "ekia", "auto"), (
        "ERROR: la edición sin persona carece de un estilo neutro. POR QUÉ: puede heredar la estética de un cliente. "
        "CÓMO: revisá la selección predeterminada en tools/director/profiles.py.")
    assert not any(context[key] for key in ("profile", "catalog", "files", "music", "captions", "preferences")), (
        "ERROR: un invitado recibió preferencias privadas. POR QUÉ: puede exponer material ajeno. "
        "CÓMO: revisá el contexto sin perfil en tools/director/profiles.py.")


def test_style_then_profile_then_explicit_project(tmp_path):
    save(tmp_path / "styles" / "news" / "director.json",
         {"graphics": "3d", "preferences": {"strength": 0.5, "gap": 4, "emotion": "calm"}})
    save(tmp_path / "styles" / "news" / "reel_config.json", {"boxed": True, "sub_size": 86})
    save(tmp_path / "profiles" / "lara.director.json",
         {"style": "news", "graphics": "2d", "preferences": {"gap": 3, "music": "off"}})
    profile = load_profile(tmp_path, "lara")
    assert (profile["profile"], profile["style"], profile["engine"], profile["graphics"]) == (
        "lara", "news", "ekia", "2d"), (
        "ERROR: se ignoró el estilo de la persona. POR QUÉ: cambia el lenguaje visual. "
        "CÓMO: respetá la prioridad por perfil en tools/director/profiles.py.")
    assert profile["preferences"] == {"strength": 0.5, "gap": 3, "emotion": "calm", "music": "off"}, (
        "ERROR: se perdieron parámetros del estilo. POR QUÉ: el perfil solo reemplaza los campos que eligió. "
        "CÓMO: combiná las preferencias en tools/director/profiles.py.")
    assert profile["render"] == {"boxed": True, "sub_size": 86}, (
        "ERROR: se perdió la configuración visual. POR QUÉ: deja de reconocerse el estilo elegido. "
        "CÓMO: cargá reel_config.json desde tools/director/profiles.py.")
    explicit = load_profile(tmp_path, "lara", "kinetic", graphics="3d")
    assert explicit["engine"] == "kinetic" and explicit["graphics"] == "3d" and not explicit["render"], (
        "ERROR: se ignoró la dirección de esta pieza. POR QUÉ: un proyecto puede variar el estilo habitual. "
        "CÓMO: revisá la prioridad de style y graphics en tools/director/profiles.py.")


def test_horizontal_uses_supported_engine_and_explains_the_change(tmp_path):
    profile = load_profile(tmp_path, style="kinetic", orientation="horizontal")
    assert profile["engine"] == "ekia" and profile["warnings"] and "horizontal" in profile["warnings"][0], (
        "ERROR: falta advertir el cambio de motor en horizontal. POR QUÉ: el kinético requiere un vertical. "
        "CÓMO: controlá el formato del perfil en tools/director/profiles.py.")


def test_new_person_starts_without_other_peoples_data(tmp_path):
    profile = load_profile(tmp_path, "new")
    assert profile["profile"] == "new" and profile["graphics"] == "auto" and profile["warnings"] and not profile["catalog"], (
        "ERROR: una persona nueva no recibe su identidad y aviso. POR QUÉ: se podría aprender para otra persona. "
        "CÓMO: revisá el perfil sin ficha en tools/director/profiles.py.")


@pytest.mark.parametrize("arguments", [
    {"profile": "../private"}, {"profile": ""}, {"style": "x/y"}, {"style": "missing"},
    {"orientation": "square"}, {"graphics": "external"},
])
def test_reject_invalid_requests(tmp_path, arguments):
    with pytest.raises(ValueError):
        load_profile(tmp_path, **arguments)


@pytest.mark.parametrize("path,data", [
    ("profiles/lara.director.json", {"preferences": {"gap": 0}}),
    ("profiles/lara.director.json", {"preferences": {"unknown": True}}),
    ("profiles/lara.director.json", {"preferences": {"zoom": 1.5}}),
    ("profiles/lara.director.json", {"preferences": {"music_level_db": -4}}),
    ("profiles/lara.director.json", {"preferences": {"music": "on"}}),
    ("profiles/lara.director.json", {"style": "../../other"}),
    ("styles/ekia/reel_config.json", {"input": "foreign.mp4"}),
    ("styles/ekia/reel_config.json", {"hook_color": "purple"}),
    ("styles/ekia/reel_config.json", {"sub_size": "88"}),
    ("styles/ekia/reel_config.json", {"hook_box": "black", "boxed": 1}),
])
def test_bad_values_fail_before_render(tmp_path, path, data):
    save(tmp_path / path, data)
    with pytest.raises(ValueError):
        load_profile(tmp_path, "lara")


def test_profile_cannot_follow_a_link_to_someone_else(tmp_path):
    folder = tmp_path / "profiles"
    save(folder / "june.director.json", {"style": "kinetic"})
    (folder / "lara.director.json").symlink_to(folder / "june.director.json")
    with pytest.raises(ValueError):
        load_profile(tmp_path, "lara")


def test_local_caption_grammar_preserves_times_case_and_raw_transcript(tmp_path):
    save(tmp_path / "profiles/lara.director.json",
         {"captions": {"contame": "contáme", "contame mas": "decime MÁS", "tienes": "tenés"}})
    raw = [{"word": word, "start": i, "end": i+1, "conf": 0.83}
           for i, word in enumerate(["¿Tienes", "tiempo?", "«Contame", "mas».", "Tienes"])]
    copy = [word.copy() for word in raw]
    changed = apply_captions(raw, load_profile(tmp_path, "lara"))
    assert [item["word"] for item in changed] == ["¿Tenés", "tiempo?", "«Decime", "MÁS».", "Tenés"], (
        "ERROR: se perdieron los signos, el voseo o una corrección de frase. POR QUÉ: el texto cambia de sentido. "
        "CÓMO: priorizá la variante más específica en tools/director/profiles.py.")
    assert raw == copy and [dict(item, word=raw[i]["word"]) for i, item in enumerate(changed)] == raw, (
        "ERROR: se alteró el original o sus tiempos. POR QUÉ: se pierde sincronía. "
        "CÓMO: aplicá las reglas sobre una copia en tools/director/profiles.py.")
    assert apply_captions(raw, load_profile(tmp_path)) == raw, (
        "ERROR: la variante salió del perfil. POR QUÉ: se cambia la voz de otra persona. "
        "CÓMO: aislá las correcciones en tools/director/profiles.py.")


@pytest.mark.parametrize("captions", [{"a b": "c"}, {"": ""}, {"sí": 1}, ["romper"]])
def test_captions_cannot_merge_split_or_erase_words(tmp_path, captions):
    save(tmp_path / "profiles/lara.director.json", {"captions": captions})
    with pytest.raises(ValueError, match="captions"):
        load_profile(tmp_path, "lara")
