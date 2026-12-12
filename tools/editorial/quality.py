"""Controla la evidencia de la edición y el archivo que recibe la persona."""
from bisect import bisect_left
from collections import defaultdict
from itertools import groupby

from .audio import MUSIC_MARGIN_DB, SFX_MARGIN_DB
from .geometry import safe_bounds
from .plan import CAMERA_LEAD, MIN_GRAPHIC_SECONDS
from .quality_export import inspect_export

REQUIRED = {"text": "texto", "graphic": "gráfico", "camera": "cámara", "sfx": "efecto de sonido"}
MIN_TEXT_HEIGHT = 0.02  # sobre el lado corto del cuadro
MIN_CONTRAST = 4.5
MIN_MOTION_FRAMES = 3
REPEATED_ACCENTS = 3
DENSITY_WINDOW = 1.0
MIX_ROUNDING_DB = 1e-12  # Margen numérico para la conversión RMS a dB.


def _luminance(color):
    def linear(value):
        component = value / 255
        return component / 12.92 if component <= 0.04045 else ((component + 0.055) / 1.055) ** 2.4
    return sum(linear(value) * weight for value, weight in zip(color, (0.2126, 0.7152, 0.0722)))


def _layout(report, add):
    width, height = report["width"], report["height"]
    active = []
    for box in sorted(report.get("boxes", []), key=lambda item: item["start"]):
        when = f'{box["start"]:.2f} s'
        x, y = box["x"], box["y"]
        right, bottom = x + box["width"], y + box["height"]
        left_bound, top_bound, right_bound, bottom_bound = safe_bounds(width, height, bottom)
        if not (left_bound <= x < right <= right_bound and top_bound <= y < bottom <= bottom_bound):
            add("safe_area", f"Fuera de zona segura a los {when}", "la interfaz tapa contenido",
                "ajustá el tamaño o la posición en el plan")
        active = [other for other in active if other["end"] > box["start"]]
        if any(other["x"] < right and x < other["x"] + other["width"] and
               other["y"] < bottom and y < other["y"] + other["height"] for other in active):
            add("overlap", f"Elementos superpuestos a los {when}", "compiten por el mismo espacio",
                "separá las posiciones o los tiempos")
        active.append(box)
        if box["layer"] not in ("text", "hook"):
            continue
        if box["height"] < MIN_TEXT_HEIGHT * min(width, height):
            add("text_size", f"Texto chico a los {when}", "se pierde en el celular",
                "subí sub_size o hook_size en el JSON")
        if "foreground" in box and "background" in box:
            dark, light = sorted((_luminance(box["foreground"]), _luminance(box["background"])))
            if (light + 0.05) / (dark + 0.05) < MIN_CONTRAST:
                add("contrast", f"Poco contraste a los {when}", "las letras se confunden con el fondo",
                    "contrastá el trazo o usá una caja en el texto")


def _timeline(report, words, add):
    frame = 1 / report["fps"]
    duration = report["duration"]
    layers = defaultdict(list)
    visible = defaultdict(list)
    for box in sorted(report.get("boxes", []), key=lambda item: item["start"]):
        if box["end"] > box["start"]:
            visible[box["layer"]].append((box["start"], box["end"]))
    for event in sorted(report.get("events", []), key=lambda item: item["start"]):
        layer, index = event["layer"], event["word_index"]
        layers[layer].append(event)
        start, end = event["start"], event["end"]
        where = f"{REQUIRED[layer]} en {start:.2f} s"
        if not 0 <= start < end <= duration:
            add("incomplete", f"Evento incompleto de {where}", "se corta al exportar",
                "revisá los tiempos sobre el corte")
        if layer in ("graphic", "camera") and end - start < MIN_MOTION_FRAMES * frame:
            add("motion", f"Movimiento abrupto de {where}", "no hay tiempo para entrada y salida",
                "dejá más cuadros para el gesto")
        evidence = "hook" if event["kind"] == "hook" else layer
        # El gráfico puede seguir varias palabras y tener una caja nueva en cada una.
        boxes = visible[evidence]
        last = bisect_left(boxes, (end,)) - 1
        if layer in ("text", "graphic") and (last < 0 or boxes[last][1] <= start):
            add("missing_art", f"Falta el dibujo de {where}", "el compositor no registró tinta",
                "revisá su duración y volvé a renderizar")
        if not words and index == -1:
            continue
        if 0 <= index < len(words):
            word = words[index]
            anchor = word["start"]
            if layer != "text":
                anchor = max(0, min(anchor, duration - MIN_GRAPHIC_SECONDS))
                if layer == "camera":
                    anchor = max(0, anchor - CAMERA_LEAD)
            if abs(anchor - start) <= frame and (layer != "text" or abs(end - min(word["end"], duration)) <= frame):
                continue
        add("sync", f"Desfase de {where}", "no coincide con la palabra del corte",
            "corregí word_index y los tiempos de la transcripción")
    if words and [event["word_index"] for event in layers["text"]] != list(range(len(words))):
        add("word_coverage", "La edición omite o duplica palabras", "el texto pierde el sentido de la voz",
            "compará los eventos con el archivo .words.json")
    for layer, label in REQUIRED.items():
        if not layers[layer]:
            add("missing_layer", f"Falta la capa de {label}", "queda incompleta la edición",
                "incluí un acento en el plan y renderizá de nuevo")
    if layers["camera"] and report.get("camera_motion") is not True:
        add("missing_motion", "La cámara está en el plan pero no se registró movimiento al renderizar",
            "el acercamiento puede ser invisible",
            "subí strength en editorial.cues o elegí un acento con más duración y volvé a renderizar")
    for layer in ("graphic", "sfx"):
        for kind, group in groupby(layers[layer], key=lambda item: item["kind"]):
            run = list(group)
            if len(run) >= REPEATED_ACCENTS:
                add("repetition", f'{kind} se repite desde {run[0]["start"]:.2f} s',
                    "puede distraer", "revisá si conviene variar el gesto", "warning")
    gestures = layers["graphic"]
    for first, second in zip(gestures, gestures[1:]):
        if second["start"] - first["start"] < DENSITY_WINDOW:
            add("density", f'Dos acentos desde {first["start"]:.2f} s', "hay poco tiempo de lectura",
                "separá las apariciones o aumentá gap", "warning")
    return len(layers["sfx"])


def _audio(audio, count, add):
    if audio.get("sfx_count") != count:
        add("missing_sound", "La mezcla no confirma los efectos previstos", "el sonido puede estar incompleto",
            "revisá los eventos de audio y repetí la mezcla")
    for key, label, limit in (("music", "Música", MUSIC_MARGIN_DB), ("sfx", "Efectos", SFX_MARGIN_DB)):
        level = audio.get(key + "_over_voice_db")
        if level is not None and level > -limit + MIX_ROUNDING_DB:
            add(key + "_level", f"{label} a {level:+.1f} dB de la voz", "puede tapar el diálogo",
                f"bajá la pista hasta dejar al menos {limit} dB de margen")
    if audio.get("peak_dbfs", 0) >= 0:
        add("peak", "Sin margen de pico en la mezcla", "puede distorsionar al codificar",
            "revisá el limitador y los niveles de las pistas")


def review(output, report, words):
    """Devuelve hallazgos y reemplaza report['export'] con las mediciones del MP4. No modifica el video."""
    issues = []

    def add(code, problem, reason, fix, severity="error"):
        issues.append({"code": code, "severity": severity,
                       "message": f"ERROR: {problem}. POR QUÉ: {reason}. CÓMO: {fix}."})

    count = _timeline(report, words, add)
    _layout(report, add)
    _audio(report.get("audio", {}), count, add)
    inspect_export(output, report, add)
    return issues
