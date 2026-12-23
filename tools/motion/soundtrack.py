"""Final mix: the voice as it was recorded plus synthesized effects, leveled for social networks."""
from dataclasses import dataclass, field
import re
import subprocess
from typing import Callable

import numpy as np

from editorial.audio import EBU_GATE_LUFS, TARGET_LUFS
import ff

RATE = 48000
CEILING_DBTP = -1.3
LOUDNESS_TOLERANCE_LU = .1
LEVELING_ROUNDS = 6
#: Always the same noise: two renders of a movie sound identical.
SEED = 7


class SoundtrackError(RuntimeError):
    pass


def seconds(duration):
    return np.arange(int(duration * RATE)) / RATE


def band_noise(random, duration, low, high):
    """Band-limited noise with soft edges in frequency."""
    count = int(duration * RATE)
    spectrum = np.fft.rfft(random.standard_normal(count))
    frequency = np.fft.rfftfreq(count, 1 / RATE)
    shape = 1 / (1 + (low / np.maximum(frequency, 1)) ** 4) / (1 + (frequency / high) ** 4)
    noise = np.fft.irfft(spectrum * shape, count)
    return noise / np.abs(noise).max()


SLAM_CONTACT = .17
BLOCK_CONTACT = .004


def slam(random):
    """Air of a sheet as it turns and a dry hit."""
    time = seconds(.75)
    after = np.maximum(time - SLAM_CONTACT, 0)
    hit = time >= SLAM_CONTACT
    air = band_noise(random, .75, 900, 6000) * np.where(hit, 0, (time / SLAM_CONTACT) ** 3) * .35
    thump = np.sin(2 * np.pi * (58 * after + 5.5 * (1 - np.exp(-after / .03)))) * np.exp(-after / .12) * hit
    slap = band_noise(random, .75, 500, 4200) * np.exp(-after / .018) * hit
    flutter = band_noise(random, .75, 1800, 7000) * np.exp(-after / .11) * hit * .12
    return air + thump + .8 * slap + flutter


def block(random, pitch=190):
    """Solid wood coming to rest: three short modes and barely a rub."""
    time = seconds(.32)
    body = sum(gain * np.sin(2 * np.pi * pitch * ratio * time) * np.exp(-time / decay)
               for ratio, gain, decay in ((1, 1, .06), (2.71, .45, .03), (5.1, .2, .014)))
    return body + .35 * band_noise(random, .32, 300, 3500) * np.exp(-time / .008)


def press(random, duration=1.1):
    """Material that gives way: low noise that closes, with creaks that come closer together."""
    time = seconds(duration + .2)
    progress = np.clip(time / duration, 0, 1)
    swell = np.sin(np.pi * progress ** 1.4) ** 1.2
    sound = band_noise(random, duration + .2, 110, 700) * swell * .7
    sound += np.sin(2 * np.pi * np.cumsum(80 + 120 * progress ** 2) / RATE) * swell * .28
    for grain in np.sort(1 - random.random(26) ** 1.7) * duration * .95:
        start = int(grain * RATE)
        tail = seconds(.03)[:len(sound) - start]
        sound[start:start + len(tail)] += (random.uniform(.15, .4) * np.sin(2 * np.pi * random.uniform(280, 620) * tail)
                                           * np.exp(-tail / .007))
    return sound


def pen(random, duration=.8):
    """A pen on paper: a rub that follows the strokes."""
    time = seconds(duration)
    strokes = .35 + .65 * np.abs(np.sin(np.pi * 7 * (time / duration) + .4)) ** .7
    edges = np.clip(time / .04, 0, 1) * np.clip((duration - time) / .1, 0, 1)
    return band_noise(random, duration, 1700, 5200) * strokes * edges


def ring(_, duration=.3):
    """A short double telephone ring."""
    time = seconds(duration)
    trill = .5 + .5 * np.sign(np.sin(2 * np.pi * 21 * time))
    bell = sum(gain * np.sin(2 * np.pi * tone * time) for tone, gain in ((1180, 1), (1475, .8), (2950, .15)))
    return bell * (.35 + .65 * trill) * np.clip(time / .01, 0, 1) * np.clip((duration - time) / .05, 0, 1)


@dataclass(frozen=True)
class SoundKind:
    make: Callable
    level_db: float
    #: Extra settings that the sound takes in `movie.json`.
    shape: tuple[str, ...] = ()
    #: From the start of the sound to its contact, which is what `time` names.
    contact: float = 0


SOUNDS = {
    "slam": SoundKind(slam, -5, contact=SLAM_CONTACT),
    "block": SoundKind(block, -15, ("pitch",), BLOCK_CONTACT),
    "press": SoundKind(press, -17, ("duration",)),
    "pen": SoundKind(pen, -23, ("duration",)),
    "ring": SoundKind(ring, -22, ("duration",)),
}


@dataclass(frozen=True)
class Sound:
    kind: str
    time: float
    level_db: float | None = None
    pan: float = 0
    shape: dict = field(default_factory=dict)


def run_ffmpeg(arguments, purpose, data=None):
    result = subprocess.run([ff.ffmpeg(), "-hide_banner", *arguments], input=data, capture_output=True)
    if result.returncode:
        detail = result.stderr.decode("utf-8", "replace").strip()[-1500:]
        raise SoundtrackError(f"soundtrack: ffmpeg no pudo {purpose}: {detail}")
    return result


def measured_lufs(path):
    log = run_ffmpeg(["-i", str(path), "-map", "0:a:0", "-af", "ebur128", "-f", "null", "-"], f"medir {path}").stderr.decode("utf-8", "replace")
    levels = re.findall(r"I:\s+(-?[\d.]+) LUFS", log)
    if not levels:
        raise SoundtrackError(f"soundtrack: ffmpeg no midió el volumen de {path}")
    return float(levels[-1])


def read_voice(path, duration):
    """The voice only changes in level: no equalizer, no compression."""
    raw = run_ffmpeg(["-v", "error", "-i", str(path), "-map", "0:a:0", "-ac", "1", "-ar", str(RATE), "-f", "f32le", "-"], f"leer {path}").stdout
    voice = np.frombuffer(raw, np.float32)
    if len(voice) > duration * RATE:
        raise SoundtrackError(f"la voz dura {len(voice) / RATE:.2f} s y la película {duration:g} s: subí «duration» en movie.json para no cortarla")
    loudness = measured_lufs(path)
    if loudness <= EBU_GATE_LUFS:
        raise SoundtrackError(f"{path} no tiene sonido")
    return voice * 10 ** ((TARGET_LUFS - loudness) / 20)


def mix(project):
    """Stereo samples of the movie. Effect levels are peaks relative to a voice at the target loudness."""
    track = np.zeros((round(project.duration * RATE), 2))
    if project.voice:
        voice = read_voice(project.voice, project.duration)
        track[:len(voice)] += voice[:, None]
    random = np.random.default_rng(SEED)
    for sound in project.sounds:
        kind = SOUNDS[sound.kind]
        samples = kind.make(random, **sound.shape)
        level = kind.level_db if sound.level_db is None else sound.level_db
        samples = samples / np.abs(samples).max() * 10 ** (level / 20)
        start = round((sound.time - kind.contact) * RATE)
        samples = samples[max(0, -start):]
        start = max(0, start)
        samples = samples[:len(track) - start]
        angle = (sound.pan + 1) * np.pi / 4
        track[start:start + len(samples)] += samples[:, None] * np.array([np.cos(angle), np.sin(angle)]) * np.sqrt(2)
    return track


def write(project, destination):
    """Writes the mix. With a voice it is leveled to the target; loose effects keep their level."""
    data = mix(project).astype(np.float32).tobytes()
    gain = 0.0
    for _ in range(LEVELING_ROUNDS):
        limiter = (f"volume={gain}dB,aresample=192000,alimiter=limit={10 ** (CEILING_DBTP / 20)}:attack=4:release=60:"
                   f"level=false:latency=true,aresample={RATE}")
        run_ffmpeg(["-v", "error", "-y", "-f", "f32le", "-ar", str(RATE), "-ac", "2", "-i", "-", "-af", limiter,
                    "-c:a", "pcm_s24le", str(destination)], "mezclar el sonido", data)
        if not project.voice:
            return
        missing = TARGET_LUFS - measured_lufs(destination)
        if abs(missing) <= LOUDNESS_TOLERANCE_LU:
            return
        gain += missing
    raise SoundtrackError(f"la mezcla no llegó a {TARGET_LUFS} LUFS (faltan {missing:.1f}): bajá el nivel de los efectos más fuertes")
