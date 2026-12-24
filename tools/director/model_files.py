"""Verified local inference assets outside the project checkouts."""

from contextlib import contextmanager
import os
from pathlib import Path
import platform
import tarfile
import tempfile
import zipfile

from install import InstallError, Source, download, unpack
from update import sha256_of
from .resources import available_gib, cpu_threads, select_model

ENGINE_BUILD = "b12977"
ENGINE_ROOT = f"https://github.com/ggml-org/llama.cpp/releases/download/{ENGINE_BUILD}/llama-{ENGINE_BUILD}-bin"
# Digests from the official llama.cpp release API for this exact build.
ENGINE_BUILDS = {
    ("Linux", "x64"): ("ubuntu-x64.tar.gz", "59087e9af2e630a53bc41949c297b69a34d8c2b5aa6b60e1aa1fe11804d0a76b"),
    ("Linux", "arm64"): ("ubuntu-arm64.tar.gz", "529eec8ca95e3efda5bfe0adc5d9b14ea034dfeb43d6916028f75e74aa071b8d"),
    ("Windows", "x64"): ("win-cpu-x64.zip", "1c61e1b217253870cd32b1f8b066c8d9873776b30a3f26720f33468361dd78f8"),
    ("Windows", "arm64"): ("win-cpu-arm64.zip", "623c2062368a14660c16d837c6b9c71e36981f21ed0bb80e226ac631552f0782"),
    ("Darwin", "x64"): ("macos-x64.tar.gz", "3c8fd1a9910907f13bb47481499222bad2ad47d23772347cb1c16663ace83a0f"),
    ("Darwin", "arm64"): ("macos-arm64.tar.gz", "3eca6041c3a4e1a42c56136c34b88c55f5dc52028b8947f3e688548de1d7b1c9"),
}
ARCHITECTURES = {"amd64": "x64", "x86_64": "x64", "aarch64": "arm64", "arm64": "arm64"}
MODEL_REVISION = "8d43d974efc48399cb58957ad49c8b26bf5a109c"
MODEL_ROOT = f"https://huggingface.co/ggml-org/Qwen3.5-4B-GGUF/resolve/{MODEL_REVISION}"
LANGUAGE_MODEL = Source(f"{MODEL_ROOT}/Qwen3.5-4B-Q4_K_M.gguf",
                        "217002fa8008ef4fc6d548353a3aebef055a96e6ff8e0e2c0953ef8254a89c14")
VISUAL_MODEL = Source(f"{MODEL_ROOT}/mmproj-Qwen3.5-4B-Q8_0.gguf",
                      "5a5ba634d46f9888599963bfc52194eadf099e1efdbee46d71957d911cf62654")
MIB = 1024 * 1024
NOTIFY_INTERVAL = 64 * MIB


def engine_source(system, machine):
    """Choose the CPU build for the Python process platform."""
    try:
        artifact, digest = ENGINE_BUILDS[system, ARCHITECTURES[machine.lower()]]
    except KeyError as error:
        raise RuntimeError(f"No hay motor local verificado para {system} {machine}. "
                           "Revisá las plataformas en tools/director/runtime.md.") from error
    return Source(f"{ENGINE_ROOT}-{artifact}", digest)


def cached_file(cache, source, progress):
    """Publish only complete files. Each job uses its own download staging area."""
    name = source.url.rsplit("/", 1)[-1]
    destination = cache / name
    notified = 0

    def notify(received, total):
        nonlocal notified
        if progress and (received == total or received - notified >= NOTIFY_INTERVAL):
            notified = received
            progress(f"Descargando {name} · {received / MIB:.0f} MiB")

    try:
        if destination.exists():
            if progress:
                progress(f"Verificando {name}")
            if sha256_of(destination) != source.sha256:
                raise RuntimeError(f"SHA-256 incorrecto en {destination}. Apartá ese archivo y repetí la instalación.")
            return destination
        if progress:
            progress(f"Descargando {name}")
        with tempfile.TemporaryDirectory(dir=cache) as folder:
            verified = download(source, folder, notify)
            os.replace(verified, destination)
        return destination
    except (InstallError, OSError) as error:
        raise RuntimeError(f"No se pudo preparar {name} en {cache}. {error}") from error


@contextmanager
def unpack_engine(archive):
    """Extract the binary and its shared libraries into a private directory for this edit."""
    with tempfile.TemporaryDirectory(dir=archive.parent) as folder:
        root = Path(folder) / "engine"
        name = "llama-server.exe" if archive.suffix == ".zip" else "llama-server"
        try:
            unpack(str(archive), str(root))
            executable, = root.rglob(name)
        except (OSError, ValueError, IndexError, tarfile.TarError, zipfile.BadZipFile) as error:
            raise RuntimeError(f"No se pudo extraer llama-server de {archive.name}. "
                               "Verificá el paquete local y el espacio libre.") from error
        yield executable


def cache_directory():
    """Create the persistent per-user download directory outside both checkouts."""
    cache = Path.home() / ".cache" / "ekia-director"
    try:
        cache.mkdir(mode=0o700, parents=True, exist_ok=True)
    except OSError as error:
        raise RuntimeError(f"No pude crear {cache}. Revisá el espacio libre y los permisos de escritura.") from error
    return cache


def _unsloth(size, revision, language_digest, visual_digest):
    root = f"https://huggingface.co/unsloth/Qwen3.5-{size}-GGUF/resolve/{revision}"
    return (Source(f"{root}/Qwen3.5-{size}-Q4_K_M.gguf", language_digest),
            Source(f"{root}/mmproj-F16.gguf", visual_digest))


MODELS = {
    "4b": (LANGUAGE_MODEL, VISUAL_MODEL),
    "2b": _unsloth("2B", "f6d5376be1edb4d416d56da11e5397a961aca8ae",
                   "aaf42c8b7c3cab2bf3d69c355048d4a0ee9973d48f16c731c0520ee914699223",
                   "7035e9cb8d7c6a9681d07eef9a364783e86ea4cd73faab2eabb4f43a101830c7"),
    "9b": _unsloth("9B", "3885219b6810b007914f3a7950a8d1b469d598a5",
                   "03b74727a860a56338e042c4420bb3f04b2fec5734175f4cb9fa853daf52b7e8",
                   "f70dc3509053962b0d0d3ee8a7eacebf5d60aa560cad78254ae8698516ae029f"),
}


@contextmanager
def model_files(progress=None):
    """Yield verified paths for the current machine only."""
    engine = engine_source(platform.system(), platform.machine())
    cache = cache_directory()
    memory = available_gib()
    threads = cpu_threads()
    preference = os.environ.get("EKIA_LOCAL_MODEL", "auto").strip().lower()
    choice = select_model(preference, memory, threads)
    if progress:
        available = f"{memory} GiB disponibles" if memory is not None else "RAM desconocida"
        progress(f"Qwen3.5-{choice.upper()} · {threads} hilos · {available}")
    folder = cache if choice == "4b" else cache / choice
    folder.mkdir(mode=0o700, exist_ok=True)
    archive = cached_file(cache, engine, progress)
    model, projector = (cached_file(folder, item, progress) for item in MODELS[choice])
    with unpack_engine(archive) as executable:
        yield executable, model, projector
