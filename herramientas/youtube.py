"""Toolkit de YouTube: de un video final salen transcripción, capítulos, títulos, tags y miniaturas.

Todo pasa en tu compu y el video no se sube a ningún lado. La transcripción la hace Parakeet; los textos los escribe Claude
siguiendo la skill toolkit-youtube. El resultado queda en la página YouTube de Felia, listo para copiar en YouTube Studio.

  python youtube.py preparar "video.mp4" --salida "3 Editados/youtube/mi-video"
      Transcribe (si hace falta) y deja <video>.bloques.txt: la transcripción en bloques numerados de un minuto.
  python youtube.py guardar "video.mp4" resultado.json --salida "3 Editados/youtube/mi-video"
      Toma lo que escribió Claude, dibuja las miniaturas (1920x1080) en esa carpeta y lo guarda en Felia.

resultado.json:
{
  "chapters": [{"block": 1, "title": "título corto del capítulo"}],     # block: número de bloque donde empieza el tema
  "titles": ["5 títulos de hasta 60 caracteres"],
  "tags": ["de más específica a más general, hasta 450 caracteres en total"],
  "keyword": "palabra clave principal",
  "thumbnails": [{"text": "2 a 4 palabras", "highlight": "la palabra resaltada", "block": 7, "tone": "positivo",
                  "why": "por qué funciona, en una frase"}]             # block: momento con una expresión fuerte (o "segundo": 123.4 exacto); tone: positivo | negativo
}
"""
import argparse, base64, io, json, os, subprocess, sys, tempfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ff, felia
from PIL import Image, ImageDraw, ImageFont

W, H = 1920, 1080
VERDE, ROJO = (34, 197, 94), (229, 72, 77)


def mmss(s):
    s = max(0, round(s))
    h, m, x = s // 3600, s // 60 % 60, s % 60
    return (f"{h}:{m:02d}" if h else f"{m}") + f":{x:02d}"


def base_de(video):
    return os.path.splitext(os.path.basename(video))[0]


def palabras(video, salida):
    """Transcribe si todavía no está hecho. Devuelve las frases con tiempos."""
    ruta = os.path.join(salida, base_de(video) + ".words.json")
    if not os.path.exists(ruta):
        subprocess.run([sys.executable, os.path.join(ff.HERRAMIENTAS, "transcribir.py"), video, "--salida", salida], check=True)
    with open(ruta, encoding="utf-8") as f:
        return felia.segmentos(json.load(f))


def bloques_de(segs, dur):
    """Bloques numerados de ~1 minuto (2 en videos muy largos): se elige un número de bloque, así nadie inventa segundos."""
    largo, bl, cur = (120 if dur > 5400 else 60), [], None
    for x in segs:
        if not cur or x["s"] - cur["s"] >= largo:
            if cur:
                bl.append(cur)
            cur = {"s": x["s"], "t": x["t"]}
        else:
            cur["t"] += " " + x["t"]
    if cur:
        bl.append(cur)
    return bl


def preparar(video, salida):
    os.makedirs(salida, exist_ok=True)
    segs = palabras(video, salida)
    dur = ff.duracion(video)
    bl = bloques_de(segs, dur)
    ruta = os.path.join(salida, base_de(video) + ".bloques.txt")
    with open(ruta, "w", encoding="utf-8") as f:
        f.write(f"Duración: {mmss(dur)}. {len(bl)} bloques numerados (#número y minuto de inicio):\n")
        for i, x in enumerate(bl, 1):
            f.write(f"#{i} ({mmss(x['s'])}) {x['t']}\n")
    print(f"✔ {len(bl)} bloques en {os.path.abspath(ruta)}")
    print("Leelos, escribí resultado.json (el formato está arriba de youtube.py) y corré: youtube.py guardar")


def cuadro(video, t):
    with tempfile.TemporaryDirectory() as td:
        p = os.path.join(td, "c.png")
        for tt in (t, max(0, t - 1), 0):
            r = subprocess.run([ff.ffmpeg(), "-v", "error", "-y", "-ss", f"{tt:.2f}", "-i", video, "-frames:v", "1", p], capture_output=True)
            if r.returncode == 0 and os.path.exists(p):
                im = Image.open(p).convert("RGB")
                im.load()
                return im
    return Image.new("RGB", (W, H), "black")


def miniatura(video, p):
    """Cuadro real del video, degradé oscuro a la izquierda y el texto con su palabra clave en Fett sobre una barra de color."""
    im = cuadro(video, p.get("t") or 0)
    r = max(W / im.width, H / im.height)
    im = im.resize((round(im.width * r), round(im.height * r)), Image.LANCZOS)
    im = im.crop(((im.width - W) // 2, (im.height - H) // 2, (im.width - W) // 2 + W, (im.height - H) // 2 + H)).convert("RGBA")
    fin = int(W * 0.62)
    grad = Image.new("L", (W, 1))
    for x in range(fin):
        k = x / fin
        grad.putpixel((x, 0), round(255 * (0.86 - 0.31 * k / 0.55) if k < 0.55 else 255 * 0.55 * (1 - (k - 0.55) / 0.45)))
    negro = Image.new("RGBA", (W, H), (0, 0, 0, 255))
    negro.putalpha(grad.resize((W, H)))
    im.alpha_composite(negro)
    d = ImageDraw.Draw(im)
    texto = str(p.get("text") or "").replace("¿", "").replace("¡", "")   # sin signos de apertura: el tono es informal
    limpio = lambda w: "".join(c for c in w.lower() if c.isalnum())
    clave = limpio(str(p.get("highlight") or ""))
    palabras_ = texto.split()
    fuente_de = lambda w, s: ImageFont.truetype(ff.fuente("ApfelGrotezk-Fett" if clave and limpio(w) == clave else "ApfelGrotezk-Mittel"), s)

    def armar(s):
        lineas, ancho = [[]], 0
        sp = s * 0.26
        for w in palabras_:
            ww = d.textlength(w, font=fuente_de(w, s))
            if lineas[-1] and ancho + sp + ww > 900:
                lineas.append([])
                ancho = 0
            ancho += (sp if lineas[-1] else 0) + ww
            lineas[-1].append(w)
        return lineas

    size = 150
    lineas = armar(size)
    while len(lineas) > 3 and size > 80:
        size -= 12
        lineas = armar(size)
    alto = size * 1.08
    top, color = H / 2 - len(lineas) * alto / 2, ROJO if p.get("tone") == "negativo" else VERDE
    for i, linea in enumerate(lineas):
        x, y = 110, top + i * alto
        for w in linea:
            f = fuente_de(w, size)
            ww = d.textlength(w, font=f)
            if clave and limpio(w) == clave:
                d.rectangle([x - size * 0.04, y + size * 0.8, x + ww + size * 0.04, y + size * 1.08], fill=color)
            d.text((x, y), w, font=f, fill="white")
            x += ww + size * 0.26
    return im.convert("RGB")


def guardar(video, ruta_resultado, salida):
    felia.asegurar()
    os.makedirs(salida, exist_ok=True)
    with open(ruta_resultado, encoding="utf-8") as f:
        R = json.load(f)
    segs = palabras(video, salida)
    dur = ff.duracion(video)
    bl = bloques_de(segs, dur)
    momento = lambda n: bl[min(len(bl), max(1, round(float(n or 1)))) - 1]["s"] if bl else 0.0
    res = {"transcript": True}
    for k in ("titles", "tags", "keyword"):
        if R.get(k):
            res[k] = R[k]
    if R.get("chapters"):
        vistos, caps = set(), []
        for c in R["chapters"]:
            t = round(momento(c.get("block")), 2)
            if str(c.get("title") or "").strip() and t not in vistos:
                vistos.add(t)
                caps.append({"t": t, "title": str(c["title"]).strip()})
        caps.sort(key=lambda c: c["t"])
        if caps:
            caps[0]["t"] = 0
        res["chapters"] = caps
    if R.get("thumbnails"):
        th = R["thumbnails"]
        for x in th:
            x["t"] = round(momento(x.get("block")) + 3, 2)
        if len({round(x["t"]) for x in th}) < len(th) and dur:   # si repiten el mismo momento, se reparten a lo largo del video
            for i, x in enumerate(th):
                x["t"] = round(dur * (i + 1) / (len(th) + 1), 2)
        for x in th:
            if x.get("segundo") is not None:   # el cuadro que eligió Claude mirándolo
                x["t"] = float(x["segundo"])
        res["thumbnails"], res["thumbs"] = th, []
        for i, x in enumerate(th, 1):
            im = miniatura(video, x)
            png = os.path.join(salida, f"miniatura_{base_de(video)}_{i}.png")
            im.save(png)
            print(f"✔ {os.path.abspath(png)}")
            b = io.BytesIO()
            im.resize((1280, 720), Image.LANCZOS).save(b, "JPEG", quality=80)
            res["thumbs"].append("data:image/jpeg;base64," + base64.b64encode(b.getvalue()).decode())
    r = felia.pedir("POST", "/api/yt", {"name": base_de(video), "duration": dur, "segments": segs, "result": res})
    print(f"✔ Listo en Felia: {felia.BASE}/youtube?id={r['id']}")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sp = ap.add_subparsers(dest="cmd", required=True)
    a1 = sp.add_parser("preparar")
    a1.add_argument("video")
    a1.add_argument("--salida", required=True)
    a2 = sp.add_parser("guardar")
    a2.add_argument("video")
    a2.add_argument("resultado")
    a2.add_argument("--salida", required=True)
    a = ap.parse_args()
    if a.cmd == "preparar":
        preparar(a.video, a.salida)
    else:
        guardar(a.video, a.resultado, a.salida)
