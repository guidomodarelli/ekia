"""Real Reloop and real audio/video samples for the comparison handoff to the local editor."""

import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
import urllib.parse
import urllib.request

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parent))

from test_reloop_integration import ReloopServer, wrangler_missing_reason  # noqa: E402
from compare_edits import render_comparison  # noqa: E402
import ff  # noqa: E402

PICTURE = dict.fromkeys(("text", "framing", "motion", "graphics", "cuts", "color"), "alternative")
WIDTH = 96
HEIGHT = 144
FRAME_RATE = 25
SAMPLE_RATE = 48000


def make_source(path, color, frequency, seconds):
    """Short solids and sine waves make every source identifiable after transcoding."""
    subprocess.run([ff.ffmpeg(), "-nostdin", "-v", "error", "-f", "lavfi", "-i",
                    f"color=c={color}:s={WIDTH}x{HEIGHT}:d={seconds}:r={FRAME_RATE}", "-f", "lavfi", "-i",
                    f"sine=frequency={frequency}:sample_rate={SAMPLE_RATE}:duration={seconds}", "-threads", "1",
                    "-c:v", "libx264", "-c:a", "aac", path], check=True, timeout=30)


def identify_sources(path, times):
    """Read back the rendered pixels and dominant pitch around each timestamp."""
    command = [ff.ffmpeg(), "-nostdin", "-v", "error", "-i", path]
    pixels = subprocess.check_output(command + ["-an", "-pix_fmt", "rgb24", "-f", "rawvideo", "-"], timeout=30)
    audio = subprocess.check_output(command + ["-vn", "-ac", "1", "-ar", str(SAMPLE_RATE), "-f", "f32le", "-"],
                                    timeout=30)
    frames = np.frombuffer(pixels, np.uint8).reshape(-1, HEIGHT, WIDTH, 3)
    samples = np.frombuffer(audio, "<f4")
    sources = []
    for time in times:
        pixel = frames[round(time * FRAME_RATE), 0, 0]
        start = int((time - 0.05) * SAMPLE_RATE)
        window = samples[start:start + SAMPLE_RATE // 10]
        pitch = int(np.argmax(abs(np.fft.rfft(window)))) * 10
        sources.append((int(np.argmax(pixel)), pitch))
    return sources


def stream(path, kind, container):
    """Read the encoded packets without decoding or changing the selected stream."""
    return subprocess.check_output([ff.ffmpeg(), "-v", "error", "-i", path, "-map", "0:" + kind,
                                    "-c", "copy", "-f", container, "-"], timeout=30)


@unittest.skipIf(wrangler_missing_reason(), wrangler_missing_reason() or "")
class CompareEditsTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.workspace = tempfile.TemporaryDirectory(prefix="compare-edits-server-")
        cls.addClassCleanup(cls.workspace.cleanup)
        cls.server = ReloopServer(cls.workspace.name)
        cls.server.prepare()
        cls.server.start()
        cls.addClassCleanup(cls.server.stop)
        cls.url = f"http://127.0.0.1:{cls.server.port}"

    def setUp(self):
        temporary = tempfile.TemporaryDirectory(prefix="compare-edits-media-")
        self.addCleanup(temporary.cleanup)
        self.directory = Path(temporary.name)
        self.output = self.directory / "integrated.mp4"
        self.first = self.upload("red", 440, 3)
        self.second = self.upload("blue", 880, 2)
        self.pair = f"/api/compare/{self.first}/{self.second}"

    def api(self, method, path, data=None):
        status, body = self.server.request(method, path, data)
        self.assertEqual(status, 200, f"ERROR: falló {method} {path} ({status}). POR QUÉ: el render depende del "
                                     f"servidor compilado. CÓMO: revisá el contrato de Reloop. Datos: {body}")
        return body

    def upload(self, color, frequency, seconds):
        path = self.directory / (color + ".mp4")
        make_source(path, color, frequency, seconds)
        video_id = self.api("POST", "/api/upload/start",
                            {"title": color, "type": "video/mp4", "duration": seconds})["vid"]
        self.send_bytes(video_id, path.read_bytes())
        return video_id

    def send_bytes(self, video_id, body):
        upload_id = self.api("POST", f"/api/upload/open?vid={video_id}&type=video/mp4")["uploadId"]
        query = urllib.parse.urlencode({"vid": video_id, "uploadId": upload_id, "n": 1})
        request = urllib.request.Request(f"{self.url}/api/upload/part?{query}", data=body, method="PUT")
        with urllib.request.urlopen(request, timeout=30) as response:
            part = json.load(response)
        self.api("POST", "/api/upload/finish", {"vid": video_id, "uploadId": upload_id, "parts": [part]})

    def save(self, start, end, choices):
        pair = self.api("GET", self.pair)
        return self.api("PUT", self.pair, {
            "revision": pair["revision"], "baseEtag": pair["base"]["etag"], "alternativeEtag": pair["alternative"]["etag"],
            "start": start, "end": end, "choices": choices, "reason": "Para que se entienda la voz.",
        })

    def render(self, revision):
        return render_comparison(self.first, self.second, revision, self.output, base_url=self.url)

    def test_renders_a_fixed_revision_with_independent_picture_and_mix_and_the_full_tail_of_a(self):
        self.save(0.25, 1.5, {"mix": "alternative"})
        self.save(0.85, 1.8, PICTURE)
        self.save(1, 1.25, {"text": "base"})
        plan = self.api("GET", self.pair + "/revisions/2")["manifest"]

        result = self.render(2)

        self.assertTrue(self.output.is_file(), "ERROR: no se creó la versión integrada. POR QUÉ: las dos pistas son "
                                               "compatibles. CÓMO: renderizá la revisión en tools/compare_edits.py.")
        self.assertEqual(result, self.output, "ERROR: falta la ruta del MP4. POR QUÉ: hay que entregarlo. "
                                             "CÓMO: devolvé la ruta de salida en compare_edits.py.")
        self.assertAlmostEqual(ff.duration(result), 3, delta=0.05,
                               msg="ERROR: se perdió el final de A. POR QUÉ: B es más corto. "
                                   "CÓMO: conservá el eje de A en compare_edits.py.")
        self.assertEqual(identify_sources(result, [0.1, 0.5, 1.2, 1.65, 2.5]),
                         [(0, 440), (0, 880), (2, 880), (2, 440), (0, 440)],
                         "ERROR: cambiaron los colores o las frecuencias del tramo. POR QUÉ: imagen y mezcla "
                         "provienen de ediciones distintas. CÓMO: resolvé cada pista en compare_edits.py.")
        self.assertEqual(json.loads(result.with_suffix(".comparison.json").read_text(encoding="utf-8")), plan,
                         "ERROR: no se conservó el plan exacto. POR QUÉ: después hubo otra revisión. "
                         "CÓMO: guardá el manifest de /revisions/2 junto al MP4.")
        for video_id, color in ((self.first, "red"), (self.second, "blue")):
            self.assertEqual(self.server.fetch_bytes(f"/raw/{video_id}")[2], (self.directory / (color + ".mp4")).read_bytes(),
                             "ERROR: el original cambió. POR QUÉ: la integración solo crea una versión nueva. "
                             "CÓMO: leé los medios con GET en compare_edits.py.")

    def assert_unpublished(self):
        self.assertFalse(self.output.exists() or self.output.with_suffix(".comparison.json").exists(),
                         "ERROR: se publicó un resultado incompleto. POR QUÉ: parece una versión entregable. "
                         "CÓMO: prepará y verificá ambos archivos en un directorio temporal en compare_edits.py.")

    def test_refuses_to_flatten_incompatible_layers(self):
        self.save(0.25, 1.75, {"framing": "base", "text": "alternative"})
        with self.assertRaisesRegex(ValueError, "proyecto editable",
                                    msg="ERROR: se fingió una combinación de capas. POR QUÉ: el texto ya está impreso. "
                                        "CÓMO: rechazá planes layers antes del render en compare_edits.py."):
            self.render(1)
        self.assert_unpublished()

    def test_requires_an_mp4_destination_and_a_real_pair_and_revision(self):
        self.save(0.25, 1, {"mix": "alternative"})
        for index, (first, second, revision, suffix, reason) in enumerate([
            (self.first, self.second, 1, ".wav", "MP4"),
            (self.first, "otra", 1, ".mp4", "ediciones"),
            (self.first, self.first, 1, ".mp4", "ediciones"),
            (self.first, self.second, 0, ".mp4", "revisión"),
        ]):
            with self.subTest(first=first, second=second, revision=revision, suffix=suffix):
                with self.assertRaisesRegex(ValueError, reason, msg="ERROR: se tomó un pedido inválido. "
                                            "POR QUÉ: un MP4 debe nombrar las dos ediciones y la revisión. "
                                            "CÓMO: validá los parámetros de render_comparison en compare_edits.py."):
                    target = self.directory / f"input-{index}{suffix}"
                    render_comparison(first, second, revision, target, base_url=self.url)

    def test_stops_with_the_revision_and_reason_if_the_file_was_replaced(self):
        self.save(0.25, 1.75, {"mix": "alternative"})
        self.send_bytes(self.second, (self.directory / "red.mp4").read_bytes())
        with self.assertRaisesRegex(RuntimeError, r"revisión 1.*409.*Cambió",
                                    msg="ERROR: no llegó el motivo del rechazo. POR QUÉ: el agente debe volver a "
                                        "elegir las versiones. CÓMO: incluí el status de Reloop en compare_edits.py."):
            self.render(1)
        self.assert_unpublished()

    def test_rejects_an_occupied_destination_before_contacting_the_server(self):
        for index, suffix in enumerate((".mp4", ".comparison.json")):
            self.output = self.directory / f"existing-{index}.mp4"
            path = self.output.with_suffix(suffix)
            with self.subTest(path=path):
                path.write_bytes(b"existing")
                with self.assertRaisesRegex(FileExistsError, "otra versión",
                                            msg="ERROR: el render empezó con la ruta ocupada. POR QUÉ: las versiones "
                                                "son únicas. CÓMO: comprobá las dos rutas en compare_edits.py."):
                    self.render(1)
                self.assertEqual(path.read_bytes(), b"existing",
                                 "ERROR: cambió la versión existente. POR QUÉ: es el original. "
                                 "CÓMO: publicá la versión integrada sin sobrescribir en compare_edits.py.")

    def test_refuses_missing_audio_in_the_selected_mix(self):
        silent = self.directory / "silent.mp4"
        subprocess.run([ff.ffmpeg(), "-v", "error", "-i", self.directory / "blue.mp4", "-an", "-c:v", "copy", silent],
                       check=True, timeout=30)
        self.send_bytes(self.second, silent.read_bytes())
        self.save(0.25, 1.75, {"mix": "alternative"})
        with self.assertRaisesRegex(ValueError, "audio.*B",
                                    msg="ERROR: no se detectó que B no tiene sonido. POR QUÉ: se pidió su mezcla. "
                                        "CÓMO: leé las pistas con ffprobe en compare_edits.py."):
            self.render(1)
        self.assert_unpublished()

    def test_rejects_mismatched_formats_instead_of_compositing_a_smaller_picture(self):
        scaled = self.directory / "scaled.mp4"
        subprocess.run([ff.ffmpeg(), "-v", "error", "-i", self.directory / "blue.mp4", "-vf", "scale=48:72",
                        "-c:v", "libx264", "-c:a", "copy", scaled], check=True, timeout=30)
        self.send_bytes(self.second, scaled.read_bytes())
        self.save(0.25, 1.75, PICTURE)
        with self.assertRaisesRegex(ValueError, "tamaño.*proyecto editable",
                                    msg="ERROR: se superpusieron imágenes de distinto tamaño. POR QUÉ: cambia el "
                                        "encuadre. CÓMO: validá las dimensiones de A y B en compare_edits.py."):
            self.render(1)
        self.assert_unpublished()

    def test_preserves_the_encoded_image_when_only_the_audio_changes(self):
        self.save(0.25, 1.75, {"mix": "alternative"})
        only_sound = self.render(1)
        self.assertEqual(stream(only_sound, "v", "h264"), stream(self.directory / "red.mp4", "v", "h264"),
                         "ERROR: se recomprimió la imagen. POR QUÉ: el pedido solo cambia la mezcla. "
                         "CÓMO: copiá el H.264 original si la imagen de A no cambia en compare_edits.py.")

    def test_preserves_the_encoded_audio_when_only_the_image_changes(self):
        self.save(0.25, 1.75, {**PICTURE, "mix": "base"})
        only_picture = self.render(1)
        self.assertEqual(stream(only_picture, "a", "adts"), stream(self.directory / "red.mp4", "a", "adts"),
                         "ERROR: se recomprimió la mezcla. POR QUÉ: solo cambia la imagen. "
                         "CÓMO: copiá el AAC original si la mezcla de A no cambia en compare_edits.py.")

    def test_checks_the_actual_duration_before_rendering(self):
        short = self.directory / "short.mp4"
        make_source(short, "blue", 880, 1)
        self.send_bytes(self.second, short.read_bytes())
        self.save(0.25, 1.75, {"mix": "alternative"})
        with self.assertRaisesRegex(ValueError, "duración.*B",
                                    msg="ERROR: se integró un tramo inexistente. POR QUÉ: la duración declarada de B "
                                        "excede la real. CÓMO: usá la medición de ffprobe en compare_edits.py."):
            self.render(1)
        self.assert_unpublished()

    def test_explicitly_keeps_a_silent_base_while_taking_the_other_picture(self):
        silent = self.directory / "silent-base.mp4"
        subprocess.run([ff.ffmpeg(), "-v", "error", "-i", self.directory / "red.mp4", "-an", "-c:v", "copy", silent],
                       check=True, timeout=30)
        self.send_bytes(self.first, silent.read_bytes())
        self.save(0.25, 1.75, {**PICTURE, "mix": "base"})
        output = self.render(1)
        streams = subprocess.check_output([ff.ffprobe(), "-v", "error", "-show_entries", "stream=codec_type",
                                           "-of", "csv=p=0", output], timeout=30)
        self.assertEqual(streams.strip(), b"video", "ERROR: no se conservó el silencio de A. POR QUÉ: se eligió su "
                                                   "mezcla sin pista. CÓMO: revisá _compatible en compare_edits.py.")

    def test_combines_silent_pictures_without_inventing_an_audio_track(self):
        for video_id, color in ((self.first, "red"), (self.second, "blue")):
            silent = self.directory / f"silent-{color}.mp4"
            subprocess.run([ff.ffmpeg(), "-v", "error", "-i", self.directory / (color + ".mp4"),
                            "-an", "-c:v", "copy", silent], check=True, timeout=30)
            self.send_bytes(video_id, silent.read_bytes())
        self.save(0.25, 1.75, PICTURE)
        silent = self.render(1)
        streams = subprocess.check_output([ff.ffprobe(), "-v", "error", "-show_entries", "stream=codec_type",
                                            "-of", "csv=p=0", silent], timeout=30)
        self.assertEqual(streams.strip(), b"video", "ERROR: se inventó una mezcla. POR QUÉ: las ediciones no tenían "
                                                   "audio. CÓMO: copiá solo las pistas disponibles en compare_edits.py.")
