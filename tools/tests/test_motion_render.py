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
        self.assertTrue(renderer.gpu)
        again, _ = rendering.stills(project, [5, 1.6], self.folder / "b", FEW_SAMPLES)
        for first, second in zip(paths, reversed(again)):
            self.assertEqual(first.name, second.name)
            pictures = [np.asarray(Image.open(path), dtype=int) for path in (first, second)]
            self.assertEqual(pictures[0].shape, (rendering.HEIGHT, rendering.WIDTH, 3))
            self.assertLessEqual(np.abs(pictures[0] - pictures[1]).max(), 2)
        hook = np.asarray(Image.open(paths[0]), dtype=int)
        orange = (hook[..., 0] > 200) & (hook[..., 2] < 90)
        rows = np.flatnonzero(orange.any(axis=1))
        self.assertGreater(orange.sum(), 20_000, "ERROR: falta el texto naranja del gancho.")
        self.assertTrue(500 < rows.mean() < 1100, "ERROR: el cuadro salió dado vuelta o corrido.")

    def test_subtitles_stay_clear_of_the_interface_of_instagram(self):
        (self.project / "movie.tsx").write_text(
            'export default { scenes: null, subtitles: [[0, 1, "una línea con todo el ancho\\nque se puede usar para leer"]] };', encoding="utf-8")
        paths, _ = rendering.stills(self.set_duration(1), [.5], self.folder / "a", FEW_SAMPLES)
        rows, columns = np.nonzero(np.asarray(Image.open(paths[0]).convert("L")) > 150)
        self.assertGreater(len(rows), 5_000, "ERROR: falta el subtítulo.")
        self.assertGreaterEqual(columns.min(), 130, "ERROR: el subtítulo toca el margen que recorta el teléfono.")
        self.assertLessEqual(columns.max(), 845, "ERROR: los íconos de Instagram tapan el subtítulo.")
        self.assertLessEqual(rows.max(), 1460, "ERROR: el nombre de usuario de Instagram tapa el subtítulo.")

    def test_the_video_is_ready_for_social_networks(self):
        project = self.set_duration(.2, sounds=[{"kind": "block", "time": .05}])
        output, seen = self.folder / "reel.mp4", []
        rendering.video(project, output, FEW_SAMPLES, lambda done, total: seen.append((done, total)))
        self.assertEqual(seen, [(frame, 6) for frame in range(1, 7)])
        report = json.loads(subprocess.run([ff.ffprobe(), "-v", "error", "-count_frames", "-show_streams", "-of", "json", str(output)],
                                           check=True, capture_output=True, text=True).stdout)
        video, audio = report["streams"]
        self.assertEqual([video[name] for name in ("width", "height", "pix_fmt", "r_frame_rate", "nb_read_frames", "color_space", "color_range")],
                         [1080, 1920, "yuv420p", "30/1", "6", "bt709", "tv"])
        self.assertEqual((audio["codec_name"], audio["sample_rate"]), ("aac", "48000"))
        self.assertEqual([path.name for path in self.folder.iterdir() if "partial" in path.name], [])

    def test_a_movie_that_does_not_compile_or_breaks_leaves_the_previous_video(self):
        output = self.folder / "reel.mp4"
        output.write_bytes(b"previous")
        for source, expected in (("export default {", "no se pudo compilar"), ('throw new Error("se rompió"); export default { scenes: null };', "se rompió")):
            with self.subTest(expected):
                (self.project / "movie.tsx").write_text(source, encoding="utf-8")
                with self.assertRaisesRegex(rendering.RenderError, expected):
                    rendering.video(self.set_duration(.1), output, FEW_SAMPLES)
                self.assertEqual(output.read_bytes(), b"previous")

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
        self.assertEqual(process.returncode, 1, messages)
        self.assertIn("se rompió a mitad", messages)
        self.assertEqual(list(self.folder.glob("*reel*.mp4")), [])

    def test_a_subtitle_that_does_not_fit_is_told_before_drawing(self):
        (self.project / "movie.tsx").write_text(
            f'export default {{ scenes: null, subtitles: [[0.9, 1, "{"palabra " * 8}"]] }};', encoding="utf-8")
        seen = []
        with self.assertRaisesRegex(rendering.RenderError, "Cortá la línea"):
            rendering.video(self.set_duration(1), self.folder / "reel.mp4", 1, lambda done, total: seen.append(done))
        self.assertEqual(seen, [])

    def test_an_instant_outside_the_movie_is_an_error(self):
        with self.assertRaisesRegex(rendering.RenderError, "no existe el segundo 9"):
            rendering.stills(projects.load(self.project), [9], self.folder / "a")


if __name__ == "__main__":
    unittest.main()
