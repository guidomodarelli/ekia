"""Check the media boundary on real voice-free clips using FFmpeg."""
import json
from pathlib import Path
import subprocess


from auto_edit import main
import ff
from director.assembly import assemble
from editorial.audio import has_audio


def muted_clip(path):
    subprocess.run([ff.ffmpeg(), "-v", "error", "-f", "lavfi", "-i", "testsrc2=size=144x256:rate=25:duration=1.6",
                    "-an", "-c:v", "libx264", str(path)], check=True)
    return path


def test_muted_clip_keeps_picture_without_inventing_dialogue(tmp_path):
    original = muted_clip(tmp_path / "sin voz.mp4")
    folder = tmp_path / "corte"
    folder.mkdir()
    before = original.read_bytes()
    result = assemble(None, [original], folder)
    assert result.get("video") and not has_audio(result["video"]), (
        "ERROR: faltó el video mudo. POR QUÉ: no hay diálogo para transcribir. "
        "CÓMO: conservá la imagen en tools/director/assembly.py.")
    assert Path(result["video"]).is_relative_to(folder) and Path(result["video"]).read_bytes() == before == original.read_bytes(), (
        "ERROR: se alteró el crudo mudo. POR QUÉ: el clip debe sobrevivir a la edición. "
        "CÓMO: trabajá sobre una copia en tools/director/assembly.py.")
    assert json.loads(Path(result["words"]).read_text()) == [] and result["decisions"][0]["reason"], (
        "ERROR: se inventaron palabras o faltó el motivo. POR QUÉ: el plan debe poder auditarse. "
        "CÓMO: guardá palabras vacías y decisión en tools/director/assembly.py.")


def test_wrong_workspace_stops_before_installing_weights(tmp_path, capsys):
    source = muted_clip(tmp_path / "clip.mp4")
    code = main([str(source), "--workspace", str(tmp_path)])
    output = capsys.readouterr()
    assert code == 1 and "Slate" in output.err and "--workspace" in output.err and not output.out, (
        "ERROR: no se identificó la carpeta de trabajo equivocada. POR QUÉ: se necesita el corte y la revisión. "
        "CÓMO: validá Slate antes de cargar Qwen en tools/auto_edit.py.")


def test_wrong_background_file_stops_before_installing_weights(tmp_path, capsys):
    source = muted_clip(tmp_path / "clip.mp4")
    code = main([str(source), "--workspace", str(tmp_path), "--music", str(source)])
    output = capsys.readouterr()
    assert code == 1 and "--music" in output.err and "Cargando" not in output.err, (
        "ERROR: se admitió una pista sin audio. POR QUÉ: dañaría la mezcla de todo el trabajo. "
        "CÓMO: comprobá la música en tools/auto_edit.py antes de iniciar la edición.")
