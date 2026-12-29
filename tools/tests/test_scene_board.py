"""The scenes of a draft in Reloop: what is sent, which pictures are drawn and what comes back to the draft.

Reloop is a small stand-in here, only for its answers. The round trip with a real one is in test_reloop_integration.py.
"""
import io
import json
import os
import shutil

import numpy as np
from PIL import Image
import pytest

from diagnostics import diagnostic
from director.drafts import read_draft, save_json
from director.project import REPORT_SUFFIX, WORDS_SUFFIX
from director.scene_previews import draw_previews, times_of
import scene_board
from test_auto_edit_draft import planned  # noqa: F401 (the same draft, prepared by the real planner)
from test_director_composition import CASE, piece, scene, spoken  # noqa: F401

FIX = "Revisá tools/scene_board.py y tools/director/scene_previews.py."
NAMED = "Le pedís la marca, el modelo y el año."
AFTER = "Después anotás todo."


def note(**changes):
    return scene("Anotado: {marca} {modelo}", phrase=AFTER, component="notice", shows={}, **changes)


def picture(data):
    return np.asarray(Image.open(io.BytesIO(data)).convert("RGB")).astype(int)


def views(draft, stale=()):
    return {"views": [{"link": time["link"], "key": "a" * 32,
                       "preview": {"key": "b" * 32, "changed": ["screen"] if time["link"] in stale else []}}
                      for time in times_of(draft)]}


def test_a_preview_is_the_frame_of_the_scene_with_its_data_lit(piece):  # noqa: F811
    folder, _, write = piece
    draft = read_draft(folder, write(scene(), note(), words=spoken(gap=1)))
    drawn = draw_previews(draft, {NAMED, AFTER})
    first, second = picture(drawn[NAMED]), picture(drawn[AFTER])
    assert first.shape == second.shape == (960, 540, 3), diagnostic("Una vista previa no es vertical.", first.shape, FIX)
    place = draft.direction["scenes"][0]["layout"]
    inside = first[place["y"] // 2:(place["y"] + place["height"]) // 2, place["x"] // 2:(place["x"] + place["width"]) // 2]
    assert (inside.min(axis=2) > 240).mean() > .5, diagnostic("La pantalla no está en su lugar.", place, FIX)
    lit = (inside[..., 0] > 230) & (inside[..., 2] < 140)
    assert lit.sum() > 200, diagnostic("El último dato no se ve destacado.", lit.sum(), FIX)
    assert np.abs(first - second).mean() > 1, diagnostic("Las dos escenas dan el mismo cuadro.", None, FIX)


def test_another_channel_changes_the_picture_and_the_same_draft_repeats_it(piece):  # noqa: F811
    folder, _, write = piece
    first = draw_previews(read_draft(folder, write(scene())), {NAMED})[NAMED]
    assert draw_previews(read_draft(folder, write(scene())), {NAMED})[NAMED] == first, diagnostic(
        "El mismo borrador da otra imagen.", None, FIX)
    other = scene()
    other["screen"]["channel"] = "whatsapp"
    assert draw_previews(read_draft(folder, write(other)), {NAMED})[NAMED] != first, diagnostic(
        "Otro canal da la misma imagen.", None, FIX)


def test_only_the_missing_pictures_are_drawn_and_sent(piece):  # noqa: F811
    folder, _, write = piece
    draft = read_draft(folder, write(scene(), note()))
    calls = []
    drawn = scene_board.draw_missing(lambda *args, **kwargs: calls.append((args, kwargs)), "abc", draft, views(draft, {AFTER}))
    assert drawn.links == [AFTER] and len(calls) == 1, diagnostic("Se redibujó una escena que no cambió.", drawn, FIX)
    assert calls[0][1]["raw"][:2] == b"\xff\xd8", diagnostic("No se mandó un JPEG.", calls[0][0], FIX)


def test_the_look_follows_what_surrounds_the_scene_and_not_its_data_nor_a_moved_voice(piece):  # noqa: F811
    folder, _, write = piece

    def looks(*scenes, **options):
        return {time["link"]: time["look"] for time in times_of(read_draft(folder, write(*scenes, **options)))}

    before = looks(scene(), note())
    other = scene("Quiero asegurar mi {marca} {modelo} {año}")
    other["screen"]["channel"] = "tiktok"
    assert looks(other, note()) == before, diagnostic("Cambiar la pantalla cambió lo que la rodea.", before, FIX)
    assert looks(scene(), note(), words=spoken(gap=1)) == before, diagnostic("Mover la voz cambió lo que la rodea.", None, FIX)
    cue = looks(scene(), note(), cues=[{"word_index": 10, "intent": "result", "strength": 1}])
    assert cue[NAMED] == before[NAMED] and cue[AFTER] != before[AFTER], diagnostic("La marca no llegó solo a su escena.", cue, FIX)
    assert looks(scene(), note(), hook=("Otro título",)) != before, diagnostic("Otro título no cambió nada.", None, FIX)


def test_word_timing_changes_only_the_preview_of_the_phrase_that_was_spoken_differently(piece):  # noqa: F811
    folder, _, write = piece

    def times(words):
        return times_of(read_draft(folder, write(scene(shows={}), note(), words=words)))

    words = spoken()
    before, independent = times(words)
    # Same phrase, same endpoints. The first preview now shows the second word instead of the first.
    words[0]["end"] = 0.14
    words[1]["start"] = 0.15
    after, unchanged = times(words)
    assert before != after, diagnostic("La vista sigue vigente con otro subtítulo.", after, FIX)
    assert before["look"] == after["look"], diagnostic("Cambió el tiempo, no el estilo.", after, FIX)
    assert independent == unchanged, diagnostic("Cambió otra frase.", unchanged, FIX)
    assert times(spoken()) == [before, independent], diagnostic("No se recuperó el ritmo original.", before, FIX)


def test_the_upload_says_whether_the_video_is_the_cut_or_the_final(piece):  # noqa: F811
    folder, project, write = piece
    path = write(scene())
    cut = scene_board.build_upload(folder, project.work / "picture.mp4", path)
    assert cut.body["shown"] == "cut" and cut.body["scenes"] == [scene()], diagnostic("El corte no se reconoce.", cut.body, FIX)

    project.output.write_bytes(b"the exported video")
    direction = json.loads(json.dumps(cut.draft.direction))
    save_json(project.output.with_suffix(REPORT_SUFFIX), {"direction": direction})
    save_json(project.output.with_suffix(WORDS_SUFFIX), cut.draft.words)
    copy = folder / "descargado.mp4"
    shutil.copyfile(project.output, copy)
    assert scene_board.build_upload(folder, copy, path).body["shown"] == "render", diagnostic("No reconoce el final.", None, FIX)

    shifted = spoken()
    shifted[0]["end"], shifted[1]["start"] = 0.25, 0.26
    write(scene(), words=shifted)
    with pytest.raises(scene_board.SceneBoardError, match="locución"):
        scene_board.build_upload(folder, copy, path)

    write(scene())
    restored = scene_board.build_upload(folder, copy, path)
    assert restored.body["times"] == cut.body["times"], diagnostic("No recuperó los tiempos.", restored.body, FIX)

    write(scene("Otro {marca} {modelo} {año}"))
    with pytest.raises(scene_board.SceneBoardError, match="después de exportar"):
        scene_board.build_upload(folder, project.output, path)


@pytest.mark.parametrize("scenes, video, said", [([scene()], "otro.mp4", "no salió de ese borrador"),
                                                 ([], "picture.mp4", "no tiene escenas")])
def test_a_video_that_does_not_go_with_the_draft_is_refused(piece, scenes, video, said):  # noqa: F811
    folder, project, write = piece
    path = write(*scenes)
    (project.work / "otro.mp4").write_bytes(b"another one")
    with pytest.raises(scene_board.SceneBoardError, match=said):
        scene_board.build_upload(folder, project.work / video, path)


class Board:
    """Reloop with that direction."""

    def __init__(self, *scenes):
        self.direction, self.sent = {"cases": {"auto": CASE}, "scenes": list(scenes)}, []

    def __call__(self, method, path, data=None, raw=None, content_type=None):
        self.sent.append((method, path.partition("?")[0], data))
        links = [time["link"] for time in (data or {}).get("times", [])]
        return {**self.direction, "shown": "cut", "views": [{"link": link, "key": "a" * 32, "preview": None} for link in links]}


def test_what_was_decided_in_reloop_gets_to_the_draft_and_the_rest_stays(piece):  # noqa: F811
    folder, _, write = piece
    path = write(scene(), hook=("El dato que falta",))
    before = json.loads(path.read_text(encoding="utf-8"))
    decided = scene(component="message")
    decided["screen"]["channel"] = "whatsapp"
    reloop = Board(decided)
    _, drawn, copy = scene_board.pull(reloop, folder, "abc", path)
    after = json.loads(path.read_text(encoding="utf-8"))
    assert after == {**before, "scenes": [decided]}, diagnostic("El borrador no quedó con lo decidido.", after, FIX)
    assert json.loads(copy.read_text(encoding="utf-8")) == before, diagnostic("No quedó la copia de antes.", copy, FIX)
    assert drawn.links == [NAMED], diagnostic("No se dibujó la escena.", drawn, FIX)

    _, _, copy = scene_board.pull(reloop, folder, "abc", path)
    assert copy is None, diagnostic("Repetir sin cambios dejó otra copia.", copy, FIX)


def test_a_scene_this_voice_cannot_show_leaves_the_draft_as_it_was(piece):  # noqa: F811
    folder, _, write = piece
    path = write(scene())
    before = path.read_bytes()
    reloop = Board(scene(phrase="una frase que no se dice"))
    with pytest.raises(scene_board.SceneBoardError, match="quedó como estaba"):
        scene_board.pull(reloop, folder, "abc", path)
    assert json.loads(path.read_bytes()) == json.loads(before), diagnostic("El borrador cambió.", None, FIX)
    assert [name for name in os.listdir(path.parent) if "before" in name] == [], diagnostic("Quedó una copia suelta.", None, FIX)
    assert [method for method, *_ in reloop.sent] == ["GET"], diagnostic("Se mandaron tiempos de un borrador rechazado.", reloop.sent, FIX)


def test_a_proposal_carries_the_written_scenes(piece):  # noqa: F811
    folder, _, write = piece
    reloop = Board()
    scene_board.propose(reloop, folder, "abc", write(scene()))
    assert reloop.sent == [("POST", "/api/history/scenes/abc/candidates", {"cases": {"auto": CASE}, "scenes": [scene()]})], diagnostic(
        "La propuesta no lleva el borrador.", reloop.sent, FIX)


@pytest.mark.parametrize("operation", [scene_board.pull, scene_board.propose])
def test_exported_drafts_still_sync_without_replacing_the_video(piece, operation):
    folder, project, write = piece
    path = write(scene())
    shutil.copyfile(project.work / "picture.mp4", project.output)
    before = project.output.read_bytes()
    board = Board(scene("Cotizá mi {marca} {modelo} {año}."))
    operation(board, folder, "abc", path)
    assert board.sent and project.output.read_bytes() == before, diagnostic(
        "Cambió la exportación o no se sincronizó.", "Se perdería el video anterior.", FIX)
    with pytest.raises(ValueError, match="ya tiene archivos"):
        read_draft(folder, path)


@pytest.mark.parametrize("setting", ["zoom", "gap", "strength"])
def test_effective_editorial_settings_expire_the_preview(piece, setting):
    folder, _, write = piece
    draft = read_draft(folder, write(scene()))
    draft.context["preferences"][setting] = 1
    before = times_of(draft)
    draft.context["preferences"][setting] = .25
    assert times_of(draft)[0]["look"] != before[0]["look"], diagnostic(
        "No cambió la huella de la edición.", "La miniatura seguiría mostrando el encuadre anterior.", FIX)
