"""Carruseles e historias de Instagram a partir de un video: dibuja las placas con tu estética. Lo usa la skill carruseles-e-historias.

  python slides.py frames "video.mp4" --output "<carpeta>" [--count 24]
      Deja hoja_de_cuadros.jpg: cuadros del video con su segundo escrito, para elegir los fondos mirándolos.
  python slides.py build config.json
      Dibuja las placas (placa_01.png…; las que usan un tramo de video salen .mp4), y además:
      hoja.jpg (todas juntas), revision.mp4 (para subir a Reloop y dejar feedback) y guia.md (cómo publicarlas).

config.json (las rutas pueden ser relativas a la carpeta de trabajo o a la del config):
{
  "formato": "carrusel",                     # carrusel (1080x1350) o historias (1080x1920)
  "video": "3 Editados/mi-video.mp4",        # opcional: de acá salen los fondos
  "salida": "3 Editados/carrusel/mi-tema",   # carpeta NUEVA para esta versión
  "copy": "texto para la publicación",       # opcional, va a guia.md
  "estilo": {"fondo": "#181646", "acento": "#FFD64A", "tinte": 0.55, "fuente_titulos": "PlusJakartaSans", "cuenta": "@tucuenta"},
  "placas": [ … ]
}
En el texto, *entre asteriscos* va lo resaltado. Para los fondos: "segundo": 12.5 (un cuadro del video), "imagen": "captura.png"
o nada (color de fondo). Con "encuadre": [0.5, 0.3] se elige qué parte del cuadro queda (0 a 1, horizontal y vertical).

Placas de carrusel:
  {"tipo": "portada", "antetitulo": "Con números reales", "titulo": ["5 métricas"], "bajada": ["que te dicen por qué", "*no vendés*"], "segundo": 12.5}
  {"tipo": "texto", "titulo": ["1. Primero,", "el gancho"], "tarjetas": ["Texto de la tarjeta con *lo importante* resaltado."], "imagen_tarjeta": "captura.png", "segundo": 12.5}
  {"tipo": "foto", "texto": ["Una línea", "por renglón"], "segundo": 12.5}
  {"tipo": "cierre", "titulo": ["Comentá"], "palabra": "MÉTRICAS", "bajada": ["y te mando la planilla"], "segundo": 12.5}

Placas de historias (lo resaltado es UNA palabra):
  {"texto": ["¿Tus anuncios cada vez", "cuestan *más*?"], "tono": "negativo", "posicion": "arriba", "segundo": 12.5, "sticker": "caja de preguntas"}
  {"texto": ["Así lo grabamos"], "clip": [30.0, 42.0], "posicion": "arriba"}     # un tramo del video, con su sonido
tono: positivo (línea verde) o negativo (línea roja). posicion: arriba, centro o abajo. Con "caja": true, el texto va en caja blanca.
"sticker" no se dibuja: es lo que se agrega después en Instagram, y deja el lugar libre (caja de preguntas, encuesta, link…).
"""
import argparse, json, math, os, re, subprocess, sys, tempfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ff, reel
from PIL import Image, ImageColor, ImageDraw, ImageFilter, ImageFont, ImageOps

SIZES = {"carrusel": (1080, 1350), "historias": (1080, 1920)}
DEFAULT_STYLE = {"fondo": "#181646", "texto": "#FFFFFF", "tinta": "#141428", "acento": "#FFD64A", "tinte": 0.55, "fuente_titulos": "PlusJakartaSans", "cuenta": ""}
STORY_TEXT_Y = {"arriba": 460, "centro": 900, "abajo": 1240}   # inside the safe zone: Instagram covers the top and the bottom
MARGIN = 70
REVIEW_SECONDS = 4
EMPTY_FRAME_SIZE = (1920, 1080)   # when ffmpeg cannot extract any frame, the card gets a black one this size


def video_frame(video, t):
    """A frame of the video at second `t`, as an RGB image.

    If that second fails (for example, right at the end), tries one second earlier and then the first frame. If ffmpeg
    cannot read the video, returns a black image of EMPTY_FRAME_SIZE so the card can still be drawn.
    """
    with tempfile.TemporaryDirectory() as td:
        p = os.path.join(td, "c.png")
        for tt in (t, max(0, t - 1), 0):
            r = subprocess.run([ff.ffmpeg(), "-v", "error", "-y", "-ss", f"{tt:.2f}", "-i", video, "-frames:v", "1", p], capture_output=True)
            if r.returncode == 0 and os.path.exists(p):
                im = Image.open(p).convert("RGB")
                im.load()
                return im
    return Image.new("RGB", EMPTY_FRAME_SIZE, "black")


def rgb(c):
    return ImageColor.getrgb(c)


def poppins_font(name, s):
    return ImageFont.truetype(ff.font("Poppins-" + name), s)


def title_font(C, s, weight=800):
    name = C["estilo"]["fuente_titulos"]
    path = C["ruta"](name) if ("/" in name or "\\" in name or name.lower().endswith((".ttf", ".otf"))) else ff.font(name)
    f = ImageFont.truetype(path, s)
    try:
        f.set_variation_by_axes([weight])
    except Exception:   # a single-weight font
        pass
    return f


def rich_segments(text):
    """Splits on asterisks: 'hola *che* vos' → [('hola ', False), ('che', True), (' vos', False)]."""
    return [(t, i % 2 == 1) for i, t in enumerate(str(text).split("*")) if t]


def cover_crop(im, W, H, framing=None):
    x, y = framing or (0.5, 0.3)
    r = max(W / im.width, H / im.height)
    im = im.resize((max(W, round(im.width * r)), max(H, round(im.height * r))), Image.LANCZOS)
    a, b = int((im.width - W) * x), int((im.height - H) * y)
    return im.crop((a, b, a + W, b + H))


def background_source(C, card):
    """The background image of a card, untouched. None when it is a plain color."""
    if card.get("imagen"):
        p = C["ruta"](card["imagen"])
        if not os.path.exists(p):
            sys.exit(f"No encuentro la imagen {card['imagen']}")
        with Image.open(p) as im:
            return ImageOps.exif_transpose(im).convert("RGB")
    if card.get("segundo") is not None:
        if not C.get("video"):
            sys.exit("Una placa pide un cuadro del video, pero el config no tiene «video»")
        return video_frame(C["video"], float(card["segundo"]))
    return None


# ---------- carousel ----------
def carousel_background(C, card, tint=None, blurred=True):
    W, H = C["tam"]
    style = C["estilo"]
    color = Image.new("RGB", (W, H), rgb(style["fondo"]))
    im = background_source(C, card)
    if im is None:
        return color
    im = cover_crop(im, W, H, card.get("encuadre"))
    if blurred:
        im = im.filter(ImageFilter.GaussianBlur(2))
    return Image.blend(im, color, style["tinte"] if tint is None else tint)


def wrap_rich_text(d, paragraph, s, width):
    """Wraps the text into lines. Returns [[(chunk, bold), …], …]. Each chunk keeps its trailing space, if any, so a comma never gets split off."""
    regular_font, bold_font = poppins_font("Medium", s), poppins_font("Bold", s)
    lines, cur, x = [], [], 0.0
    for t, b in rich_segments(paragraph):
        for chunk in re.findall(r"\S+\s*|\s+", t):
            f = bold_font if b else regular_font
            if cur and x + d.textlength(chunk.rstrip(), font=f) > width:
                lines.append(cur)
                cur, x = [], 0.0
            cur.append((chunk, b))
            x += d.textlength(chunk, font=f)
    if cur:
        lines.append(cur)
    return lines


def draw_card(img, y, paragraph, s, C):
    d = ImageDraw.Draw(img)
    W = img.width
    pad = int(s)
    lines = wrap_rich_text(d, paragraph, s, W - 2 * MARGIN - 2 * pad)
    line_height = int(s * 1.32)
    bottom = y + 2 * pad + line_height * len(lines) - int(s * 0.2)
    d.rounded_rectangle([MARGIN, y, W - MARGIN, bottom], radius=28, fill=(255, 255, 255))
    ink = rgb(C["estilo"]["tinta"])
    yy = y + pad
    for ln in lines:
        x = MARGIN + pad
        for chunk, b in ln:
            f = poppins_font("Bold" if b else "Medium", s)
            d.text((x, yy), chunk, font=f, fill=ink)
            x += d.textlength(chunk, font=f)
        yy += line_height
    return bottom


def draw_image_card(img, y, path, C):
    W, H = img.size
    with Image.open(C["ruta"](path)) as im:
        im = ImageOps.exif_transpose(im).convert("RGB")
    width = W - 2 * MARGIN
    height = min(round(im.height * width / im.width), H - y - 130)
    im = cover_crop(im, width, height, (0.5, 0.5))
    mask = Image.new("L", (width, height), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, width - 1, height - 1], radius=28, fill=255)
    img.paste(im, (MARGIN, y), mask)
    return y + height


def draw_left_title(img, lines, y, C):
    d = ImageDraw.Draw(img)
    width = img.width - 2 * MARGIN
    s = 104
    while s > 56 and max(d.textlength(str(l).replace("*", ""), font=title_font(C, s)) for l in lines) > width:
        s -= 4
    for l in lines:
        x = MARGIN
        for t, b in rich_segments(l):
            f = title_font(C, s)
            d.text((x, y), t, font=f, fill=rgb(C["estilo"]["acento"]) if b else rgb(C["estilo"]["texto"]))
            x += d.textlength(t, font=f)
        y += int(s * 1.04)
    return y


def draw_centered(img, lines, y, s, C, is_title=False, color=None):
    """Centered lines, with the highlighted parts in the accent color. Returns the final y."""
    d = ImageDraw.Draw(img)
    W = img.width
    color = color or rgb(C["estilo"]["texto"])
    font_for = (lambda b, t: title_font(C, t, 800)) if is_title else (lambda b, t: poppins_font("Bold" if b else "Medium", t))
    while s > 28 and max(sum(d.textlength(t, font=font_for(b, s)) for t, b in rich_segments(l)) for l in lines) > W - 2 * MARGIN:
        s -= 2
    for l in lines:
        segments = rich_segments(l)
        x = (W - sum(d.textlength(t, font=font_for(b, s)) for t, b in segments)) / 2
        for t, b in segments:
            f = font_for(b, s)
            d.text((x, y), t, font=f, fill=rgb(C["estilo"]["acento"]) if b else color)
            x += d.textlength(t, font=f)
        y += int(s * 1.25)
    return y


def draw_footer(img, i, n, C):
    d = ImageDraw.Draw(img)
    W, H = img.size
    f = poppins_font("Medium", 28)
    white = rgb(C["estilo"]["texto"])
    if C["estilo"].get("cuenta"):
        d.text((MARGIN, H - 70), C["estilo"]["cuenta"], font=f, fill=white, anchor="ls")
    d.text((W - MARGIN, H - 70), f"{i}/{n}", font=f, fill=white, anchor="rs")


def draw_carousel_card(C, card, i, n):
    kind = card.get("tipo", "texto")
    W, H = C["tam"]
    if kind == "portada":
        img = carousel_background(C, card, tint=0.2, blurred=False)
        # the text goes at the bottom, over a gradient of the background color, so the face stays visible at the top
        alpha = Image.new("L", (1, H))
        for row in range(H):
            alpha.putpixel((0, row), round(250 * min(1.0, max(0.0, (row - H * 0.42) / (H * 0.24)))))
        cover = Image.new("RGB", (W, H), rgb(C["estilo"]["fondo"]))
        img.paste(cover, (0, 0), alpha.resize((W, H)))
        estimated_height = 70 * bool(card.get("antetitulo")) + 110 * len(card.get("titulo") or []) + 76 * len(card.get("bajada") or [])
        y = H - 110 - estimated_height
        if card.get("antetitulo"):
            y = draw_centered(img, [card["antetitulo"]], y, 40, C, color=(170, 215, 255)) + 14
        y = draw_centered(img, card.get("titulo") or [], y, 96, C, is_title=True) + 14
        draw_centered(img, card.get("bajada") or [], y, 54, C)
    elif kind == "cierre":
        img = carousel_background(C, card)
        estimated_height = 130 * len(card.get("titulo") or []) + 170 + 90 * len(card.get("bajada") or [])
        y = (H - estimated_height) // 2
        y = draw_centered(img, card.get("titulo") or [], y, 104, C, is_title=True)
        if card.get("palabra"):
            y = draw_centered(img, [f"*“{card['palabra']}”*"], y, 128, C, is_title=True) + 24
        draw_centered(img, card.get("bajada") or [], y, 58, C)
        draw_footer(img, i, n, C)
    elif kind == "foto":
        base = background_source(C, card)
        img = cover_crop(base, W, H, card.get("encuadre")) if base else Image.new("RGB", (W, H), rgb(C["estilo"]["fondo"]))
        d = ImageDraw.Draw(img)
        lines = card.get("texto") or []
        f = poppins_font("Bold", 46)
        y = H - 150 - 76 * len(lines)
        for l in lines:
            plain = str(l).replace("*", "")
            w = d.textlength(plain, font=f)
            d.rounded_rectangle([(W - w) / 2 - 26, y - 8, (W + w) / 2 + 26, y + 66], radius=18, fill=(255, 255, 255))
            d.text(((W - w) / 2, y), plain, font=f, fill=rgb(C["estilo"]["tinta"]))
            y += 76
        draw_footer(img, i, n, C)
    else:
        for s in (36, 34, 32, 30, 28):   # shrink until it fits
            img = carousel_background(C, card)
            y = draw_left_title(img, card.get("titulo") or [], 130, C) + 26
            for t in card.get("tarjetas") or []:
                y = draw_card(img, y, t, s, C) + 22
            if card.get("imagen_tarjeta"):
                y = draw_image_card(img, y, card["imagen_tarjeta"], C) + 22
            if y < H - 110:
                break
        else:
            print(f"⚠️  Placa {i}: el texto no entra. Una idea por placa: pasá parte a otra placa.")
        draw_footer(img, i, n, C)
    p = os.path.join(C["salida"], f"placa_{i:02d}.png")
    img.save(p)
    return p


# ---------- stories ----------
def story_overlay(C, card, background_luma):
    """What goes over the background: the dark gradient behind the text and the text, on a transparent layer."""
    W, H = C["tam"]
    lines = card.get("texto") or []
    y = STORY_TEXT_Y.get(card.get("posicion", "arriba"), STORY_TEXT_Y["arriba"])
    overlay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    light_background = background_luma > 150
    conf = {**reel.DEFAULTS, "hook": lines, "hook_y": y, "hook_color": "red" if card.get("tono") == "negativo" else "green",
            "boxed": bool(card.get("caja")) or (light_background and card.get("segundo") is None and card.get("imagen") is None and card.get("clip") is None)}
    s = 92
    while s > 44:   # the largest size that fits without spilling over the sides
        trial = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        reel.draw_hook(trial, {**conf, "hook_size": s})
        bbox = trial.getbbox()
        if bbox and bbox[2] - bbox[0] <= 940:
            break
        s -= 4
    conf["hook_size"] = s
    if not conf["boxed"] and (card.get("segundo") is not None or card.get("imagen") or card.get("clip") is not None):
        # gradient behind the text: contrast without hiding the image
        text_height = int(s * 1.25) * max(1, len(lines))
        band = text_height / 2 + 220
        alpha = Image.new("L", (1, H))
        for row in range(H):
            k = max(0.0, 1 - abs(row - y) / band)
            alpha.putpixel((0, row), round(190 * min(1.0, k * 1.7)))
        black = Image.new("RGBA", (W, H), (0, 0, 0, 255))
        black.putalpha(alpha.resize((W, H)))
        overlay.alpha_composite(black)
    reel.draw_hook(overlay, conf)
    return overlay


def draw_story_card(C, card, i):
    W, H = C["tam"]
    if card.get("clip") is not None:
        if not C.get("video"):
            sys.exit("Una placa pide un tramo del video, pero el config no tiene «video»")
        a, b = card["clip"]
        if os.path.abspath(C["video"]) == os.path.abspath(os.path.join(C["salida"], f"placa_{i:02d}.mp4")):
            sys.exit("La salida no puede ser el video original")
        overlay = story_overlay(C, card, 0)
        p = os.path.join(C["salida"], f"placa_{i:02d}.mp4")
        with tempfile.TemporaryDirectory() as td:
            png = os.path.join(td, "capa.png")
            overlay.save(png)
            r = subprocess.run([ff.ffmpeg(), "-v", "error", "-y", "-ss", f"{a}", "-to", f"{b}", "-i", C["video"], "-i", png, "-filter_complex",
                                f"[0:v]fps=25,scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},setsar=1[v];[v][1:v]overlay=0:0[o]",
                                "-map", "[o]", "-map", "0:a?", "-c:v", "libx264", "-crf", "17", "-preset", "medium", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k",
                                "-movflags", "+faststart", p], capture_output=True, text=True, encoding="utf-8", errors="replace")
        if r.returncode:
            sys.exit(f"Falló el tramo de la placa {i}: {r.stderr[-600:]}")
        return p
    base = background_source(C, card)
    if base is None:
        background = Image.new("RGB", (W, H), rgb(C["estilo"]["fondo"]))
    else:
        background = cover_crop(base, W, H, card.get("encuadre"))
    luma = background.convert("L").resize((1, 1)).getpixel((0, 0))
    overlay = story_overlay(C, card, luma)
    img = background.convert("RGBA")
    img.alpha_composite(overlay)
    p = os.path.join(C["salida"], f"placa_{i:02d}.png")
    img.convert("RGB").save(p)
    return p


# ---------- outputs besides the cards ----------
def first_frame(p):
    if p.endswith(".png"):
        with Image.open(p) as im:
            return im.convert("RGB")
    with tempfile.TemporaryDirectory() as td:
        j = os.path.join(td, "c.jpg")
        subprocess.run([ff.ffmpeg(), "-v", "error", "-y", "-ss", "0.5", "-i", p, "-frames:v", "1", j], capture_output=True)
        with Image.open(j) as im:
            return im.convert("RGB")


def contact_sheet(C, paths):
    W, H = C["tam"]
    a = 270
    thumb_height = round(H * a / W)
    cols = min(len(paths), 5)
    rows = math.ceil(len(paths) / cols)
    sheet = Image.new("RGB", (cols * (a + 10) + 10, rows * (thumb_height + 10) + 10), (40, 40, 40))
    for i, p in enumerate(paths):
        sheet.paste(first_frame(p).resize((a, thumb_height), Image.LANCZOS), (10 + (i % cols) * (a + 10), 10 + (i // cols) * (thumb_height + 10)))
    d = os.path.join(C["salida"], "hoja.jpg")
    sheet.save(d, quality=88)
    return d


def review_video(C, paths):
    """All the cards in one video, to leave comments in Reloop: each card lasts a few seconds."""
    W, H = C["tam"]
    inputs, filter_graph = [], ""
    for i, p in enumerate(paths):
        inputs += ["-i", p] if p.endswith(".mp4") else ["-loop", "1", "-t", str(REVIEW_SECONDS), "-i", p]
        filter_graph += f"[{i}:v]fps=25,scale={W}:{H},setsar=1,format=yuv420p[v{i}];"
    filter_graph += "".join(f"[v{i}]" for i in range(len(paths))) + f"concat=n={len(paths)}:v=1:a=0[o]"
    d = os.path.join(C["salida"], "revision.mp4")
    r = subprocess.run([ff.ffmpeg(), "-v", "error", "-y", *inputs, "-filter_complex", filter_graph, "-map", "[o]", "-c:v", "libx264", "-crf", "20", "-preset", "veryfast", "-movflags", "+faststart", d],
                       capture_output=True, text=True, encoding="utf-8", errors="replace")
    if r.returncode:
        sys.exit(f"Falló el video de revisión: {r.stderr[-600:]}")
    return d


def write_guide(C, paths):
    m = [f"# Cómo publicar: {C['formato']}", ""]
    if C.get("copy"):
        m += ["## Texto de la publicación", C["copy"], ""]
    m += ["## Orden", ""]
    t = 0.0
    for i, (card, p) in enumerate(zip(C["placas"], paths), 1):
        text = " / ".join(str(x).replace("*", "") for x in (card.get("texto") or card.get("titulo") or []))
        m.append(f"{i}. `{os.path.basename(p)}` (en revision.mp4 desde el segundo {t:.0f}): {text}")
        if card.get("sticker"):
            m.append(f"   - **Agregar en Instagram:** {card['sticker']}")
        if card.get("nota"):
            m.append(f"   - {card['nota']}")
        t += ff.duration(p) if p.endswith(".mp4") else REVIEW_SECONDS
    d = os.path.join(C["salida"], "guia.md")
    with open(d, "w", encoding="utf-8") as f:
        f.write("\n".join(m) + "\n")
    return d


def build(config_path):
    with open(config_path, encoding="utf-8") as f:
        C = json.load(f)
    if C.get("formato") not in SIZES:
        sys.exit("«formato» tiene que ser carrusel o historias")
    if not C.get("placas"):
        sys.exit("El config no tiene placas")
    if not C.get("salida"):
        sys.exit("El config no tiene «salida»")
    base = os.path.dirname(os.path.abspath(config_path))

    def resolve_path(p):
        for x in (p, os.path.join(base, p)):
            if os.path.exists(x):
                return x
        return p

    C["ruta"] = resolve_path
    C["tam"] = SIZES[C["formato"]]
    C["estilo"] = {**DEFAULT_STYLE, **(C.get("estilo") or {})}
    if C.get("video"):
        C["video"] = resolve_path(C["video"])
        if not os.path.exists(C["video"]):
            sys.exit(f"No encuentro el video {C['video']}")
    if not os.path.isabs(C["salida"]) and not os.path.isdir(os.path.dirname(C["salida"]) or "."):
        C["salida"] = os.path.join(base, C["salida"])
    os.makedirs(C["salida"], exist_ok=True)
    n = len(C["placas"])
    if C["formato"] == "carrusel" and n > 20:
        sys.exit("Instagram acepta hasta 20 placas en un carrusel")
    paths = []
    for i, card in enumerate(C["placas"], 1):
        paths.append(draw_carousel_card(C, card, i, n) if C["formato"] == "carrusel" else draw_story_card(C, card, i))
        print(f"✔ {os.path.abspath(paths[-1])}", flush=True)
    print(f"✔ {os.path.abspath(contact_sheet(C, paths))}  (miralas todas juntas acá)")
    print(f"✔ {os.path.abspath(review_video(C, paths))}  (subí este a Reloop)")
    print(f"✔ {os.path.abspath(write_guide(C, paths))}")


def frames_sheet(video, output_dir, count):
    """Contact sheet of video frames labeled with their second, to pick backgrounds by looking at them."""
    if not os.path.exists(video):
        sys.exit(f"No encuentro el video {video}")
    os.makedirs(output_dir, exist_ok=True)
    dur = ff.duration(video)
    a, thumb_height, cols = 240, 240, 6
    rows = math.ceil(count / cols)
    sheet = Image.new("RGB", (cols * (a + 8) + 8, rows * (thumb_height + 8) + 8), (30, 30, 30))
    d = ImageDraw.Draw(sheet)
    f = poppins_font("Bold", 22)
    for i in range(count):
        t = dur * (i + 0.5) / count
        c = video_frame(video, t)
        c.thumbnail((a, thumb_height), Image.LANCZOS)
        x, y = 8 + (i % cols) * (a + 8), 8 + (i // cols) * (thumb_height + 8)
        sheet.paste(c, (x + (a - c.width) // 2, y + (thumb_height - c.height) // 2))
        d.rectangle([x, y, x + 96, y + 30], fill=(0, 0, 0))
        d.text((x + 6, y + 2), f"{t:.1f} s", font=f, fill=(255, 255, 255))
    p = os.path.join(output_dir, "hoja_de_cuadros.jpg")
    sheet.save(p, quality=86)
    print(f"✔ {os.path.abspath(p)}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(prog="slides.py", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = parser.add_subparsers(dest="command", required=True, metavar="COMANDO")
    frames_parser = commands.add_parser("frames", help="hoja de cuadros del video, para elegir los fondos")
    frames_parser.add_argument("video")
    frames_parser.add_argument("--output", required=True, help="carpeta donde dejar la hoja")
    frames_parser.add_argument("--count", type=int, default=24, help="cuántos cuadros (24 por defecto)")
    build_parser = commands.add_parser("build", help="dibuja las placas de un config.json")
    build_parser.add_argument("config")
    options = parser.parse_args()
    if options.command == "frames":
        frames_sheet(options.video, options.output, options.count)
    else:
        build(options.config)
