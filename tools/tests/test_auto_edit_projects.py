"""New source, versioning, rotation and editable drafts without a model installation."""
import subprocess

import pytest

from diagnostics import diagnostic

import ff
from director.project import orientation, reserve


def test_reserve_without_reusing_an_existing_cut_or_draft(tmp_path):
    source = tmp_path / "Historia.mp4"
    source.write_bytes(b"Imagen original")
    project = tmp_path / "3 Edited/Historia"
    project.mkdir(parents=True)
    (project / "v1").mkdir()
    (project / "v1" / "reel_v1.mp4").write_bytes(b"Version anterior")
    (project / "v2").mkdir()
    (project / "v2" / "reel_v2.words.json").write_bytes(b"[]")
    versions = [reserve(tmp_path, source), reserve(tmp_path, source)]
    assert [version.output for version in versions] == [
        project / "v3" / "reel_v3.mp4", project / "v4" / "reel_v4.mp4"], (
        "ERROR: se reutilizó una versión ocupada. POR QUÉ: se perdería la anterior. "
        "CÓMO: reservá el video, sus informes y el borrador en tools/director/project.py.")
    assert all(version.work.is_dir() and not version.output.exists() for version in versions), (
        "ERROR: la reserva publicó un video vacío. POR QUÉ: la salida queda para después del control. "
        "CÓMO: creá solo la carpeta privada en tools/director/project.py.")


def test_each_version_gets_its_own_folder_and_numbering_continues_after_the_highest_version(tmp_path):
    source = tmp_path / "Proyecto.mp4"
    project = tmp_path / "3 Edited/Proyecto"
    (project / "v12").mkdir(parents=True)
    (project / "v10b").mkdir()
    (project / "cuts").mkdir()
    (project / "project.txt").write_text("para: uno\n")
    version = reserve(tmp_path, source)
    assert version.output == project / "v13" / "reel_v13.mp4" and version.work == project / "v13" / "reel_v13.work", (
        "ERROR: la numeración no sigue después de la versión más alta. POR QUÉ: pisaría una versión anterior. "
        "CÓMO: next_version_number en tools/director/project.py lee las carpetas v<N>.")
    assert version.root == project, "ERROR: la raíz del proyecto no es la carpeta sobre la versión. CÓMO: Project.root."


def test_first_version_of_a_new_project_is_v1(tmp_path):
    version = reserve(tmp_path, tmp_path / "Nueva.mp4")
    assert version.output == tmp_path / "3 Edited/Nueva/v1/reel_v1.mp4", (
        "ERROR: la primera versión de un proyecto nuevo no es v1/reel_v1.mp4. POR QUÉ: la numeración arranca en 1. "
        "CÓMO: revisá reserve y next_version_number en tools/director/project.py.")


def test_non_version_folders_do_not_count_as_versions(tmp_path):
    project = tmp_path / "3 Edited/Pieza"
    for name in ("cuts", "pieces", "review", "valores", "v"):
        (project / name).mkdir(parents=True)
    (project / "vx").write_bytes(b"")
    assert reserve(tmp_path, tmp_path / "Pieza.mp4").output == project / "v1" / "reel_v1.mp4", (
        "ERROR: una carpeta que no es de versión (cuts, pieces, review…) contó como versión. POR QUÉ: saltaría la "
        "numeración. CÓMO: VERSION_FOLDER_PATTERN en tools/director/project.py solo acepta v<N>.")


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
    (version.root / "project.txt").write_text("para: uno\nestilo: kinetic\n")
    assert project_settings(version, None, None) == ("uno", "kinetic"), (
        "ERROR: el borrador pierde la ficha del proyecto. POR QUÉ: se altera la identidad al volver a editar. "
        "CÓMO: revisá project_settings en tools/director/project.py.")
    assert project_settings(version, "dos", None) == ("dos", None), (
        "ERROR: se heredó el estilo de otra persona. POR QUÉ: no debe mezclarse con el perfil elegido. "
        "CÓMO: revisá la precedencia en tools/director/project.py.")


def test_project_identity_is_found_from_a_version_folder_and_never_above_the_edited_folder(tmp_path):
    from director.project import Project, project_settings
    piece = tmp_path / "3 Edited/Proyecto/pieza-1"
    (piece / "v12").mkdir(parents=True)
    (piece / "project.txt").write_text("para: ana\nestilo: kinetic\n")
    (tmp_path / "project.txt").write_text("para: otro\n")
    assert project_settings(Project(piece / "v12" / "reel_v12.mp4"), None, None) == ("ana", "kinetic"), (
        "ERROR: no se encontró el project.txt desde la carpeta de versión de una pieza. POR QUÉ: la versión saldría "
        "sin persona ni estilo. CÓMO: _project_file en tools/director/project.py sube hasta PROJECT_SEARCH_LEVELS.")
    assert project_settings(Project(tmp_path / "3 Edited/Otro/v1/reel_v1.mp4"), None, None) == (None, None), (
        "ERROR: se heredó la identidad de una carpeta fuera de «3 Edited». POR QUÉ: mezcla personas. "
        "CÓMO: _project_file en tools/director/project.py se detiene en «3 Edited».")


def test_project_settings_use_only_the_current_metadata_name(tmp_path):
    from director.project import Project, project_settings

    version = Project(tmp_path / "reel.mp4")
    (tmp_path / "proyecto.txt").write_text("para: otra\nestilo: kinetic\n", encoding="utf-8")
    assert project_settings(version, None, None) == (None, None), (
        "ERROR: se leyó un perfil de un archivo retirado. POR QUÉ: podría aplicar el estilo de otra persona. "
        "CÓMO: usá solo project.txt en tools/director/project.py.")
    (tmp_path / "project.txt").write_text("para: prueba\nestilo: kinetic\n", encoding="utf-8")
    assert project_settings(version, None, None) == ("prueba", "kinetic"), (
        "ERROR: se perdió la configuración vigente. POR QUÉ: el perfil y el estilo definen el resultado. "
        "CÓMO: revisá project_settings en tools/director/project.py.")


def test_project_and_person_have_separate_version_counters(tmp_path):
    source = tmp_path / "Consulta.mp4"
    folder = tmp_path / "3 Edited/lara/proyectos/taller/Consulta"
    first = reserve(tmp_path, source, profile="lara/taller")
    assert first.output == folder / "v1/reel_v1.mp4", diagnostic(
        "La pieza se creó fuera del proyecto.",
        "se mezclarían las marcas.",
        "revisá reserve en director/project.py.")
    assert reserve(tmp_path, source, profile="lara/taller").output == folder / "v2/reel_v2.mp4", diagnostic(
        "Falló la numeración del proyecto.",
        "se debe contar dentro de cada pieza.",
        "revisá next_version_number en director/project.py.")
    assert reserve(tmp_path, source, profile="lara").output == tmp_path / "3 Edited/Consulta/v1/reel_v1.mp4", diagnostic(
        "Se cruzaron las versiones de una persona y su marca.",
        "pueden compartir nombre de toma.",
        "revisá la carpeta en director/project.py.")
    assert reserve(tmp_path, source, profile="eva/taller").root == tmp_path / "3 Edited/eva/proyectos/taller/Consulta", diagnostic(
        "Dos responsables comparten una pieza.",
        "un nombre de marca puede repetirse.",
        "revisá profile_parts en director/profile_data.py.")


@pytest.mark.parametrize("value", ["lara/", "/taller", "lara/..", "lara/./taller", "lara/otra/taller", "lara\\otra"])
def test_invalid_project_cannot_reserve_a_version(tmp_path, value):
    with pytest.raises(ValueError, match="profile"):
        reserve(tmp_path, tmp_path / "video.mp4", profile=value)
    assert not (tmp_path / "3 Edited").exists(), diagnostic(
        "Se creó una carpeta con un perfil inválido.",
        "la validación debe preceder a la reserva.",
        "validá el identificador en director/profile_data.py.")
