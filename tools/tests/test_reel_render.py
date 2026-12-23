"""Medir el video que se entrega, incluidos los cuadros codificados y las zonas donde cambian."""
import json
import os
import subprocess
import sys

import numpy as np
import pytest
from PIL import Image

import ff
import raster
import reel
import segments


def test_story_hook_preserves_layout():
    # slides.story_overlay también usa el gancho de reel.
    image = Image.new("RGBA", (1080, 1920))
    reel.draw_hook(image, {**reel.DEFAULTS, "hook": ["La *clave*", "es ritmo"]})
    left, top, right, bottom = image.getbbox()
    assert abs((left + right) / 2 - 540) < 10, (
        "ERROR: el gancho quedó descentrado. POR QUÉ: se desplaza en las historias. "
        "CÓMO: revisá el ancho de las líneas en tools/editorial/visual.py."
    )
    assert abs((top + bottom) / 2 - 330) < 10, (
        "ERROR: el gancho se alejó de y=330. POR QUÉ: invade el espacio del plano. "
        "CÓMO: revisá la altura de las líneas en tools/editorial/visual.py."
    )
    assert (67, 190, 90, 255) in image.crop(image.getbbox()).get_flattened_data(), (
        "ERROR: falta la barra verde. POR QUÉ: se pierde el énfasis de la palabra clave. "
        "CÓMO: revisá el dibujo del gancho en tools/editorial/visual.py."
    )


@pytest.fixture(scope="module", params=["vertical", "horizontal"])
def rendered(request, tmp_path_factory):
    folder = tmp_path_factory.mktemp(request.param)
    source = folder / "clip.mp4"
    output = folder / "edited.mp4"
    words_path = folder / "clip.words.json"
    config_path = folder / "config.json"
    # Una barra blanca fija permite medir el zoom sin depender del contenido de los subtítulos.
    size = "360x640" if request.param == "vertical" else "640x360"
    subprocess.run([
        ff.ffmpeg(), "-v", "error", "-f", "lavfi", "-i",
        f"color=c=black:s={size}:r=25:d=1.6,drawbox=x=iw*0.3:y=0:w=10:h=ih:t=fill:color=white",
        "-f", "lavfi", "-i", "sine=frequency=440:duration=1.6", "-c:v", "libx264", str(source),
    ], check=True)
    words = [{"word": "Error", "start": 0, "end": 1.4}]
    words_path.write_text(json.dumps(words))
    config_path.write_text(json.dumps({
        "input": str(source), "output": str(output), "format": request.param,
        "words": str(words_path), "hook": ["La *clave*", "es ritmo"],
    }))
    mode = "cpu" if request.param == "vertical" else "auto"
    result = subprocess.run([sys.executable, reel.__file__, str(config_path)], capture_output=True, text=True,
                            env={**os.environ, "EKIA_VIDEO_ENCODER": mode})
    assert result.returncode == 0, (
        f"ERROR: falló la edición {request.param}. POR QUÉ: no se puede comprobar el archivo final. "
        f"CÓMO: revisá la exportación en tools/reel.py. {result.stderr}"
    )
    assert "\033" not in result.stderr, (
        "ERROR: hay escapes ANSI en una salida capturada. POR QUÉ: dificultan la lectura del registro. "
        "CÓMO: revisá la detección de terminal en tools/console_ui.py."
    )
    assert json.loads(output.with_suffix(".words.json").read_text(encoding="utf-8")) == words, (
        "ERROR: cambió la transcripción de salida. POR QUÉ: se altera el texto o la sincronía en Reloop. "
        "CÓMO: revisá la escritura de words.json en tools/reel.py."
    )
    return request.param, output


def test_render_geometry(rendered):
    orientation, output = rendered
    probe = subprocess.check_output([
        ff.ffprobe(), "-v", "error", "-select_streams", "v:0", "-show_streams", "-of", "json", str(output),
    ])
    stream = json.loads(probe)["streams"][0]
    expected_size = (1080, 1920) if orientation == "vertical" else (1920, 1080)
    assert (stream["width"], stream["height"]) == expected_size, (
        "ERROR: formato incorrecto. POR QUÉ: se corta el plano. CÓMO: revisá format en tools/reel.py."
    )
    assert stream.get("color_transfer") == "bt709", (
        "ERROR: color sin identificar. POR QUÉ: la reproducción cambia. CÓMO: revisá la conversión SDR en tools/reel.py."
    )


def test_camera_moves_and_settles(rendered):
    _, output = rendered
    gray = subprocess.check_output([
        ff.ffmpeg(), "-v", "error", "-i", str(output), "-vf", "scale=360:640",
        "-pix_fmt", "gray", "-f", "rawvideo", "-",
    ])
    frames = np.frombuffer(gray, dtype=np.uint8).reshape(-1, 640, 360)
    stripe = (frames[:, 320, :] > 140).argmax(axis=1)
    assert np.ptp(stripe) >= 2, (
        "ERROR: la cámara quedó fija. POR QUÉ: se perdió el acento. CÓMO: revisá el zoom en tools/editorial/visual.py."
    )
    assert abs(stripe[0] - stripe[-1]) <= 1, (
        "ERROR: la cámara no vuelve al encuadre inicial. POR QUÉ: el próximo corte arranca desplazado. "
        "CÓMO: revisá la salida del zoom en tools/editorial/visual.py."
    )
    assert np.abs(np.diff(stripe)).max() <= 2, (
        "ERROR: la barra salta más de dos píxeles por cuadro. POR QUÉ: la cámara se mueve a tirones. "
        "CÓMO: revisá la curva de zoom en tools/editorial/visual.py."
    )


def test_render_manifest(rendered):
    orientation, output = rendered
    manifest = output.with_suffix(".editorial.json")
    assert manifest.exists(), (
        "ERROR: falta informe. POR QUÉ: no se pueden verificar las capas. CÓMO: revisá la salida de tools/reel.py."
    )
    report = json.loads(manifest.read_text(encoding="utf-8"))
    codec = report.get("video_encoder")
    assert codec and (codec == "libx264" if orientation == "vertical" else codec.startswith(("libx264", "h264_"))), (
        f"ERROR: codificador inesperado {codec}. POR QUÉ: se perdió el modo de exportación de {orientation}. "
        "CÓMO: revisá EKIA_VIDEO_ENCODER y el informe de tools/reel.py.")
    streams = json.loads(subprocess.check_output([
        ff.ffprobe(), "-v", "error", "-show_streams", "-of", "json", str(output),
    ]))["streams"]
    assert [stream["codec_name"] for stream in streams] == ["h264", "aac"], (
        "ERROR: faltan H.264 y AAC. POR QUÉ: el MP4 debe conservar imagen y mezcla. "
        "CÓMO: revisá la selección de pistas en tools/reel.py.")
    assert [streams[0].get(key) for key in ("pix_fmt", "color_space", "color_transfer", "color_primaries")] == [
        "yuv420p", "bt709", "bt709", "bt709"], (
        "ERROR: formato SDR incorrecto. POR QUÉ: cambia el color al publicar. "
        "CÓMO: revisá el filtro de salida en tools/reel.py.")
    assert {event["layer"] for event in report["events"]} == {"camera", "text", "sfx", "graphic"}, (
        "ERROR: las capas del plan difieren de las cuatro esperadas. POR QUÉ: no se puede comprobar la edición. "
        "CÓMO: revisá los eventos de tools/editorial/plan.py."
    )
    assert {box["layer"] for box in report["boxes"]} == {"hook", "text", "graphic"}, (
        "ERROR: las cajas no corresponden a título, texto y gráfico. POR QUÉ: queda incompleto el control de solapamientos. "
        "CÓMO: revisá el registro de cajas en tools/editorial/visual.py."
    )
    assert report["audio"], (
        "ERROR: el informe de sonido está vacío. POR QUÉ: no se pueden verificar los niveles de la mezcla. "
        "CÓMO: guardá el resultado de mix_audio en tools/reel.py."
    )


def test_safe_moving_overlays(rendered):
    orientation, output = rendered
    frames = subprocess.check_output([
        ff.ffmpeg(), "-v", "error", "-i", str(output), "-vf", "scale=360:640",
        "-pix_fmt", "rgb24", "-f", "rawvideo", "-",
    ])
    image = np.frombuffer(frames, dtype=np.uint8).reshape(-1, 640, 360, 3)
    # El rojo de la cruz aparece y se retira. El texto blanco se mueve sin tocar la interfaz.
    red = (image[:, :, :, 0] > 150) & (image[:, :, :, 1] < 120)
    assert red.sum(axis=(1, 2)).max() > 45 and not red[-1].any(), (
        "ERROR: falta la señal de error. POR QUÉ: se pierde el énfasis. CÓMO: revisá graphic en tools/editorial/visual.py."
    )
    subtitle_top = 409 if orientation == "vertical" else 470
    subtitle_bottom = 487 if orientation == "vertical" else 610
    subtitle = image[:, subtitle_top:subtitle_bottom, 135:260, :].min(axis=3) > 180
    assert np.ptp(subtitle[:10].sum(axis=(1, 2))) > 20, (
        "ERROR: la entrada del subtítulo no se distingue. POR QUÉ: se pierde la animación. "
        "CÓMO: revisá la escala inicial en tools/editorial/visual.py."
    )
    assert not subtitle[-1].any(), (
        "ERROR: el subtítulo sigue al final del plano. POR QUÉ: ya terminó la palabra. "
        "CÓMO: revisá el retiro de eventos en tools/editorial/visual.py."
    )
    assert not (image[:, subtitle_bottom:, 135:260, :].min(axis=3) > 180).any(), (
        "ERROR: el subtítulo supera el límite inferior. POR QUÉ: puede quedar debajo de la interfaz. "
        "CÓMO: ajustá la posición en tools/editorial/visual.py."
    )


def test_hlg_preserves_near_white_detail(tmp_path):
    """Dos cartas cercanas al blanco en HLG deben distinguirse en el cuadro SDR."""
    source = tmp_path / "hlg.mp4"
    subprocess.run([
        ff.ffmpeg(), "-v", "error", "-f", "lavfi", "-i",
        "color=s=160x90:r=25:d=0.08,geq=lum='if(lt(X,W/2),185,215)':cb=128:cr=128,"
        "setparams=color_primaries=bt2020:color_trc=arib-std-b67:colorspace=bt2020nc",
        "-c:v", "libx264", str(source),
    ], check=True)
    size = 160, 90
    planar = next(segments.read_frames(segments.Source(str(source), reel._sdr_filter(str(source)), size, 25), 0, 1))
    row = raster.to_rgba(planar, size, raster.color_table())[0].astype(int)
    assert row[120, 0] - row[40, 0] >= 15, (
        "ERROR: se empastaron las luces HLG. POR QUÉ: se pierde detalle en las caras. "
        "CÓMO: revisá la conversión HDR en tools/reel.py."
    )


def test_focus_follows_visible_word():
    from editorial.visual import compose

    words = [{"word": "cientos"}, {"word": "de"}]
    events = [
        {"layer": "graphic", "kind": "underline", "word_index": 0, "start": 0, "end": 0.6, "strength": 0.6},
        {"layer": "text", "kind": "emphasis", "word_index": 0, "start": 0, "end": 0.3, "strength": 0.6},
        {"layer": "text", "kind": "word", "word_index": 1, "start": 0.3, "end": 1, "strength": 0.3},
    ]
    report = {"events": events, "fps": 25, "duration": 1, "boxes": []}
    frames = (Image.new("RGB", (1080, 1920), "white") for _ in range(12))
    for index, frame in enumerate(compose(frames, report, words, reel.DEFAULTS)):
        if index in (5, 11):
            time = index / 25
            boxes = {box["layer"]: box for box in report["boxes"] if box["start"] <= time < box["end"]}
            mark, text = boxes["graphic"], boxes["text"]
            assert 0 < mark["y"] - (text["y"] + text["height"]) < 16, (
                "ERROR: foco separado del texto. POR QUÉ: parece un objeto flotante. "
                "CÓMO: en tools/editorial/visual.py ubicá el énfasis junto al texto activo."
            )
            assert mark["x"] == text["x"] and mark["width"] == text["width"], (
                f"ERROR: el subrayado no coincide con la palabra del cuadro {index}. POR QUÉ: señala un texto equivocado. "
                "CÓMO: revisá la caja activa en tools/editorial/visual.py."
            )
            assert mark["y"] + mark["height"] <= 1460, (
                "ERROR: el subrayado pasa de y=1460. POR QUÉ: se superpone con la descripción. "
                "CÓMO: reservá espacio bajo el texto en tools/editorial/visual.py."
            )
            assert np.asarray(frame)[mark["y"]:mark["y"] + mark["height"]].min() < 50, (
                f"ERROR: no aparece el trazo oscuro en el cuadro {index}. POR QUÉ: se pierde el contraste sobre blanco. "
                "CÓMO: revisá el contorno del subrayado en tools/editorial/visual.py."
            )


@pytest.mark.parametrize("voice", [False, True])
def test_title_for_first_sentence_or_whole_silent_video(voice):
    from editorial.visual import compose
    words = ([{"word": "Antes.", "start": 0, "end": 0.5},
              {"word": "Después", "start": 0.6, "end": 1.2}] if voice else [])
    config = {**reel.DEFAULTS, "hook": ["La *clave*"]}
    report = {"events": reel.build_plan(words, 1.2, config), "fps": 25, "duration": 1.2, "boxes": []}
    frames = (Image.new("RGB", (1080, 1920)) for _ in range(25))
    for index, frame in enumerate(compose(frames, report, words, config)):
        title = frame.crop((0, 220, 1080, 550))
        if index == 5:
            assert title.getbbox(), (
                "ERROR: el gancho no aparece en el quinto cuadro. POR QUÉ: se pierde el título de apertura. "
                "CÓMO: revisá la entrada del título en tools/editorial/visual.py."
            )
        if index == 24:
            assert bool(title.getbbox()) == (not voice), (
                "ERROR: gancho fuera de tiempo. POR QUÉ: contradice al resto de la pieza. "
                "CÓMO: en tools/editorial/visual.py respetá el fin de la primera oración si hay voz."
            )


def test_silent_source_with_hook_needs_no_transcript(tmp_path):
    source, output = tmp_path / "silent.mp4", tmp_path / "title.mp4"
    subprocess.run([ff.ffmpeg(), "-v", "error", "-f", "lavfi", "-i", "color=s=360x640:d=1.2",
                    "-c:v", "libx264", str(source)], check=True)
    config_path = tmp_path / "config.json"
    config_path.write_text(json.dumps({"input": str(source), "output": str(output), "hook": ["La *clave*"]}))
    result = subprocess.run([sys.executable, reel.__file__, str(config_path)], capture_output=True, text=True)
    assert result.returncode == 0, (
        "ERROR: falló la edición sin pista de audio. POR QUÉ: el título debería bastar para editar. "
        f"CÓMO: revisá la detección de audio en tools/reel.py. {result.stderr}"
    )
    report = json.loads(output.with_suffix(".editorial.json").read_text(encoding="utf-8"))
    boxes = {box["layer"]: box for box in report["boxes"]}
    assert set(boxes) == {"graphic", "hook"}, (
        "ERROR: las capas visibles del video mudo difieren del título y su gráfico. POR QUÉ: queda incompleta la señal visual. "
        "CÓMO: revisá el caso sin voz en tools/editorial/visual.py."
    )
    assert 0 < boxes["graphic"]["y"] - (boxes["hook"]["y"] + boxes["hook"]["height"]) < 16, (
        "ERROR: el énfasis se separa del título en el video mudo. POR QUÉ: se pierde la asociación visual. "
        "CÓMO: anclá el gráfico al título en tools/editorial/visual.py."
    )


def test_error_in_export_is_reported_and_returns_nonzero(tmp_path):
    source, output = tmp_path / "short.mp4", tmp_path / "final.mp4"
    subprocess.run([ff.ffmpeg(), "-v", "error", "-f", "lavfi", "-i", "color=s=360x640:d=1.2",
                    "-c:v", "libx264", str(source)], check=True)
    config_path = tmp_path / "config.json"
    words_path = tmp_path / "short.words.json"
    words_path.write_text(json.dumps([{"word": "Error", "start": 0, "end": 1}]))
    config_path.write_text(json.dumps({
        "input": str(source), "output": str(output), "hook": ["Antes"],
        "words": str(words_path), "sub_y": 330,
    }))
    result = subprocess.run([sys.executable, reel.__file__, str(config_path)], capture_output=True, text=True)
    assert result.returncode != 0, (
        "ERROR: se dio por válido un solapamiento. POR QUÉ: el título tapa el subtítulo. "
        "CÓMO: ejecutá review desde tools/reel.py antes de aprobar."
    )
    report = json.loads(output.with_suffix(".editorial.json").read_text(encoding="utf-8"))
    issue = next(item for item in report["issues"] if item["code"] == "overlap")
    assert issue["message"] in result.stderr, (
        "ERROR: la consola no muestra el solapamiento detectado. POR QUÉ: la persona desconoce qué corregir. "
        "CÓMO: imprimí el diagnóstico del informe en tools/reel.py."
    )


def test_report_requires_observed_camera_motion(rendered):
    _, output = rendered
    report = json.loads(output.with_suffix(".editorial.json").read_text(encoding="utf-8"))
    assert report.get("camera_motion") is True, (
        "ERROR: falta evidencia de zoom. POR QUÉ: un evento previsto puede no verse. "
        "CÓMO: registrá el desplazamiento efectivo en tools/editorial/visual.py."
    )


def test_invisible_zoom_has_no_camera_motion():
    from editorial.visual import compose
    report = {"events": [{"layer": "camera", "kind": "push", "strength": 0.00001,
                           "start": 0, "end": 0.3}], "fps": 25, "duration": 0.3, "boxes": []}
    frames = (Image.new("RGB", (1080, 1920)) for _ in range(7))
    for _ in compose(frames, report, [], reel.DEFAULTS):
        pass
    assert report.get("camera_motion") is False, (
        "ERROR: acento imperceptible. POR QUÉ: falta un desplazamiento real de cámara. "
        "CÓMO: medí el tamaño del recorte en tools/editorial/visual.py."
    )


def test_short_subtitles_borrow_only_available_silence():
    from editorial.visual import compose

    words = [{"word": "At", "start": 0, "end": 0.14},
             {"word": "work,", "start": 0.32, "end": 0.45},
             {"word": "como", "start": 1.0, "end": 1.08},
             {"word": "esto.", "start": 1.12, "end": 1.20}]
    config = {**reel.DEFAULTS, "sub_y": 220}
    report = {"events": reel.build_plan(words, 1.44, config), "fps": 25, "duration": 1.44, "boxes": []}
    original = json.dumps([words, report["events"]])
    frames = (Image.new("RGB", (640, 360)) for _ in range(36))
    visible = [index for index, frame in enumerate(compose(frames, report, words, config))
               if frame.crop((0, 190, 640, 250)).getbbox()]
    assert set(range(13)) <= set(visible) and set(range(25, 33)) <= set(visible), (
        f"ERROR: faltan cuadros de lectura en palabras breves, solo se ven {visible}. "
        "POR QUÉ: el texto parpadea aunque queda espacio antes de la siguiente palabra o del final. "
        "CÓMO: reservá tiempo de lectura en tools/editorial/visual.py y repetí test_short_subtitles_borrow_only_available_silence."
    )
    captions = [box for box in report["boxes"] if box["layer"] == "text"]
    assert ([box["start"] for box in captions] == [word["start"] for word in words]
            and all(first["end"] <= second["start"] for first, second in zip(captions, captions[1:]))
            and captions[-1]["end"] <= report["duration"] and 20 not in visible), (
        "ERROR: un subtítulo se adelantó, se superpuso o cubrió una pausa larga. POR QUÉ: distrae durante la pausa. "
        "CÓMO: limitá la permanencia al espacio disponible en tools/editorial/visual.py."
    )
    assert json.dumps([words, report["events"]]) == original, (
        "ERROR: el tiempo de lectura cambió el plan o la voz. POR QUÉ: otros motores y la mezcla dependen de esos tiempos. "
        "CÓMO: mantené los ajustes visuales dentro de tools/editorial/visual.py."
    )


@pytest.mark.parametrize("duration, words", [
    (1.12, [("The", 0.17, 0.31), ("web", 0.32, 0.58), ("is", 0.68, 0.87), ("for", 0.88, 1.03)]),
    (1.20, [("Hacé", 0.7, 1.12), ("clic", 1.12, 1.20)]),
    (1.20, [("Hacé", 0.7, 1.14), ("clic", 1.14, 1.20)]),
    (1.20, [("Hacé", 0.7, 1.16), ("clic", 1.16, 1.20)]),
])
def test_automatic_focus_only_marks_the_chosen_word(duration, words):
    from editorial.visual import compose

    words = [{"word": word, "start": start, "end": end} for word, start, end in words]
    config = {**reel.DEFAULTS, "sub_y": 220,
              "editorial": {"cues": [{"word_index": 1, "intent": "focus", "automatic": True}]}}
    report = {"events": reel.build_plan(words, duration, config), "fps": 25, "duration": duration, "boxes": []}
    frames = (Image.new("RGB", (640, 360)) for _ in range(round(duration * 25)))
    marked = []
    for index, frame in enumerate(compose(frames, report, words, config)):
        red, green, _ = frame.split()
        if np.any(np.asarray(green) > np.asarray(red)):
            marked.append(index)
    target = words[1]
    assert marked and all(target["start"] <= index / 25 < target["end"] for index in marked), (
        f"ERROR: el acento automático de «{target['word']}» se ve en los cuadros {marked}. "
        "POR QUÉ: una línea fuera del término elegido destaca palabras ajenas o queda flotando. "
        "CÓMO: limitá el dibujo a la palabra en tools/editorial/visual.py y repetí test_automatic_focus_only_marks_the_chosen_word."
    )
    visible = [index for index in range(round(duration * 25)) if target["start"] <= index / 25 < target["end"]]
    if len(visible) < 3:
        assert marked == visible, (
            f"ERROR: el trazo aparece en {marked} y el término en {visible}. POR QUÉ: la animación no cabe en dos cuadros. "
            "CÓMO: dibujá el subrayado breve completo en tools/editorial/visual.py."
        )


def test_encoder_retry_rebuilds_the_whole_reel_once(tmp_path, monkeypatch):
    import video_encoder

    monkeypatch.setenv("EKIA_HYPERFRAMES", "off")
    source = tmp_path / "source.mp4"
    output = tmp_path / "final.mp4"
    subprocess.run([
        ff.ffmpeg(), "-v", "error", "-f", "lavfi", "-i", "color=s=640x360:r=25:d=0.8",
        "-f", "lavfi", "-i", "sine=duration=0.8", "-c:v", "libx264", source,
    ], check=True)
    words = [{"word": "Hola", "start": 0, "end": .8}]
    cfg = {**reel.DEFAULTS, "input": str(source), "output": str(output), "sub_y": 240}
    report = {"duration": .8, "fps": 25, "width": 640, "height": 360, "boxes": [],
              "events": [{"layer": "text", "kind": "caption", "word_index": 0,
                          "start": 0, "end": .8, "strength": .8}]}
    render = reel.reel_renderer(cfg, report, words, source, reel.take_of(cfg, report), 20)
    codec = video_encoder.publish(video_encoder.Device("h264_unavailable"), 1_000_000,
                                  cfg["crf"], "format=yuv420p", output, render)
    assert codec == "libx264" and len(report["boxes"]) == 1, (
        "ERROR: reintento incompleto o capas duplicadas. POR QUÉ: quedaron datos del primer render. "
        "CÓMO: revisá el estado por intento en tools/reel.py.")
    pixels = subprocess.check_output([
        ff.ffmpeg(), "-v", "error", "-i", output, "-vf", "scale=160:90", "-pix_fmt", "gray", "-f", "rawvideo", "-",
    ])
    frames = np.frombuffer(pixels, dtype=np.uint8).reshape(-1, 90, 160)
    assert len(frames) == 20 and frames.max(axis=(1, 2)).min() > 180, (
        "ERROR: se perdieron cuadros o subtítulos. POR QUÉ: la CPU debe recomponer desde el inicio. "
        "CÓMO: revisá el reinicio del decodificador de tools/reel.py.")
