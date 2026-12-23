"""Exercise H.264 selection, real encoding and safe publication."""
from pathlib import Path
import subprocess

import pytest

import ff
import render_cache
import video_encoder as encoder


@pytest.fixture(autouse=True)
def own_cache(tmp_path_factory, monkeypatch):
    monkeypatch.setenv(render_cache.VARIABLE, str(tmp_path_factory.mktemp("cache")))


@pytest.mark.parametrize("system,expected", [
    ("Darwin", {"h264_videotoolbox"}),
    ("Windows", {"h264_nvenc", "h264_amf", "h264_qsv"}),
    ("Linux", {"h264_nvenc", "h264_vaapi"}),
    ("Other", set()),
])
def test_platform_candidates(system, expected):
    devices = encoder.candidates(system, ["/dev/dri/renderD128"])
    assert {item.codec for item in devices} == expected, (
        "ERROR: candidatos incorrectos. POR QUÉ: se probaría un motor incompatible. "
        "CÓMO: revisá candidates en tools/video_encoder.py.")


def test_measured_choice_needs_quality_speed_and_enough_remaining_work():
    cpu = encoder.Trial(encoder.CPU, .7, 1000, .99)
    device = encoder.Device("h264_nvenc")
    fast = encoder.Trial(device, .25, 1030, .989)
    for trial in [encoder.Trial(device, .72, 1000, .99), encoder.Trial(device, .25, 1000, .94),
                  encoder.Trial(device, .25, 1500, .99)]:
        assert encoder.choose(cpu, [trial], 30, 1) == encoder.CPU, (
            "ERROR: aceleración injustificada. POR QUÉ: empeora tiempo, peso o fidelidad. "
            "CÓMO: revisá choose en tools/video_encoder.py.")
    assert encoder.choose(cpu, [fast], 2, 1) == encoder.CPU, (
        "ERROR: se ignoró el costo de medir. POR QUÉ: el video tardaría más. "
        "CÓMO: revisá choose en tools/video_encoder.py.")
    assert encoder.choose(cpu, [fast], 30, 1) == device, (
        "ERROR: se perdió una mejora medida. POR QUÉ: se desperdicia la GPU. "
        "CÓMO: revisá choose en tools/video_encoder.py.")


def test_failed_hardware_discards_the_partial_file_before_cpu(tmp_path):
    target = tmp_path / "salida.mp4"
    attempts = []

    def render(device_args, video_args, destination):
        attempts.append(video_args[video_args.index("-c:v")+1])
        if len(attempts) == 1:
            Path(destination).write_bytes(b"partial")
            raise encoder.EncodingError("GPU interrumpida")
        assert not target.exists() and not Path(destination).exists(), (
            "ERROR: quedó un MP4 parcial. POR QUÉ: se puede publicar un video roto. "
            "CÓMO: revisá publish en tools/video_encoder.py.")
        Path(destination).write_bytes(b"complete")

    codec = encoder.publish(encoder.Device("h264_nvenc"), 4000000, 20, "format=yuv420p", target, render)
    assert attempts == ["h264_nvenc", "libx264"] and codec == "libx264" and target.read_bytes() == b"complete", (
        "ERROR: salida incorrecta tras un fallo. POR QUÉ: debe quedar solo el segundo resultado. "
        "CÓMO: revisá publish en tools/video_encoder.py.")


def test_non_encoder_error_is_not_retried(tmp_path):
    target = tmp_path / "out.mp4"
    target.write_bytes(b"original")
    calls = []

    def render(*args):
        calls.append(args)
        raise ValueError("Composición inválida")

    with pytest.raises(ValueError, match="Composición"):
        encoder.publish(encoder.Device("h264_vaapi", "/dev/dri/renderD128"), 4000000, 20,
                        "format=yuv420p", target, render)
    assert len(calls) == 1 and target.read_bytes() == b"original", (
        "ERROR: se reintentó una composición inválida. POR QUÉ: se podría reemplazar la entrega. "
        "CÓMO: revisá publish en tools/video_encoder.py.")


def test_real_ffmpeg_automatic_selection_and_cpu_override(tmp_path, monkeypatch):
    source = tmp_path / "source.mp4"
    subprocess.run([ff.ffmpeg(), "-v", "error", "-f", "lavfi", "-i", "testsrc2=s=640x360:r=25:d=21",
                    "-c:v", "libx264", "-preset", "ultrafast", source], check=True)
    for mode, crf in (("auto", 20), ("cpu", 20), ("auto", 0)):
        target = tmp_path / f"{mode}-{crf}.mp4"
        monkeypatch.setenv("EKIA_VIDEO_ENCODER", mode)

        def render(device_args, video_args, destination):
            subprocess.run([ff.ffmpeg(), "-v", "error", *device_args, "-i", source, *video_args, destination],
                           check=True)

        codec = encoder.export(ffmpeg=ff.ffmpeg(), source=source, size=(640, 360), fps=25, frame_count=525,
                               crf=crf, decode_filter="fps=25", video_filter="format=yuv420p", output=target, render=render)
        if mode == "cpu" or crf == 0:
            assert codec == "libx264", (
                "ERROR: se ignoró la CPU. POR QUÉ: un pedido sin pérdida necesita x264. "
                "CÓMO: revisá export en tools/video_encoder.py.")
        assert ff.duration(target) == 21, (
            "ERROR: cambió la duración. POR QUÉ: se perdieron cuadros de prueba. "
            "CÓMO: revisá el render en tools/video_encoder.py.")


def test_the_same_video_is_measured_once(tmp_path, monkeypatch):
    """Measuring costs over a second, and a different answer would draw the whole reel again with another encoder."""
    monkeypatch.delenv(encoder.MODE, raising=False)
    monkeypatch.setattr(encoder, "candidates", lambda *_: [encoder.Device("h264_missing")])
    source, measured = tmp_path / "source.mp4", []
    measure = encoder._measure
    monkeypatch.setattr(encoder, "_measure", lambda *arguments: measured.append(arguments[3].codec) or measure(*arguments))

    def export(level):
        subprocess.run([ff.ffmpeg(), "-v", "error", "-y", "-f", "lavfi", "-i", f"color=c={level}:s=320x180:r=25:d=21",
                        "-c:v", "libx264", source], check=True)
        return choice()

    def choice():
        measured.clear()
        codec = encoder.export(
            ffmpeg=ff.ffmpeg(), source=source, size=(320, 180), fps=25, frame_count=525, crf=20, video_filter="format=yuv420p",
            decode_filter="null", output=tmp_path / "out.mp4", render=lambda _, __, target: Path(target).write_bytes(b"done"))
        return codec, len(measured)
    first, again, another = export("gray"), choice(), export("red")
    assert (first, again, another) == (("libx264", 2), ("libx264", 0), ("libx264", 2)), (
        f"ERROR: codificador y mediciones por render: {first}, {again} al repetir y {another} con otro video. POR QUÉ: medir de "
        "nuevo suma más de un segundo a cada corrección, y no medir otro video usaría una decisión ajena. "
        "CÓMO: revisá _remembered en tools/video_encoder.py.")


def test_a_short_video_never_waits_for_a_comparison(tmp_path, monkeypatch):
    """With the fast CPU preset, a card saves less in twelve seconds of video than what comparing it costs."""
    monkeypatch.delenv(encoder.MODE, raising=False)
    monkeypatch.setattr(encoder, "candidates", lambda *_: [encoder.Device("h264_missing")])
    measured = []
    monkeypatch.setattr(encoder, "_compare", lambda *arguments: measured.append(arguments) or (encoder.CPU, 0))
    source = tmp_path / "source.mp4"
    source.write_bytes(b"take")
    for seconds in (12, 60):
        encoder.export(ffmpeg=ff.ffmpeg(), source=source, size=(320, 180), fps=25, frame_count=seconds * 25, crf=20,
                       video_filter="format=yuv420p", decode_filter="null", output=tmp_path / "out.mp4",
                       render=lambda _, __, target: Path(target).write_bytes(b"done"))
        assert len(measured) == (seconds == 60), (
            f"ERROR: comparaciones de codificadores en un video de {seconds} s: {len(measured)}. POR QUÉ: en uno corto tarda más "
            "de lo que ahorra, y en uno largo se desperdicia la placa. CÓMO: revisá MIN_SECONDS en tools/video_encoder.py.")


def test_short_probe_cannot_block_the_real_export(tmp_path, monkeypatch):
    """A still or a short stream can have a long container duration."""
    monkeypatch.setenv("EKIA_VIDEO_ENCODER", "auto")
    source = tmp_path / "short.mp4"
    subprocess.run([ff.ffmpeg(), "-v", "error", "-f", "lavfi", "-i", "color=s=128x128:r=25:d=3.2",
                    "-c:v", "libx264", source], check=True)

    def render(device_args, video_args, destination):
        subprocess.run([ff.ffmpeg(), "-v", "error", *device_args, "-i", source, *video_args, destination],
                       check=True)

    codec = encoder.export(ffmpeg=ff.ffmpeg(), source=source, size=(128, 128), fps=25, frame_count=525, crf=20,
                           decode_filter="fps=25", video_filter="format=yuv420p", output=tmp_path / "out.mp4", render=render)
    assert codec == "libx264", (
        "ERROR: se aceptó una muestra truncada. POR QUÉ: no permite comparar los tiempos. "
        "CÓMO: revisá la validación de cuadros en tools/video_encoder.py.")


def test_trial_uses_the_same_center_crop_as_the_reel(tmp_path):
    import reel
    import segments
    source = tmp_path / "wide.mp4"
    sample = tmp_path / "sample.yuv"
    subprocess.run([ff.ffmpeg(), "-v", "error", "-f", "lavfi", "-i",
                    "color=red:s=320x180:d=21,drawbox=x=80:y=0:w=160:h=180:color=white:t=fill",
                    "-c:v", "libx264", source], check=True)
    size = (90, 160)
    encoder.prepare_sample(ff.ffmpeg(), source, 3, reel._decode_filter(segments.Source(str(source), "", size, 25)),
                           "format=yuv420p", sample)
    luminance = sample.read_bytes()[:size[0]*size[1]]
    assert min(luminance) > 225, (
        "ERROR: quedan bandas laterales. POR QUÉ: se midió una imagen estirada en vez del recorte vertical. "
        "CÓMO: revisá prepare_sample en tools/video_encoder.py.")


def test_cpu_encoding_is_fast_without_losing_quality_or_growing(tmp_path):
    """Detail, motion and grain: the kind of frame that separates the x264 presets."""
    raw = tmp_path / "frames.yuv"
    filters = "crop=540:960,noise=alls=2:allf=t,format=yuv420p"
    subprocess.run([ff.ffmpeg(), "-v", "error", "-f", "lavfi", "-i", "testsrc2=s=960x960:r=25:d=2", "-vf", filters,
                    "-f", "rawvideo", raw], check=True)
    source = ["-f", "rawvideo", "-pix_fmt", "yuv420p", "-s", "540x960", "-r", "25", "-i", raw]

    def encode(options):
        target = tmp_path / "trial.mp4"
        subprocess.run([ff.ffmpeg(), "-v", "error", "-y", *source, *options, target], check=True)
        scores = subprocess.run([ff.ffmpeg(), "-i", target, *source, "-filter_complex", "[0:v][1:v]ssim", "-f", "null", "-"],
                                check=True, capture_output=True, text=True).stderr
        return float(scores.split("All:")[1].split()[0]), target.stat().st_size

    options = encoder.CPU.arguments(0, 20, "format=yuv420p")[1]
    assert options[options.index("-preset") + 1] == "superfast", (
        "ERROR: el render en CPU usa un preset lento. POR QUÉ: codificar pasa a llevarse más de la mitad del tiempo. "
        "CÓMO: revisá Device.arguments en tools/video_encoder.py.")
    similarity, size = encode(options)
    reference, reference_size = encode(["-c:v", "libx264", "-crf", "20", "-preset", "medium"])
    assert similarity >= reference - encoder.MAX_SSIM_LOSS and size <= reference_size * encoder.MAX_SIZE_RATIO, (
        f"ERROR: la exportación rápida perdió calidad o pesa de más ({similarity:.4f} y {size} contra {reference:.4f} y "
        f"{reference_size}). POR QUÉ: la velocidad no puede empeorar el reel. CÓMO: revisá el CRF de Device.arguments.")
