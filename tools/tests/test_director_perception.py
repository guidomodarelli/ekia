"""Check real frame selection and acoustic cues at the local model boundary."""
import io
import json
import subprocess
import wave

import numpy as np
from PIL import Image
import pytest

import ff
from director import prosody
from director.perception import contact_sheet, observe


def check(condition, error, reason, filename="perception.py"):
    assert condition, f"ERROR: {error}. POR QUÉ: {reason}. CÓMO: revisá tools/director/{filename}."


def make_video(tmp_path, size="160x90", duration=2, audio=None):
    path = tmp_path / "private-project.mp4"
    video = f"color=red:size={size}:duration={duration}:rate=25,drawbox=color=blue:t=fill:enable='gte(t,1)'"
    inputs = ["-i", str(audio), "-c:a", "aac"] if audio else []
    subprocess.run([ff.ffmpeg(), "-v", "error", "-f", "lavfi", "-i", video, *inputs,
                    "-c:v", "libx264", str(path)], check=True)
    return path


def sheet(*args, **kwargs):
    encoded = contact_sheet(*args, **kwargs)
    check(encoded[:2] == b"\xff\xd8", "falta la hoja JPEG", "el modelo necesita cuadros reales")
    return Image.open(io.BytesIO(encoded))


@pytest.mark.parametrize("width,height", [(90, 160), (160, 90), (144, 144)])
def test_selected_frames_keep_shape_and_order(tmp_path, width, height):
    path = make_video(tmp_path, f"{width}x{height}")
    single = sheet(path, 2.0, times=[0.99])
    check(abs(single.width / single.height - width / height) < 0.02, "se deformó el encuadre",
          "el modelo ve otras proporciones")
    check(single.getpixel((10, 10))[0] > 220, "se anticipó el segundo plano", "el corte está en 1 s")
    for samples in ([0.01, 1], None):
        frames = np.asarray(sheet(path, 2.0, times=samples))
        check(frames[10, 10, 0] > 220 and frames[-10, -10, 2] > 220,
              "el montaje no va del rojo al azul", "faltan los cambios de plano")
        if samples is None:
            check(12 <= frames.shape[0] * frames.shape[1] / (single.width * single.height) < 13,
                  "faltan muestras de la toma", "la vista previa debe cubrir doce instantes")


def test_one_frame_clip_is_not_lost_when_sampling_the_end(tmp_path):
    image = sheet(make_video(tmp_path, duration=0.04), 0.04, times=[0.039])
    check(image.getpixel((10, 10))[0] > 220, "se perdió el único cuadro", "se inventaría un fotograma negro")


@pytest.mark.parametrize("duration,times", [(0, None), (1, []), (2, [-1]), (2, [2]), (2, [float("nan")])])
def test_invalid_window_is_rejected(duration, times):
    with pytest.raises(ValueError, match="instantes|duración"):
        contact_sheet("x.mp4", duration, times=times)


def test_missing_media_reports_failure(tmp_path):
    with pytest.raises(RuntimeError, match="cuadro"):
        contact_sheet(tmp_path / "missing.mp4", 1)


class VisualPeer:
    """Capture data at the external inference boundary; the frame and audio paths stay real."""

    def __init__(self):
        self.requests = []

    def ask(self, system, prompt, schema, *, images=(), max_tokens=512):
        self.requests.append((system, prompt, images))
        return {"summary": "Color rojo y azul.", "performance": "Sin personas.", "framing": "Se llena el cuadro."}


def test_observation_keeps_speech_and_project_out_of_the_visual_prompt(tmp_path):
    model = VisualPeer()
    progress = []
    words = [{"word": "ornitorrinco", "start": 0, "end": 0.4}]
    report = observe(model, make_video(tmp_path), words, 2.0, progress=progress.append)
    check(report["visual"].get("performance") == "Sin personas." and progress and len(model.requests) == 1,
          "no llegó la observación o el progreso", "el director necesita separar el plano de la voz")
    system, prompt, images = model.requests[0]
    check("contraprueba" in system, "Falta contrastar la observación con el material",
          "una valoración previa podría condicionar la lectura de la acción")
    check("ornitorrinco" not in system + prompt and "private-project" not in system + prompt,
          "se reveló información ajena a la imagen", "el modelo podría inventar lo que cree que va a ver")
    check(len(images) == 1 and Image.open(io.BytesIO(images[0])).format == "JPEG",
          "falta una hoja de cuadros real", "el modelo debe ver el video")
    check(report["voice"] == {"has_audio": False, "pace": 0.5, "emphasis": [], "pauses": [],
                              "pitch_hz": [None], "levels_dbfs": [None]},
          "se inventaron mediciones de una pista ausente", "la transcripción no equivale a un análisis del sonido")


def test_silent_input_is_still_visible(tmp_path):
    report = observe(VisualPeer(), make_video(tmp_path, duration=0.1), [], 0.1)
    check(bool(report["visual"]) and report["voice"] == {"has_audio": False, "pace": 0.0, "emphasis": [],
                                                        "pauses": [], "pitch_hz": [], "levels_dbfs": []},
          "se descartó el video mudo o se le atribuyó voz", "una toma de apoyo puede ser muda")


def test_invalid_timing_prevents_inference(tmp_path):
    model = VisualPeer()
    with pytest.raises(ValueError, match="words"):
        observe(model, tmp_path / "clip.mp4", [{"word": "Final", "start": 2, "end": 3}], 1)
    check(not model.requests, "se procesó una toma con tiempos inválidos", "los acentos saldrían desfasados")


def speech(tmp_path, levels, frequencies):
    """Half-second synthetic vowels with known fundamental frequencies and amplitudes."""
    rate = 16000
    time = np.arange(rate // 2) / rate
    samples = np.concatenate([level * np.sin(2 * np.pi * hz * time)
                              for level, hz in zip(levels, frequencies)])
    path = tmp_path / "voice.wav"
    with wave.open(str(path), "wb") as output:
        output.setparams((1, 2, rate, 0, "NONE", "NONE"))
        output.writeframes((32767 * samples).astype("<i2").tobytes())
    return make_video(tmp_path, duration=len(levels) / 2, audio=path)


def script(count):
    return [{"word": "a", "start": i / 2 + 0.03, "end": (i + 1) / 2 - 0.03} for i in range(count)]


@pytest.mark.parametrize("name,levels,emphasis", [
    ("inaudiblemente más baja", [-27.43, -27.44, -27.45, -27.44], [2]),
    ("claramente más baja", [-27, -27, -31, -27], []),
])
def test_a_higher_word_counts_unless_it_is_audibly_quieter(name, levels, emphasis):
    result = prosody._emphasis(levels, [120.3, 120.3, 190.5, 120.3])
    check(result == emphasis, f"una palabra aguda {name} dio énfasis {result} en vez de {emphasis}",
          "convertir el audio mueve el nivel unas centésimas según la versión de FFmpeg", "prosody.py")


@pytest.mark.parametrize("levels,pitch,emphasis", [
    ([0.02, 0.1, 0.02, 0.02], [120] * 4, [1]),
    ([0.06] * 4, [120, 120, 190, 120], [2]),
    ([0.05] * 4, [210] * 4, []),
])
def test_the_emphasis_follows_the_voice_not_the_written_words(tmp_path, levels, pitch, emphasis):
    video = speech(tmp_path, levels, pitch)
    report = observe(VisualPeer(), video, script(4), 2)["voice"]
    check(report["emphasis"] == emphasis, f"énfasis incorrecto {report['emphasis']} frente a {emphasis}",
          "la primera sílaba fuerte o aguda debe guiar al director", "prosody.py")
    check(report["pitch_hz"] == pytest.approx(pitch, rel=0.04), "no se siguió el tono de las vocales",
          "el texto por sí solo no permite escuchar el énfasis", "prosody.py")
    expected = 20 * np.log10(np.array(levels) / np.sqrt(2))
    check(report["levels_dbfs"] == pytest.approx(expected, abs=1), "nivel distinto de la señal original",
          "no se debe confundir la voz de entrada con la normalizada", "prosody.py")


def test_stop_for_breath_has_no_false_emphasis(tmp_path):
    video = speech(tmp_path, [0.05, 0, 0.05, 0], [210] * 4)
    words = script(4)
    report = observe(VisualPeer(), video, [words[0], words[2], words[3]], 2)["voice"]
    check(report["pauses"] == [{"after_word": 0, "seconds": 0.56}],
          "no se ubicó la pausa real", "el director debe conservar el espacio expresivo", "prosody.py")
    check(report["levels_dbfs"][-1] is None and report["pitch_hz"][-1] is None and not report["emphasis"],
          "se asignó énfasis a un silencio", "un hueco en la toma no es una sílaba", "prosody.py")
    check(report["has_audio"] and report["pace"] == 1.5, "ritmo calculado sin duración de pausas",
          "el espacio entre frases afecta al ritmo", "prosody.py")
    json.dumps(report, allow_nan=False)


def test_audio_track_without_words_has_no_vocal_measurements(tmp_path):
    video = speech(tmp_path, [0.1, 0.1], [210, 310])
    report = observe(VisualPeer(), video, [], 1)["voice"]
    check(report == {"has_audio": True, "pace": 0.0, "emphasis": [], "pauses": [],
                     "pitch_hz": [], "levels_dbfs": []}, "pista instrumental contada como voz",
          "no se acreditan palabras cuando no hay transcripción", "prosody.py")


def test_delayed_audio_aligns_with_video_and_stops_before_the_last_picture(tmp_path):
    video = tmp_path / "offset.mp4"
    subprocess.run([ff.ffmpeg(), "-v", "error", "-f", "lavfi", "-i", "color=black:size=96x96:d=8",
                    "-itsoffset", "3.5", "-f", "lavfi", "-i", "sine=frequency=150:duration=0.45",
                    "-c:v", "libx264", "-c:a", "aac", str(video)], check=True)
    words = [{"word": "voz", "start": start, "end": start + 0.25} for start in (0, 3.55, 7.5)]
    report = observe(VisualPeer(), video, words, 8)["voice"]
    first, middle, last = report["pitch_hz"]
    check(first is None and middle == pytest.approx(150, abs=2) and last is None,
          "la voz perdió el desfase original o se inventó audio al final",
          "se enfatizaría una palabra que no se oye", "prosody.py")
