"""Exercise the real upload path up to its first contact with Reloop."""

import pytest

import ff
import reloop


class ServerContact(Exception):
    """Stop at the service boundary to avoid starting Reloop or touching its data."""


@pytest.fixture
def editing_folder(tmp_path, monkeypatch):
    def stop_at_service():
        raise ServerContact

    monkeypatch.setattr(reloop, "ensure_running", stop_at_service)
    monkeypatch.setattr(ff, "KIT_DIR", str(tmp_path))
    folder = tmp_path / "Editar con IA"
    folder.mkdir()
    (tmp_path / ".instalado").write_text(f"kit={folder}\n", encoding="utf-8")
    return folder


def upload(video, skill="reel", transcript=""):
    reloop.upload(str(video), "Prueba", "", "review", 25, skill, transcript)


def verifier(folder, source):
    """External Slate CLI fixture. Independent checkouts need no Slate installation."""
    script = folder / "verification/verify_reel.py"
    script.parent.mkdir(parents=True)
    script.write_text(source, encoding="utf-8")


@pytest.mark.parametrize("signal", ["reel", "project.txt", "proyecto.txt", "layout"])
def test_failed_check_blocks_before_server_contact(editing_folder, signal):
    project = editing_folder / "3 Edited/Proyecto"
    video = project / "v1/reel_v1.mp4"
    video.parent.mkdir(parents=True)
    video.touch()
    if signal == "layout":
        video.with_suffix(".layout.json").touch()
    elif signal != "reel":
        (project / signal).write_text("estilo: kinetic\n", encoding="utf-8")
    verifier(editing_folder, "import sys\nsys.exit('Falta el gráfico')\n")
    with pytest.raises(SystemExit, match="Falta el gráfico"):
        upload(video, skill="reel" if signal == "reel" else "")


@pytest.mark.parametrize("name", ["project.txt", "proyecto.txt"])
def test_a_video_straight_in_the_edited_folder_reads_the_project_file_next_to_it(editing_folder, name):
    edited = editing_folder / "3 Edited"
    edited.mkdir()
    video = edited / "reel_v1.mp4"
    video.touch()
    (edited / name).write_text("estilo: kinetic\n", encoding="utf-8")
    verifier(editing_folder, "import sys\nsys.exit('Falta el gráfico')\n")
    with pytest.raises(SystemExit, match="Falta el gráfico"):
        upload(video, skill="")


def test_passes_custom_transcript_and_keeps_stdout_for_json(editing_folder, capsys, monkeypatch):
    video = editing_folder / "reel.mp4"
    video.touch()
    transcript = editing_folder / "tiempos nuevos.json"
    transcript.write_text("[]")
    monkeypatch.chdir(editing_folder)
    verifier(editing_folder, """import sys
from pathlib import Path
assert sys.argv[1:] == [str(Path.cwd() / 'reel.mp4'), '--transcripcion', str(Path.cwd() / 'tiempos nuevos.json')]
print('Revisión completa')
""")
    with pytest.raises(ServerContact):
        upload(video.name, transcript=transcript.name)
    captured = capsys.readouterr()
    assert captured.out == "", ("ERROR: diagnóstico en stdout. POR QUÉ: rompe el JSON de subida. "
                                "CÓMO: dirigí los informes de reel_upload.py a stderr.")
    assert "Revisión completa" in captured.err, (
        "ERROR: no se ve la revisión. POR QUÉ: se pierden los avisos. CÓMO: reenviá el informe de reel_upload.py a stderr.")


def test_missing_verifier_blocks_reel_only(editing_folder):
    video = editing_folder / "video.mp4"
    video.touch()
    with pytest.raises(SystemExit, match="verify_reel.py"):
        upload(video)
    with pytest.raises(ServerContact):
        upload(video, skill="podcast")


def test_does_not_execute_a_verifier_next_to_an_external_video(editing_folder, tmp_path):
    video = tmp_path / "video.mp4"
    video.touch()
    verifier(tmp_path, "raise SystemExit('No autorizado')")
    with pytest.raises(ServerContact):
        upload(video)
