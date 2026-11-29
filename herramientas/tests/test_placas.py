"""Tests for placas.video_frame: the frame that backs a carousel or story card («segundo» in the config).

It used to live in youtube.py; it moved here when the YouTube toolkit was removed. Run with the kit's Python:
python -m unittest discover -s herramientas/tests
"""
import os
import shutil
import subprocess
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import ff
import placas

VIDEO_SIZE = (320, 180)


def ffmpeg_missing_reason():
    """Why these tests cannot run here, or None when the kit's ffmpeg is installed."""
    return None if os.path.exists(ff.ffmpeg()) or shutil.which(ff.ffmpeg()) else f"falta ffmpeg en {ff.ffmpeg()}"


@unittest.skipIf(ffmpeg_missing_reason(), ffmpeg_missing_reason() or "")
class FrameTests(unittest.TestCase):
    def setUp(self):
        self.workspace = tempfile.mkdtemp(prefix="ekia-placas-test-")
        self.addCleanup(shutil.rmtree, self.workspace, ignore_errors=True)
        self.video = os.path.join(self.workspace, "rojo.mp4")
        width, height = VIDEO_SIZE
        subprocess.run([ff.ffmpeg(), "-v", "error", "-y", "-f", "lavfi", "-i", f"color=c=red:s={width}x{height}:d=2:r=25",
                        "-pix_fmt", "yuv420p", self.video], check=True, capture_output=True)

    def test_takes_the_frame_at_that_second_with_the_video_size(self):
        frame = placas.video_frame(self.video, 1.0)
        self.assertEqual(frame.size, VIDEO_SIZE)
        red, green, blue = frame.getpixel((VIDEO_SIZE[0] // 2, VIDEO_SIZE[1] // 2))
        self.assertGreater(red, 200)
        self.assertLess(max(green, blue), 60)

    def test_a_second_past_the_end_falls_back_to_an_earlier_frame(self):
        frame = placas.video_frame(self.video, 60.0)
        self.assertEqual(frame.size, VIDEO_SIZE)

    def test_an_unreadable_video_gives_a_black_frame(self):
        frame = placas.video_frame(os.path.join(self.workspace, "no-existe.mp4"), 1.0)
        self.assertEqual(frame.size, placas.EMPTY_FRAME_SIZE)
        self.assertEqual(frame.getpixel((0, 0)), (0, 0, 0))


if __name__ == "__main__":
    unittest.main()
