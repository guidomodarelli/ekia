"""3D movies: the project's contract, the mix and the command, without a browser."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

import numpy as np

from diagnostics import diagnostic
import ff
from motion import project as projects
from motion import soundtrack

TOOLS = Path(__file__).resolve().parents[1]


class MotionCase(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)

    def movie(self, **settings):
        project = projects.create(self.folder / "reel") if not (self.folder / "reel").exists() else self.folder / "reel"
        (project / "movie.json").write_text(json.dumps(settings), encoding="utf-8")
        return project

    def tone(self, seconds, volume="0.1"):
        path = self.folder / "voice.wav"
        subprocess.run([ff.ffmpeg(), "-v", "error", "-y", "-f", "lavfi", "-i", f"sine=220:duration={seconds}", "-af", f"volume={volume}", str(path)],
                       check=True)
        return str(path)


class ProjectTests(MotionCase):
    def test_a_new_project_loads_and_never_replaces_another(self):
        folder = projects.create(self.folder / "reel")
        project = projects.load(folder)
        self.assertEqual(project.duration, 6, msg=diagnostic(
                         "el proyecto nuevo no dura lo que dice la plantilla.", "la guía muestra esa duración.",
                         "compará tools/motion/template/movie.json con load en tools/motion/project.py."))
        self.assertEqual([sound.kind for sound in project.sounds], ["block"], msg=diagnostic(
                         "el proyecto nuevo no trae su sonido de ejemplo.", "es la muestra de cómo se escriben.",
                         "revisá sounds en tools/motion/template/movie.json."))
        with self.assertRaisesRegex(projects.ProjectError, "ya existe", msg=diagnostic(
                                    "crear un proyecto reemplazó a otro.", "la persona pierde su película.",
                                    "revisá create en tools/motion/project.py.")):
            projects.create(folder)

    def test_each_mistake_says_what_to_fix(self):
        for settings, expected in (
            ({}, "duration"), ({"duration": 0}, "duration"), ({"duration": True}, "duration"),
            ({"duration": 5, "fps": 60}, "no existe fps"), ({"duration": 5, "voice": "falta.mp3"}, "no encuentro la voz"),
            ({"duration": 5, "sounds": {}}, "lista"), ({"duration": 5, "sounds": [{"kind": "boom", "time": 1}]}, "uno de slam"),
            ({"duration": 5, "sounds": [{"kind": "slam", "time": 1, "pitch": 90}]}, "no admite pitch"),
            ({"duration": 5, "sounds": [{"kind": "slam", "time": 5}]}, "entre 0 y 5"), ({"duration": 5, "sounds": [{"kind": "slam"}]}, "«time»"),
            ({"duration": 5, "sounds": [{"kind": "slam", "time": 1, "pan": 2}]}, "«pan»"),
            ({"duration": 5, "sounds": [{"kind": "ring", "time": 1, "duration": 0}]}, "mayor que cero"),
        ):
            with self.subTest(settings), self.assertRaisesRegex(projects.ProjectError, expected, msg=diagnostic(
                                                                "un dato inválido no dijo qué corregir.", "el error aparecería recién al dibujar.",
                                                                "revisá las validaciones de tools/motion/project.py.")):
                projects.load(self.movie(**settings))

    def test_a_folder_without_a_movie_names_the_missing_file(self):
        with self.assertRaisesRegex(projects.ProjectError, "movie.tsx", msg=diagnostic(
                                    "una carpeta sin película no nombró el archivo que falta.", "la persona no sabe qué crear.",
                                    "revisá load en tools/motion/project.py.")):
            projects.load(self.folder)


class SoundtrackTests(MotionCase):
    def test_every_sound_is_audible_and_finite(self):
        for name, kind in soundtrack.SOUNDS.items():
            with self.subTest(name):
                samples = kind.make(np.random.default_rng(1))
                self.assertTrue(np.isfinite(samples).all(), msg=diagnostic(
                                "un sonido tiene muestras inválidas.", "arruinan toda la mezcla.",
                                "revisá su función en SOUNDS, tools/motion/soundtrack.py."))
                self.assertGreater(np.abs(samples).max(), .01, msg=diagnostic(
                                   "un sonido casi no se oye.", "el golpe de la imagen queda mudo.",
                                   "revisá su nivel en SOUNDS, tools/motion/soundtrack.py."))

    def test_a_block_touches_when_the_movie_says_and_on_its_side(self):
        project = projects.load(self.movie(duration=2, sounds=[{"kind": "block", "time": 1, "pan": 1}]))
        track = soundtrack.mix(project)
        first = np.flatnonzero(np.abs(track[:, 1]) > .01)[0] / soundtrack.RATE
        self.assertAlmostEqual(first, 1, delta=0.01, msg=diagnostic(
                               "el sonido no cae en el segundo pedido.", "queda corrido de la imagen.",
                               "revisá el contacto del sonido en mix, tools/motion/soundtrack.py."))
        self.assertLess(np.abs(track[:, 0]).max(), 1e-6, msg=diagnostic(
                        "un sonido de un lado se oye en el otro.", "no acompaña el lugar de la imagen.",
                        "revisá pan en mix, tools/motion/soundtrack.py."))

    def test_a_sound_at_the_very_start_keeps_its_contact_in_place(self):
        project = projects.load(self.movie(duration=1, sounds=[{"kind": "slam", "time": 0}]))
        self.assertGreater(np.abs(soundtrack.mix(project)[:int(.05 * soundtrack.RATE)]).max(), .1, msg=diagnostic(
                           "un golpe en el segundo 0 perdió su contacto.", "la primera imagen queda muda.",
                           "revisá en mix, tools/motion/soundtrack.py, lo que empieza antes de 0."))

    def test_the_mix_reaches_the_level_of_social_networks(self):
        for volume in ("0.02", "0.6"):
            with self.subTest(volume):
                project = projects.load(self.movie(duration=5, voice=self.tone(4, volume), sounds=[{"kind": "slam", "time": 2}]))
                soundtrack.write(project, self.folder / "mix.wav")
                self.assertAlmostEqual(soundtrack.measured_lufs(self.folder / "mix.wav"), soundtrack.TARGET_LUFS, delta=0.15, msg=diagnostic(
                                       "la mezcla no llega al volumen de las redes.", "suena más baja o más fuerte que los demás reels.",
                                       "revisá write en tools/motion/soundtrack.py."))
                self.assertAlmostEqual(ff.duration(str(self.folder / "mix.wav")), 5, delta=0.01, msg=diagnostic(
                                       "la mezcla no dura lo que la película.", "el video termina antes o queda en silencio.",
                                       "revisá write en tools/motion/soundtrack.py."))

    def test_a_voice_that_does_not_fit_or_is_silent_is_an_error(self):
        with self.assertRaisesRegex(soundtrack.SoundtrackError, "3.00 s y la película 2 s", msg=diagnostic(
                                    "se aceptó una voz más larga que la película.", "se corta la última palabra.",
                                    "revisá mix en tools/motion/soundtrack.py.")):
            soundtrack.mix(projects.load(self.movie(duration=2, voice=self.tone(3))))
        with self.assertRaisesRegex(soundtrack.SoundtrackError, "no tiene sonido", msg=diagnostic(
                                    "se aceptó una voz sin sonido.", "el reel sale mudo.",
                                    "revisá mix en tools/motion/soundtrack.py.")):
            soundtrack.mix(projects.load(self.movie(duration=4, voice=self.tone(3, "0"))))


class CommandTests(MotionCase):
    def run_command(self, *arguments):
        return subprocess.run([sys.executable, str(TOOLS / "reel_3d.py"), *map(str, arguments)], stdin=subprocess.DEVNULL, capture_output=True,
                              text=True, encoding="utf-8", timeout=60)

    def test_only_the_path_goes_to_stdout(self):
        result = self.run_command("new", self.folder / "reel")
        self.assertEqual(result.returncode, 0, msg=diagnostic(
                         "reel_3d.py new falló.", "es el primer paso de cada película.",
                         "corré python tools/reel_3d.py new <carpeta>. ") + result.stderr)
        self.assertEqual(result.stdout.strip(), str((self.folder / "reel").resolve()), msg=diagnostic(
                         "stdout no trae solo la ruta.", "un script no la puede usar.",
                         "mandá los mensajes a stderr en tools/reel_3d.py."))
        self.assertNotIn("\x1b", result.stdout + result.stderr, msg=diagnostic(
                         "la salida sin terminal lleva escapes.", "ensucian los logs y los scripts.",
                         "revisá los colores de tools/reel_3d.py."))

    def test_wrong_usage_exits_with_2_and_leaves_stdout_empty(self):
        project = projects.create(self.folder / "reel")
        busy = self.folder / "busy.mp4"
        busy.write_bytes(b"mine")
        for arguments in ((), ("render", project), ("stills", project), ("stills", project, "--at", "one"), ("render", project, "-o", "reel.mov"),
                          ("render", project, "-o", busy), ("render", project, "-o", "reel.mp4", "--samples", "0"), ("render", project, "--out", "reel.mp4")):
            with self.subTest(arguments):
                result = self.run_command(*arguments)
                self.assertEqual((result.returncode, result.stdout), (2, ""), msg=diagnostic(
                                 "un uso incorrecto no salió con 2 o escribió en stdout.", "un script no lo distingue de un render fallido.",
                                 "revisá los argumentos en tools/reel_3d.py. ") + result.stderr)
        self.assertEqual(busy.read_bytes(), b"mine", msg=diagnostic(
                         "se tocó un video que ya existía.", "sin --force no se reemplaza nada.",
                         "revisá --force en tools/reel_3d.py."))

    def test_a_broken_project_exits_with_1_and_no_trace(self):
        result = self.run_command("render", self.folder, "-o", self.folder / "reel.mp4")
        self.assertEqual((result.returncode, result.stdout), (1, ""), msg=diagnostic(
                         "un proyecto roto no salió con 1 o escribió en stdout.", "quien lo llama lo toma por bueno.",
                         "revisá main en tools/reel_3d.py. ") + result.stderr)
        self.assertIn("movie.tsx", result.stderr, msg=diagnostic(
                      "el error no nombra el archivo que falta.", "la persona no sabe qué crear.",
                      "revisá load en tools/motion/project.py."))
        self.assertNotIn("Traceback", result.stderr, msg=diagnostic(
                         "se mostró el rastro interno de Python.", "la persona no sabe qué hacer con eso.",
                         "atrapá el error del motor en main, tools/reel_3d.py."))


if __name__ == "__main__":
    unittest.main()
