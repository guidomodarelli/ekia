"""Source-time samples for visual planning and review."""
import io
import math
import subprocess

from PIL import Image

import ff

SAMPLE_COUNT = 12
LONG_SIDE_PIXELS = 320
GUTTER_PIXELS = 2
JPEG_QUALITY = 92
# Seek to the preceding keyframe. With round=up, frame zero samples the picture
# already on screen instead of anticipating the next one at a cut. Extend the
# final picture by a frame so the same rule applies during its display interval.
FRAME_FILTER = (
    "tpad=stop_mode=clone:stop=1,fps=1000:start_time=0:round=up,"
    f"scale=w='min({LONG_SIDE_PIXELS},round({LONG_SIDE_PIXELS}*dar))':"
    f"h='min({LONG_SIDE_PIXELS},round({LONG_SIDE_PIXELS}/dar))',setsar=1"
)


def _frame(video, seconds):
    command = [ff.ffmpeg(), "-nostdin", "-v", "error", "-xerror", "-noaccurate_seek", "-ss", f"{seconds:.6f}",
               "-i", str(video), "-map", "0:v:0", "-frames:v", "1", "-vf", FRAME_FILTER,
               "-pix_fmt", "rgb24", "-c:v", "png", "-f", "image2pipe", "-"]
    try:
        data = subprocess.check_output(command, stderr=subprocess.PIPE)
        with Image.open(io.BytesIO(data)) as picture:
            return picture.convert("RGB")
    except (subprocess.CalledProcessError, OSError) as error:
        raise RuntimeError(f"No pude leer el cuadro de {seconds:.3f} s. Revisá la pista de video y su duración "
                           "con ffprobe -show_streams.") from error


def contact_sheet(video, duration, *, times=None):
    """Return a chronological JPEG of the selected instants, or twelve uniformly spaced samples."""
    if not math.isfinite(duration) or duration <= 0:
        raise ValueError("La duración del video debe ser positiva y finita.")
    samples = ([(index + 0.5) * duration / SAMPLE_COUNT for index in range(SAMPLE_COUNT)]
               if times is None else sorted(times))
    if not samples or not all(0 <= value < duration for value in samples):
        raise ValueError("Indicá uno o más instantes desde cero y antes del final del video.")
    pictures = [_frame(video, seconds) for seconds in samples]
    width, height = pictures[0].size
    columns = min(len(samples), 4 if width <= height else 3)
    rows = math.ceil(len(samples) / columns)
    canvas = Image.new("RGB", (columns * (width + GUTTER_PIXELS) - GUTTER_PIXELS,
                               rows * (height + GUTTER_PIXELS) - GUTTER_PIXELS))
    for index, picture in enumerate(pictures):
        row, column = divmod(index, columns)
        canvas.paste(picture, (column * (width + GUTTER_PIXELS), row * (height + GUTTER_PIXELS)))
    result = io.BytesIO()
    canvas.save(result, format="JPEG", quality=JPEG_QUALITY)
    return result.getvalue()
