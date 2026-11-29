"""Carruseles e historias de Instagram a partir de un video: dibuja las placas con tu estética. Lo usa la skill carruseles-e-historias.

  python placas.py cuadros "video.mp4" --salida "<carpeta>" [--cantidad 24]
      Deja hoja_de_cuadros.jpg: cuadros del video con su segundo escrito, para elegir los fondos mirándolos.
  python placas.py armar config.json
      Dibuja las placas (placa_01.png…; las que usan un tramo de video salen .mp4), y además:
      hoja.jpg (todas juntas), revision.mp4 (para subir a Felia y dejar feedback) y guia.md (cómo publicarlas).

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

TAMANOS = {"carrusel": (1080, 1350), "historias": (1080, 1920)}
ESTILO = {"fondo": "#181646", "texto": "#FFFFFF", "tinta": "#141428", "acento": "#FFD64A", "tinte": 0.55, "fuente_titulos": "PlusJakartaSans", "cuenta": ""}
Y_HISTORIAS = {"arriba": 460, "centro": 900, "abajo": 1240}   # dentro de la zona segura: Instagram tapa arriba y abajo
MARGEN = 70
SEGUNDOS_REVISION = 4
EMPTY_FRAME_SIZE = (1920, 1080)   # si ffmpeg no puede sacar ningún cuadro, la placa recibe uno negro de este tamaño


def video_frame(video, t):
    """Un cuadro del video en el segundo `t`, como imagen RGB.

    Si ese segundo falla (por ejemplo, justo al final), prueba un segundo antes y después el primer cuadro. Si ffmpeg no
    puede leer el video, devuelve una imagen negra de TAMANO_CUADRO_VACIO para que la placa se pueda dibujar igual.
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


def tipografia(nombre, s):
    return ImageFont.truetype(ff.font("Poppins-" + nombre), s)


def fuente_titulo(C, s, peso=800):
    nombre = C["estilo"]["fuente_titulos"]
    ruta = C["ruta"](nombre) if ("/" in nombre or "\\" in nombre or nombre.lower().endswith((".ttf", ".otf"))) else ff.font(nombre)
    f = ImageFont.truetype(ruta, s)
    try:
        f.set_variation_by_axes([peso])
    except Exception:   # una fuente de un solo peso
        pass
    return f


def partes(texto):
    """'hola *che* vos' → [('hola ', False), ('che', True), (' vos', False)]"""
    return [(t, i % 2 == 1) for i, t in enumerate(str(texto).split("*")) if t]


def cubrir(im, W, H, encuadre=None):
    x, y = encuadre or (0.5, 0.3)
    r = max(W / im.width, H / im.height)
    im = im.resize((max(W, round(im.width * r)), max(H, round(im.height * r))), Image.LANCZOS)
    a, b = int((im.width - W) * x), int((im.height - H) * y)
    return im.crop((a, b, a + W, b + H))


def base_de(C, pl):
    """La imagen de fondo de una placa, sin retocar. None si va color liso."""
    if pl.get("imagen"):
        p = C["ruta"](pl["imagen"])
        if not os.path.exists(p):
            sys.exit(f"No encuentro la imagen {pl['imagen']}")
        with Image.open(p) as im:
            return ImageOps.exif_transpose(im).convert("RGB")
    if pl.get("segundo") is not None:
        if not C.get("video"):
            sys.exit("Una placa pide un cuadro del video, pero el config no tiene «video»")
        return video_frame(C["video"], float(pl["segundo"]))
    return None


# ---------- carrusel ----------
def fondo_carrusel(C, pl, tinte=None, difuso=True):
    W, H = C["tam"]
    est = C["estilo"]
    color = Image.new("RGB", (W, H), rgb(est["fondo"]))
    im = base_de(C, pl)
    if im is None:
        return color
    im = cubrir(im, W, H, pl.get("encuadre"))
    if difuso:
        im = im.filter(ImageFilter.GaussianBlur(2))
    return Image.blend(im, color, est["tinte"] if tinte is None else tinte)


def medir_rico(d, parrafo, s, ancho):
    """Reparte el texto en renglones. Devuelve [[(trozo, bold), …], …]. Cada trozo lleva su espacio, si lo tiene: así la coma no se separa."""
    reg, neg = tipografia("Medium", s), tipografia("Bold", s)
    lineas, cur, x = [], [], 0.0
    for t, b in partes(parrafo):
        for trozo in re.findall(r"\S+\s*|\s+", t):
            f = neg if b else reg
            if cur and x + d.textlength(trozo.rstrip(), font=f) > ancho:
                lineas.append(cur)
                cur, x = [], 0.0
            cur.append((trozo, b))
            x += d.textlength(trozo, font=f)
    if cur:
        lineas.append(cur)
    return lineas


def tarjeta(img, y, parrafo, s, C):
    d = ImageDraw.Draw(img)
    W = img.width
    pad = int(s)
    lineas = medir_rico(d, parrafo, s, W - 2 * MARGEN - 2 * pad)
    alto = int(s * 1.32)
    fin = y + 2 * pad + alto * len(lineas) - int(s * 0.2)
    d.rounded_rectangle([MARGEN, y, W - MARGEN, fin], radius=28, fill=(255, 255, 255))
    tinta = rgb(C["estilo"]["tinta"])
    yy = y + pad
    for ln in lineas:
        x = MARGEN + pad
        for trozo, b in ln:
            f = tipografia("Bold" if b else "Medium", s)
            d.text((x, yy), trozo, font=f, fill=tinta)
            x += d.textlength(trozo, font=f)
        yy += alto
    return fin


def tarjeta_imagen(img, y, ruta, C):
    W, H = img.size
    with Image.open(C["ruta"](ruta)) as im:
        im = ImageOps.exif_transpose(im).convert("RGB")
    ancho = W - 2 * MARGEN
    alto = min(round(im.height * ancho / im.width), H - y - 130)
    im = cubrir(im, ancho, alto, (0.5, 0.5))
    mascara = Image.new("L", (ancho, alto), 0)
    ImageDraw.Draw(mascara).rounded_rectangle([0, 0, ancho - 1, alto - 1], radius=28, fill=255)
    img.paste(im, (MARGEN, y), mascara)
    return y + alto


def titulo_izq(img, lineas, y, C):
    d = ImageDraw.Draw(img)
    ancho = img.width - 2 * MARGEN
    s = 104
    while s > 56 and max(d.textlength(str(l).replace("*", ""), font=fuente_titulo(C, s)) for l in lineas) > ancho:
        s -= 4
    for l in lineas:
        x = MARGEN
        for t, b in partes(l):
            f = fuente_titulo(C, s)
            d.text((x, y), t, font=f, fill=rgb(C["estilo"]["acento"]) if b else rgb(C["estilo"]["texto"]))
            x += d.textlength(t, font=f)
        y += int(s * 1.04)
    return y


def centrado(img, lineas, y, s, C, titulo=False, color=None):
    """Renglones centrados. Lo resaltado va en el color de acento. Devuelve la altura final."""
    d = ImageDraw.Draw(img)
    W = img.width
    color = color or rgb(C["estilo"]["texto"])
    hacer = (lambda b, t: fuente_titulo(C, t, 800)) if titulo else (lambda b, t: tipografia("Bold" if b else "Medium", t))
    while s > 28 and max(sum(d.textlength(t, font=hacer(b, s)) for t, b in partes(l)) for l in lineas) > W - 2 * MARGEN:
        s -= 2
    for l in lineas:
        ps = partes(l)
        x = (W - sum(d.textlength(t, font=hacer(b, s)) for t, b in ps)) / 2
        for t, b in ps:
            f = hacer(b, s)
            d.text((x, y), t, font=f, fill=rgb(C["estilo"]["acento"]) if b else color)
            x += d.textlength(t, font=f)
        y += int(s * 1.25)
    return y


def pie(img, i, n, C):
    d = ImageDraw.Draw(img)
    W, H = img.size
    f = tipografia("Medium", 28)
    blanco = rgb(C["estilo"]["texto"])
    if C["estilo"].get("cuenta"):
        d.text((MARGEN, H - 70), C["estilo"]["cuenta"], font=f, fill=blanco, anchor="ls")
    d.text((W - MARGEN, H - 70), f"{i}/{n}", font=f, fill=blanco, anchor="rs")


def placa_carrusel(C, pl, i, n):
    tipo = pl.get("tipo", "texto")
    W, H = C["tam"]
    if tipo == "portada":
        img = fondo_carrusel(C, pl, tinte=0.2, difuso=False)
        # el texto va abajo, sobre un degradé del color de fondo, para que la cara quede a la vista arriba
        alfa = Image.new("L", (1, H))
        for fila in range(H):
            alfa.putpixel((0, fila), round(250 * min(1.0, max(0.0, (fila - H * 0.42) / (H * 0.24)))))
        tapa = Image.new("RGB", (W, H), rgb(C["estilo"]["fondo"]))
        img.paste(tapa, (0, 0), alfa.resize((W, H)))
        alto_estimado = 70 * bool(pl.get("antetitulo")) + 110 * len(pl.get("titulo") or []) + 76 * len(pl.get("bajada") or [])
        y = H - 110 - alto_estimado
        if pl.get("antetitulo"):
            y = centrado(img, [pl["antetitulo"]], y, 40, C, color=(170, 215, 255)) + 14
        y = centrado(img, pl.get("titulo") or [], y, 96, C, titulo=True) + 14
        centrado(img, pl.get("bajada") or [], y, 54, C)
    elif tipo == "cierre":
        img = fondo_carrusel(C, pl)
        alto_estimado = 130 * len(pl.get("titulo") or []) + 170 + 90 * len(pl.get("bajada") or [])
        y = (H - alto_estimado) // 2
        y = centrado(img, pl.get("titulo") or [], y, 104, C, titulo=True)
        if pl.get("palabra"):
            y = centrado(img, [f"*“{pl['palabra']}”*"], y, 128, C, titulo=True) + 24
        centrado(img, pl.get("bajada") or [], y, 58, C)
        pie(img, i, n, C)
    elif tipo == "foto":
        base = base_de(C, pl)
        img = cubrir(base, W, H, pl.get("encuadre")) if base else Image.new("RGB", (W, H), rgb(C["estilo"]["fondo"]))
        d = ImageDraw.Draw(img)
        lineas = pl.get("texto") or []
        f = tipografia("Bold", 46)
        y = H - 150 - 76 * len(lineas)
        for l in lineas:
            limpio = str(l).replace("*", "")
            w = d.textlength(limpio, font=f)
            d.rounded_rectangle([(W - w) / 2 - 26, y - 8, (W + w) / 2 + 26, y + 66], radius=18, fill=(255, 255, 255))
            d.text(((W - w) / 2, y), limpio, font=f, fill=rgb(C["estilo"]["tinta"]))
            y += 76
        pie(img, i, n, C)
    else:
        for s in (36, 34, 32, 30, 28):   # si no entra, se achica
            img = fondo_carrusel(C, pl)
            y = titulo_izq(img, pl.get("titulo") or [], 130, C) + 26
            for t in pl.get("tarjetas") or []:
                y = tarjeta(img, y, t, s, C) + 22
            if pl.get("imagen_tarjeta"):
                y = tarjeta_imagen(img, y, pl["imagen_tarjeta"], C) + 22
            if y < H - 110:
                break
        else:
            print(f"⚠️  Placa {i}: el texto no entra. Una idea por placa: pasá parte a otra placa.")
        pie(img, i, n, C)
    p = os.path.join(C["salida"], f"placa_{i:02d}.png")
    img.save(p)
    return p


# ---------- historias ----------
def capa_historia(C, pl, luma_fondo):
    """Lo que va encima del fondo: el degradé oscuro detrás del texto y el texto, en una capa transparente."""
    W, H = C["tam"]
    lineas = pl.get("texto") or []
    y = Y_HISTORIAS.get(pl.get("posicion", "arriba"), Y_HISTORIAS["arriba"])
    capa = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    claro = luma_fondo > 150
    conf = {**reel.DEFAULTS, "hook": lineas, "hook_y": y, "hook_color": "red" if pl.get("tono") == "negativo" else "green",
            "boxed": bool(pl.get("caja")) or (claro and pl.get("segundo") is None and pl.get("imagen") is None and pl.get("clip") is None)}
    s = 92
    while s > 44:   # el tamaño más grande que entre sin salirse de los costados
        prueba = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        reel.draw_hook(prueba, {**conf, "hook_size": s})
        caja = prueba.getbbox()
        if caja and caja[2] - caja[0] <= 940:
            break
        s -= 4
    conf["hook_size"] = s
    if not conf["boxed"] and (pl.get("segundo") is not None or pl.get("imagen") or pl.get("clip") is not None):
        # degradé detrás del texto: contraste sin tapar la imagen
        alto_texto = int(s * 1.25) * max(1, len(lineas))
        banda = alto_texto / 2 + 220
        alfa = Image.new("L", (1, H))
        for fila in range(H):
            k = max(0.0, 1 - abs(fila - y) / banda)
            alfa.putpixel((0, fila), round(190 * min(1.0, k * 1.7)))
        negro = Image.new("RGBA", (W, H), (0, 0, 0, 255))
        negro.putalpha(alfa.resize((W, H)))
        capa.alpha_composite(negro)
    reel.draw_hook(capa, conf)
    return capa


def placa_historia(C, pl, i):
    W, H = C["tam"]
    if pl.get("clip") is not None:
        if not C.get("video"):
            sys.exit("Una placa pide un tramo del video, pero el config no tiene «video»")
        a, b = pl["clip"]
        if os.path.abspath(C["video"]) == os.path.abspath(os.path.join(C["salida"], f"placa_{i:02d}.mp4")):
            sys.exit("La salida no puede ser el video original")
        capa = capa_historia(C, pl, 0)
        p = os.path.join(C["salida"], f"placa_{i:02d}.mp4")
        with tempfile.TemporaryDirectory() as td:
            png = os.path.join(td, "capa.png")
            capa.save(png)
            r = subprocess.run([ff.ffmpeg(), "-v", "error", "-y", "-ss", f"{a}", "-to", f"{b}", "-i", C["video"], "-i", png, "-filter_complex",
                                f"[0:v]fps=25,scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},setsar=1[v];[v][1:v]overlay=0:0[o]",
                                "-map", "[o]", "-map", "0:a?", "-c:v", "libx264", "-crf", "17", "-preset", "medium", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k",
                                "-movflags", "+faststart", p], capture_output=True, text=True, encoding="utf-8", errors="replace")
        if r.returncode:
            sys.exit(f"Falló el tramo de la placa {i}: {r.stderr[-600:]}")
        return p
    base = base_de(C, pl)
    if base is None:
        fondo = Image.new("RGB", (W, H), rgb(C["estilo"]["fondo"]))
    else:
        fondo = cubrir(base, W, H, pl.get("encuadre"))
    luma = fondo.convert("L").resize((1, 1)).getpixel((0, 0))
    capa = capa_historia(C, pl, luma)
    img = fondo.convert("RGBA")
    img.alpha_composite(capa)
    p = os.path.join(C["salida"], f"placa_{i:02d}.png")
    img.convert("RGB").save(p)
    return p


# ---------- lo que sale además de las placas ----------
def cuadro_de(p):
    if p.endswith(".png"):
        with Image.open(p) as im:
            return im.convert("RGB")
    with tempfile.TemporaryDirectory() as td:
        j = os.path.join(td, "c.jpg")
        subprocess.run([ff.ffmpeg(), "-v", "error", "-y", "-ss", "0.5", "-i", p, "-frames:v", "1", j], capture_output=True)
        with Image.open(j) as im:
            return im.convert("RGB")


def hoja_de_placas(C, rutas):
    W, H = C["tam"]
    a = 270
    al = round(H * a / W)
    cols = min(len(rutas), 5)
    filas = math.ceil(len(rutas) / cols)
    hoja = Image.new("RGB", (cols * (a + 10) + 10, filas * (al + 10) + 10), (40, 40, 40))
    for i, p in enumerate(rutas):
        hoja.paste(cuadro_de(p).resize((a, al), Image.LANCZOS), (10 + (i % cols) * (a + 10), 10 + (i // cols) * (al + 10)))
    d = os.path.join(C["salida"], "hoja.jpg")
    hoja.save(d, quality=88)
    return d


def video_revision(C, rutas):
    """Todas las placas en un video, para dejar los comentarios en Felia: cada placa son unos segundos."""
    W, H = C["tam"]
    ent, cad = [], ""
    for i, p in enumerate(rutas):
        ent += ["-i", p] if p.endswith(".mp4") else ["-loop", "1", "-t", str(SEGUNDOS_REVISION), "-i", p]
        cad += f"[{i}:v]fps=25,scale={W}:{H},setsar=1,format=yuv420p[v{i}];"
    cad += "".join(f"[v{i}]" for i in range(len(rutas))) + f"concat=n={len(rutas)}:v=1:a=0[o]"
    d = os.path.join(C["salida"], "revision.mp4")
    r = subprocess.run([ff.ffmpeg(), "-v", "error", "-y", *ent, "-filter_complex", cad, "-map", "[o]", "-c:v", "libx264", "-crf", "20", "-preset", "veryfast", "-movflags", "+faststart", d],
                       capture_output=True, text=True, encoding="utf-8", errors="replace")
    if r.returncode:
        sys.exit(f"Falló el video de revisión: {r.stderr[-600:]}")
    return d


def guia(C, rutas):
    m = [f"# Cómo publicar: {C['formato']}", ""]
    if C.get("copy"):
        m += ["## Texto de la publicación", C["copy"], ""]
    m += ["## Orden", ""]
    t = 0.0
    for i, (pl, p) in enumerate(zip(C["placas"], rutas), 1):
        texto = " / ".join(str(x).replace("*", "") for x in (pl.get("texto") or pl.get("titulo") or []))
        m.append(f"{i}. `{os.path.basename(p)}` (en revision.mp4 desde el segundo {t:.0f}): {texto}")
        if pl.get("sticker"):
            m.append(f"   - **Agregar en Instagram:** {pl['sticker']}")
        if pl.get("nota"):
            m.append(f"   - {pl['nota']}")
        t += ff.duration(p) if p.endswith(".mp4") else SEGUNDOS_REVISION
    d = os.path.join(C["salida"], "guia.md")
    with open(d, "w", encoding="utf-8") as f:
        f.write("\n".join(m) + "\n")
    return d


def armar(ruta_config):
    with open(ruta_config, encoding="utf-8") as f:
        C = json.load(f)
    if C.get("formato") not in TAMANOS:
        sys.exit("«formato» tiene que ser carrusel o historias")
    if not C.get("placas"):
        sys.exit("El config no tiene placas")
    if not C.get("salida"):
        sys.exit("El config no tiene «salida»")
    base = os.path.dirname(os.path.abspath(ruta_config))

    def ruta(p):
        for x in (p, os.path.join(base, p)):
            if os.path.exists(x):
                return x
        return p

    C["ruta"] = ruta
    C["tam"] = TAMANOS[C["formato"]]
    C["estilo"] = {**ESTILO, **(C.get("estilo") or {})}
    if C.get("video"):
        C["video"] = ruta(C["video"])
        if not os.path.exists(C["video"]):
            sys.exit(f"No encuentro el video {C['video']}")
    if not os.path.isabs(C["salida"]) and not os.path.isdir(os.path.dirname(C["salida"]) or "."):
        C["salida"] = os.path.join(base, C["salida"])
    os.makedirs(C["salida"], exist_ok=True)
    n = len(C["placas"])
    if C["formato"] == "carrusel" and n > 20:
        sys.exit("Instagram acepta hasta 20 placas en un carrusel")
    rutas = []
    for i, pl in enumerate(C["placas"], 1):
        rutas.append(placa_carrusel(C, pl, i, n) if C["formato"] == "carrusel" else placa_historia(C, pl, i))
        print(f"✔ {os.path.abspath(rutas[-1])}", flush=True)
    print(f"✔ {os.path.abspath(hoja_de_placas(C, rutas))}  (miralas todas juntas acá)")
    print(f"✔ {os.path.abspath(video_revision(C, rutas))}  (subí este a Felia)")
    print(f"✔ {os.path.abspath(guia(C, rutas))}")


def cuadros(video, salida, cantidad):
    """Hoja con cuadros del video y su segundo escrito, para elegir los fondos mirándolos."""
    if not os.path.exists(video):
        sys.exit(f"No encuentro el video {video}")
    os.makedirs(salida, exist_ok=True)
    dur = ff.duration(video)
    a, al, cols = 240, 240, 6
    filas = math.ceil(cantidad / cols)
    hoja = Image.new("RGB", (cols * (a + 8) + 8, filas * (al + 8) + 8), (30, 30, 30))
    d = ImageDraw.Draw(hoja)
    f = tipografia("Bold", 22)
    for i in range(cantidad):
        t = dur * (i + 0.5) / cantidad
        c = video_frame(video, t)
        c.thumbnail((a, al), Image.LANCZOS)
        x, y = 8 + (i % cols) * (a + 8), 8 + (i // cols) * (al + 8)
        hoja.paste(c, (x + (a - c.width) // 2, y + (al - c.height) // 2))
        d.rectangle([x, y, x + 96, y + 30], fill=(0, 0, 0))
        d.text((x + 6, y + 2), f"{t:.1f} s", font=f, fill=(255, 255, 255))
    p = os.path.join(salida, "hoja_de_cuadros.jpg")
    hoja.save(p, quality=86)
    print(f"✔ {os.path.abspath(p)}")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sp = ap.add_subparsers(dest="cmd", required=True)
    a1 = sp.add_parser("cuadros")
    a1.add_argument("video")
    a1.add_argument("--salida", required=True)
    a1.add_argument("--cantidad", type=int, default=24)
    a2 = sp.add_parser("armar")
    a2.add_argument("config")
    a = ap.parse_args()
    if a.cmd == "cuadros":
        cuadros(a.video, a.salida, a.cantidad)
    else:
        armar(a.config)
