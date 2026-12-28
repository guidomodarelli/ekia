"""Renderiza un video vertical u horizontal con un plan de texto, cámara, gráficos y sonido.

Uso: python reel.py config.json

config.json (lo que no pongas toma el valor por defecto del estilo):
{
  "input": "ruta/al/video.mp4",            # si no es vertical, se recorta al centro para llenar 1080x1920
  "words": "ruta/al/video.words.json",     # opcional. Si no lo ponés, se transcribe «input» solo (lo más seguro si cortaste el crudo).
                                           # Si lo ponés, tiene que ser la transcripción de «input», no la del crudo.
  "output": "ruta/al/reel_v1.mp4",         # archivo NUEVO: nunca el original
  "hook": ["El error que", "*arruina* tus reels"],   # 2 líneas; la palabra clave entre *asteriscos*
  "hook_color": "red",                     # red = algo malo / negativo, green = algo bueno
  "boxed": false                           # true si el fondo es claro: caja blanca con letra negra
}
Formato: "format" vertical (1080×1920) u horizontal (1920×1080).
El informe <reel>.editorial.json registra las decisiones y las medidas de composición.
Otros valores (opcionales): hook_y 330, hook_size 64, hook_tracking -50, hook_box "white"|"black",
sub_y 1398, sub_size 78, sub_tracking -50, crf 17.
Al lado del reel deja <reel>.words.json, con los tiempos del reel: es el que va en reloop.py upload --transcript.
"""
from itertools import islice
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile


sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ff
import raster
import segments
import video_encoder
from console_ui import Console
from editorial import b_roll
from editorial.review_copies import AUTONOMY, DIAGNOSTIC, companions, review_modes
from editorial.audio import has_audio, mix_audio
from editorial.studio import editor_workspace, prepare_studio
from editorial.footage import LOOK_AHEAD, SegmentJob, paint
from editorial.geometry import FPS, FRAME_SIZES
from editorial.plan import TRANSCRIPT_TOLERANCE, build_plan
from editorial.quality import review
from editorial.visual import DEFAULTS, draw_hook as draw_hook, plan_frames  # slides.py reuses DEFAULTS and draw_hook.

LANDSCAPE_LAYOUT = {"hook_y": 172, "sub_y": 900}
NOMINAL_PEAK_NITS = {"arib-std-b67": 600, "smpte2084": 100}
SDR_CONVERSION = ("zscale=t=linear:npl={peak},format=gbrpf32le,zscale=p=bt709,"
                  "tonemap=tonemap=mobius:desat=2,zscale=t=bt709:m=bt709:r=tv,format=yuv420p")


def load_words(cfg, duration):
    """Usar los tiempos de la toma que se edita para que el corte no desplace los subtítulos."""
    if cfg.get("words"):
        with open(cfg["words"], encoding="utf-8") as transcript:
            words = json.load(transcript)
        if words and words[-1]["end"] > duration + TRANSCRIPT_TOLERANCE:
            sys.exit(f"La transcripción «{cfg['words']}» dura {words[-1]['end']:.1f} s y el video {duration:.1f} s: es la de otro video, "
                     "seguramente la del crudo antes de cortarlo. Los subtítulos saldrían corridos. "
                     "Sacá «words» del config (reel.py transcribe el corte solo) o transcribí el corte con transcribe.py.")
        if os.path.basename(cfg["words"]).split(".")[0] != os.path.splitext(os.path.basename(cfg["input"]))[0]:
            Console().status("warn", f"«words» ({os.path.basename(cfg['words'])}) no tiene el nombre de «input» ({os.path.basename(cfg['input'])}): "
                  "fijate que sea la transcripción de este video y no la del crudo.")
        return words
    if not has_audio(cfg["input"]):
        return []
    with tempfile.TemporaryDirectory() as folder:
        subprocess.run([sys.executable, os.path.join(os.path.dirname(os.path.abspath(__file__)), "transcribe.py"), cfg["input"], "--output", folder],
                       check=True, stdout=subprocess.DEVNULL)
        with open(os.path.join(folder, os.path.splitext(os.path.basename(cfg["input"]))[0] + ".words.json"), encoding="utf-8") as transcript:
            return json.load(transcript)


def _sdr_filter(source):
    """Lower the HDR highlights before drawing the white of the texts in SDR. Empty if the take is already SDR."""
    metadata = subprocess.check_output([
        ff.ffprobe(), "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=color_transfer",
        "-of", "json", source,
    ])
    streams = json.loads(metadata)["streams"]
    if not streams:
        raise ValueError(f"No hay una pista de video en {source}. Revisá input.")
    transfer = streams[0].get("color_transfer")
    return SDR_CONVERSION.format(peak=NOMINAL_PEAK_NITS[transfer]) if transfer in NOMINAL_PEAK_NITS else ""


def _clip_filters(source, size):
    """An insert clip fits whole in its box, over the background of the inserts."""
    width, height = size
    return ",".join(filter(None, [
        _sdr_filter(source), f"scale={width}:{height}:force_original_aspect_ratio=decrease",
        f"pad={width}:{height}:(ow-iw)/2:(oh-ih)/2:color=0x101010", "setsar=1"]))


def _frame_count(source, duration):
    """The sound can outlast the picture: only the frames that exist are drawn."""
    footage = b_roll.video_length(source)
    return round((min(footage, duration) if footage else duration) * FPS)


def take_of(cfg, report):
    """What each segment decodes from the edited take."""
    return segments.Source(str(cfg["input"]), _sdr_filter(cfg["input"]), (report["width"], report["height"]), FPS)


def reel_renderer(cfg, report, words, audio_path, source, frame_count, *, proof=None):
    """Isolate measurements when a hardware export needs a CPU retry."""
    wait_for_table = raster.start_color_table()

    def render(device_args: list[str], video_args: list[str], destination: str):
        attempt = {**report, "boxes": []}
        frames = plan_frames(attempt, words, cfg, source.size, visual_only=bool(proof),
                             keep_hook=proof == AUTONOMY and cfg.get("keep_review_hook") is True)
        plans = list(islice(frames, frame_count))
        placed = b_roll.placements(cfg, attempt, words, _clip_filters)

        def job(first, stop):
            near = [item for item in placed if item.first < stop + LOOK_AHEAD and first < item.stop]
            supports = [support for plan in plans[first:stop] for _, support in plan.camera if support is not None]
            near += [item for item in placed if item not in near and any(
                item.first < support + LOOK_AHEAD and support < item.stop for support in supports)]
            return SegmentJob(plans[first:stop], near, source, frame_count)
        wait_for_table()
        inputs = [] if proof else ["-i", str(audio_path)]
        audio = ["-map_metadata", "-1", "-an", "-sn"] if proof else ["-map", "1:a", "-c:a", "aac", "-b:a", "192k"]
        segments.render(job, paint, source, frame_count, audio_inputs=inputs,
                        audio_args=audio, output=destination,
                        device_args=device_args, video_args=video_args, code=[])
        report.update(attempt)

    return render


def _decode_filter(source):
    """The same picture the compositor receives, as a single filter, to measure the encoders with this take."""
    width, height = source.size
    return ",".join(filter(None, [f"fps={source.fps}", source.filters,
                                  f"scale={width}:{height}:force_original_aspect_ratio=increase",
                                  f"crop={width}:{height}", "setsar=1"]))


def _render(cfg, report, words, audio_path):
    source, frame_count = take_of(cfg, report), _frame_count(cfg["input"], report["duration"])
    video_filter = ("scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,"
                    "setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709")

    report["video_encoder"] = video_encoder.export(
        ffmpeg=ff.ffmpeg(), source=cfg["input"], size=source.size, fps=FPS,
        frame_count=frame_count, crf=cfg["crf"],
        decode_filter=_decode_filter(source), video_filter=video_filter,
        output=cfg["output"], render=reel_renderer(cfg, report, words, audio_path, source, frame_count),
    )

    if review_modes(cfg):
        _review_copies(cfg, report, words, source, frame_count)


def _review_copies(cfg, report, words, source, frame_count):
    """Keep camera, timing and objects unchanged. Treat a failed diagnostic as an advisory."""
    arguments = ["-vf", "scale=432:768:flags=area", "-c:v", "libx264", "-preset", "veryfast",
                 "-crf", "16", "-pix_fmt", "yuv420p"]
    shared = None
    paths = companions(cfg["output"], editor_workspace())
    for mode in (AUTONOMY, DIAGNOSTIC):
        if mode not in review_modes(cfg):
            continue
        path = paths[mode]
        try:
            path.parent.mkdir(parents=True, exist_ok=True)
            if shared is not None:
                os.link(shared, path)
                continue
            render = reel_renderer(cfg, dict(report), words, None, source, frame_count, proof=mode)
            with tempfile.TemporaryDirectory(dir=path.parent) as folder:
                candidate = Path(folder, "corte.mp4")
                render([], arguments, str(candidate))
                os.link(candidate, path)
            if not cfg.get("keep_review_hook"):
                shared = path
        except (OSError, ValueError, RuntimeError, subprocess.CalledProcessError) as error:
            if mode != DIAGNOSTIC:
                raise
            report["diagnostic_warning"] = f"No se pudo preparar la copia sin palabras. {error}"


def _protect_sources(cfg_path, cfg, outputs):
    sources = [cfg_path, cfg["input"], cfg.get("words"), cfg.get("music")]
    sources.extend(entry["path"] for entry in cfg.get("b_roll", []))
    for source in filter(None, sources):
        original = Path(source)
        for output in outputs:
            if output.resolve() == original.resolve() or (output.exists() and original.exists() and output.samefile(original)):
                raise ValueError(f"La salida {output} reemplazaría un original. Elegí otro nombre para output.")


def main(cfg_path):
    console = Console()
    console.header("EKIA", "", "Edición de video")
    console.step(1, 4, "Plan editorial")
    config = json.loads(Path(cfg_path).read_text(encoding="utf-8"))
    orientation = config.get("format", "vertical")
    if orientation not in FRAME_SIZES:
        raise ValueError("Elegí vertical u horizontal en format.")
    width, height = FRAME_SIZES[orientation]
    cfg = {**DEFAULTS, **(LANDSCAPE_LAYOUT if orientation == "horizontal" else {}), **config}
    output = Path(cfg["output"])
    if review_modes(cfg):
        if orientation != "vertical":
            raise ValueError("Usá las copias de revisión de reels con una pieza vertical.")
        paths = companions(output, editor_workspace())
        if any(os.path.lexists(paths[name]) for name in review_modes(cfg)):
            raise ValueError("Ya hay una copia de revisión. Usá otra carpeta de versión.")
    words_path = output.with_suffix(".words.json")
    report_path = output.with_suffix(".editorial.json")
    duration = ff.duration(cfg["input"])
    if duration <= 0:
        raise ValueError(f"No se pudo leer la duración de {cfg['input']}. Revisá input.")
    b_roll.validate(cfg.get("b_roll", []), duration, FPS)
    _protect_sources(cfg_path, cfg, (output, words_path, report_path))
    with console.spinner("Leyendo los tiempos y eligiendo los acentos"):
        words = load_words(cfg, duration)
        events = build_plan(words, duration, cfg)
    console.status("ok", f"{len(words)} palabras · {len(events)} eventos")
    report = {"duration": duration, "width": width, "height": height, "fps": FPS, "boxes": [], "events": events}
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as folder:
        console.step(2, 4, "Sonido")
        audio_path = os.path.join(folder, "mix.wav")
        with console.spinner("Mezclando las pistas"):
            studio = prepare_studio(cfg, words, duration, folder)
            report["audio"] = mix_audio(studio, events, duration, cfg, audio_path)
        console.status("ok", "Mezcla lista")
        console.step(3, 4, "Imagen")
        with console.spinner(f"Componiendo {width}×{height} a {FPS} fps"):
            _render(cfg, report, words, audio_path)
        console.status("ok", "Video exportado")
    console.step(4, 4, "Informe de edición")
    if studio.source_digest and cfg.get("words"):
        original = Path(cfg["words"]).read_bytes()
        if json.loads(original) != words:
            raise ValueError("La transcripción cambió durante la mezcla. Revisá el corte antes de continuar.")
        words_path.write_bytes(original)
    else:
        words_path.write_text(json.dumps(words, ensure_ascii=False, indent=1), encoding="utf-8")
    if studio.source_digest:
        studio.finish(output, report["audio"], words_path, duration)
    with console.spinner("Verificando imagen, sonido y sincronización"):
        report["issues"] = review(cfg["output"], report, words)
        if "diagnostic_warning" in report:
            report["issues"].append({"code": "diagnostic", "severity": "warning", "message": report["diagnostic_warning"]})
    report_path.write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")
    for issue in report["issues"]:
        console.status("error" if issue["severity"] == "error" else "warn", issue["message"])
    paths = [str(path.resolve()) for path in (output, words_path, report_path)]
    if any(issue["severity"] == "error" for issue in report["issues"]):
        console.summary("error", "Corregí los problemas antes de entregar la edición", paths)
        sys.exit(1)
    if report["issues"]:
        console.summary("warn", "Edición con avisos para revisar", paths)
    else:
        console.summary("ok", "Edición lista", paths)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    try:
        main(sys.argv[1])
    except (ValueError, OSError, RuntimeError, subprocess.CalledProcessError) as error:
        Console().summary("error", f"No se completó la edición de {sys.argv[1]} · {error}")
        sys.exit(1)
