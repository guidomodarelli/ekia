"""Test model acquisition without external network or user data."""
import hashlib

import pytest

from director.model_files import cached_file, engine_source
from install import Source


@pytest.mark.parametrize("system,machine,artifact", [
    ("Linux", "x86_64", "ubuntu-x64.tar.gz"),
    ("Linux", "aarch64", "ubuntu-arm64.tar.gz"),
    ("Windows", "AMD64", "win-cpu-x64.zip"),
    ("Windows", "ARM64", "win-cpu-arm64.zip"),
    ("Darwin", "x86_64", "macos-x64.tar.gz"),
    ("Darwin", "arm64", "macos-arm64.tar.gz"),
])
def test_engine_matches_the_cpu(system, machine, artifact):
    source = engine_source(system, machine)
    assert source.url == f"https://github.com/ggml-org/llama.cpp/releases/download/b12977/llama-b12977-bin-{artifact}", (
        "ERROR: se eligió otro ejecutable. POR QUÉ: el director debe funcionar sin GPU en esta plataforma. "
        "CÓMO: revisá engine_source en tools/director/model_files.py.")
    assert len(bytes.fromhex(source.sha256)) == hashlib.sha256().digest_size, (
        "ERROR: el motor no tiene huella válida. POR QUÉ: se debe verificar antes de descomprimir. "
        "CÓMO: cotejá los datos de lanzamiento en tools/director/model_files.py.")


def test_unsupported_cpu_stops_before_downloading():
    with pytest.raises(RuntimeError, match="i686"):
        engine_source("Linux", "i686")


def test_verified_file_is_cached_and_reusable_offline(tmp_path):
    source = tmp_path / "pesos.gguf"
    source.write_bytes(b"pesos del modelo")
    published = Source(source.as_uri(), hashlib.sha256(source.read_bytes()).hexdigest())
    cache = tmp_path / "cache"
    cache.mkdir()
    updates = []
    result = cached_file(cache, published, updates.append)
    assert result == cache / source.name and result.read_bytes() == source.read_bytes(), (
        "ERROR: falta una descarga completa. POR QUÉ: las inferencias necesitan el modelo local. "
        "CÓMO: revisá la publicación del archivo en tools/director/model_files.py.")
    assert any(source.name in message for message in updates), (
        "ERROR: la descarga no avisa de su progreso. POR QUÉ: la primera instalación es larga. "
        "CÓMO: usá progress en tools/director/model_files.py.")
    source.unlink()
    assert cached_file(cache, published, updates.append) == result, (
        "ERROR: se volvió a pedir un archivo válido. POR QUÉ: la edición debe funcionar sin internet. "
        "CÓMO: verificá la caché en tools/director/model_files.py antes de descargar.")
    result.write_bytes(b"corrupto")
    with pytest.raises(RuntimeError, match="SHA-256"):
        cached_file(cache, published, updates.append)


def test_wrong_download_does_not_enter_the_cache(tmp_path):
    invalid = tmp_path / "llama.tar.gz"
    invalid.write_bytes(b"incompleto")
    cache = tmp_path / "cache"
    cache.mkdir()
    with pytest.raises(RuntimeError, match="sha256"):
        cached_file(cache, Source(invalid.as_uri(), "0" * 64), None)
    assert not list(cache.iterdir()), (
        "ERROR: quedó un motor incompleto. POR QUÉ: se podría ejecutar código no verificado. "
        "CÓMO: validá el archivo temporal en tools/director/model_files.py.")


@pytest.mark.parametrize("windows", [True, False])
def test_execute_only_the_server_from_a_fresh_directory(tmp_path, windows):
    import io
    import tarfile
    import zipfile
    from director.model_files import unpack_engine

    content = b"distribucion de prueba"
    sibling = tmp_path / "llama-server"
    sibling.write_bytes(b"archivo ajeno")
    if windows:
        name = "llama-server.exe"
        archive = tmp_path / "motor.zip"
        with zipfile.ZipFile(archive, "w") as package:
            package.writestr(name, content)
    else:
        name = "llama-server"
        archive = tmp_path / "motor.tar.gz"
        with tarfile.open(archive, "w:gz") as package:
            info = tarfile.TarInfo(f"bin/{name}")
            info.mode = 0o755
            info.size = len(content)
            package.addfile(info, io.BytesIO(content))
    with unpack_engine(archive) as executable:
        assert executable.name == name and executable != sibling and executable.read_bytes() == content, (
            "ERROR: se eligió un ejecutable ajeno. POR QUÉ: solo el servidor verificado puede recibir el corte. "
            "CÓMO: revisá la extracción privada en tools/director/model_files.py.")
    assert not executable.exists() and sibling.is_file(), (
        "ERROR: la limpieza no aisló el motor. POR QUÉ: cada trabajo debe dejar intacta la caché. "
        "CÓMO: revisá el cierre de unpack_engine en tools/director/model_files.py.")


def test_invalid_package_is_not_executable(tmp_path):
    from director.model_files import unpack_engine

    archive = tmp_path / "incompleto.tar.gz"
    archive.write_bytes(b"sin servidor")
    with pytest.raises(RuntimeError, match="llama-server"):
        with unpack_engine(archive):
            pytest.fail("ERROR: se aceptó un motor vacío. POR QUÉ: falta el ejecutable. "
                        "CÓMO: revisá unpack_engine en tools/director/model_files.py.")
