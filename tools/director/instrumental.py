"""Small original instrumental arrangements, rendered one measure at a time."""
from dataclasses import dataclass
import tempfile
import wave

import numpy as np

from editorial.audio import RATE


@dataclass(frozen=True)
class Arrangement:
    bpm: int
    chords: tuple
    pickups: tuple
    pulse: float


# Each voicing has a bass and three piano notes. Pickups are (beat, chord tone).
ARRANGEMENTS = {
    "calm": Arrangement(74, ((38, 53, 57, 64), (34, 53, 57, 62),
                             (41, 53, 60, 64), (36, 55, 58, 64)), ((1.5, 2), (3, 1)), 0),
    "neutral": Arrangement(94, ((36, 52, 59, 62), (33, 52, 55, 60),
                                (41, 53, 57, 64), (31, 53, 57, 62)), ((.75, 1), (1.5, 2), (2.75, 3)), .085),
    "urgent": Arrangement(116, ((38, 53, 57, 62), (36, 52, 55, 60),
                                (34, 53, 58, 62), (33, 52, 55, 61)), ((.5, 1), (1.5, 3), (2.5, 2), (3.5, 1)), .12),
}
BEATS = 4
NOMINAL_WORDS_PER_SECOND = 3


def _key(bar, start, length, note, gain, pan, *, sustain=False):
    """Add a mellow electric piano or bass, with a release even on the last partial beat."""
    part = bar[start:start + length]
    if len(part) < 2:
        return
    time = np.arange(len(part)) / RATE
    phase = 2 * np.pi * 440 * (2 ** ((note - 69) / 12)) * time
    tone = np.sin(phase + .23 * np.exp(-5 * time) * np.sin(phase * 2.004))
    tone += .22 * np.sin(2 * phase) + .12 * np.sin(3.003 * phase)
    envelope = (1 - np.exp(-time * (30 if sustain else 140))) * np.exp(-time * (1 if sustain else 2))
    envelope *= 1 - np.exp(-24 * (time[-1] - time))
    part += (gain * tone * envelope)[:, None] * np.array([1 - pan, 1 + pan])


def _rhythm(bar, start, gain, drum, random):
    part = bar[start:start + RATE // 4]
    time = np.arange(len(part)) / RATE
    if drum:
        signal = np.sin(2 * np.pi * (65 * time + 2 * (1 - np.exp(-36 * time)))) * np.exp(-20 * time)
    else:
        noise = random.normal(size=len(part))
        signal = .09 * np.diff(noise, prepend=0) * np.exp(-42 * time)
    envelope = np.minimum(1, time * 240) * np.minimum(1, (time[-1] - time) * 100)
    part += (signal * envelope * gain)[:, None]


def _measure(style, number, count, size, random):
    bar = np.zeros((size, 2))
    beat = size / BEATS
    # Resolve on the tonic instead of stopping the loop on its dominant.
    last = number == count - 1
    chord = style.chords[0 if last else number % len(style.chords)]
    _key(bar, 0, size, chord[0], .17, 0, sustain=True)
    for index, note in enumerate(chord[1:]):
        _key(bar, round(.047 * index * beat), size, note, .10, (index-1) * .35)
    if not last or count == 1:
        for offset, note in style.pickups:
            _key(bar, round(offset * beat), round(beat * 1.25), chord[note] + 12, .07, .28 * (-1)**number)
        if style.pulse:
            for index in range(BEATS):
                _rhythm(bar, round(index * beat), style.pulse, index % 2 == 0, random)
            _key(bar, round(beat * 2.5), round(beat), chord[0] + 7, .11, 0)
    return bar


def compose(folder, emotion, pace, duration):
    """Adapt the meter to speech, then fit complete bars into the actual number of samples."""
    style = ARRANGEMENTS[emotion]
    bpm = style.bpm + 7 * np.clip((pace or NOMINAL_WORDS_PER_SECOND) - NOMINAL_WORDS_PER_SECOND, -2, 2)
    measures = max(1, round(bpm * duration / (60 * BEATS)))
    total = round(duration * RATE)
    random = np.random.default_rng(style.bpm)
    folder.mkdir(mode=0o700, exist_ok=True, parents=True)
    with tempfile.NamedTemporaryFile(dir=folder, prefix='score-', suffix='.wav', delete=False) as stored:
        with wave.open(stored, "wb") as destination:
            destination.setparams((2, 2, RATE, 0, "NONE", "NONE"))
            start = 0
            for number in range(measures):
                stop = round((number + 1) * total / measures)
                samples = _measure(style, number, measures, stop - start, random)
                destination.writeframesraw((32767 * np.tanh(samples)).astype("<i2").tobytes())
                start = stop
    return stored.name, round(measures * BEATS * 60 / duration)
