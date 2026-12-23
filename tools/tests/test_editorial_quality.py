"""Control del archivo final y de la evidencia del compositor y la mezcla."""
import math
import subprocess

import pytest

import ff
import render_cache
from editorial import quality_export
from editorial.plan import build_plan
from editorial.quality import review


SDR_TAGS = {"color_space": "bt709", "color_primaries": "bt709", "color_transfer": "bt709", "color_range": "tv"}


def _clip(output, tags):
    names = {"color_space": "colorspace", "color_primaries": "color_primaries",
             "color_transfer": "color_trc", "color_range": "range"}
    labels = ":".join(f"{names[key]}={value}" for key, value in tags.items() if value)
    subprocess.run([
        ff.ffmpeg(), "-v", "error", "-f", "lavfi", "-i", "testsrc2=s=640x360:r=25:d=1.6",
        "-f", "lavfi", "-i", "sine=frequency=500:duration=1.6:sample_rate=48000",
        "-vf", f"setparams={labels}", "-c:v", "libx264", "-c:a", "aac", "-af", "volume=2", "-ac", "2", output,
    ], check=True)
    return output


@pytest.fixture(autouse=True)
def own_cache(tmp_path_factory, monkeypatch):
    monkeypatch.setenv(render_cache.VARIABLE, str(tmp_path_factory.mktemp("cache")))


@pytest.fixture(scope="module")
def video(tmp_path_factory):
    return _clip(tmp_path_factory.mktemp("review") / "clip.mp4", SDR_TAGS)


@pytest.fixture
def edit():
    words = [{"word": "Listo", "start": 0.4, "end": 1.2}]
    report = {
        "width": 640, "height": 360, "fps": 25, "duration": 1.6, "camera_motion": True,
        "events": build_plan(words, 1.6, {}),
        "boxes": [
            {"layer": "text", "start": 0.4, "end": 1.2, "x": 290, "y": 270, "width": 60, "height": 22,
             "foreground": [255] * 3, "background": [0] * 3},
            {"layer": "graphic", "start": 0.4, "end": 1.05, "x": 490, "y": 200, "width": 35, "height": 35},
        ],
        "audio": {"has_source_audio": True, "sfx_count": 1, "peak_dbfs": -3, "sfx_over_voice_db": -20, "music_over_voice_db": None},
    }
    return report, words


def expect(issues, code, severity="error"):
    findings = [item for item in issues if item["code"] == code and item["severity"] == severity]
    assert findings, f"ERROR: falta {code}. POR QUÉ: el defecto pasa inadvertido. CÓMO: revisá review en tools/editorial/quality.py."
    for finding in findings:
        assert all(label in finding["message"] for label in ("ERROR:", "POR QUÉ:", "CÓMO:")), (
            f"ERROR: diagnóstico incompleto para {code}. POR QUÉ: falta el motivo o la forma de corregirlo. "
            "CÓMO: revisá el formato de add en tools/editorial/quality.py."
        )


@pytest.mark.parametrize("layer", ["text", "graphic", "camera", "sfx"])
def test_missing_layer(video, edit, layer):
    report, words = edit
    report["events"] = [item for item in report["events"] if item["layer"] != layer]
    expect(review(video, report, words), "missing_layer")


@pytest.mark.parametrize("change,code", [
    ({"x": 15}, "safe_area"),
    ({"x": 500, "y": 215}, "overlap"),
    ({"height": 3}, "text_size"),
    ({"foreground": [30] * 3}, "contrast"),
])
def test_unreadable_text(video, edit, change, code):
    report, words = edit
    report["boxes"][0].update(change)
    expect(review(video, report, words), code)


@pytest.mark.parametrize("change,code", [
    ({"sfx_count": 0}, "missing_sound"),
    ({"music_over_voice_db": -2}, "music_level"),
    ({"sfx_over_voice_db": -1}, "sfx_level"),
    ({"peak_dbfs": 0}, "peak"),
])
def test_bad_mix(video, edit, change, code):
    report, words = edit
    report["audio"].update(change)
    expect(review(video, report, words), code)


@pytest.mark.parametrize("layer,change,code", [
    ("text", {"start": 0.7}, "sync"),
    ("sfx", {"start": 0.5, "end": 0.6}, "sync"),
    ("camera", {"end": 0.12}, "motion"),
    ("graphic", {"end": 1.7}, "incomplete"),
])
def test_timing(video, edit, layer, change, code):
    report, words = edit
    next(event for event in report["events"] if event["layer"] == layer).update(change)
    expect(review(video, report, words), code)


def test_congestion_and_missing_graphic(video, edit):
    report, words = edit
    report["boxes"].pop()
    graphic = next(event for event in report["events"] if event["layer"] == "graphic")
    report["events"].extend([dict(graphic), dict(graphic)])
    findings = review(video, report, words)
    expect(findings, "missing_art")
    expect(findings, "density", "warning")
    expect(findings, "repetition", "warning")


def test_invalid_export(video, edit, tmp_path):
    report, words = edit
    report["duration"] = 2.2
    expect(review(video, report, words), "duration")
    report["width"] = 1080
    expect(review(video, report, words), "format")
    damaged = tmp_path / "incomplete.mp4"
    damaged.write_bytes(video.read_bytes()[:100])
    expect(review(damaged, report, words), "decode")


@pytest.mark.parametrize("field,value", [
    ("color_space", "smpte170m"), ("color_primaries", "bt2020"),
    ("color_transfer", "arib-std-b67"), ("color_range", "pc"),
])
def test_incompatible_color_blocks_the_sdr_export(edit, tmp_path, field, value):
    report, words = edit
    video = _clip(tmp_path / "different.mp4", {**SDR_TAGS, field: value})
    expect(review(video, report, words), "color_mismatch")
    assert report["export"].get(field) == value, (
        f"ERROR: falta la etiqueta medida de {field}. POR QUÉ: se perdería el motivo del cambio de color. "
        "CÓMO: conservá el dato de ffprobe en tools/editorial/quality_export.py."
    )


def test_missing_tag_warns_without_rejecting_the_clip(edit, tmp_path):
    report, words = edit
    video = _clip(tmp_path / "unspecified.mp4", {**SDR_TAGS, "color_transfer": None})
    findings = review(video, report, words)
    expect(findings, "color_unverified", "warning")
    assert all(issue["severity"] != "error" for issue in findings), (
        "ERROR: se rechazó el video sin una desviación medida. POR QUÉ: puede ser una exportación anterior. "
        "CÓMO: separá las etiquetas ausentes de las incompatibles en tools/editorial/quality_export.py."
    )
    assert report["export"]["color_transfer"] is None and report["export"]["color_space"] == "bt709", (
        "ERROR: el informe completa u omite datos de color. POR QUÉ: confundiría un supuesto con una medición. "
        "CÓMO: guardá null solo en el campo ausente en tools/editorial/quality_export.py."
    )


def test_decoded_video_is_frozen_and_muted(edit, tmp_path):
    report, words = edit
    output = tmp_path / "silent.mp4"
    subprocess.run([
        ff.ffmpeg(), "-v", "error", "-f", "lavfi", "-i", "color=black:s=640x360:r=25:d=1.6",
        "-f", "lavfi", "-i", "anullsrc=d=1.6:r=48000", "-c:v", "libx264", "-c:a", "aac", output,
    ], check=True)
    findings = review(output, report, words)
    expect(findings, "silent")
    assert not any(issue["code"] == "loudness" for issue in findings), (
        "ERROR: aviso de sonoridad ante silencio digital. POR QUÉ: no hay una medición integrada válida. "
        "CÓMO: revisá la puerta de _measure_audio en tools/editorial/quality_export.py."
    )
    expect(findings, "color_unverified", "warning")
    assert report.get("export") == {"lufs": None, "true_peak_dbtp": None, **dict.fromkeys(SDR_TAGS)}, (
        "ERROR: se asignaron niveles al silencio digital. POR QUÉ: el informe debe distinguir silencio de un valor medido. "
        "CÓMO: revisá el tratamiento de valores sin señal en tools/editorial/quality_export.py."
    )
    expect(findings, "freeze", "warning")


def test_missing_word_does_not_leave_a_clean_report(video, edit):
    report, words = edit
    words.append({"word": "ahora", "start": 1.3, "end": 1.58})
    expect(review(video, report, words), "word_coverage")


def test_no_false_alarms_with_normal_motion_and_sync(video, edit):
    report, words = edit
    assert not review(video, report, words), (
        "ERROR: se marca una edición válida. POR QUÉ: la sincronía y el movimiento cumplen el plan. "
        "CÓMO: revisá los hallazgos de review en tools/editorial/quality.py."
    )


def test_graphic_can_follow_text_across_several_boxes(video, edit):
    report, words = edit
    graphic = report["boxes"][1]
    graphic.update(start=0.44, end=0.7)
    report["boxes"].append({**graphic, "start": 0.7, "end": 1.05})
    assert not review(video, report, words), (
        "ERROR: se rechaza un gráfico que sigue al texto. POR QUÉ: puede recorrer varias cajas en el mismo intervalo. "
        "CÓMO: revisá los intervalos de _timeline en tools/editorial/quality.py."
    )


@pytest.mark.parametrize("value", [False, None])
def test_rejects_planned_zoom_without_render_evidence(video, edit, value):
    report, words = edit
    if value is None:
        report.pop("camera_motion")
    else:
        report["camera_motion"] = value
    expect(review(video, report, words), "missing_motion")


def test_export_records_loudness_and_peak_of_the_final_track(video, edit):
    report, words = edit
    review(video, report, words)
    assert "export" in report, "ERROR: falta la medición final. POR QUÉ: AAC cambia la mezcla. CÓMO: revisá _measure_audio en tools/editorial/quality_export.py."
    assert -16.5 <= report["export"]["lufs"] <= -11.5, (
        "ERROR: sonoridad fuera del margen de −14 ± 2,5 LUFS. POR QUÉ: el informe debe medir el AAC final. "
        "CÓMO: revisá la lectura de sonoridad integrada en tools/editorial/quality_export.py."
    )
    assert -18 < report["export"]["true_peak_dbtp"] < -10, (
        "ERROR: pico verdadero inesperado en la pista de prueba. POR QUÉ: una medida errónea ocultaría distorsión. "
        "CÓMO: revisá la lectura del pico de ebur128 en tools/editorial/quality_export.py."
    )
    assert report["export"].items() >= SDR_TAGS.items(), (
        "ERROR: faltan datos de color de la imagen. POR QUÉ: la medición de audio puede pisar los datos del video. "
        "CÓMO: reuní las cuatro etiquetas de ffprobe y los dos niveles en tools/editorial/quality_export.py."
    )


@pytest.mark.parametrize("gain", ["-20dB", "6dB"])
def test_loudness_warning_applies_only_to_sources_with_audio(video, edit, tmp_path, gain):
    report, words = edit
    output = tmp_path / "remix.mp4"
    subprocess.run([ff.ffmpeg(), "-v", "error", "-i", video, "-c:v", "copy",
                    "-af", f"volume={gain}", "-c:a", "aac", output], check=True)
    expect(review(output, report, words), "loudness", "warning")
    report["audio"]["has_source_audio"] = False
    assert not any(issue["code"] == "loudness" for issue in review(output, report, words)), (
        "ERROR: se avisa por sonoridad sin audio de origen. POR QUÉ: el nivel de los efectos solos no representa la voz. "
        "CÓMO: revisá el uso de has_source_audio en tools/editorial/quality_export.py."
    )


@pytest.mark.parametrize("track,limit", [("music", -15), ("sfx", -9)])
def test_mix_limit_accepts_float_noise_but_not_a_thousandth_of_a_db(video, edit, track, limit):
    report, words = edit
    key = track + "_over_voice_db"
    report["audio"][key] = math.nextafter(limit, math.inf)
    assert not review(video, report, words), (
        "ERROR: se rechaza el margen exacto. POR QUÉ: la medida RMS puede diferir un paso de coma flotante. "
        "CÓMO: revisá la comparación de niveles en tools/editorial/quality.py."
    )
    report["audio"][key] = limit + 0.001
    expect(review(video, report, words), track + "_level")


def test_the_same_export_is_decoded_once(video, edit, tmp_path, monkeypatch):
    """Decoding everything again costs more than the rest of a repeated render."""
    report, words = edit
    copy, decoded, run = tmp_path / "copy.mp4", [], quality_export.subprocess.run
    copy.write_bytes(video.read_bytes())
    monkeypatch.setattr(quality_export.subprocess, "run", lambda command, **options: (
        decoded.append(command) if "-xerror" in command else None) or run(command, **options))

    def inspect():
        decoded.clear()
        issues = review(copy, report, words)
        return [issue["code"] for issue in issues], report["export"], len(decoded)
    first, again = inspect(), inspect()
    broken = bytearray(copy.read_bytes())
    broken[len(broken) // 3:len(broken) // 2] = bytes(len(broken) // 2 - len(broken) // 3)
    copy.write_bytes(broken)
    damaged = inspect()
    assert first[:2] == again[:2] and (first[2], again[2], damaged[2]) == (1, 0, 1) and "decode" in damaged[0], (
        f"ERROR: la revisión dio {first}, {again} al repetir y {damaged} con el archivo dañado. POR QUÉ: revisar de nuevo los "
        "mismos bytes frena cada render, y no revisar otros deja pasar un video roto. "
        "CÓMO: revisá _decode_log en tools/editorial/quality_export.py.")
