"""Compare actual aligned sound during speech, including any processing added after mixing."""
from contextlib import contextmanager
import subprocess

import numpy as np

import ff
from .prosody import PCM, SAMPLE_RATE, SILENCE_DBFS

# Below sqrt(1/2), the aligned part explains less energy than the residual.
MIN_CORRELATION = 2 ** -0.5
MIN_SOURCE_DBFS = -65
MIN_MASKED_DURATION = 0.4
MIN_MASKED_FRACTION = 0.30


@contextmanager
def _mono(path, stop):
    """Match the clock and first-track convention of the vocal observations."""
    params = [ff.ffmpeg(), "-v", "error", "-nostdin", "-xerror", "-i", str(path),
              "-map", "0:a:0", "-af", f"aresample={SAMPLE_RATE}:async=1:first_pts=0,"
              f"atrim=end_sample={stop},apad=whole_len={stop}", "-ac", "1", "-f", "f32le", "-"]
    with subprocess.Popen(params, stdout=subprocess.PIPE) as process:
        yield process.stdout
    if process.returncode:
        raise RuntimeError(f"No pude comparar el audio de {path} (FFmpeg {process.returncode}). "
                           "Verificá la primera pista del archivo con ffprobe.")


def _centered(track, count):
    samples = np.frombuffer(track.read(count * PCM.itemsize), dtype=PCM)
    if len(samples) != count or not np.all(np.isfinite(samples)):
        raise RuntimeError("No se pudo comparar el audio completo. Revisá el corte y el render con FFmpeg.")
    return samples - samples.mean()


def compare_speech(source, video, words):
    """Return a confirmed dropout or sustained loss of the original waveform with its first measured time."""
    stop = round(words[-1]["end"] * SAMPLE_RATE)
    tested = buried = position = 0
    first_buried = None
    lost_word = None
    with _mono(source, stop) as original, _mono(video, stop) as output:
        for word in words:
            start, end = (round(word[key] * SAMPLE_RATE) for key in ("start", "end"))
            while position < start:
                skip = min(start - position, SAMPLE_RATE)
                original.read(skip * PCM.itemsize)
                output.read(skip * PCM.itemsize)
                position += skip
            position = end
            count = end - start
            if count < 1:
                continue
            before = _centered(original, count)
            after = _centered(output, count)
            before_norm = np.linalg.norm(before)
            if before_norm < np.sqrt(count) * 10 ** (MIN_SOURCE_DBFS / 20):
                continue
            tested += count
            after_norm = np.linalg.norm(after)
            if after_norm < np.sqrt(count) * 10 ** (SILENCE_DBFS / 20):
                if lost_word is None:
                    lost_word = word["start"]
            elif abs(before @ after) / (before_norm * after_norm) < MIN_CORRELATION:
                if first_buried is None:
                    first_buried = word["start"]
                buried += count
    if lost_word is not None:
        return "voice_missing", lost_word
    if buried >= MIN_MASKED_DURATION * SAMPLE_RATE and buried >= MIN_MASKED_FRACTION * tested:
        return "voice_masked", first_buried
    return None
