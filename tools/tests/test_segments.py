"""Rendering in independent segments must give the same frames as one sequential pass."""
import json
import os
from pathlib import Path
import signal
import subprocess
import sys

import numpy as np
import pytest

import ff
import render_cache
import segment_painters
import segments
import video_encoder

WIDTH, HEIGHT = SIZE = 64, 96
VIDEO_ARGUMENTS = video_encoder.CPU.arguments(0, 10, "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p")[1]


def record(path, seconds, rate=30, options=()):
    """A take whose brightness grows with time, with few keyframes, so a wrong seek shows up as another level."""
    subprocess.run([
        ff.ffmpeg(), "-v", "error", "-y", "-f", "lavfi", "-i",
        f"color=black:s={WIDTH}x{HEIGHT}:r={rate}:d={seconds},format=yuv420p,geq=lum='16+N*{200 / (seconds * rate)}':cb=128:cr=128",
        "-f", "lavfi", "-i", f"sine=440:d={seconds}", "-c:v", "libx264", "-qp", "0", "-g", "250", "-bf", "3",
        "-c:a", "aac", *options, path], check=True)
    return path


@pytest.fixture(scope="module")
def take(tmp_path_factory):
    return record(tmp_path_factory.mktemp("take") / "take.mp4", 4)


def source(path):
    return segments.Source(str(path), "", SIZE, 25)


def levels(path, first, stop):
    return [int(frame[:WIDTH * HEIGHT].mean()) for frame in segments.read_frames(source(path), first, stop)]


def test_every_segment_reads_the_frames_of_the_sequential_pass(take):
    complete = levels(take, 0, 100)
    assert complete == sorted(complete) and len(set(complete)) > 90, (
        "ERROR: la toma de prueba no se lee en orden. POR QUÉ: sin cuadros distintos, este test no detecta un salto. "
        "CÓMO: revisá read_frames en tools/segments.py.")
    for first, stop in ((0, 7), (1, 9), (33, 50), (50, 75), (98, 100)):
        assert levels(take, first, stop) == complete[first:stop], (
            f"ERROR: el tramo {first}–{stop} lee otros cuadros. POR QUÉ: habría saltos en cada unión. "
            "CÓMO: revisá la búsqueda de read_frames en tools/segments.py.")


def test_rounding_at_the_end_repeats_the_last_frame_but_a_cut_file_fails(take):
    assert levels(take, 95, 102)[-3:] == [levels(take, 99, 100)[0]] * 3, (
        "ERROR: el redondeo del final no repite el último cuadro. POR QUÉ: un reel fallaría por un cuadro de diferencia. "
        "CÓMO: revisá MAX_REPEATED en tools/segments.py.")
    assert levels(take, 101, 102) == levels(take, 99, 100), (
        "ERROR: un tramo que empieza después del último cuadro no lo repite. POR QUÉ: fallaría según dónde caiga la división. "
        "CÓMO: revisá la búsqueda de read_raw en tools/segments.py.")
    with pytest.raises(segments.SourceError, match="cortado"):
        levels(take, 95, 110)


@pytest.fixture(autouse=True)
def own_cache(tmp_path_factory, monkeypatch):
    monkeypatch.setenv(render_cache.VARIABLE, str(tmp_path_factory.mktemp("cache")))


def render(take, output, paint=segment_painters.luma, frame_count=100, video_args=VIDEO_ARGUMENTS, workers=2, extra=None,
           audio_inputs=None):
    def job(first, stop):
        return {"width": WIDTH, "height": HEIGHT, "luma": WIDTH * HEIGHT, **(extra(first, stop) if extra else {})}
    return segments.render(job, paint, source(take), frame_count, audio_inputs=audio_inputs or ["-i", str(take)],
                           audio_args=["-map", "1:a", "-c:a", "aac"], output=str(output), device_args=[],
                           video_args=video_args, code=[Path(segment_painters.__file__).parent], workers=workers, segment_frames=30)


def test_segments_join_into_one_steady_video(take, tmp_path):
    output = tmp_path / "reel.mp4"
    reports = render(take, output)
    painted = [item for report in reports for item in report]
    assert [index for index, _ in painted] == list(range(100)), (
        "ERROR: faltan cuadros o vuelven desordenados. POR QUÉ: el informe de cada cuadro describiría a otro. "
        "CÓMO: revisá el orden de los resultados en render, en tools/segments.py.")
    raw = subprocess.run([ff.ffmpeg(), "-v", "error", "-i", output, "-f", "rawvideo", "-pix_fmt", "gray", "-"],
                         check=True, capture_output=True).stdout
    shown = np.frombuffer(raw, np.uint8).reshape(-1, WIDTH * HEIGHT).mean(1)
    assert len(shown) == 100 and np.abs(shown - [level for _, level in painted]).max() < 3, (
        "ERROR: el video unido no tiene los mismos cuadros en orden. POR QUÉ: la imagen se correría de la voz. "
        "CÓMO: revisá la unión en tools/segments.py.")
    packets = json.loads(subprocess.check_output([
        ff.ffprobe(), "-v", "error", "-select_streams", "v:0", "-show_entries", "packet=pts_time", "-of", "json", output]))
    times = sorted(float(packet["pts_time"]) for packet in packets["packets"])
    assert np.allclose(times, np.arange(100) / 25, atol=.002), (
        "ERROR: los cuadros no van cada 40 ms. POR QUÉ: habría tirones en las uniones. CÓMO: revisá join en tools/segments.py.")
    assert not [path for path in tmp_path.iterdir() if path != output], (
        "ERROR: quedaron archivos sueltos al lado del reel. POR QUÉ: ensucian la carpeta del proyecto. "
        "CÓMO: revisá las carpetas temporarias de tools/segments.py.")
    streams = json.loads(subprocess.check_output([ff.ffprobe(), "-v", "error", "-show_streams", "-of", "json", output]))
    assert [stream["codec_type"] for stream in streams["streams"]] == ["video", "audio"], (
        "ERROR: el archivo no tiene una pista de video y después una de audio. POR QUÉ: el reproductor o Instagram pueden rechazarlo. "
        "CÓMO: revisá _join en tools/segments.py.")


def drawn(log):
    """The first frame of each segment that was really drawn, not taken from the cache."""
    first = sorted(int(line) for line in log.read_text().split()) if log.exists() else []
    log.unlink(missing_ok=True)
    return first


@pytest.mark.parametrize("seconds", [3.95, 3.99, 4.05, 5])
def test_every_frame_survives_a_sound_of_another_length(take, tmp_path, seconds):
    sound, output = tmp_path / "sound.wav", tmp_path / "reel.mp4"
    subprocess.run([ff.ffmpeg(), "-v", "error", "-f", "lavfi", "-i", f"sine=440:r=48000:d={seconds}", sound], check=True)
    render(take, output, audio_inputs=["-i", str(sound)])
    packets = subprocess.check_output([ff.ffprobe(), "-v", "error", "-select_streams", "v", "-count_packets", "-show_entries",
                                       "stream=nb_read_packets", "-of", "csv=p=0", output], text=True)
    assert int(packets) == 100, (
        f"ERROR: el reel quedó con {packets.strip()} de sus 100 cuadros. POR QUÉ: un sonido unos milisegundos más corto que la "
        "imagen se come el final. CÓMO: revisá _join en tools/segments.py; el sonido no decide cuántos cuadros hay.")
    heard = float(subprocess.check_output([ff.ffprobe(), "-v", "error", "-select_streams", "a", "-show_entries",
                                           "stream=duration", "-of", "csv=p=0", output], text=True))
    assert heard <= 4 + 2 * 1024 / 48000, (
        f"ERROR: el sonido dura {heard:.3f} s y la imagen 4 s. POR QUÉ: el último cuadro queda congelado hasta que el "
        "sonido termina. CÓMO: revisá _join en tools/segments.py; el sonido se corta donde termina la imagen.")


@pytest.mark.parametrize("workers", [1, 2])
def test_only_what_changed_is_drawn_again(take, tmp_path, monkeypatch, workers):
    log, picture = tmp_path / "log.txt", tmp_path / "picture.png"
    picture.write_bytes(b"one")
    monkeypatch.setenv(segment_painters.LOG, str(log))
    options = dict(paint=segment_painters.logged, workers=workers)

    def with_text(text):
        return lambda first, stop: {"text": text if first == 30 else "", "picture": picture if first == 60 else None}
    first = render(take, tmp_path / "a.mp4", extra=with_text("hola"), **options)
    assert drawn(log) == [0, 30, 60, 90], (
        "ERROR: la primera vez no se dibujaron todos los tramos. POR QUÉ: el resto del test no probaría la caché. "
        "CÓMO: revisá la clave de cada tramo (_shared_key y _pack) en tools/segments.py.")
    assert render(take, tmp_path / "b.mp4", extra=with_text("hola"), **options) == first, (
        "ERROR: el render repetido informa otra cosa. POR QUÉ: el control del reel usaría datos distintos a los de la imagen. "
        "CÓMO: revisá el .report de cada tramo en tools/segments.py.")
    picture.write_bytes(b"one")   # the same picture, written again
    render(take, tmp_path / "b.mp4", extra=with_text("hola"), **options)
    assert (tmp_path / "a.mp4").read_bytes() == (tmp_path / "b.mp4").read_bytes(), (
        "ERROR: repetir el render da otro archivo. POR QUÉ: aprobar un borrador no garantizaría el final. "
        "CÓMO: revisá la clave de cada tramo (_shared_key y _pack) en tools/segments.py.")
    assert drawn(log) == [], ("ERROR: el mismo render se dibujó de nuevo. POR QUÉ: cada reintento tarda como el primero. "
                              "CÓMO: revisá la clave de cada tramo en tools/segments.py.")
    render(take, tmp_path / "c.mp4", extra=with_text("chau"), **options)
    assert drawn(log) == [30], (
        "ERROR: al cambiar un texto no se dibujó solo su tramo. POR QUÉ: cada corrección tardaría de más o mostraría el texto viejo. "
        "CÓMO: revisá la clave de cada tramo (_shared_key y _pack) en tools/segments.py.")
    picture.write_bytes(b"other")
    render(take, tmp_path / "d.mp4", extra=with_text("chau"), **options)
    assert drawn(log) == [60], ("ERROR: cambió una imagen del plan y el tramo salió de la caché. POR QUÉ: el reel mostraría "
                                "la imagen vieja. CÓMO: revisá _pack en tools/segments.py.")
    render(take, tmp_path / "e.mp4", extra=with_text("chau"), video_args=[*VIDEO_ARGUMENTS, "-g", "10"], **options)
    assert drawn(log) == [0, 30, 60, 90], (
        "ERROR: con otro codificador se reutilizaron tramos. POR QUÉ: se unirían partes codificadas de formas distintas. "
        "CÓMO: revisá la clave de cada tramo (_shared_key y _pack) en tools/segments.py.")


def test_editing_the_plan_draws_again_only_what_uses_its_code(take, tmp_path, monkeypatch):
    """A plan is a script that is already loaded. Its data travels in each job. Its code matters where a job names it."""
    log, plan = tmp_path / "log.txt", tmp_path / "handmade_plan.py"
    monkeypatch.setenv(segment_painters.LOG, str(log))
    monkeypatch.syspath_prepend(tmp_path)
    monkeypatch.delitem(sys.modules, "handmade_plan", raising=False)
    plan.write_text("def shade():\n    return 1\n")
    import handmade_plan

    def job(first, stop):
        return {"draw": handmade_plan.shade if first == 60 else None}
    render(take, tmp_path / "a.mp4", segment_painters.logged, extra=job)
    assert drawn(log) == [0, 30, 60, 90], (
        "ERROR: la primera vez no se dibujaron todos los tramos. POR QUÉ: la comparación que sigue no probaría nada. "
        "CÓMO: revisá qué deja en la caché la fixture de tools/tests/test_segments.py.")
    plan.write_text("def shade():\n    return 2\n")
    render(take, tmp_path / "b.mp4", segment_painters.logged, extra=job)
    again = drawn(log)
    monkeypatch.delitem(sys.modules, "handmade_plan")
    assert again == [60], (
        f"ERROR: al editar el plan se dibujaron los tramos {again} y solo el 60 usa su código. POR QUÉ: de más, corregir "
        "una palabra tarda como la primera vez; de menos, el reel muestra algo viejo. CÓMO: revisá _ProjectCode en "
        "tools/segments.py.")


def test_a_dead_worker_fails_instead_of_waiting_forever(take, tmp_path):
    with pytest.raises(RuntimeError, match="proceso"):
        render(take, tmp_path / "reel.mp4", segment_painters.crash)
    assert not list(tmp_path.iterdir()), (
        "ERROR: quedó un archivo a medias. POR QUÉ: se podría entregar un reel incompleto. "
        "CÓMO: revisá dónde escribe render en tools/segments.py.")


def test_a_picture_named_without_a_folder_is_followed_too(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    Path("slide.png").write_bytes(b"one")
    before = segments._pack({"path": "slide.png"})
    Path("slide.png").write_bytes(b"other")
    assert segments._pack({"path": "slide.png"}) != before, (
        "ERROR: cambió una imagen nombrada sin carpeta y el tramo conserva su clave. POR QUÉ: el reel mostraría la "
        "imagen vieja. CÓMO: revisá _pack en tools/segments.py.")


@pytest.mark.parametrize("workers", [1, 2])
def test_a_system_error_while_drawing_is_reported_instead_of_hanging(take, tmp_path, workers):
    """In another process, because a hang here would stop the whole suite."""
    script = f"""
import sys
sys.path[:0] = {[str(Path(segments.__file__).parent), str(Path(__file__).parent)]!r}
import segment_painters, test_segments
from pathlib import Path
if __name__ == "__main__":
    test_segments.render(Path({str(take)!r}), Path({str(tmp_path / "reel.mp4")!r}), segment_painters.forbidden, workers={workers})
"""
    process = subprocess.Popen([sys.executable, "-c", script], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
                               start_new_session=True)
    try:
        messages = process.communicate(timeout=20)[1]
    except subprocess.TimeoutExpired:
        os.killpg(process.pid, signal.SIGKILL) if hasattr(os, "killpg") else process.kill()
        process.communicate()
        messages = "se colgó"
    assert "PermissionError: no se puede escribir la caché" in messages, (
        f"ERROR: un error del sistema al dibujar no llegó a la pantalla ({messages[-300:]}). POR QUÉ: el render se queda "
        "esperando para siempre. CÓMO: revisá cómo termina el codificador en _encode, en tools/segments.py.")


def test_an_encoder_failure_is_an_encoding_error(take, tmp_path):
    with pytest.raises(video_encoder.EncodingError):
        render(take, tmp_path / "reel.mp4", video_args=["-c:v", "libx264", "-crf", "imposible"])


@pytest.mark.parametrize("cores,expected", [(1, 1), (2, 1), (4, 2), (16, 8), (64, 12)])
def test_workers_follow_the_machine(monkeypatch, cores, expected):
    monkeypatch.delenv(segments.WORKERS_VARIABLE, raising=False)
    monkeypatch.setattr(segments.os, "cpu_count", lambda: cores)
    assert segments.default_workers() == expected, (
        "ERROR: cambió cuántos procesos se usan. POR QUÉ: de más compiten entre sí y de menos se desaprovecha la compu. "
        "CÓMO: revisá default_workers en tools/segments.py.")
