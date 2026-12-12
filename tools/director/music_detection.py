"""Identify persistent simultaneous notes before adding another accompaniment."""
import subprocess

import numpy as np

import ff

SAMPLE_RATE = 8000
FRAME_SAMPLES = 1024
HOP = FRAME_SAMPLES // 2
STABILITY_WINDOW = 6
MIN_TONE_HZ = 120
MIN_LEVEL = 10 ** (-65 / 20)
PEAK_RATIO = .05
MIN_POLYPHONY = .25
PROBE_SECONDS = 10
GAP_FRAME = 640
GAP_HOP = GAP_FRAME // 4
MIN_GAP_FRAMES = 12
GAP_MARGIN_SECONDS = .07
GAP_TONE_RATIO = .40
MIN_SCORED_GAPS = .30
GAP_LEVEL = 10 ** (-33 / 20)


def _music_in_pauses(samples, words, start):
    """Look for pitched audio between annotated words, where a quiet score is easiest to hear."""
    frames = np.lib.stride_tricks.sliding_window_view(samples, GAP_FRAME)[::GAP_HOP]
    times = (np.arange(len(frames)) * GAP_HOP + GAP_FRAME / 2) / SAMPLE_RATE + start
    gaps = np.ones(len(times), dtype=bool)
    for word in words:
        if word["end"] < start:
            continue
        if word["start"] > times[-1] + GAP_MARGIN_SECONDS:
            break
        gaps[(times > word["start"] - GAP_MARGIN_SECONDS) & (times < word["end"] + GAP_MARGIN_SECONDS)] = False
    if gaps.sum() < MIN_GAP_FRAMES:
        return False
    rms = np.sqrt(np.mean(frames ** 2, axis=1))
    audible = rms[gaps] > max(MIN_LEVEL, np.percentile(rms, 80) * GAP_LEVEL)
    energy = abs(np.fft.rfft(frames[gaps] * np.hanning(GAP_FRAME), axis=1)) ** 2
    # Seven dominant bins in the 125–1500 Hz band distinguish notes from diffuse room noise.
    notes = np.sort(energy[:, 10:120], axis=1)[:, -7:].sum(axis=1)
    tonal = notes > GAP_TONE_RATIO * energy.sum(axis=1)
    return np.mean(audible & tonal) >= MIN_SCORED_GAPS


def _already_scored(samples, words, start):
    if len(samples) < FRAME_SAMPLES:
        return False
    frames = np.lib.stride_tricks.sliding_window_view(samples, FRAME_SAMPLES)[::HOP]
    audible = np.sqrt(np.mean(frames ** 2, axis=1)) > MIN_LEVEL
    if not words:
        return bool(audible.any())
    if _music_in_pauses(samples, words, start):
        return True
    if len(frames) < STABILITY_WINDOW:
        return False
    # A note outlasting several consonants is evidence of a bed rather than a vocal attack.
    spectrum = abs(np.fft.rfft(frames * np.hanning(FRAME_SAMPLES), axis=1))
    middle = spectrum[:, 1:-1]
    peaks = ((middle > spectrum[:, :-2]) & (middle > spectrum[:, 2:])
             & (middle > spectrum.max(axis=1)[:, None] * PEAK_RATIO) & audible[:, None])
    peaks[:, :int(MIN_TONE_HZ * FRAME_SAMPLES / SAMPLE_RATE)] = False
    groups = np.lib.stride_tricks.sliding_window_view(peaks, STABILITY_WINDOW, axis=0)
    persistent = groups.sum(axis=-1) >= STABILITY_WINDOW - 1
    return np.mean(persistent.sum(axis=1) >= 2) >= MIN_POLYPHONY


def contains_music(source, duration, words):
    """Sample the beginning, middle and end with a fixed memory budget."""
    starts = np.linspace(0, max(0, duration - PROBE_SECONDS), min(3, int(duration // PROBE_SECONDS) + 1))
    for start in np.unique(starts):
        command = [ff.ffmpeg(), "-v", "error", "-xerror", "-nostdin", "-ss", str(start),
                   "-i", str(source), "-t", str(PROBE_SECONDS), "-map", "0:a:0",
                   "-ac", "1", "-ar", str(SAMPLE_RATE), "-f", "f32le", "-"]
        try:
            samples = np.frombuffer(subprocess.check_output(command, stderr=subprocess.PIPE), "<f4")
        except subprocess.CalledProcessError as error:
            raise ValueError("No se pudo revisar la pista original. Comprobá el audio del corte con ffprobe.") from error
        if _already_scored(samples, words, start):
            return True
    return False
