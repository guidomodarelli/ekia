"""Pruebas de mezcla con audio PCM y FFmpeg reales."""
import json
import subprocess
import wave

import numpy as np
import pytest

import ff
from editorial.audio import mix_audio


RATE = 48000


def tone(path, levels, frequency=220):
    """Un segundo por nivel. Se usa una frecuencia distinta para reconocer cada pista."""
    time = np.arange(RATE) / RATE
    samples = np.concatenate([level * np.sin(2 * np.pi * frequency * time) for level in levels])
    with wave.open(str(path), "wb") as output:
        output.setparams((1, 2, RATE, 0, "NONE", ""))
        output.writeframes((32767 * samples).astype("<i2").tobytes())
    return str(path)


def read_mix(destination):
    assert destination.exists(), (
        "ERROR: falta la mezcla. POR QUÉ: el video perdería el audio. "
        "CÓMO: revisá mix_audio en tools/editorial/audio.py."
    )
    with wave.open(str(destination), "rb") as audio:
        assert (audio.getnchannels(), audio.getsampwidth(), audio.getframerate()) == (2, 2, RATE)
        return np.frombuffer(audio.readframes(audio.getnframes()), dtype="<i2").reshape(-1, 2) / 32768


def effect(kind, start=0.25, strength=1):
    return {"layer": "sfx", "kind": kind, "start": start, "end": start + 0.2,
            "strength": strength, "word_index": 0, "reason": "Cambio de plano"}


def rms(samples):
    return np.sqrt(np.mean(samples ** 2))


def test_silent_video_synthesizes_only_inside_the_requested_intervals(tmp_path):
    source = tmp_path / "silent.mp4"
    subprocess.run([ff.ffmpeg(), "-v", "error", "-f", "lavfi", "-i", "color=s=64x64:d=2",
                    "-an", str(source)], check=True)
    destination = tmp_path / "mix.wav"
    events = [effect(kind, start) for kind, start in zip(
        ["click", "pop", "whoosh", "impact"], [0, 0.5, 1, 1.5])]
    events.append({**effect("push"), "layer": "camera"})
    report = mix_audio(str(source), events, 2, {}, str(destination))
    samples = read_mix(destination)
    assert len(samples) == RATE * 2
    clips = samples[:, 0].reshape(4, -1)
    assert all(rms(clip[:RATE // 5]) > 0.001 for clip in clips)
    assert not clips[:, RATE // 5:].any()
    assert len({clip.tobytes() for clip in clips}) == 4
    assert not report["has_source_audio"] and report["sfx_count"] == 4
    assert report["sfx_over_voice_db"] is None
    json.dumps(report, allow_nan=False)


def test_effect_strength_and_partial_last_window(tmp_path):
    source = tone(tmp_path / "source.wav", [0])
    destination = tmp_path / "mix.wav"
    mix_audio(source, [effect("pop", 0, 0.3), effect("pop", 0.5)], 0.735, {}, str(destination))
    samples = read_mix(destination)
    assert len(samples) == round(0.735 * RATE)
    assert 0 < rms(samples[:9600]) < rms(samples[24000:33600]) / 2


def test_voice_keeps_dynamics_and_peak_headroom_with_stacked_effects(tmp_path):
    source = tone(tmp_path / "voice.wav", [0.02, 0.98])
    destination = tmp_path / "mix.wav"
    report = mix_audio(source, [effect("impact")] * 18, 2, {}, str(destination))
    samples = read_mix(destination)
    assert 0.01 < rms(samples[:8000]) < rms(samples[RATE:]) < 0.55, (
        "ERROR: se perdió la voz o su dinámica. POR QUÉ: la locución debe quedar presente. "
        "CÓMO: revisá el compresor en tools/editorial/audio.py."
    )
    assert report["has_source_audio"] and not report["has_music"]
    assert -100 < report["sfx_over_voice_db"] <= -6
    assert report["window_ms"] == 100
    assert report["peak_dbfs"] <= -1
    assert np.max(np.abs(samples)) < 0.9
    json.dumps(report, allow_nan=False)


def test_music_ducks_only_during_voice_and_releases(tmp_path):
    source = tone(tmp_path / "voice.wav", [0, 0.18, 0])
    music = tone(tmp_path / "music.wav", [0.9, 0.9, 0.9], 700)
    destination = tmp_path / "mix.wav"
    report = mix_audio(source, [], 3, {"music": music}, str(destination))
    samples = read_mix(destination)
    # En media ventana de segundo, el bin 350 contiene el tono de la música a 700 Hz.
    music_peaks = [abs(np.fft.rfft(segment)[350]) for segment in samples[:, 0].reshape(6, -1)]
    assert 0 < music_peaks[3] < min(music_peaks[0], music_peaks[5]) / 2, (
        "ERROR: la música no acompaña la entrada y salida de la voz. POR QUÉ: puede taparla. "
        "CÓMO: revisá el ducking en tools/editorial/audio.py."
    )
    assert report["has_music"]
    assert -100 < report["music_over_voice_db"] <= -12
    assert report["sfx_over_voice_db"] is None


def test_missing_music_is_actionable(tmp_path):
    source = tone(tmp_path / "voice.wav", [0.3])
    with pytest.raises(ValueError, match="música"):
        mix_audio(source, [], 1, {"music": str(tmp_path / "missing.wav")}, str(tmp_path / "mix.wav"))


def test_quiet_voice_reaches_delivery_loudness_before_effects(tmp_path):
    source = tone(tmp_path / "quiet.wav", [0.012] * 4)
    destination = tmp_path / "mix.wav"
    mix_audio(source, [effect("click")], 4, {}, str(destination))
    result = subprocess.run([ff.ffmpeg(), "-hide_banner", "-i", str(destination), "-af",
                             "loudnorm=print_format=json", "-f", "null", "-"],
                            capture_output=True, text=True, check=True)
    loudness = float(json.JSONDecoder().raw_decode(result.stderr[result.stderr.rindex("{"):])[0]["input_i"])
    assert abs(loudness + 14) <= 2.5, (
        f"ERROR: la voz se entrega a {loudness} LUFS. POR QUÉ: se perdería al reproducir. "
        "CÓMO: revisá la normalización en tools/editorial/audio.py."
    )


def test_zero_strength_does_not_count_as_a_rendered_effect(tmp_path):
    source = tone(tmp_path / "voice.wav", [0])
    destination = tmp_path / "mix.wav"
    report = mix_audio(source, [effect("click", strength=0)], 1, {}, str(destination))
    assert report["sfx_count"] == 0, (
        "ERROR: el informe cuenta efectos mudos. POR QUÉ: la revisión aprobaría una capa ausente. "
        "CÓMO: contá las señales audibles en tools/editorial/audio.py."
    )
