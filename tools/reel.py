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
from contextlib import closing
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ff
import video_encoder
from console_ui import Console
from editorial import b_roll
from editorial.audio import has_audio, mix_audio
from editorial.geometry import FPS, FRAME_SIZES
from editorial.plan import TRANSCRIPT_TOLERANCE, build_plan
from editorial.quality import review
from editorial.visual import DEFAULTS, compose, draw_hook  # slides.py reutiliza DEFAULTS y draw_hook.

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


def _decode_filter(source, size, fit=False):
    """Reducir las luces HDR antes de dibujar el blanco de los textos en SDR."""
    metadata = subprocess.check_output([
        ff.ffprobe(), "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=color_transfer",
        "-of", "json", source,
    ])
    streams = json.loads(metadata)["streams"]
    if not streams:
        raise ValueError(f"No hay una pista de video en {source}. Revisá input.")
    filters = [f"fps={FPS}"]
    transfer = streams[0].get("color_transfer")
    if transfer in NOMINAL_PEAK_NITS:
        filters.append(SDR_CONVERSION.format(peak=NOMINAL_PEAK_NITS[transfer]))
    width, height = size
    if fit:
        filters.extend([f"scale={width}:{height}:force_original_aspect_ratio=decrease",
                        f"pad={width}:{height}:(ow-iw)/2:(oh-ih)/2:color=0x101010"])
    else:
        filters.extend([f"scale={width}:{height}:force_original_aspect_ratio=increase", f"crop={width}:{height}"])
    filters.extend(["setsar=1", "format=rgb24"])
    return ",".join(filters)


def _frames(pipe, size):
    length = size[0] * size[1] * 3
    while pixels := pipe.read(length):
        if len(pixels) != length:
            raise ValueError("FFmpeg entregó un cuadro RGB incompleto. Comprobá el archivo de entrada.")
        yield Image.frombytes("RGB", size, pixels)


def _decode(source, size, count=None):
    """Leer en secuencia la toma o los cuadros necesarios de un video de apoyo."""
    decoder = [ff.ffmpeg(), "-v", "error", "-nostdin", "-xerror", "-i", source, "-map", "0:v:0",
               "-vf", _decode_filter(source, size, fit=count is not None)]
    if count is not None:
        decoder.extend(["-frames:v", str(count)])
    with subprocess.Popen([*decoder, "-f", "rawvideo", "-"], stdout=subprocess.PIPE) as reader:
        yield from _frames(reader.stdout, size)
    if reader.returncode:
        raise ValueError(f"FFmpeg no pudo decodificar {source} (código {reader.returncode}).")


def reel_renderer(cfg, report, words, audio_path):
    """Restart decoding and isolate measurements when a hardware export needs a CPU retry."""
    size = report["width"], report["height"]

    def render(device_args: list[str], video_args: list[str], destination: str):
        attempt = {**report, "boxes": []}
        encoder = [
            ff.ffmpeg(), "-v", "error", "-y", *device_args, "-f", "rawvideo", "-pix_fmt", "rgb24",
            "-s", f"{size[0]}x{size[1]}", "-r", str(FPS), "-i", "-", "-i", audio_path,
            "-map", "0:v", "-map", "1:a", *video_args,
            "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", destination,
        ]
        with closing(_decode(cfg["input"], size)) as source:
            frames = b_roll.replace_planes(source, cfg, attempt, words, _decode) if cfg.get("b_roll") else source
            with (closing(frames), closing(compose(frames, attempt, words, cfg)) as layers,
                  subprocess.Popen(encoder, stdin=subprocess.PIPE) as writer):
                for frame in layers:
                    try:
                        writer.stdin.write(frame.tobytes())
                    except BrokenPipeError as error:
                        raise video_encoder.EncodingError(
                            f"FFmpeg cerró la entrada al exportar {cfg['output']}.") from error
        if writer.returncode:
            raise video_encoder.EncodingError(
                f"FFmpeg no pudo exportar {cfg['output']} (código {writer.returncode}).")
        report.update(attempt)

    return render


def _render(cfg, report, words, audio_path):
    size = report["width"], report["height"]
    video_filter = ("scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,"
                    "setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709")

    report["video_encoder"] = video_encoder.export(
        ffmpeg=ff.ffmpeg(), source=cfg["input"], size=size, fps=FPS,
        frame_count=round(report["duration"] * FPS), crf=cfg["crf"],
        decode_filter=_decode_filter(cfg["input"], size), video_filter=video_filter,
        output=cfg["output"], render=reel_renderer(cfg, report, words, audio_path),
    )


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
            report["audio"] = mix_audio(cfg["input"], events, duration, cfg, audio_path)
        console.status("ok", "Mezcla lista")
        console.step(3, 4, "Imagen")
        with console.spinner(f"Componiendo {width}×{height} a {FPS} fps"):
            _render(cfg, report, words, audio_path)
        console.status("ok", "Video exportado")
    console.step(4, 4, "Informe de edición")
    words_path.write_text(json.dumps(words, ensure_ascii=False, indent=1), encoding="utf-8")
    with console.spinner("Verificando imagen, sonido y sincronización"):
        report["issues"] = review(cfg["output"], report, words)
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
