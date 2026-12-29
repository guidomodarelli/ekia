"""Tests for install.py: what it downloads, what it refuses to touch and how an interrupted run goes on.

Downloads come from a real HTTP server on this computer and everything is installed in temporary folders: no test uses
the internet or the person's home. To exercise a working self-contained encoder, run with the kit's Python:
EKIA_TEST_EMBEDDED_MODEL=/path/to/unpacked/model python -m unittest tools.tests.test_install
The optional model is copied to a temporary kit before running --check.
"""
import functools
import hashlib
import http.server
import io
import json
import os
import shutil
import subprocess
import sys
import tarfile
import tempfile
import threading
import unittest

TOOLS_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, TOOLS_DIR)
import console_ui
import ff
import install


class CountingHandler(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        self.server.requested.append(self.path)
        super().do_GET()

    def log_message(self, *_):
        """Quiet: the requests are in server.requested."""


class InstallCase(unittest.TestCase):
    """Base: a temporary folder and a web server that serves `self.published`."""

    def setUp(self):
        self.workspace = os.path.realpath(tempfile.mkdtemp(prefix="ekia-install-test-"))
        self.addCleanup(shutil.rmtree, self.workspace, ignore_errors=True)
        self.published = self.folder("published")
        self.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(CountingHandler, directory=self.published))
        self.server.requested = []
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)

    def folder(self, *parts):
        path = os.path.join(self.workspace, *parts)
        os.makedirs(path, exist_ok=True)
        return path

    def source_of(self, name):
        """The install.Source of a published file, with its real sha256."""
        with open(os.path.join(self.published, name), "rb") as handle:
            digest = hashlib.sha256(handle.read()).hexdigest()
        return install.Source(f"http://127.0.0.1:{self.server.server_port}/{name}", digest)

    def publish(self, name, content):
        with open(os.path.join(self.published, name), "wb") as handle:
            handle.write(content)
        return self.source_of(name)


class DownloadTests(InstallCase):
    def test_a_download_arrives_whole_and_is_not_asked_again(self):
        source = self.publish("node.tar.xz", b"node" * 1000)
        downloads = self.folder("downloads")
        path = install.download(source, downloads)
        self.assertTrue(os.path.isfile(path), "ERROR: download no dejó el archivo.")
        with open(path, "rb") as handle:
            self.assertEqual(handle.read(), b"node" * 1000)
        self.assertEqual(install.download(source, downloads), path)
        self.assertEqual(self.server.requested, ["/node.tar.xz"], "ERROR: volvió a bajar un archivo que ya estaba bien. POR QUÉ: "
                         "el modelo pesa 465 MB. CÓMO: download() compara el sha256 de lo que ya está antes de pedirlo.")

    def test_another_sha256_is_refused_and_leaves_nothing(self):
        source = self.publish("bun.zip", b"otra cosa")._replace(sha256="0" * 64)
        downloads = self.folder("downloads")
        with self.assertRaisesRegex(install.InstallError, "bun.zip.*sha256"):
            install.download(source, downloads)
        self.assertEqual(os.listdir(downloads), [])

    def test_a_damaged_file_of_an_earlier_run_is_downloaded_again(self):
        source = self.publish("modelo.tar.bz2", b"modelo entero")
        downloads = self.folder("downloads")
        path = install.download(source, downloads)
        with open(path, "wb") as handle:
            handle.write(b"modelo ent")
        install.download(source, downloads)
        with open(path, "rb") as handle:
            self.assertEqual(handle.read(), b"modelo entero")

    def test_a_file_that_is_not_there_says_which_address_failed(self):
        source = install.Source(f"http://127.0.0.1:{self.server.server_port}/falta.zip", "0" * 64)
        with self.assertRaisesRegex(install.InstallError, "falta.zip.*404"):
            install.download(source, self.folder("downloads"))


class ModelTests(InstallCase):
    def test_an_invalid_package_never_replaces_the_active_model(self):
        destination = self.folder("kit", "model", ff.MODEL_NAME)
        active = os.path.join(destination, "tokens.txt")
        with open(active, "wb") as handle:
            handle.write(b"activo")
        staging = self.folder("kit", ".install")
        archive = "parakeet.tar.bz2"
        for weights in (None, b"parcial"):
            with self.subTest(weights=weights):
                with tarfile.open(os.path.join(self.published, archive), "w:bz2") as opened:
                    for name in install.MODEL_FILES:
                        data = weights if name == "encoder.int8.weights" else b"nuevo"
                        if data is not None:
                            member = tarfile.TarInfo(f"{ff.MODEL_NAME}/{name}")
                            member.size = len(data)
                            opened.addfile(member, io.BytesIO(data))
                source = self.source_of(archive)
                self.assert_preserved(source, staging, destination, active, "encoder.int8.weights")
        self.publish(archive, b"descarga truncada")
        os.remove(os.path.join(staging, archive))
        self.assert_preserved(source, staging, destination, active, "sha256")

    def assert_preserved(self, source, staging, destination, active, error):
        message = ("ERROR: se publicó una descarga incompleta. POR QUÉ: rompe la transcripción que funcionaba. "
                   "CÓMO: en tools/install.py validá Parakeet antes de llamar a publish_folder.")
        with self.assertRaisesRegex(install.InstallError, error, msg=message):
            install.install_model(source, staging, destination, None)
        with open(active, "rb") as handle:
            self.assertEqual(handle.read(), b"activo", message)


class SupportedSystemTests(unittest.TestCase):
    def test_only_linux_x86_64_is_installed_and_the_rest_is_sent_to_the_readme(self):
        self.assertIsNone(install.unsupported_reason("Linux", "x86_64"))
        for system, machine in (("Linux", "aarch64"), ("Darwin", "arm64"), ("Windows", "AMD64")):
            with self.subTest(system=system, machine=machine):
                reason = install.unsupported_reason(system, machine) or ""
                self.assertIn(f"{system} {machine}", reason)
                self.assertIn("README.md", reason)


class KitLinkTests(InstallCase):
    def setUp(self):
        super().setUp()
        self.kit = self.folder("clon")
        self.link = os.path.join(self.workspace, "ekia")

    def test_the_link_is_created_once_and_then_left_alone(self):
        self.assertIsNotNone(install.link_missing(self.kit, self.link))
        install.link_kit(self.kit, self.link)
        self.assertEqual(os.path.realpath(self.link), self.kit)
        self.assertIsNone(install.link_missing(self.kit, self.link))

    def test_a_kit_cloned_right_in_its_place_needs_no_link(self):
        self.assertIsNone(install.link_missing(self.kit, self.kit))

    def test_another_thing_in_its_place_is_never_touched(self):
        def another_folder():
            os.makedirs(self.link)
            with open(os.path.join(self.link, "mio.txt"), "w") as handle:
                handle.write("mio")

        def link_to_another_clone():
            os.symlink(self.folder("otro-clon"), self.link)

        def broken_link():
            os.symlink(os.path.join(self.workspace, "no-existe"), self.link)

        for occupy in (another_folder, link_to_another_clone, broken_link):
            with self.subTest(occupy.__name__):
                occupy()
                before = os.readlink(self.link) if os.path.islink(self.link) else os.listdir(self.link)
                with self.assertRaisesRegex(install.InstallError, "ya existe"):
                    install.link_missing(self.kit, self.link)
                after = os.readlink(self.link) if os.path.islink(self.link) else os.listdir(self.link)
                self.assertEqual(before, after)
                os.remove(self.link) if os.path.islink(self.link) else shutil.rmtree(self.link)


class FfmpegTests(InstallCase):
    def test_an_ffmpeg_that_changes_the_frame_rate_of_a_join_is_detected(self):
        """The 7.0.2 of imageio-ffmpeg (a kit's package) joins 60 fps clips at 25 without any error."""
        import imageio_ffmpeg
        rate = install.joined_frame_rate(imageio_ffmpeg.get_ffmpeg_exe(), ff.ffprobe())
        self.assertNotIn(rate, ("", install.JOIN_FRAME_RATE), "ERROR: la comprobación no distingue al ffmpeg que une a 25 fps. "
                         "POR QUÉ: los reels saldrían con menos cuadros sin ningún aviso. CÓMO: joined_frame_rate() tiene que "
                         "unir con el mismo filtro que cutting/clip_join.py de slate, sin fijar -r en la salida.")

    def test_a_program_that_does_not_run_gives_no_frame_rate(self):
        self.assertEqual(install.joined_frame_rate(os.path.join(self.workspace, "no-existe"), ff.ffprobe()), "")


class WorkFolderTests(InstallCase):
    def test_the_tools_find_the_registered_folder_and_the_other_lines_stay(self):
        kit, work_folder = self.folder("kit"), self.folder("Editar con IA")
        record = os.path.join(kit, ".instalado")
        with open(record, "w", encoding="utf-8") as handle:
            handle.write("version=2.7\nkit=/otra/carpeta\n")
        install.register_work_folder(kit, work_folder)
        with open(record, encoding="utf-8") as handle:
            self.assertEqual(sorted(handle.read().splitlines()), sorted(["version=2.7", f"kit={work_folder}"]))

    def test_a_folder_with_other_things_is_a_conflict_and_an_empty_one_is_not(self):
        self.assertIsNone(install.work_folder_conflict(os.path.join(self.workspace, "nueva")))
        self.assertIsNone(install.work_folder_conflict(self.folder("vacia")))
        slate = self.folder("slate")
        with open(os.path.join(slate, "AGENTS.md"), "w", encoding="utf-8") as handle:
            handle.write("# Editar con IA: instrucciones para Claude\n")
        self.assertIsNone(install.work_folder_conflict(slate))
        other = self.folder("fotos")
        with open(os.path.join(other, "foto.jpg"), "wb") as handle:
            handle.write(b"foto")
        self.assertIn(other, install.work_folder_conflict(other) or "")


class StepsTests(InstallCase):
    """The steps over programs of the test: a tar.xz with a script that answers its version."""

    def publish_program(self, name, answer):
        script = f"#!/bin/sh\necho '{answer}'\n".encode()
        with tarfile.open(os.path.join(self.published, f"{name}.tar.xz"), "w:xz") as opened:
            member = tarfile.TarInfo(f"{name}-linux/bin/{name}")
            member.size, member.mode = len(script), 0o755
            opened.addfile(member, io.BytesIO(script))
        return self.source_of(f"{name}.tar.xz")

    def step(self, name, version, source):
        destination = os.path.join(self.workspace, "kit", name)
        return install.program_step(name, source, destination, [os.path.join(destination, "bin", name)], version,
                                    self.folder("kit", ".install"))

    def run_steps(self, *steps):
        output = io.StringIO()
        install.run_steps(console_ui.Console(output), steps, len(steps))
        return output.getvalue()

    def test_a_run_that_was_cut_goes_on_with_what_was_missing(self):
        node = self.step("node", "v1", self.publish_program("node", "v1"))
        not_published = install.Source(f"http://127.0.0.1:{self.server.server_port}/bun.tar.xz", "0" * 64)
        with self.assertRaises(install.InstallError):
            self.run_steps(node, self.step("bun", "1.4", not_published))
        self.assertIsNone(node.missing(), "ERROR: lo que ya se había instalado se perdió al fallar el paso siguiente.")

        output = self.run_steps(node, self.step("bun", "1.4", self.publish_program("bun", "1.4")))
        self.assertIn("ya estaba", output)
        self.assertEqual(self.server.requested.count("/node.tar.xz"), 1)
        self.assertEqual(os.listdir(os.path.join(self.workspace, "kit", "bun", "bin")), ["bun"])

    def test_another_version_is_replaced(self):
        self.run_steps(self.step("node", "v1", self.publish_program("node", "v1")))
        newer = self.step("node", "v2", self.publish_program("node", "v2"))
        self.assertIn("v1", newer.missing() or "")
        self.run_steps(newer)
        self.assertIsNone(newer.missing())

    def test_what_still_does_not_work_after_installing_it_is_an_error(self):
        """A file that downloads well but does not run here (another libc, a processor without AVX2)."""
        broken = self.step("bun", "1.4", self.publish_program("bun", "otra cosa"))
        with self.assertRaisesRegex(install.InstallError, "bun.*otra cosa"):
            self.run_steps(broken)

    def test_the_versions_of_the_repo_have_their_sha256(self):
        with open(os.path.join(ff.RELOOP, "package.json"), encoding="utf-8") as handle:
            engines = json.load(handle)["engines"]
        for name, known in (("node", install.NODE_SHA256), ("bun", install.BUN_SHA256)):
            self.assertIn(engines[name], known, f"ERROR: install.py no tiene el sha256 de {name} {engines[name]}. POR QUÉ: en una "
                          f"compu nueva no se podría instalar. CÓMO: sumalo en {name.upper()}_SHA256 con el de su release oficial.")


@unittest.skipUnless(sys.platform.startswith("linux"), "el instalador es solo para Linux")
class CommandTests(InstallCase):
    """install.py as a person runs it, from a copy of the kit with nothing installed and with an empty home."""

    def setUp(self):
        super().setUp()
        self.home, self.kit = self.folder("home"), self.folder("clon")
        shutil.copytree(TOOLS_DIR, os.path.join(self.kit, "tools"), ignore=shutil.ignore_patterns("__pycache__", ".pytest_cache", "node_modules"))
        shutil.copy(os.path.join(ff.KIT_DIR, ".python-version"), self.kit)
        shutil.copy(os.path.join(ff.RELOOP, "package.json"), self.folder("clon", "reloop"))

    def run_install(self, *arguments, prefix=()):
        environment = {"HOME": self.home, "PATH": os.environ["PATH"], "PYTHONDONTWRITEBYTECODE": "1", "PYTHONIOENCODING": "utf-8"}
        return subprocess.run([*prefix, sys.executable, os.path.join(self.kit, "tools", "install.py"), *arguments], env=environment,
                              stdin=subprocess.DEVNULL, capture_output=True, text=True, encoding="utf-8", timeout=120)

    def tree(self):
        return sorted(os.path.join(root, name) for top in (self.home, self.kit)
                      for root, folders, files in os.walk(top) for name in folders + files)

    def test_check_on_a_new_computer_names_what_is_missing_and_changes_nothing(self):
        before = self.tree()
        result = self.run_install("--check")
        self.assertEqual(result.returncode, 1, result.stderr)
        for expected in ("ekia", "Python", "Node", "Bun", "ffmpeg", "transcripción", "Reloop", "Motor 3D", "Editar con IA", "Arial Black",
                         "editar-reels"):
            self.assertIn(expected, result.stderr)
        self.assertNotIn("Traceback", result.stderr)
        self.assertEqual(self.tree(), before, "ERROR: --check cambió algo.")

    def test_check_reports_missing_encoder_weights_until_the_file_is_complete(self):
        model = self.folder("clon", "model", ff.MODEL_NAME)
        for name in ("encoder.int8.onnx", "decoder.int8.onnx", "joiner.int8.onnx", "tokens.txt",
                     "test_wavs/es.wav"):
            path = os.path.join(model, name)
            os.makedirs(os.path.dirname(path), exist_ok=True)
            with open(path, "wb") as handle:
                handle.write(b"archivo")
        weights = "encoder.int8.weights"
        message = ("ERROR: --check no distingue los pesos completos de una instalación interrumpida. "
                   "POR QUÉ: Slate necesita el archivo entero. CÓMO: revisá la detección del modelo en tools/install.py.")
        self.assertIn(weights, self.run_install("--check").stderr, message)
        with open(os.path.join(model, weights), "wb") as handle:
            handle.truncate(610_897_919)
        self.assertIn(weights, self.run_install("--check").stderr, message)
        with open(os.path.join(model, weights), "ab") as handle:
            handle.write(b"x")
        result = self.run_install("--check")
        self.assertIn("Modelo de transcripción", result.stderr, message)
        self.assertNotIn(weights, result.stderr, message)

    @unittest.skipUnless(os.environ.get("EKIA_TEST_EMBEDDED_MODEL"), "requiere Parakeet con pesos integrados")
    def test_a_working_embedded_model_needs_no_replacement(self):
        model = os.path.join(self.kit, "model", ff.MODEL_NAME)
        shutil.copytree(os.environ["EKIA_TEST_EMBEDDED_MODEL"], model)
        os.symlink(sys.prefix, os.path.join(self.kit, "python"))
        message = ("ERROR: se pide reinstalar un modelo que transcribe. POR QUÉ: este encoder ya contiene los pesos. "
                   "CÓMO: probá la muestra de castellano en tools/install.py antes de reemplazarlo.")
        self.assertFalse(os.path.exists(os.path.join(model, "encoder.int8.weights")),
                         "ERROR: la muestra usa pesos externos. POR QUÉ: no prueba el encoder integrado. "
                         "CÓMO: indicá en EKIA_TEST_EMBEDDED_MODEL el modelo con pesos integrados.")
        result = self.run_install("--check")
        self.assertIn("✓ Modelo de transcripción", result.stderr, message)
        self.assertNotIn("encoder.int8.weights", result.stderr, message)

    def test_a_busy_kit_address_stops_before_installing_anything(self):
        with open(os.path.join(self.folder("home", "ekia"), "mio.txt"), "w") as handle:
            handle.write("mio")
        before = self.tree()
        for arguments in ((), ("--check",)):
            with self.subTest(arguments):
                result = self.run_install(*arguments)
                self.assertEqual(result.returncode, 1, result.stderr)
                self.assertIn("ya existe", result.stderr)
                self.assertEqual(self.tree(), before)

    def test_a_folder_with_other_things_stops_before_installing_anything(self):
        photos = self.folder("home", "fotos")
        with open(os.path.join(photos, "foto.jpg"), "wb") as handle:
            handle.write(b"foto")
        before = self.tree()
        result = self.run_install("--folder", photos)
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertIn("--folder", result.stderr)
        self.assertEqual(self.tree(), before)

    @unittest.skipUnless(shutil.which("setarch"), "falta setarch (util-linux)")
    def test_another_processor_is_sent_to_the_manual_steps(self):
        result = self.run_install(prefix=("setarch", "i686"))
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertIn("README.md", result.stderr)

    def test_help_and_version_go_to_stdout_and_a_bad_flag_exits_with_2(self):
        shown = self.run_install("--help")
        self.assertEqual((shown.returncode, shown.stderr), (0, ""))
        for expected in ("--folder", "--check", "INSTALL.md"):
            self.assertIn(expected, shown.stdout)
        self.assertEqual(self.run_install("--version").stdout.strip(), install.VERSION)
        wrong = self.run_install("--carpeta", "x")
        self.assertEqual((wrong.returncode, wrong.stdout), (2, ""))
        self.assertIn("--carpeta", wrong.stderr)
