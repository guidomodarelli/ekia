"""Verify soundtrack policy and music on real samples without network services."""
import wave

import numpy as np
import pytest

from director.soundtrack import choose_music
from editorial.audio import mix_audio
from editorial.studio import StudioStage

RATE = 48_000
CHOICE = "CÓMO: revisá choose_music en tools/director/soundtrack.py."


def record(path, samples):
    with wave.open(str(path), 'wb') as target:
        target.setparams((1, 2, RATE, 0, 'NONE', 'NONE'))
        target.writeframes((samples * 32767).astype('<i2').tobytes())
    return str(path)


def tone(seconds=3, frequency=440):
    return np.sin(2 * np.pi * frequency * np.arange(RATE * seconds) / RATE) * 0.4


def request(source=None, *, seconds=3, words=(), pace=3.0):
    return {"source": source, "duration": seconds, "words": list(words),
            "voice": {"pace": pace, "has_audio": source is not None}}


def test_choose_personal_authorized_music_for_tone(tmp_path):
    music = [{"path": record(tmp_path / f"{emotion}.wav", tone()), "emotion": emotion}
             for emotion in ["neutral", "calm", "urgent"]]
    result = choose_music({"emotion": "calm"}, request(), {"music": music}, tmp_path)
    assert result["path"] == music[1]["path"] and result["reason"], (
        f"ERROR: se ignoró la pista tranquila de la persona. POR QUÉ: debe conservarse su criterio. {CHOICE}")


@pytest.mark.parametrize("preferences", [{"music": "off"}, {"purpose": "meditación en silencio"}])
def test_explicit_silence_prevents_a_score(tmp_path, preferences):
    result = choose_music({"emotion": "neutral"}, request(), {"preferences": preferences}, tmp_path)
    assert result["path"] is None and result["reason"] and not list(tmp_path.iterdir()), (
        f"ERROR: se compuso pese al pedido de silencio. POR QUÉ: altera el mensaje. {CHOICE}")


@pytest.mark.parametrize("dialogue", [True, False])
def test_music_already_audible_not_doubled_even_with_an_authorized_track(tmp_path, dialogue):
    music = tone(frequency=260) + tone(frequency=390) + tone(frequency=500)
    recording = 0.18 * music
    if dialogue:
        start = np.arange(len(music)) / RATE
        recording += .4 * np.sin(2 * np.pi * 160 * start + np.sin(30 * start) * 8)
    observed = request(record(tmp_path / 'original.wav', recording),
                       words=[{"start": 0.0, "end": 3.0}] if dialogue else [])
    track = record(tmp_path / 'catalog.wav', tone())
    result = choose_music({"emotion": "neutral"}, observed,
                          {"music": [{"path": track, "emotion": "neutral"}]}, tmp_path)
    assert result["path"] is None and "original" in result["reason"], (
        f"ERROR: se duplicó el sonido original. POR QUÉ: dos acompañamientos compiten entre sí. {CHOICE}")


def test_missing_authorized_path_is_not_silently_replaced(tmp_path):
    with pytest.raises(ValueError, match="catálogo"):
        choose_music({"emotion": "calm"}, request(),
                     {"music": [{"path": str(tmp_path/'missing.wav'), "emotion": "calm"}]}, tmp_path)


def read_audio(path):
    with wave.open(str(path)) as stream:
        assert stream.getframerate() == RATE and stream.getnchannels() == 2, (
            f"ERROR: la base cambió de formato. POR QUÉ: debe mezclarse en estéreo a 48 kHz. {CHOICE}")
        return np.frombuffer(stream.readframes(stream.getnframes()), '<i2').reshape(-1, 2) / 32768


@pytest.mark.parametrize("seconds", [2.63, 11.15, 25.23])
def test_synthesized_score_fits_entire_clip_and_ends_in_silence(tmp_path, seconds):
    result = choose_music({"emotion": "calm"}, request(seconds=seconds), {}, tmp_path)
    assert result["path"] and result["reason"], (
        f"ERROR: no se creó música propia. POR QUÉ: no hay pistas aprobadas y el plan admite una base. {CHOICE}")
    samples = read_audio(result["path"])
    assert len(samples) == round(seconds * RATE), (
        f"ERROR: la base se corta o se repite. POR QUÉ: cambia la cadencia final. {CHOICE}")
    assert np.max(np.abs(samples[[0,-1]])) < 1e-3, (
        f"ERROR: hay un salto de volumen en el borde. POR QUÉ: provoca un clic. {CHOICE}")
    assert 0.05 < np.std(samples) < .45 and np.max(np.abs(samples)) < .97, (
        f"ERROR: la música no es audible o satura. POR QUÉ: hace falta margen para la voz. {CHOICE}")
    assert np.std(samples[:, 0] - samples[:, 1]) > .001, (
        f"ERROR: la imagen estéreo se perdió. POR QUÉ: se concentra el fondo encima de la voz. {CHOICE}")


def test_score_responds_to_tempo_and_expression_without_replacing_previous_export(tmp_path):
    paths = [choose_music({"emotion": emotion}, request(seconds=12, pace=pace), {}, tmp_path)["path"]
             for emotion, pace in (("neutral", 1), ("neutral", 4), ("urgent", 4))]
    assert all(paths) and len(set(paths)) == 3, (
        f"ERROR: se perdió una versión. POR QUÉ: otra música puede pertenecer al borrador anterior. {CHOICE}")
    slow, fast, urgent = [read_audio(path)[:, 0] for path in paths]
    assert np.corrcoef(slow, fast)[0, 1] < .95 and np.corrcoef(fast, urgent)[0, 1] < .95, (
        f"ERROR: suena la misma base aunque cambien ritmo y emoción. POR QUÉ: no sigue la voz. {CHOICE}")


def test_short_sting_does_not_start_a_new_music_phrase(tmp_path):
    result = choose_music({"emotion": "urgent"}, request(seconds=.7), {}, tmp_path)
    assert result["path"] is None and "breve" in result["reason"], (
        f"ERROR: se intenta musicalizar una fracción de segundo. POR QUÉ: se pisa el sonido del acento. {CHOICE}")


@pytest.mark.parametrize("value", [None, False, float("nan"), -17.99, -40.01])
def test_invalid_level_cannot_change_the_mix(tmp_path, value):
    source = record(tmp_path / "source.wav", tone())
    with pytest.raises(ValueError, match="music_level_db"):
        mix_audio(StudioStage.original(source), [], 3, {"music": source, "music_level_db": value}, tmp_path / "mix.wav")


def test_learned_level_changes_music_but_not_dialogue(tmp_path):
    voice = record(tmp_path / 'dialogue.wav', tone(frequency=325))
    music = record(tmp_path / 'music.wav', tone(frequency=440) * .04)
    speech = []
    for level in (-18, -24, -40):
        path = tmp_path / f"mix{level}.wav"
        result = mix_audio(StudioStage.original(voice), [], 3, {"music": music, "music_level_db": level}, path)
        spectrum = abs(np.fft.rfft(read_audio(path)[RATE:2 * RATE, 0]))
        ratio = 20 * np.log10(spectrum[440] / spectrum[325])
        speech.append(spectrum[325])
        assert abs(ratio - level) <= 1 and abs(result["music_over_voice_db"] - level) <= 1, (
            f"ERROR: el pedido de {level} dB dio {ratio} dB. POR QUÉ: la mezcla ignora la intensidad elegida. "
            "CÓMO: calibrá el fondo respecto a la voz en tools/editorial/audio.py.")
    assert max(speech) / min(speech) < 1.01, (
        "ERROR: se movió la ganancia de voz. POR QUÉ: solo se pidió cambiar música. "
        "CÓMO: separá las ganancias en tools/editorial/audio.py.")


def test_silent_source_uses_audible_music_without_boosting_effects(tmp_path):
    source = record(tmp_path / 'silent.wav', np.zeros(3 * RATE))
    music = record(tmp_path / 'bed.wav', tone(frequency=440) * .1)
    config = {"music": music, "music_level_db": -20}
    mix_audio(StudioStage.original(source), [], 3, config, tmp_path / 'music.wav')
    event = {"layer": "sfx", "start": 1, "end": 1.1, "kind": "click", "strength": .5}
    mix_audio(StudioStage.original(source), [event], 3, config, tmp_path / 'all.wav')
    bed = read_audio(tmp_path / 'music.wav')
    effects = read_audio(tmp_path / 'all.wav') - bed
    assert .035 < bed.std() < .15 and .01 < abs(effects).max() < .05, (
        "ERROR: se perdió el fondo o se amplificó el clic. POR QUÉ: la fuente no tiene voz de referencia. "
        "CÓMO: calibrá la música por separado de los SFX en tools/editorial/audio.py.")


def test_quiet_score_remains_in_the_gaps_between_fast_spoken_phrases(tmp_path):
    seconds = 4
    time = np.arange(RATE * seconds) / RATE
    voice = .4 * np.sin(2 * np.pi * 215 * time + 17 * np.sin(25 * time))
    voice[time % 1 > .72] = 0
    words = [{"start": index, "end": index + .72} for index in range(seconds)]
    original = voice + .025 * np.sin(2 * np.pi * time * 440)
    source = record(tmp_path / 'quiet.wav', original)
    result = choose_music({"emotion": "neutral"}, request(source, seconds=seconds, words=words), {}, tmp_path)
    assert result["path"] is None, (
        f"ERROR: se duplicó un fondo tenue. POR QUÉ: la música también se reconoce entre las frases. {CHOICE}")
    clean = record(tmp_path / 'speech.wav', voice)
    result = choose_music({"emotion":"neutral"}, request(clean, seconds=seconds, words=words), {}, tmp_path)
    assert result["path"], (
        f"ERROR: se descartó el acompañamiento de voz sola. POR QUÉ: se confundió la voz con música. {CHOICE}")
