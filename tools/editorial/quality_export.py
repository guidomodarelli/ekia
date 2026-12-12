"""Comprueba el contenido multimedia después de la codificación."""
from fractions import Fraction
import json
import re
import subprocess

import ff
from .audio import EBU_GATE_LUFS, TARGET_LUFS

MAX_DRIFT_FRAMES = 2
FREEZE_SECONDS = 1.5
FREEZE_THRESHOLD_DB = -55
PREVIEW_WIDTH = 160
LOUDNESS_TOLERANCE_LU = 2.5


def _measure_audio(log, report, add):
    """Lee el resumen EBU de la misma pasada que decodifica las dos pistas."""
    peak = re.search(r"Peak:\s+(-inf|-?[0-9.]+) dBFS", log)
    integrated = re.search(r"I:\s+(-inf|-?[0-9.]+) LUFS", log)
    if not peak or not integrated:
        add("meter", "No se pudo medir el audio final", "la mezcla quedó sin validar",
            "revisá el resumen de FFmpeg con -af ebur128=peak=true")
        return
    peak_db = None if peak[1] == "-inf" else float(peak[1])
    loudness = float(integrated[1])
    valid = loudness > EBU_GATE_LUFS
    report["export"] = {"lufs": loudness if valid else None, "true_peak_dbtp": peak_db}
    if peak_db is None:
        add("silent", "Pista final en silencio", "no se oyen los efectos previstos",
            "revisá la mezcla y la selección de pistas")
    elif peak_db >= 0:
        add("true_peak", f"Pico verdadero sin margen ({peak_db:+.1f} dBTP)", "la salida AAC puede distorsionar",
            "reducí el nivel de mezcla antes de codificar")
    if valid and report.get("audio", {}).get("has_source_audio") and abs(loudness - TARGET_LUFS) > LOUDNESS_TOLERANCE_LU:
        add("loudness", f"Sonoridad final de {loudness:.1f} LUFS",
            f"se aleja del objetivo de {TARGET_LUFS} ± {LOUDNESS_TOLERANCE_LU} LUFS",
            "revisá la ganancia de la voz y el limitador y volvé a medir el MP4 con ebur128", "warning")


def inspect_export(output, report, add):
    """Compara las pistas del MP4 con el plan y decodifica ambas hasta el final."""
    report["export"] = {}
    try:
        metadata = subprocess.check_output([ff.ffprobe(), "-v", "error", "-show_streams", "-of", "json", output],
                                           stderr=subprocess.PIPE)
        streams = json.loads(metadata)["streams"]
        video = next((stream for stream in streams if stream["codec_type"] == "video"), None)
        audio = next((stream for stream in streams if stream["codec_type"] == "audio"), None)
        if not (video and audio and video["codec_name"] == "h264" and audio["codec_name"] == "aac" and
                video["width"] == report["width"] and video["height"] == report["height"] and
                video["pix_fmt"] == "yuv420p" and Fraction(video["avg_frame_rate"]) == report["fps"]):
            add("format", "Exportación distinta del plan", "pueden faltar pistas o cambiar el encuadre",
                "revisá formato, fps y códecs con ffprobe -show_streams")
            return
        tolerance = MAX_DRIFT_FRAMES / report["fps"]
        if any(abs(float(track["duration"]) - report["duration"]) > tolerance or
               abs(float(track["start_time"])) > tolerance for track in (video, audio)):
            add("duration", "Desfase o duración incorrecta", "puede perderse el final o desplazarse el audio",
                "compará los tiempos de ambas pistas con ffprobe -show_streams")
        decoded = subprocess.run([
            ff.ffmpeg(), "-nostdin", "-nostats", "-v", "info", "-xerror", "-i", output,
            "-map", "0:v:0", "-map", "0:a:0",
            "-vf", f"scale={PREVIEW_WIDTH}:-2,freezedetect=n={FREEZE_THRESHOLD_DB}dB:d={FREEZE_SECONDS}",
            "-af", "ebur128=peak=true:framelog=verbose", "-f", "null", "-",
        ], check=True, stderr=subprocess.PIPE)
        log = decoded.stderr.decode(errors="replace")
        for start in re.findall(r"lavfi[.]freezedetect[.]freeze_start: ([0-9.]+)", log):
            add("freeze", f"Plano casi inmóvil desde {start} s", "puede haber un salto de continuidad",
                "confirmá si el cuadro detenido es intencional", "warning")
        _measure_audio(log, report, add)
    except (subprocess.CalledProcessError, OSError, KeyError, ValueError, ZeroDivisionError) as error:
        detail = error.stderr.decode(errors="replace")[-320:] if getattr(error, "stderr", None) else str(error)
        add("decode", f"No se pudo verificar {output} ({detail.strip()})", "la exportación puede estar dañada",
            "revisá la salida de ffprobe y FFmpeg y generá una versión nueva")
