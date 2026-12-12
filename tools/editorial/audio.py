"""Mezcla estéreo por ventanas para el plan de edición."""
from contextlib import ExitStack, contextmanager
import math
import re
import subprocess
import wave

import numpy as np

import ff

RATE = 48_000
WINDOW_MS = 100
WINDOW = RATE * WINDOW_MS // 1000
SFX_PEAK_DBFS = -22
SILENCE_DBFS = -120
VOICE_FLOOR_DBFS = -44
VOICE_COMPRESSOR = "acompressor=threshold=0.10:ratio=2.5:attack=8:release=180:makeup=1.4"
PEAK_CEILING = 10 ** (-2.5 / 20)
MUSIC_GAIN = 10 ** (-18 / 20)
MUSIC_DUCK = 10 ** (-9 / 20)
MUSIC_MARGIN_DB = 15
SFX_MARGIN_DB = 9


TARGET_LUFS = -14
EBU_GATE_LUFS = -70


def _db(amplitude):
    return max(SILENCE_DBFS, 20 * math.log10(amplitude)) if amplitude else SILENCE_DBFS


def _synthesize(event):
    """Transitorios originales de duración exacta, sin archivos ni licencias externas."""
    start = round(event["start"] * RATE)
    count = round(event["end"] * RATE) - start
    progress = np.linspace(0, 1, count)
    time = np.arange(count) / RATE
    phase = 2 * np.pi * time
    kind = event["kind"]
    if kind == "whoosh":
        noise = np.random.default_rng(start).standard_normal(count)
        air = np.convolve(noise, np.ones(16) / 16, mode="full")[:count]
        signal = (air + 0.04 * np.sin(phase * (180 + 250 * progress))) * np.sin(np.pi * progress) ** 2
    else:
        # Barrido desde la frecuencia de ataque hasta la de salida, más un armónico.
        attack_hz, tail_hz, decay = {
            "click": (2000, 1200, 12),
            "pop": (420, 960, 6),
            "impact": (190, 60, 5),
        }[kind]
        angle = phase * (attack_hz + (tail_hz - attack_hz) * progress / 2)
        transient = np.sin(angle) + 0.22 * np.sin(2 * angle)
        signal = transient * np.exp(-decay * progress) * np.minimum(1, time * 1000)
        signal *= np.minimum(1, (1 - progress) * 10)
    peak = float(np.max(np.abs(signal)))
    if peak:
        signal *= event["strength"] * 10 ** (SFX_PEAK_DBFS / 20) / peak
    return start, signal


def _effects(events, length):
    """Suma las capas coincidentes antes de medir o limitar su volumen."""
    effects = iter(sorted(events, key=lambda event: event["start"]))
    pending = next(effects, None)
    playing = []
    for offset in range(0, length, WINDOW):
        stop = min(length, offset + WINDOW)
        samples = np.zeros((stop - offset, 1))
        while pending is not None and round(pending["start"] * RATE) < stop:
            playing.append(_synthesize(pending))
            pending = next(effects, None)
        for start, signal in playing:
            first, last = max(offset, start), min(stop, start + len(signal))
            samples[first - offset:last - offset, 0] += signal[first - start:last - start]
        playing = [(start, signal) for start, signal in playing if start + len(signal) > stop]
        yield samples


def has_audio(source):
    result = subprocess.run([ff.ffprobe(), "-v", "error", "-select_streams", "a:0",
                             "-show_entries", "stream=index", "-of", "csv=p=0", source],
                            stdout=subprocess.PIPE, check=True)
    return bool(result.stdout.strip())


def _dialogue_gain(path, filters):
    """Mide primero. El silencio y los tramos menores a un bloque EBU no tienen LUFS útiles."""
    result = subprocess.run([ff.ffmpeg(), "-nostdin", "-hide_banner", "-nostats", "-xerror",
                             "-i", str(path), "-map", "0:a:0", "-af",
                             ",".join([*filters, "ebur128=framelog=verbose"]), "-f", "null", "-"],
                            stderr=subprocess.PIPE, text=True, errors="replace", check=True)
    levels = re.findall(r"I:\s+(-?[0-9.]+) LUFS", result.stderr)
    if not levels:
        raise ValueError(f"FFmpeg no informó la sonoridad integrada de {path}. Revisá el audio con ebur128.")
    integrated = float(levels[-1])
    return TARGET_LUFS - integrated if integrated > EBU_GATE_LUFS else 0


@contextmanager
def _decode(path, length, *, music=False):
    """Entrega PCM acotado a la línea de tiempo, respetando pausas y desfases iniciales."""
    if not path:
        yield None
        return
    filters = [f"aresample={RATE}:async=1:first_pts=0"]
    if music:
        fade = min(int(RATE * 0.25), length // 2)
        filters.extend([f"afade=t=in:ns={fade}", f"afade=t=out:ss={length-fade}:ns={fade}"])
    else:
        filters.extend([f"atrim=end_sample={length}", VOICE_COMPRESSOR])
        gain = _dialogue_gain(path, filters)
        filters.extend([f"volume={gain}dB", f"alimiter=limit={PEAK_CEILING}:level=false:latency=true"])
    filters.extend([f"apad=whole_len={length}", f"atrim=end_sample={length}"])
    command = [ff.ffmpeg(), "-nostdin", "-v", "error", "-xerror"]
    if music:
        command.extend(["-stream_loop", "-1"])
    command.extend(["-i", str(path), "-map", "0:a:0", "-af", ",".join(filters),
                    "-ac", "2", "-f", "f32le", "pipe:1"])
    with subprocess.Popen(command, stdout=subprocess.PIPE) as process:
        yield process.stdout
        process.stdout.close()
        if process.wait():
            raise ValueError(f"FFmpeg no pudo decodificar {'la música' if music else 'la voz'} de {path}.")


def _read(stream, count):
    if stream is None:
        return np.zeros((count, 2))
    samples = np.frombuffer(stream.read(count * 2 * 4), dtype="<f4")
    if samples.size != count * 2 or not np.isfinite(samples).all():
        raise ValueError("FFmpeg devolvió audio inválido o incompleto. Revisá las pistas del video y la música.")
    return samples.reshape(count, 2)


def _rms(samples):
    return float(np.sqrt(np.mean(np.square(samples, dtype=float))))


def _peak(samples):
    return float(np.max(np.abs(samples)))


def _gain(samples, ceiling):
    peak = _peak(samples)
    return min(1, ceiling / peak) if peak else 1


def _levels(voice, effects, music):
    """Los límites se calculan sobre la suma de efectos, incluso si dos coinciden."""
    voice_level = _rms(voice)
    active = _db(voice_level) >= VOICE_FLOOR_DBFS
    effects_gain = _gain(effects, 10 ** (SFX_PEAK_DBFS / 20))
    music_gain = MUSIC_GAIN
    if active:
        music_gain *= MUSIC_DUCK
        voice_to_music = voice_level / max(_rms(music), 1e-12)
        music_gain = min(music_gain, voice_to_music * 10 ** (-MUSIC_MARGIN_DB / 20))
        effects_gain = min(effects_gain, _gain(effects, voice_level * 10 ** (-SFX_MARGIN_DB / 20)))
    # La suma de picos absolutos protege también las muestras entre dos ventanas.
    ceiling = _peak(voice) + effects_gain * _peak(effects) + music_gain * _peak(music)
    master = min(1, PEAK_CEILING / ceiling) if ceiling else 1
    return np.array([1, effects_gain, music_gain]) * master, active


def _windows(voice_stream, music_stream, effects, length):
    for sounds in _effects(effects, length):
        voice = _read(voice_stream, len(sounds))
        music = _read(music_stream, len(sounds))
        gain, active = _levels(voice, sounds, music)
        yield gain, active, voice, sounds, music


def _write_mix(output, windows, report):
    """Anticipa las bajadas y recupera los niveles sin escalones entre ventanas."""
    current = next(windows)
    previous = current[0]
    peak = 0
    while current is not None:
        gain, active, voice, sounds, music = current
        following = next(windows, None)
        boundary = np.minimum(gain, following[0]) if following else gain
        ramp = np.linspace(previous, boundary, len(voice), endpoint=False)
        dialogue = voice * ramp[:, :1]
        effects = sounds * ramp[:, 1:2]
        bed = music * ramp[:, 2:]
        if active:
            for name, track in (("sfx_over_voice_db", effects), ("music_over_voice_db", bed)):
                level = _rms(track)
                if level:
                    ratio = _db(level / _rms(dialogue))
                    report[name] = ratio if report[name] is None else max(report[name], ratio)
        samples = dialogue + effects + bed
        peak = max(peak, _peak(samples))
        output.writeframesraw(np.rint(32767 * samples).astype("<i2").tobytes())
        previous, current = boundary, following
    report["peak_dbfs"] = _db(peak)


def mix_audio(source, events, duration, cfg, destination):
    """Genera WAV estéreo PCM16 y devuelve métricas RMS relativas a la pista original."""
    length = round(duration * RATE)
    effects = [event for event in events if event["layer"] == "sfx"
               and event["strength"] > 0 and event["start"] < duration
               and round(event["end"] * RATE) - round(event["start"] * RATE) > 2]
    music = cfg.get("music")
    try:
        if music and not has_audio(music):
            raise ValueError("El archivo de música no contiene una pista de audio.")
    except subprocess.CalledProcessError as error:
        raise ValueError(f"No se pudo leer la música en {music}. Revisá la ruta y el formato.") from error
    source_has_audio = has_audio(source)
    report = {"has_source_audio": source_has_audio, "sfx_count": len(effects), "has_music": bool(music),
              "sfx_over_voice_db": None, "music_over_voice_db": None, "window_ms": WINDOW_MS}
    with ExitStack() as stack:
        voice_stream = stack.enter_context(_decode(source if source_has_audio else None, length))
        music_stream = stack.enter_context(_decode(music, length, music=True))
        output = stack.enter_context(wave.open(str(destination), "wb"))
        output.setparams((2, 2, RATE, 0, "NONE", ""))
        _write_mix(output, _windows(voice_stream, music_stream, effects, length), report)
    return report
