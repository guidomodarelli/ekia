"""Acoustic observations aligned to transcript times, before any normalization."""
import math
from statistics import median
import subprocess

import numpy as np

import ff
from editorial.anchors import PHRASE_PAUSE
from editorial.audio import has_audio

SAMPLE_RATE = 16_000
PCM = np.dtype("<f4")
WINDOW_SAMPLES = round(SAMPLE_RATE * 0.05)
MIN_PITCH_HZ = 70
MAX_PITCH_HZ = 420
MIN_PERIODICITY = 0.5
SILENCE_DBFS = -75
LEVEL_RISE_DB = 3
LEVEL_TOLERANCE_DB = 1     # About the smallest change in loudness that people hear. FFmpeg versions differ by hundredths.
PITCH_RATIO = 1.22
NEIGHBORS = 4


def _pitch(samples):
    """Estimate fundamental frequency from normalized autocorrelation peaks in voiced windows."""
    lower = math.ceil(SAMPLE_RATE / MAX_PITCH_HZ)
    upper = SAMPLE_RATE // MIN_PITCH_HZ
    pitches = []
    for start in range(0, len(samples) - WINDOW_SAMPLES + 1, WINDOW_SAMPLES // 2):
        window = samples[start:start + WINDOW_SAMPLES]
        centered = window - window.mean()
        correlation = np.correlate(centered, centered, "full")[WINDOW_SAMPLES - 1:]
        if correlation[0] <= WINDOW_SAMPLES * 10 ** (SILENCE_DBFS / 10):
            continue
        peaks = np.flatnonzero((correlation[1:-1] >= correlation[2:]) &
                               (correlation[1:-1] > correlation[:-2])) + 1
        peaks = peaks[(peaks >= lower) & (peaks <= upper)]
        if len(peaks):
            lag = peaks[np.argmax(correlation[peaks])]
            if correlation[lag] >= MIN_PERIODICITY * correlation[0]:
                pitches.append(SAMPLE_RATE / int(lag))
    return round(median(pitches), 1) if pitches else None


def _emphasis(levels, pitches):
    """Compare with the surrounding voiced words, so a quiet voice can also be expressive."""
    emphasized = []
    for index, level in enumerate(levels):
        if level is None:
            continue
        span = slice(max(0, index - NEIGHBORS), index + NEIGHBORS + 1)
        baseline = median(item for item in levels[span] if item is not None)
        pitch = pitches[index]
        high = pitch and pitch >= PITCH_RATIO * median(item for item in pitches[span] if item is not None)
        if level >= baseline + LEVEL_RISE_DB or (level >= baseline - LEVEL_TOLERANCE_DB and high):
            emphasized.append(index)
    return emphasized


def _measure(video, words, duration, levels, pitches):
    """Read the first track sequentially. Keep at most one word in memory and respect track offsets."""
    stop = round(min(duration, words[-1]["end"]) * SAMPLE_RATE)
    command = [ff.ffmpeg(), "-nostdin", "-v", "error", "-xerror", "-i", str(video), "-map", "0:a:0",
               "-af", f"aresample={SAMPLE_RATE}:async=1:first_pts=0,atrim=end_sample={stop}",
               "-ac", "1", "-f", "f32le", "-"]
    with subprocess.Popen(command, stdout=subprocess.PIPE) as process:
        position = 0
        for index, word in enumerate(words):
            start = round(word["start"] * SAMPLE_RATE)
            while position < start:
                count = min(start - position, SAMPLE_RATE)
                process.stdout.read(count * PCM.itemsize)
                position += count
            position = min(stop, round(word["end"] * SAMPLE_RATE))
            data = process.stdout.read((position - start) * PCM.itemsize)
            samples = np.frombuffer(data, dtype=PCM)
            if len(samples):
                power = float(np.mean(np.square(samples, dtype=float)))
                if power > 10 ** (SILENCE_DBFS / 10):
                    levels[index] = round(10 * math.log10(power), 2)
                    pitches[index] = _pitch(samples)
    if process.returncode:
        raise RuntimeError(f"FFmpeg no pudo medir la voz (código {process.returncode}). "
                           "Revisá la pista de audio del corte con ffprobe -show_streams.")


def measure_voice(video, words, duration):
    """Each list of measurements has one entry per word, null where there is no measurable signal."""
    audio = has_audio(video)
    levels, pitches = [None] * len(words), [None] * len(words)
    if audio and words:
        _measure(video, words, duration, levels, pitches)
    pauses = []
    for index, (current, following) in enumerate(zip(words, words[1:])):
        gap = round(following["start"] - current["end"], 3)
        if gap >= PHRASE_PAUSE:
            pauses.append({"after_word": index, "seconds": gap})
    return {"has_audio": audio, "pace": round(len(words) / duration, 3), "emphasis": _emphasis(levels, pitches),
            "pauses": pauses, "pitch_hz": pitches, "levels_dbfs": levels}
