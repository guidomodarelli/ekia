"""Renderiza un reel 1080x1920 con gancho arriba y subtítulos palabra por palabra (estilo clásico de Guido).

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
Otros valores (opcionales): hook_y 330, hook_size 64, hook_tracking -50, hook_box "white"|"black",
sub_y 1398, sub_size 78, sub_tracking -50, crf 17.
Al lado del reel deja <reel>.words.json, con los tiempos del reel: es el que va en felia.py subir --transcripcion.
"""
import json, os, shutil, subprocess, sys, tempfile
from PIL import Image, ImageDraw, ImageFont

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ff

W, H, FPS = 1080, 1920, 25
RED, GREEN = (229, 57, 53), (67, 190, 90)
DEFAULTS = {"hook_y": 330, "hook_size": 64, "hook_tracking": -50, "hook_color": "green", "boxed": False,
            "sub_y": 1398, "sub_size": 78, "sub_tracking": -50, "sub_boxed": False, "crf": 17}


def font(name, size):
    return ImageFont.truetype(ff.fuente("Poppins-" + name), size)


def draw_tracked(d, x, y, text, f, tracking, fill):
    """Texto con separación entre letras (tracking en milésimas de em, como en Premiere)."""
    extra = tracking / 1000 * f.size
    for i, ch in enumerate(text):
        d.text((x + d.textlength(text[:i], font=f) + i * extra, y), ch, font=f, fill=fill)


def draw_hook(img, cfg):
    """Gancho: Poppins Medium, la palabra clave en Bold con una línea de color detrás (centrada en la base)."""
    d = ImageDraw.Draw(img)
    size, boxed, tr = cfg["hook_size"], cfg["boxed"], cfg["hook_tracking"]
    reg, bold = font("Medium", size), font("Bold", size)
    tw = lambda t, f: d.textlength(t, font=f) + len(t) * tr / 1000 * f.size
    dark = cfg.get("hook_box") == "black"
    color = (255, 255, 255) if (dark or not boxed) else (0, 0, 0)
    line_h = int(size * 1.25)
    layouts = []
    for line in cfg["hook"]:
        parts, x, words = [], 0, line.split(" ")
        for i, word in enumerate(words):
            key = word.startswith("*")
            word = word.replace("*", "")   # también si tiene un signo pegado: *querés*?
            f = bold if key else reg
            txt = word + (" " if i < len(words) - 1 else "")
            parts.append((txt, word, f, x, key))
            x += tw(txt, f)
        layouts.append((parts, x))
    max_w = max(w for _, w in layouts)
    top = cfg["hook_y"] - line_h * len(layouts) // 2
    if boxed:
        pad = int(size * 0.45)
        d.rounded_rectangle([(W - max_w) / 2 - pad, top - pad * 0.7, (W + max_w) / 2 + pad, top + line_h * len(layouts) + pad * 0.5],
                            radius=int(size * 0.4), fill=(0, 0, 0) if dark else (255, 255, 255))
    for li, (parts, lw) in enumerate(layouts):
        y, x0 = top + li * line_h, (W - lw) / 2
        for txt, word, f, x, key in parts:   # primero la línea de color: va DETRÁS del texto, nunca lo tacha
            if key:
                base = y + f.getbbox("n")[3]
                ly = base - 0.27 * size
                d.rectangle([x0 + x - 6, ly, x0 + x + tw(word, f) - tr / 1000 * size + 6, ly + 0.42 * size],
                            fill=RED if cfg["hook_color"] == "red" else GREEN)
        for txt, word, f, x, key in parts:
            draw_tracked(d, x0 + x, y, txt, f, tr, color)


def draw_word(img, word, cfg):
    """Subtítulo de UNA palabra, centrado, Poppins Medium blanca, sin caja."""
    size, d, y = cfg["sub_size"], ImageDraw.Draw(img), cfg["sub_y"]
    if cfg["sub_boxed"]:
        f = font("Bold", size)
        w = d.textlength(word, font=f)
        pad = int(size * 0.35)
        d.rounded_rectangle([(W - w) / 2 - pad, y - pad * 0.4, (W + w) / 2 + pad, y + size * 1.15 + pad * 0.3],
                            radius=int(size * 0.35), fill=(255, 255, 255))
        d.text(((W - w) / 2, y), word, font=f, fill=(0, 0, 0))
    else:
        f, tr = font("Medium", size), cfg["sub_tracking"]
        w = d.textlength(word, font=f) + (len(word) - 1) * tr / 1000 * size
        draw_tracked(d, (W - w) / 2, y, word, f, tr, (255, 255, 255))


def palabras(cfg, dur):
    """Los subtítulos usan los tiempos del video que se renderiza. Con la transcripción del crudo, en un video cortado, quedarían corridos."""
    if cfg.get("words"):
        with open(cfg["words"], encoding="utf-8") as f:
            words = json.load(f)
        if words and words[-1]["end"] > dur + 0.5:
            sys.exit(f"La transcripción «{cfg['words']}» dura {words[-1]['end']:.1f} s y el video {dur:.1f} s: es la de otro video, "
                     "seguramente la del crudo antes de cortarlo. Los subtítulos saldrían corridos. "
                     "Sacá «words» del config (reel.py transcribe el corte solo) o transcribí el corte con transcribir.py.")
        if os.path.basename(cfg["words"]).split(".")[0] != os.path.splitext(os.path.basename(cfg["input"]))[0]:
            print(f"⚠️  «words» ({os.path.basename(cfg['words'])}) no tiene el nombre de «input» ({os.path.basename(cfg['input'])}): "
                  "fijate que sea la transcripción de este video y no la del crudo.")
        return words
    print("… transcribiendo el video que se renderiza, para que los subtítulos vayan a tiempo", flush=True)
    with tempfile.TemporaryDirectory() as td:
        subprocess.run([sys.executable, os.path.join(os.path.dirname(os.path.abspath(__file__)), "transcribir.py"), cfg["input"], "--salida", td],
                       check=True, stdout=subprocess.DEVNULL)
        with open(os.path.join(td, os.path.splitext(os.path.basename(cfg["input"]))[0] + ".words.json"), encoding="utf-8") as f:
            return json.load(f)


def main(cfg_path):
    cfg = {**DEFAULTS, **json.load(open(cfg_path, encoding="utf-8"))}
    if os.path.abspath(cfg["output"]) == os.path.abspath(cfg["input"]):
        sys.exit("El archivo de salida no puede ser el original: usá un nombre nuevo (ej. reel_v1.mp4)")
    dur = ff.duracion(cfg["input"])
    words = palabras(cfg, dur)
    base = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    if cfg.get("hook"):
        draw_hook(base, cfg)
    cache = {}
    os.makedirs(os.path.dirname(os.path.abspath(cfg["output"])), exist_ok=True)
    proc = subprocess.Popen(
        [ff.ffmpeg(), "-v", "error", "-y", "-i", cfg["input"],
         "-f", "rawvideo", "-pix_fmt", "rgba", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
         "-filter_complex", f"[0:v]fps={FPS},scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},setsar=1[v];[v][1:v]overlay=0:0:shortest=1[o]",
         "-map", "[o]", "-map", "0:a?", "-c:v", "libx264", "-crf", str(cfg["crf"]), "-preset", "medium",
         "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", cfg["output"]],
        stdin=subprocess.PIPE)
    wi = 0
    for n in range(int(dur * FPS)):
        t = n / FPS
        while wi < len(words) and words[wi]["end"] <= t:
            wi += 1
        cur = words[wi] if wi < len(words) and words[wi]["start"] <= t < words[wi]["end"] else None
        key = cur["word"].strip(".,;:") if cur else None
        if key not in cache:
            frame = base.copy()
            if key:
                draw_word(frame, key, cfg)
            cache[key] = frame.tobytes()
        proc.stdin.write(cache[key])
    proc.stdin.close()
    proc.wait()
    if proc.returncode:
        sys.exit("ffmpeg falló al renderizar")
    junto = os.path.splitext(cfg["output"])[0] + ".words.json"   # la transcripción del reel, para subirlo a Felia
    with open(junto, "w", encoding="utf-8") as f:
        json.dump(words, f, ensure_ascii=False, indent=1)
    print("✔", os.path.abspath(cfg["output"]))
    print("✔", os.path.abspath(junto), "(para felia.py subir --transcripcion)")


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    main(sys.argv[1])
