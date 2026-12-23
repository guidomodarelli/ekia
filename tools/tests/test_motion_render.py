"""3D movies drawn for real: Chromium, WebGL and ffmpeg."""
import json
import os
from pathlib import Path
import signal
import subprocess
import sys
import tempfile
import unittest

import numpy as np
from PIL import Image

from diagnostics import diagnostic
import ff
from motion import project as projects
from motion import rendering

MISSING = rendering.missing_reason()
#: Enough to see the picture; the finished look needs more.
FEW_SAMPLES = 2
#: Seconds that a movie of 30 frames that breaks has to say so.
HALFWAY_TIMEOUT = 45
TOOLS = Path(__file__).resolve().parents[1]


@unittest.skipIf(MISSING, f"motor 3D: {MISSING}")
class MotionRenderTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        self.project = projects.create(self.folder / "un reel")

    def set_duration(self, duration, **settings):
        (self.project / "movie.json").write_text(json.dumps({"duration": duration, **settings}), encoding="utf-8")
        return projects.load(self.project)

    def test_stills_show_the_movie_and_do_not_depend_on_their_order(self):
        project = projects.load(self.project)
        paths, renderer = rendering.stills(project, [1.6, 5], self.folder / "a", FEW_SAMPLES)
        self.assertTrue(renderer.gpu, msg=diagnostic(
                        "el render no usó la placa de video.", "por software un reel tarda horas.",
                        "revisá los argumentos de Chromium en tools/motion/render.mjs."))
        again, _ = rendering.stills(project, [5, 1.6], self.folder / "b", FEW_SAMPLES)
        for first, second in zip(paths, reversed(again)):
            self.assertEqual(first.name, second.name, msg=diagnostic(
                             "los cuadros no salieron con el nombre de su instante.", "quien los pide no sabe cuál es cuál.",
                             "revisá stills en tools/motion/rendering.py."))
            pictures = [np.asarray(Image.open(path), dtype=int) for path in (first, second)]
            self.assertEqual(pictures[0].shape, (rendering.HEIGHT, rendering.WIDTH, 3), msg=diagnostic(
                             "el cuadro no mide 1080×1920 en color.", "Instagram recorta o achica otro tamaño.",
                             "revisá RAW_INPUT y UPRIGHT en tools/motion/rendering.py."))
            self.assertLessEqual(np.abs(pictures[0] - pictures[1]).max(), 2, msg=diagnostic(
                                 "el mismo instante cambia según el orden en que se dibuja.", "la película tiene que depender solo del tiempo.",
                                 "buscá estado que quede entre cuadros en tools/motion/library/ekia-motion/."))
        hook = np.asarray(Image.open(paths[0]), dtype=int)
        orange = (hook[..., 0] > 200) & (hook[..., 2] < 90)
        rows = np.flatnonzero(orange.any(axis=1))
        self.assertGreater(orange.sum(), 20_000, msg=diagnostic(
                           "falta el texto naranja del gancho.", "el reel sale sin su primera frase.",
                           "revisá tools/motion/template/movie.tsx y los textos de tools/motion/library/ekia-motion/."))
        self.assertTrue(500 < rows.mean() < 1100, msg=diagnostic(
                        "el cuadro salió dado vuelta o corrido.", "WebGL entrega las filas de abajo hacia arriba.",
                        "revisá UPRIGHT en tools/motion/rendering.py."))

    def test_subtitles_stay_clear_of_the_interface_of_instagram(self):
        (self.project / "movie.tsx").write_text(
            'export default { scenes: null, subtitles: [[0, 1, "una línea con todo el ancho\\nque se puede usar para leer"]] };', encoding="utf-8")
        paths, _ = rendering.stills(self.set_duration(1), [.5], self.folder / "a", FEW_SAMPLES)
        rows, columns = np.nonzero(np.asarray(Image.open(paths[0]).convert("L")) > 150)
        self.assertGreater(len(rows), 5_000, msg=diagnostic(
                           "falta el subtítulo.", "la mayoría mira los reels sin sonido.",
                           "revisá drawCaption en tools/motion/library/ekia-motion/overlay.ts."))
        self.assertGreaterEqual(columns.min(), 130, msg=diagnostic(
                                "el subtítulo toca el margen que recorta el teléfono.", "se pierden letras.",
                                "revisá CAPTION_LEFT en tools/motion/library/ekia-motion/overlay.ts."))
        self.assertLessEqual(columns.max(), 845, msg=diagnostic(
                             "los íconos de Instagram tapan el subtítulo.", "no se puede leer.",
                             "revisá CAPTION_RIGHT en tools/motion/library/ekia-motion/overlay.ts."))
        self.assertLessEqual(rows.max(), 1460, msg=diagnostic(
                             "el nombre de usuario de Instagram tapa el subtítulo.", "no se puede leer.",
                             "revisá CAPTION_BOTTOM en tools/motion/library/ekia-motion/overlay.ts."))

    def test_larger_subtitles_grow_and_stay_clear_of_the_interface_of_instagram(self):
        heights = {}
        for size in (52, 78):
            (self.project / "movie.tsx").write_text(
                f'export default {{ scenes: null, subtitles: [[0, 1, "tenés que\\ntrabajar"]], captionSize: {size} }};', encoding="utf-8")
            paths, _ = rendering.stills(self.set_duration(1), [.5], self.folder / str(size), FEW_SAMPLES)
            rows, columns = np.nonzero(np.asarray(Image.open(paths[0]).convert("L")) > 150)
            heights[size] = rows.max() - rows.min()
            self.assertTrue(rows.max() <= 1460 and columns.min() >= 130 and columns.max() <= 845, msg=diagnostic(
                            "el subtítulo sale de la zona libre de Instagram.", "la interfaz lo tapa.",
                            "revisá CAPTION_BOTTOM en tools/motion/library/ekia-motion/overlay.ts."))
        self.assertGreater(heights[78], heights[52] * 1.35, msg=diagnostic(
                           "captionSize no agranda el subtítulo.", "en el teléfono no se llega a leer.",
                           "revisá captionSize en tools/motion/library/ekia-motion/overlay.ts."))

    def test_the_soft_band_keeps_the_scene_visible_below_the_subtitles(self):
        bottoms = {}
        for style in ("solid", "soft"):
            (self.project / "movie.tsx").write_text(f"""import {{ Shot }} from "ekia-motion";
                const Wall = () => <Shot span={{[0, 1]}} camera={{() => ({{ position: [0, 0, 5], look: [0, 0, 0], aperture: 0 }})}}>
                  <mesh position={{[0, 0, -1]}}><planeGeometry args={{[60, 60]}} /><meshBasicMaterial color="#ffffff" /></mesh></Shot>;
                export default {{ scenes: <Wall />, subtitles: [[0, 1, "hola"]], band: "{style}" }};""", encoding="utf-8")
            paths, _ = rendering.stills(self.set_duration(1), [.5], self.folder / style, FEW_SAMPLES)
            bottoms[style] = np.asarray(Image.open(paths[0]).convert("L"), dtype=int)[1600:1850, 200:800].mean()
        self.assertGreater(bottoms["soft"], bottoms["solid"] + 20, msg=diagnostic(
                           "la franja suave tapa la escena igual que la negra.", "un tercio de la pantalla queda vacío.",
                           "revisá BANDS en tools/motion/library/ekia-motion/overlay.ts."))

    def test_the_video_is_ready_for_social_networks(self):
        project = self.set_duration(.2, sounds=[{"kind": "block", "time": .05}])
        output, seen = self.folder / "reel.mp4", []
        rendering.video(project, output, FEW_SAMPLES, lambda done, total: seen.append((done, total)))
        self.assertEqual(seen, [(frame, 6) for frame in range(1, 7)], msg=diagnostic(
                         "el avance no contó cada cuadro una vez.", "la persona no sabe cuánto falta.",
                         "revisá on_progress en tools/motion/rendering.py y los eventos de render.mjs."))
        report = json.loads(subprocess.run([ff.ffprobe(), "-v", "error", "-count_frames", "-show_streams", "-of", "json", str(output)],
                                           check=True, capture_output=True, text=True).stdout)
        video, audio = report["streams"]
        self.assertEqual([video[name] for name in ("width", "height", "pix_fmt", "r_frame_rate", "nb_read_frames", "color_space", "color_range")],
                         [1080, 1920, "yuv420p", "30/1", "6", "bt709", "tv"], msg=diagnostic(
                         "el video no tiene el formato de las redes.", "se rechaza o cambia de color al subirlo.",
                         "revisá VIDEO y BT709 en tools/motion/rendering.py."))
        self.assertEqual((audio["codec_name"], audio["sample_rate"]), ("aac", "48000"), msg=diagnostic(
                         "el sonido no es AAC a 48 kHz.", "algunas redes lo rechazan.",
                         "revisá AUDIO en tools/motion/rendering.py."))
        self.assertEqual([path.name for path in self.folder.iterdir() if "partial" in path.name], [], msg=diagnostic(
                         "quedó un video parcial en la carpeta.", "se puede confundir con el terminado.",
                         "revisá el finally de video en tools/motion/rendering.py."))

    def test_a_movie_that_does_not_compile_or_breaks_leaves_the_previous_video(self):
        output = self.folder / "reel.mp4"
        output.write_bytes(b"previous")
        for source, expected in (("export default {", "no se pudo compilar"), ('throw new Error("se rompió"); export default { scenes: null };', "se rompió")):
            with self.subTest(expected):
                (self.project / "movie.tsx").write_text(source, encoding="utf-8")
                with self.assertRaisesRegex(rendering.RenderError, expected, msg=diagnostic(
                                            "una película rota no dijo qué falló.", "sin el motivo no se puede corregir.",
                                            "revisá build_page y run en tools/motion/rendering.py.")):
                    rendering.video(self.set_duration(.1), output, FEW_SAMPLES)
                self.assertEqual(output.read_bytes(), b"previous", msg=diagnostic(
                                 "un render fallido tocó el video anterior.", "la persona pierde su última versión.",
                                 "publicá con os.replace solo al terminar, en tools/motion/rendering.py."))

    def test_a_movie_that_breaks_halfway_ends_with_its_error(self):
        (self.project / "movie.tsx").write_text("""import { useMovie } from "ekia-motion";
            const Broken = () => { useMovie((time) => { if (time > 0.5) throw new Error("se rompió a mitad"); }); return null; };
            export default { scenes: <Broken /> };""", encoding="utf-8")
        self.set_duration(1)
        with subprocess.Popen([sys.executable, str(TOOLS / "reel_3d.py"), "render", str(self.project), "-o", str(self.folder / "reel.mp4"), "--samples", "1"],
                              stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding="utf-8", start_new_session=True) as process:
            try:
                _, messages = process.communicate(timeout=HALFWAY_TIMEOUT)
            except subprocess.TimeoutExpired:
                os.killpg(process.pid, signal.SIGKILL)
                self.fail("ERROR: el render quedó colgado después de un error. POR QUÉ: ffmpeg sigue esperando cuadros. "
                          "CÓMO: revisá encoder.stop en tools/motion/render.mjs.")
        self.assertEqual(process.returncode, 1, msg=diagnostic(
                         "el error a mitad del render no salió con 1.", "quien lo llama lo toma por bueno.",
                         "revisá main en tools/reel_3d.py y encoder.stop en tools/motion/render.mjs. ") + messages)
        self.assertIn("se rompió a mitad", messages, msg=diagnostic(
                      "el mensaje no trae el error de la película.", "sin el motivo no se puede corregir.",
                      "revisá el log que lee run en tools/motion/rendering.py."))
        self.assertEqual(list(self.folder.glob("*reel*.mp4")), [], msg=diagnostic(
                         "un render fallido dejó un video.", "se puede confundir con el terminado.",
                         "revisá el finally de video en tools/motion/rendering.py."))

    def test_a_subtitle_that_does_not_fit_is_told_before_drawing(self):
        (self.project / "movie.tsx").write_text(
            f'export default {{ scenes: null, subtitles: [[0.9, 1, "{"palabra " * 8}"]] }};', encoding="utf-8")
        seen = []
        with self.assertRaisesRegex(rendering.RenderError, "Cortá la línea", msg=diagnostic(
                                    "un subtítulo que no entra no avisó cómo cortarlo.", "saldría fuera de la zona que se ve.",
                                    "revisá createOverlay en tools/motion/library/ekia-motion/overlay.ts.")):
            rendering.video(self.set_duration(1), self.folder / "reel.mp4", 1, lambda done, total: seen.append(done))
        self.assertEqual(seen, [], msg=diagnostic(
                         "se dibujaron cuadros antes de avisar del subtítulo.", "el render tarda minutos y se corta a la mitad.",
                         "validá todos los subtítulos al empezar createOverlay en tools/motion/library/ekia-motion/overlay.ts."))

    def test_a_subtitle_too_tall_for_the_band_is_told_before_drawing(self):
        (self.project / "movie.tsx").write_text(
            'export default { scenes: null, subtitles: [[0, 1, "HOLA\\nHOLA"]], captionSize: 120 };', encoding="utf-8")
        with self.assertRaisesRegex(rendering.RenderError, "captionSize 120", msg=diagnostic(
                                    "un subtítulo más alto que la franja no avisó.", "la primera línea sale cortada en el video.",
                                    "revisá createOverlay en tools/motion/library/ekia-motion/overlay.ts.")):
            rendering.stills(self.set_duration(1), [.5], self.folder / "tall", FEW_SAMPLES)

    def test_an_instant_outside_the_movie_is_an_error(self):
        with self.assertRaisesRegex(rendering.RenderError, "no existe el segundo 9", msg=diagnostic(
                                    "se aceptó un instante que la película no tiene.", "saldría un cuadro que no está en el video.",
                                    "revisá stills en tools/motion/rendering.py.")):
            rendering.stills(projects.load(self.project), [9], self.folder / "a")


if __name__ == "__main__":
    unittest.main()
