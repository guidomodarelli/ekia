"""Instala el kit en una compu Linux x86_64: todo lo que no viene en el repo, la carpeta de trabajo y la prueba de que anda.

It runs with the system's python3, before the kit's own Python exists: only the standard library and the kit's modules that
also use nothing else. Each step says what is missing and fixes only that, so a run that was cut goes on where it stopped.
Every download is checked against its sha256 and gets its final name once it is whole. Guide: INSTALL.md.
"""
import argparse
import collections
import hashlib
import http.client
import json
import os
import platform
import shutil
import subprocess
import sys
import tarfile
import tempfile
import time
import urllib.request
import zipfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import console_ui
import ff
import reloop
import reloop_build
import update

PROGRAM = "install.py"
VERSION = "1.0.1"
DESCRIPTION = "Instala el kit en esta compu (Linux x86_64)"
EXIT_OK, EXIT_FAILED, EXIT_USAGE, EXIT_CANCELLED = 0, 1, 2, 130

Source = collections.namedtuple("Source", "url sha256")
# missing() → None when it is right, or what is wrong in one line. apply(on_progress) fixes it.
Step = collections.namedtuple("Step", "title missing apply")

# Versions live in .python-version and reloop/package.json. Here, the sha256 of each one's Linux x86_64 file: a version
# without its sha256 cannot be installed (tests/test_install.py asks for it).
NODE_SHA256 = {"22.23.4": "1805bcd35e6815559bd2eb97db438d3fdb0eb3a5e6a977b7c1badca76337e9ce"}
BUN_SHA256 = {"1.5.0": "a88270d43012c3dd0bf41f1977af753851c383b179c889ae1dba822c43533b8e"}
UV_VERSION = "0.13.12"
UV_SOURCE = Source(f"https://github.com/astral-sh/uv/releases/download/{UV_VERSION}/uv-x86_64-unknown-linux-gnu.tar.gz",
                   "0bc2e0afabc7791518b20545e54bc5dec8c401b4063ce4b5060133a73210f8ee")
# The ffmpeg 8.0.1 that static-ffmpeg downloads, at a fixed commit (the package follows `main`)
FFMPEG_SOURCE = Source("https://github.com/zackees/ffmpeg_bins/raw/df95abcb0ce6efff710dda5ef28a2f6f1dc21493/v8.0/linux.zip",
                       "ca75b05e887c7a97676632f673031875847be83daa9794298fed9cef8cac14ad")
# sherpa-onnx/asr-models, asset 939750547 (25/12/2026). The upstream URL is reused.
MODEL_SOURCE = Source(f"https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/{ff.MODEL_NAME}.tar.bz2",
                      "45894326b0394a80b928be7f80dad937e94275acd0ebbd8de356c95f4d539f9d")
ARIAL_BLACK_SOURCE = Source("https://downloads.sourceforge.net/project/corefonts/the%20fonts/final/arialb32.exe",
                            "a425f0ffb6a1a5ede5b979ed6177f4f4f4fdef6ae7c302a7b7720ef332fec0a8")
ARIAL_BLACK_FILE = "ariblk.ttf"
WORK_REPO = "git@github.com:guidomodarelli/slate.git"

MODEL_SAMPLE = os.path.join("test_wavs", "es.wav")   # «No preguntes qué puede hacer tu país por ti…»
MODEL_SAMPLE_WORD = "país"
MODEL_WEIGHTS = "encoder.int8.weights"
MODEL_WEIGHTS_BYTES = 610_897_920
MODEL_FILES = ("encoder.int8.onnx", "decoder.int8.onnx", "joiner.int8.onnx", "tokens.txt", MODEL_SAMPLE, MODEL_WEIGHTS)
REQUIREMENT_FILES = ("tools/requirements.txt", "tools/tests/requirements.txt", "brand/requirements.txt")
WORK_FOLDER_NAME = "Editar con IA"
WORK_SUBFOLDERS = ("1 References", "2 Raw", "3 Edited")
HOOKS_FOLDER = "githooks"
MOTION = os.path.join(os.path.dirname(os.path.abspath(__file__)), "motion")
STAGING_FOLDER = ".install"   # inside the kit, so moving what is ready into place is a rename; removed when it all went well

JOIN_FRAME_RATE = "60/1"
JOIN_FRAMES_PER_CLIP = 30
DOWNLOAD_TIMEOUT_SECONDS = 60
DOWNLOAD_CHUNK_BYTES = 1024 * 1024
OUTPUT_TAIL_CHARS = 800


class InstallError(Exception):
    """A step could not be done: the message says what happened and what to do."""


# ---------------------------------------------------------------- files and programs
def download(source, folder, on_progress=None):
    """Downloads `source` into `folder` and returns its path. What is already there with the right sha256 is not asked again;
    the file only gets its name once it is whole and its sha256 matches."""
    name = source.url.rsplit("/", 1)[-1]
    destination = os.path.join(folder, name)
    if os.path.isfile(destination) and update.sha256_of(destination) == source.sha256:
        return destination
    partial = destination + ".part"
    digest, received = hashlib.sha256(), 0
    try:
        request = urllib.request.Request(source.url, headers={"User-Agent": "ekia"})
        with urllib.request.urlopen(request, timeout=DOWNLOAD_TIMEOUT_SECONDS) as response, open(partial, "wb") as output:
            total = int(response.headers.get("Content-Length") or 0)
            while chunk := response.read(DOWNLOAD_CHUNK_BYTES):
                output.write(chunk)
                digest.update(chunk)
                received += len(chunk)
                if on_progress:
                    on_progress(received, total)
    except (OSError, http.client.HTTPException) as error:   # URLError, HTTPError and timeouts are OSError
        raise InstallError(f"no pude bajar {source.url}: {error}. Revisá internet y el espacio en disco, y corré de nuevo el "
                           f"instalador: sigue desde este paso") from error
    if digest.hexdigest() != source.sha256:
        os.remove(partial)
        raise InstallError(f"{name} no es el archivo esperado: su sha256 es {digest.hexdigest()} y tenía que ser "
                           f"{source.sha256}. No instalé nada de ahí ({source.url}). Probá de nuevo; si se repite, el "
                           f"archivo cambió en su origen")
    os.replace(partial, destination)
    return destination


def run_command(command, action, **options):
    """Runs `command` and returns its output. If it fails, an InstallError with the end of what it said."""
    try:
        result = subprocess.run(command, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
                                encoding="utf-8", errors="replace", **options)
    except OSError as error:
        raise InstallError(f"no pude {action}: {error}") from error
    if result.returncode:
        raise InstallError(f"no pude {action} ({os.path.basename(command[0])} salió con {result.returncode}):\n"
                           f"{result.stdout.strip()[-OUTPUT_TAIL_CHARS:]}")
    return result.stdout


def output_of(command, **options):
    """What `command` answers, or "" if it is not there or fails (for checks: what is missing is not an error)."""
    try:
        result = subprocess.run(command, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
                                encoding="utf-8", errors="replace", **options)
    except OSError:
        return ""
    return result.stdout.strip() if result.returncode == 0 else ""


def unpack(archive, folder):
    """Unpacks a .tar.* or a .zip whose content is all inside one folder, and returns that folder."""
    shutil.rmtree(folder, ignore_errors=True)
    os.makedirs(folder)
    if archive.endswith(".zip"):
        with zipfile.ZipFile(archive) as opened:
            opened.extractall(folder)
    else:
        with tarfile.open(archive) as opened:
            opened.extractall(folder, filter="data")
    return os.path.join(folder, os.listdir(folder)[0])


def publish_folder(ready, destination, staging):
    """Moves the folder `ready` to `destination`. What was there (an older version, a broken one) goes away afterwards."""
    previous = os.path.join(staging, "previous")
    shutil.rmtree(previous, ignore_errors=True)
    os.makedirs(os.path.dirname(destination), exist_ok=True)
    if os.path.lexists(destination):
        os.rename(destination, previous)
    os.rename(ready, destination)
    shutil.rmtree(previous, ignore_errors=True)


def publish_file(source_path, destination, mode):
    """Copies a file next to its place and renames it: a program that is running keeps its old file."""
    os.makedirs(os.path.dirname(destination), exist_ok=True)
    partial = destination + ".part"
    shutil.copyfile(source_path, partial)
    os.chmod(partial, mode)
    os.replace(partial, destination)


# ---------------------------------------------------------------- what each step checks and does
def unsupported_reason(system, machine):
    """Why this computer cannot be installed with this command, or None."""
    if (system, machine) == ("Linux", "x86_64"):
        return None
    return (f"este instalador es para Linux x86_64 y esta compu es {system} {machine}. Seguí los pasos a mano de README.md, "
            f"«En una compu nueva»")


def link_missing(kit_dir, link):
    """What the kit's fixed address (~/ekia) lacks. InstallError if something else is there: it is never touched."""
    if os.path.exists(link) and os.path.realpath(link) == os.path.realpath(kit_dir):
        return None
    if os.path.lexists(link):
        what = f"es un enlace a {os.readlink(link)}" if os.path.islink(link) else "no es este kit"
        raise InstallError(f"{link} ya existe y {what}. La carpeta de trabajo busca el kit ahí y no toco lo que no puse yo: "
                           f"movelo si no lo usás, o corré el instalador de ese kit")
    return f"falta el enlace {link}"


def link_kit(kit_dir, link):
    os.symlink(kit_dir, link)


def joined_frame_rate(ffmpeg, ffprobe):
    """The frame rate of two joined clips (60 and 59.94 fps), or "" if they cannot be joined.

    The join is the one of slate's cutting/clip_join.py. With some versions (7.0.2, the one of imageio-ffmpeg) it comes out at
    25 fps, with fewer frames and no error: that is why the result is measured and not the version."""
    chain = f"fps=60,format=yuv420p,tpad=stop_mode=clone:stop=3,trim=end_frame={JOIN_FRAMES_PER_CLIP},setpts=PTS-STARTPTS"
    with tempfile.TemporaryDirectory(prefix="ekia-join-") as folder:
        joined = os.path.join(folder, "joined.mp4")
        inputs = [argument for rate in ("60", "60000/1001")
                  for argument in ("-f", "lavfi", "-i", f"testsrc2=s=64x64:r={rate}:d=0.5")]
        output_of([ffmpeg, "-v", "error", *inputs, "-filter_complex", f"[0:v]{chain}[a];[1:v]{chain}[b];[a][b]concat=n=2:v=1:a=0[v]",
                   "-map", "[v]", "-c:v", "libx264", "-preset", "ultrafast", joined])
        return output_of([ffprobe, "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=r_frame_rate",
                          "-of", "csv=p=0", joined])


def register_work_folder(kit_dir, work_folder):
    """Writes the work folder in .instalado (`kit=`), where the tools look for it. The other lines stay."""
    record = os.path.join(kit_dir, ".instalado")
    lines = []
    if os.path.exists(record):
        with open(record, encoding="utf-8") as handle:
            lines = [line for line in handle.read().splitlines() if not line.startswith("kit=")]
    with open(record + ".part", "w", encoding="utf-8") as handle:
        handle.write("\n".join([*lines, f"kit={work_folder}"]) + "\n")
    os.replace(record + ".part", record)


def work_folder_conflict(folder):
    """Why the work folder cannot go in `folder` (it has other things), or None."""
    if not os.path.lexists(folder) or update.is_kit_work_folder(folder) or (os.path.isdir(folder) and not os.listdir(folder)):
        return None
    return f"{folder} ya existe y no es la carpeta de trabajo del kit: no la toco. Elegí otra con --folder"


def program_step(title, source, destination, version_command, version, staging):
    """A program that comes in an archive (uv, Node): its folder goes whole to `destination`."""
    def missing():
        found = output_of(version_command).split(" (")[0]   # uv adds its commit: «uv 0.13.12 (093e301bd …)»
        return None if found == version else f"hace falta {version} y hay {found or 'nada'}"

    def apply(on_progress):
        ready = unpack(download(source, staging, on_progress), os.path.join(staging, "unpacked"))
        publish_folder(ready, destination, staging)

    return Step(title, missing, apply)


def incomplete_model_files(folder):
    """Check the weights on resume too, when the original archive may no longer be available."""
    incomplete = []
    for name in MODEL_FILES:
        path = os.path.join(folder, name)
        if not os.path.isfile(path):
            incomplete.append(name)
            continue
        size = os.path.getsize(path)
        if not size or (name == MODEL_WEIGHTS and size != MODEL_WEIGHTS_BYTES):
            incomplete.append(name)
    return incomplete


def install_model(source, staging, destination, on_progress):
    unpacked = unpack(download(source, staging, on_progress), os.path.join(staging, "unpacked"))
    incomplete = incomplete_model_files(unpacked)
    if incomplete:
        raise InstallError(f"No instalé Parakeet. El paquete está incompleto ({', '.join(incomplete)}). "
                           "Revisá la distribución de sherpa-onnx.")
    publish_folder(unpacked, destination, staging)


class Installation:
    """What a computer needs to use the kit, as a list of steps in the order they depend on each other."""

    def __init__(self, work_folder):
        self.kit = ff.KIT_DIR
        self.verified_transcript = None
        self.link = os.path.join(os.path.expanduser("~"), "ekia")   # slate looks for the kit only here
        self.work_folder = work_folder
        self.staging = os.path.join(self.kit, STAGING_FOLDER)
        self.uv = os.path.join(self.kit, "uv", "uv")
        self.python = os.path.join(self.kit, "python", "bin", "python")
        self.font = os.path.join(os.path.expanduser("~"), ".local", "share", "fonts", ARIAL_BLACK_FILE)
        with open(os.path.join(self.kit, ".python-version"), encoding="utf-8") as handle:
            self.python_version = handle.read().strip()
        with open(os.path.join(ff.RELOOP, "package.json"), encoding="utf-8") as handle:
            self.reloop_package = json.load(handle)

    def steps(self):
        node, bun = (self.reloop_package["engines"][name] for name in ("node", "bun"))
        node_source = Source(f"https://nodejs.org/dist/v{node}/node-v{node}-linux-x64.tar.xz", NODE_SHA256[node])
        self.bun_version = bun
        self.bun_source = Source(f"https://github.com/oven-sh/bun/releases/download/bun-v{bun}/bun-linux-x64.zip", BUN_SHA256[bun])
        return [
            Step("Enlace ~/ekia", lambda: link_missing(self.kit, self.link),
                 lambda _: link_kit(os.path.realpath(self.kit), self.link)),
            program_step("uv", UV_SOURCE, os.path.dirname(self.uv), [self.uv, "--version"], f"uv {UV_VERSION}", self.staging),
            Step("Python y sus paquetes", self.python_missing, self.install_python),
            program_step("Node", node_source, os.path.join(self.kit, "node"), [ff.node(), "--version"], f"v{node}", self.staging),
            Step("Bun", self.bun_missing, self.install_bun),
            Step("ffmpeg y ffprobe", self.ffmpeg_missing, self.install_ffmpeg),
            Step("Modelo de transcripción", self.model_missing,
                 lambda progress: install_model(MODEL_SOURCE, self.staging, ff.MODEL_DIR, progress)),
            Step("Dependencias de Reloop", self.reloop_missing, self.install_reloop),
            Step("Motor 3D", self.motion_missing, self.install_motion),
            Step("Carpeta de trabajo", self.work_folder_missing, self.install_work_folder),
            Step("Modelo para limpiar la voz", self.voice_model_missing, self.install_voice_model),
            Step("Arial Black", self.font_missing, self.install_font),
        ]

    def check_before_installing(self):
        """Stops before the first change if a later step could not be done."""
        link_missing(self.kit, self.link)
        conflict = work_folder_conflict(self.work_folder)
        if conflict:
            raise InstallError(conflict)
        if not shutil.which("git"):
            raise InstallError("falta git: instalalo con el gestor de paquetes de tu sistema y corré de nuevo el instalador")
        if not hasattr(tarfile, "data_filter"):
            raise InstallError(f"este Python ({platform.python_version()}) es viejo para el instalador: usá 3.12 o más nuevo")

    # ---- Python
    def pip_install_command(self, *options):
        """requirements.lock only fixes the versions (-c): it was generated on Windows and also lists packages that exist only there."""
        requirements = [argument for name in REQUIREMENT_FILES for argument in ("-r", os.path.join(self.kit, *name.split("/")))]
        return [self.uv, "pip", "install", *options, "--python", self.python, *requirements,
                "-c", os.path.join(self.kit, "tools", "requirements.lock")]

    def python_missing(self):
        found = output_of([self.python, "--version"])
        if found != f"Python {self.python_version}":
            return f"hace falta Python {self.python_version} y hay {found or 'nada'}"
        if "Would make no changes" not in output_of(self.pip_install_command("--dry-run", "--offline")):
            return "faltan paquetes de tools/requirements.txt, o están en otra versión"
        return None

    def install_python(self, _):
        if output_of([self.python, "--version"]) != f"Python {self.python_version}":
            run_command([self.uv, "venv", "--clear", "--python", self.python_version, os.path.join(self.kit, "python")],
                        f"instalar Python {self.python_version}")
        run_command(self.pip_install_command(), "instalar los paquetes de Python")

    # ---- Bun, ffmpeg, the model and Reloop
    def bun_missing(self):
        found = output_of([ff.bun_path(), "--version"])
        return None if found == self.bun_version else f"hace falta {self.bun_version} y hay {found or 'nada'}"

    def install_bun(self, on_progress):
        unpacked = unpack(download(self.bun_source, self.staging, on_progress), os.path.join(self.staging, "unpacked"))
        publish_file(os.path.join(unpacked, "bun"), ff.bun_path(), 0o755)

    def ffmpeg_missing(self):
        rate = joined_frame_rate(os.path.join(ff.BIN, "ffmpeg"), os.path.join(ff.BIN, "ffprobe"))
        if rate == JOIN_FRAME_RATE:
            return None
        return f"el que hay une clips de 60 cuadros por segundo a {rate}" if rate else "faltan en bin/, o no andan"

    def install_ffmpeg(self, on_progress):
        unpacked = unpack(download(FFMPEG_SOURCE, self.staging, on_progress), os.path.join(self.staging, "unpacked"))
        for name in ("ffprobe", "ffmpeg"):
            publish_file(os.path.join(unpacked, name), os.path.join(ff.BIN, name), 0o755)

    def model_missing(self):
        self.verified_transcript = None
        incomplete = incomplete_model_files(ff.MODEL_DIR)
        # A working encoder may have embedded weights. Probe it before replacing it.
        if incomplete == [MODEL_WEIGHTS] and not os.path.exists(os.path.join(ff.MODEL_DIR, MODEL_WEIGHTS)):
            with tempfile.TemporaryDirectory(prefix="ekia-check-") as folder:
                if output_of(self.transcription_command(folder)):
                    text = self.sample_text(folder)
                    if MODEL_SAMPLE_WORD in text:
                        self.verified_transcript = text
                        return None
        return f"modelo incompleto ({', '.join(incomplete)})" if incomplete else None

    def transcription_command(self, folder):
        return [self.python, os.path.join(ff.TOOLS_DIR, "transcribe.py"), os.path.join(ff.MODEL_DIR, MODEL_SAMPLE),
                "--output", folder]

    @staticmethod
    def sample_text(folder):
        with open(os.path.join(folder, "es.txt"), encoding="utf-8") as handle:
            return handle.read().strip()

    def reloop_missing(self):
        """The versions in package.json are exact, so each installed package is compared with its own."""
        wanted = {**self.reloop_package["dependencies"], **self.reloop_package["devDependencies"]}
        return ff.outdated_package(ff.RELOOP, wanted)

    def install_reloop(self, _):
        run_command([ff.bun_path(), "install", "--frozen-lockfile"], "instalar las dependencias de Reloop", cwd=ff.RELOOP,
                    env=ff.environment())

    def motion_missing(self):
        """The 3D engine draws in the Chromium that Reloop's playwright-core drives."""
        with open(os.path.join(MOTION, "package.json"), encoding="utf-8") as handle:
            wanted = json.load(handle)["dependencies"]
        return ff.outdated_package(MOTION, wanted) or ff.chromium_missing()

    def install_motion(self, _):
        run_command([ff.bun_path(), "install", "--frozen-lockfile"], "instalar las dependencias del motor 3D", cwd=MOTION,
                    env=ff.environment())
        run_command([ff.node(), os.path.join(ff.RELOOP, "node_modules", "playwright-core", "cli.js"), "install", "chromium"],
                    "bajar Chromium", cwd=ff.RELOOP, env=ff.environment())

    # ---- the work folder (slate) and what it uses
    def work_folder_missing(self):
        if not update.is_kit_work_folder(self.work_folder):
            return f"falta {self.work_folder}"
        absent = [name for name in WORK_SUBFOLDERS if not os.path.isdir(os.path.join(self.work_folder, name))]
        if absent:
            return f"faltan sus carpetas {', '.join(absent)}"
        if output_of(["git", "-C", self.work_folder, "config", "--local", "core.hooksPath"]) != HOOKS_FOLDER:
            return f"sus hooks de git no están activados (core.hooksPath {HOOKS_FOLDER})"
        if reloop.work_folder() != self.work_folder:
            return "el kit no la tiene registrada en .instalado"
        return None

    def install_work_folder(self, _):
        if not update.is_kit_work_folder(self.work_folder):
            self.clone_work_folder()
        for name in WORK_SUBFOLDERS:
            os.makedirs(os.path.join(self.work_folder, name), exist_ok=True)
        run_command(["git", "-C", self.work_folder, "config", "core.hooksPath", HOOKS_FOLDER], "activar los hooks de git de la carpeta")
        register_work_folder(self.kit, self.work_folder)

    def clone_work_folder(self):
        """Clones next to its place and renames it: a clone that was cut never looks like the work folder."""
        parent = os.path.dirname(self.work_folder)
        os.makedirs(parent, exist_ok=True)
        with tempfile.TemporaryDirectory(prefix=".ekia-", dir=parent) as temporary:
            cloned = os.path.join(temporary, "slate")
            try:
                # its own session: without a terminal, ssh fails instead of waiting for an answer behind the spinner
                run_command(["git", "clone", "--quiet", WORK_REPO, cloned], "clonar la carpeta de trabajo", start_new_session=True)
            except InstallError as error:
                raise InstallError(f"{error}\nEs un repo privado: hace falta tu clave SSH de GitHub. Si pide una contraseña, "
                                   f"clonalo vos y corré de nuevo el instalador:\n  git clone {WORK_REPO} "
                                   f"\"{self.work_folder}\"") from error
            os.rename(cloned, self.work_folder)

    def voice_model_command(self, *options):
        return [self.python, os.path.join(self.work_folder, "cutting", "install_models.py"), *options]

    def voice_model_missing(self):
        return None if output_of(self.voice_model_command("--check")) else "falta el modelo de arnndn que usa el corte"

    def install_voice_model(self, _):
        run_command(self.voice_model_command(), "instalar el modelo para limpiar la voz")

    def font_missing(self):
        """Asks the kinetic style itself, which knows where it looks for each font."""
        style = os.path.join(self.work_folder, "styles", "kinetic")
        if os.path.isdir(style) and output_of([self.python, "-c", "import fonts; print(fonts.find_font('heavy'))"], cwd=style):
            return None
        return "falta la fuente Arial Black, que usa el estilo kinetic"

    def install_font(self, on_progress):
        """Only Arial Black: with the rest of Microsoft's fonts, the pages and documents that ask for Arial would look different."""
        package = download(ARIAL_BLACK_SOURCE, self.staging, on_progress)
        unpacked = os.path.join(self.staging, "unpacked")
        shutil.rmtree(unpacked, ignore_errors=True)
        os.makedirs(unpacked)
        if shutil.which("bsdtar"):
            command = ["bsdtar", "-xf", package, "-C", unpacked]
        elif shutil.which("cabextract"):
            command = ["cabextract", "-q", "-d", unpacked, package]
        else:
            raise InstallError("para sacar Arial Black de su paquete hace falta bsdtar o cabextract: instalá uno (en Debian y "
                               "Ubuntu, el paquete cabextract; en Arch, libarchive) y corré de nuevo el instalador")
        run_command(command, "abrir el paquete de Arial Black")
        found = next((name for name in os.listdir(unpacked) if name.lower() == ARIAL_BLACK_FILE), None)
        if not found:
            raise InstallError(f"el paquete de Arial Black no trae {ARIAL_BLACK_FILE} ({ARIAL_BLACK_SOURCE.url})")
        publish_file(os.path.join(unpacked, found), self.font, 0o644)
        output_of(["fc-cache", os.path.dirname(self.font)])   # for the other programs: the style reads the file

    # ---- what only another computer has, and the final test
    def missing_skills(self):
        return [name for name in reloop.KIT_SKILL_FOLDERS if not reloop.skill_md(name)]

    def verify(self):
        """Uses what was installed: transcribes the model's sample and compiles Reloop, both in a temporary folder (joining clips
        at 60 fps is how the ffmpeg step checks itself)."""
        with tempfile.TemporaryDirectory(prefix="ekia-verify-") as folder:
            text = self.verified_transcript
            if text is None:
                run_command(self.transcription_command(folder), "transcribir el audio de prueba")
                text = self.sample_text(folder)
                if MODEL_SAMPLE_WORD not in text:
                    raise InstallError(f"la transcripción de prueba salió mal: «{text}»")
            yield f"Transcribe: «{text}»"
            try:
                reloop_build.compile_reloop(ff.RELOOP_WEB, os.path.join(folder, "dist"))
            except reloop_build.ReloopBuildError as error:
                raise InstallError(f"Reloop no compila: {error}") from error
            yield "Reloop compila"


# ---------------------------------------------------------------- the command
def run_steps(console, steps, total):
    """Does what each step is missing, in order. InstallError at the first one that cannot be done or still does not work."""
    for number, step in enumerate(steps, 1):
        console.step(number, total, step.title)
        reason = step.missing()
        if reason is None:
            console.status("skip", "ya estaba")
            continue
        started = time.monotonic()
        with console.spinner(reason) as spinner:
            def show_progress(received, size):
                if console.color:   # without a terminal, the line of the start and the one of the end are enough
                    spinner.text = f"Bajando {received // 1024 ** 2} de {size // 1024 ** 2} MB" if size else f"Bajando {received // 1024 ** 2} MB"
                    if received == size:
                        spinner.text = "Instalando"
            step.apply(show_progress)
        still_missing = step.missing()
        if still_missing:
            raise InstallError(f"{step.title}: lo instalé y sigue sin andar en esta compu: {still_missing}")
        console.status("ok", "instalado", f"{time.monotonic() - started:.0f} s")


def warn_missing_skills(console, names):
    if names:
        console.status("warn", f"Faltan {len(names)} skills en el proyecto y en la instalación personal. Revisá {', '.join(names)}",
                       "Recuperá la carpeta de trabajo y las skills personales que uses según INSTALL.md.")
    else:
        console.status("ok", "Están las skills del kit")


def check(console, installation):
    """Says how each step is, without changing anything."""
    steps, missing_count = installation.steps(), 0
    for step in steps:
        reason = step.missing()
        missing_count += reason is not None
        console.status("error" if reason else "ok", step.title, reason or "")
    warn_missing_skills(console, installation.missing_skills())
    if missing_count:
        console.summary("error", f"Falta instalar {missing_count} de {len(steps)}", ["Para instalarlo: python3 tools/install.py"])
        return EXIT_FAILED
    console.summary("ok", "El kit está instalado")
    return EXIT_OK


def install(console, installation):
    steps = installation.steps()
    total = len(steps) + 2
    os.makedirs(installation.staging, exist_ok=True)
    run_steps(console, steps, total)
    console.step(total - 1, total, "Skills del kit")
    warn_missing_skills(console, installation.missing_skills())
    console.step(total, total, "Probar que ande")
    with console.spinner("Transcribiendo un audio y compilando Reloop"):
        results = list(installation.verify())
    for result in results:
        console.status("ok", result)
    shutil.rmtree(installation.staging, ignore_errors=True)
    console.summary("ok", "El kit está instalado", [f"Carpeta de trabajo: {installation.work_folder}",
                                                   "Para prender Reloop: ~/ekia/python/bin/python ~/ekia/tools/reloop.py open"])
    return EXIT_OK


def default_work_folder():
    """The one already registered or, the first time, «Editar con IA» in the person's documents."""
    registered = reloop.work_folder()
    if registered:
        return registered
    home = os.path.expanduser("~")
    documents = output_of(["xdg-user-dir", "DOCUMENTS"])
    if not documents or os.path.realpath(documents) == os.path.realpath(home):   # what it answers when it is not configured
        documents = os.path.join(home, "Documents")
    return os.path.join(documents, WORK_FOLDER_NAME)


def build_parser():
    parser = argparse.ArgumentParser(
        prog=PROGRAM, allow_abbrev=False, formatter_class=argparse.RawDescriptionHelpFormatter,
        description=f"{DESCRIPTION}. Sin flags, instala lo que falta: lo que ya está bien no se toca.",
        epilog="ejemplos:\n"
               "  python3 tools/install.py            instala el kit, o sigue una instalación cortada\n"
               "  python3 tools/install.py --check    dice qué falta, sin cambiar nada\n\n"
               "códigos de salida:\n"
               "  0    instalado (con --check: no falta nada)\n"
               "  1    algo no se pudo instalar (con --check: falta algo)\n"
               "  2    uso incorrecto\n"
               "  130  cancelado con Ctrl+C\n\n"
               "Requisitos, qué instala y problemas conocidos: INSTALL.md")
    parser.add_argument("--folder", metavar="CARPETA", help="la carpeta de trabajo (por defecto, la ya registrada o «Editar con "
                        "IA» en tus documentos)")
    parser.add_argument("--check", action="store_true", help="decir qué falta, sin cambiar nada")
    parser.add_argument("-V", "--version", action="version", version=VERSION, help="la versión")
    return parser


def main(argv):
    options = build_parser().parse_args(argv)
    console = console_ui.Console()
    console.header(PROGRAM, VERSION, DESCRIPTION)
    try:
        unsupported = unsupported_reason(platform.system(), platform.machine())
        if unsupported:
            raise InstallError(unsupported)
        folder = os.path.abspath(os.path.expanduser(options.folder)) if options.folder else default_work_folder()
        installation = Installation(folder)
        installation.check_before_installing()
        return check(console, installation) if options.check else install(console, installation)
    except InstallError as error:
        console.summary("error", str(error))
        return EXIT_FAILED
    except KeyboardInterrupt:
        console.summary("warn", "Cancelado", ["Lo que ya se instaló queda. Corré de nuevo el instalador y sigue desde ahí."])
        return EXIT_CANCELLED


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
