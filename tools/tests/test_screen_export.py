"""Compare the encoded result, including a wrong digit and a cut-off card, with the same approved draft."""
import subprocess

import pytest

import ff
from diagnostics import diagnostic
from director.delivery import invoke, prepare_job, publish
from director.drafts import read_draft
from test_auto_edit_draft import planned  # noqa: F401
from test_director_composition import piece, scene  # noqa: F401
from update import sha256_of

FIX = "Revisá tools/director/screen_export.py y el control anterior a la entrega."


def test_only_the_render_with_the_requested_value_and_the_whole_card_can_be_published(piece):
    from director.screen_export import compare_screens

    folder, project, write = piece
    draft = read_draft(folder, write(scene()))
    video = project.work / "reel_v1.mp4"
    job = {**prepare_job(draft, project.work, {"path": None, "reason": "Prueba"}), "output": str(video)}
    invoke(job, "ekia", folder)
    before = compare_screens(draft, job, video)
    assert before["video_sha256"] == sha256_of(video) and before["frames"] and not before["issues"], diagnostic(
        "Se rechazó el original o falta su huella.", "No se distingue qué video se comprobó.", FIX)

    card = draft.direction["scenes"][0]["screen"]
    original = card["text"]
    card["text"] = [("2021", key) if key == "año" else (text, key) for text, key in original]
    wrong = compare_screens(draft, job, video)
    card["text"] = original
    box = draft.direction["scenes"][0]["layout"]
    clipped = project.work / "recorte.mp4"
    subprocess.run([ff.ffmpeg(), "-v", "error", "-i", str(video), "-vf",
                    f"drawbox=x=0:y={box['y']}:w={box['x'] + 18}:h={box['height']}:color=black:t=fill",
                    "-c:v", "libx264", "-crf", "12", "-c:a", "copy", str(clipped)], check=True)
    for result, path in ((wrong, video), (compare_screens(draft, job, clipped), clipped)):
        assert result["issues"] and result["video_sha256"] == sha256_of(path), diagnostic(
            "Pasó una cifra distinta o una pantalla cortada.", "Se entregaría un dato equivocado.", FIX)
        with pytest.raises(RuntimeError, match="pantalla"):
            publish(project, path, {"attempts": [result]}, {})
    assert not project.output.exists() and before == compare_screens(draft, job, video), diagnostic(
        "La recuperación alteró el resultado.", "Se perdería el original o quedaría una entrega incorrecta.", FIX)
