"""New source, versioning, rotation and editable drafts without a model installation."""
import subprocess

import pytest

import ff
from director.project import orientation, reserve


def test_reserve_without_reusing_an_existing_cut_or_draft(tmp_path):
    source = tmp_path / "Historia.mp4"
    source.write_bytes(b"Imagen original")
    project = tmp_path / "3 Editados/Historia"
    project.mkdir(parents=True)
    (project / "reel_v1.mp4").write_bytes(b"Version anterior")
    (project / "reel_v2.words.json").write_bytes(b"[]")
    versions = [reserve(tmp_path, source), reserve(tmp_path, source)]
    assert [version.output for version in versions] == [
        project / "reel_v3.mp4", project / "reel_v4.mp4"], (
        "ERROR: se reutilizó una versión ocupada. POR QUÉ: se perdería la anterior. "
        "CÓMO: reservá el video, sus informes y el borrador en tools/director/project.py.")
    assert all(version.work.is_dir() and not version.output.exists() for version in versions), (
        "ERROR: la reserva publicó un video vacío. POR QUÉ: la salida queda para después del control. "
        "CÓMO: creá solo la carpeta privada en tools/director/project.py.")


@pytest.mark.parametrize("suffix", [".mp4", ".cuts.json", ".director.json", ".work", ".sound.json", ".layout.json"])
def test_explicit_output_must_be_new(tmp_path, suffix):
    output = tmp_path / "final.mp4"
    before = output.with_suffix(suffix)
    before.write_bytes(b"contenido anterior")
    with pytest.raises(ValueError, match="otra versión"):
        reserve(tmp_path, tmp_path / "video.mp4", output)
    assert before.read_bytes() == b"contenido anterior", (
        "ERROR: se modificó un archivo existente. POR QUÉ: una salida explícita no autoriza pisar versiones. "
        "CÓMO: en tools/director/project.py revisá los destinos antes de tocar archivos.")


def test_automatic_folder_cannot_escape_via_a_source_name(tmp_path):
    with pytest.raises(ValueError, match="nombre"):
        reserve(tmp_path, tmp_path / "...mp4")


def test_rotation_changes_the_automatic_format(tmp_path):
    horizontal = tmp_path / "wide.mp4"
    original = tmp_path / "phone.mp4"
    subprocess.run([ff.ffmpeg(), "-v", "error", "-f", "lavfi", "-i", "color=s=128x72:d=1", str(horizontal)], check=True)
    subprocess.run([ff.ffmpeg(), "-v", "error", "-display_rotation:v:0", "90", "-i", str(horizontal), "-c", "copy",
                    str(original)], check=True)
    assert (orientation(horizontal), orientation(original)) == ("horizontal", "vertical"), (
        "ERROR: la toma rotada queda horizontal. POR QUÉ: cambia lo que entra en cuadro. "
        "CÓMO: usá la matriz de ffprobe en tools/director/project.py.")


def test_existing_project_identity_is_kept_unless_a_different_person_is_requested(tmp_path):
    from director.project import project_settings
    source = tmp_path / "Ejemplo.mp4"
    version = reserve(tmp_path, source)
    (version.output.parent / "project.txt").write_text("para: uno\nestilo: kinetic\n")
    assert project_settings(version, None, None) == ("uno", "kinetic"), (
        "ERROR: el borrador pierde la ficha del proyecto. POR QUÉ: se altera la identidad al volver a editar. "
        "CÓMO: revisá project_settings en tools/director/project.py.")
    assert project_settings(version, "dos", None) == ("dos", None), (
        "ERROR: se heredó el estilo de otra persona. POR QUÉ: no debe mezclarse con el perfil elegido. "
        "CÓMO: revisá la precedencia en tools/director/project.py.")
