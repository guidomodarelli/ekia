"""El Estudio de Felia: historias y carruseles que se revisan placa por placa. Lo usa la skill carruseles-e-historias.

  python estudio.py nueva config.json --titulo "Historias del martes" [--tema "de qué trata"] [--subtipo educativo|podcast|inspirado]
      Dibuja las placas con placas.py (el mismo config), las sube a Felia y crea la pieza en el Estudio (página /estudio).
      La página la abre sola. Dice el id de la pieza (e + 10 letras) y el link.
  python estudio.py version <eid> config.json --cambio "Placa 2 más corta" [--resolver todos|ninguno|cid,cid]
      Versión nueva de una pieza (por ejemplo después de "Hacer de nuevo"): la dibuja, la sube y la deja en "Revisar".
      Por defecto marca como resueltos todos los comentarios que estaban sin resolver.
  python estudio.py ver <eid> [carpeta_salida]
      Lo que hay que saber para rehacerla: placas, comentarios sin resolver por placa, el config de la versión actual
      y una imagen por placa con las marcas dibujadas encima (feedback.md + placa_N.jpg).
  python estudio.py empezar <eid> ["Rehaciendo las placas"]
      Avisa en la página que estás trabajando en esa pieza (se va solo cuando subís la versión nueva).
  python estudio.py lista [--estado hacer_de_nuevo]
  python estudio.py bajar <id> [archivo]
      Baja de Felia un archivo (por ejemplo una captura de referencia que subió la persona desde el Estudio).
  python estudio.py fondos [carpeta]
      Las fotos de la carpeta "Fondos" (Editar con IA > 1 Referencias > Fondos) en una hoja, para elegirlas mirándolas.
"""
import argparse, copy, datetime, json, math, os, re, shutil, subprocess, sys, unicodedata, urllib.parse, uuid

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ff, felia

DATOS = os.path.join(ff.KIT_DIR, "estudio")          # un config por versión: ~/ekia/estudio/<eid>/v<N>.json
TIPOS = {"carrusel": "carrusel", "historias": "historias"}
TAM = {"carrusel": (1080, 1350), "historias": (1080, 1920)}
EID = re.compile(r"^e[a-f0-9]{10}$")


def _eid(x):
    m = re.search(r"(e[a-f0-9]{10})", x or "")
    if not m:
        sys.exit(f"«{x}» no es el id de una pieza del Estudio (es una e seguida de 10 letras y números)")
    return m.group(1)


def _slug(t):
    t = unicodedata.normalize("NFKD", t).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", t).strip("-")[:40] or "pieza"


def _sin_marcas(t):
    if isinstance(t, list):
        t = " ".join(str(x) for x in t)
    return re.sub(r"\s+", " ", str(t or "").replace("*", "")).strip()


def _resumen(pl):
    for k in ("titulo", "texto", "tarjetas", "bajada", "antetitulo"):
        if pl.get(k):
            return _sin_marcas(pl[k])[:300]
    return ""


def _carpeta_salida(titulo, version):
    trabajo = felia.work_folder()
    base = os.path.join(trabajo, "3 Editados", "Estudio") if trabajo and os.path.isdir(trabajo) else os.path.join(DATOS, "placas")
    return os.path.join(base, f"{_slug(titulo)} v{version}")


def _dibujar(config_path, titulo, version):
    """Dibuja con placas.py en una carpeta nueva → (config usado, [rutas de las placas en orden])."""
    with open(config_path, encoding="utf-8") as f:
        C = json.load(f)
    if C.get("formato") not in TAM:
        sys.exit("«formato» tiene que ser carrusel o historias")
    if not C.get("placas"):
        sys.exit("El config no tiene placas")
    if len(C["placas"]) > 10:
        sys.exit("En el Estudio una pieza lleva hasta 10 placas")
    base = os.path.dirname(os.path.abspath(config_path))
    for k in ("video",):   # rutas absolutas: el config se guarda en otra carpeta
        if C.get(k) and not os.path.isabs(C[k]) and os.path.exists(os.path.join(base, C[k])):
            C[k] = os.path.abspath(os.path.join(base, C[k]))
    for pl in C["placas"]:
        for k in ("imagen", "imagen_tarjeta"):
            if pl.get(k) and not os.path.isabs(pl[k]) and os.path.exists(os.path.join(base, pl[k])):
                pl[k] = os.path.abspath(os.path.join(base, pl[k]))
    salida = _carpeta_salida(titulo, version)
    if os.path.isdir(salida):
        shutil.rmtree(salida)
    C["salida"] = salida
    tmp = os.path.join(DATOS, "tmp", uuid.uuid4().hex[:8] + ".json")
    os.makedirs(os.path.dirname(tmp), exist_ok=True)
    json.dump(C, open(tmp, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    r = subprocess.run([sys.executable, os.path.join(ff.TOOLS_DIR, "placas.py"), "armar", tmp], capture_output=True, text=True, encoding="utf-8")
    if r.returncode != 0:
        sys.exit("placas.py no pudo dibujar las placas:\n" + (r.stderr or r.stdout)[-1500:])
    os.remove(tmp)
    rutas = []
    for i in range(1, len(C["placas"]) + 1):
        cand = [os.path.join(salida, f"placa_{i:02d}.{x}") for x in ("mp4", "png", "jpg")]
        p = next((c for c in cand if os.path.exists(c)), None)
        if not p:
            sys.exit(f"placas.py no dejó la placa {i} en {salida}")
        rutas.append(p)
    return C, rutas


def _subir_archivo(ruta):
    """Sube un archivo oculto a Felia (no sale en la Biblioteca) → (id, mime)."""
    from PIL import Image
    if ruta.endswith(".mp4"):
        mime, datos = "video/mp4", open(ruta, "rb").read()
    else:
        im = Image.open(ruta).convert("RGB")
        jpg = os.path.splitext(ruta)[0] + ".jpg"
        im.save(jpg, quality=92)
        mime, datos = "image/jpeg", open(jpg, "rb").read()
    vid = uuid.uuid4().hex[:10]
    up = felia.request("POST", f"/api/upload/open?vid={vid}&type={urllib.parse.quote(mime)}&oculto=1", {})["uploadId"]
    partes, n = [], 1
    for i in range(0, max(len(datos), 1), felia.PART_SIZE):
        r = felia.request("PUT", f"/api/upload/part?vid={vid}&uploadId={urllib.parse.quote(up)}&n={n}", raw=datos[i:i + felia.PART_SIZE], content_type="application/octet-stream")
        partes.append({"partNumber": r.get("partNumber", n), "etag": r.get("etag")})
        n += 1
    felia.request("POST", "/api/upload/finish", {"vid": vid, "uploadId": up, "parts": partes, "kind": "v"})
    return vid, mime


def _placas(C, rutas):
    out = []
    for i, (pl, ruta) in enumerate(zip(C["placas"], rutas)):
        archivo, mime = _subir_archivo(ruta)
        dur = None
        if mime == "video/mp4":
            try:
                dur = round(min(120.0, ff.duration(ruta)), 2)
            except BaseException:
                dur = None
        rol = pl.get("tipo") or ("historia" if C["formato"] == "historias" else "placa")
        out.append({"rol": rol, "resumen": _resumen(pl), "datos": pl, "archivo": archivo, "mime": mime, "dur": dur,
                    "a_mano": pl.get("sticker") or None, "fondo": (f"segundo {pl['segundo']} del video" if pl.get("segundo") is not None
                                                                     else os.path.basename(pl["imagen"]) if pl.get("imagen") else None)})
        print(f"✔ placa {i + 1} subida", flush=True)
    return out


def _guardar_config(eid, version, C):
    d = os.path.join(DATOS, eid)
    os.makedirs(d, exist_ok=True)
    p = os.path.join(d, f"v{version}.json")
    json.dump(C, open(p, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    return p


def link(eid):
    return f"{felia.BASE}/estudio#/pieza/{eid}"


def nueva(a):
    felia.ensure_running()
    with open(a.config, encoding="utf-8") as f:
        formato = json.load(f).get("formato")
    tipo = TIPOS.get(formato) or sys.exit("«formato» tiene que ser carrusel o historias")
    eid = "e" + uuid.uuid4().hex[:10]
    C, rutas = _dibujar(a.config, a.titulo, 1)
    placas = _placas(C, rutas)
    w, h = TAM[formato]
    pieza = {"id": eid, "tipo": tipo, "subtipo": a.subtipo or None, "titulo": a.titulo, "tema": a.tema or "",
             "fecha": datetime.date.today().isoformat(), "hora": datetime.datetime.now().strftime("%H:%M"), "formato": {"w": w, "h": h}, "placas": placas,
             "copy": C.get("copy") or "", "cambio": "Primer borrador", "autor": "Claude"}
    felia.request("POST", "/api/est/piezas", {"pieza": pieza})
    cfg = _guardar_config(eid, 1, C)
    print(json.dumps({"eid": eid, "link": link(eid), "carpeta": os.path.dirname(rutas[0]), "config": cfg}, ensure_ascii=False))


def version(a):
    felia.ensure_running()
    eid = _eid(a.eid)
    P = felia.request("GET", f"/api/est/pieza/{eid}")["pieza"]
    with open(a.config, encoding="utf-8") as f:
        formato = json.load(f).get("formato")
    if TIPOS.get(formato) != P["tipo"]:
        sys.exit(f"Esa pieza es {P['tipo']}: el config tiene que tener \"formato\": \"{P['tipo']}\"")
    nv = int(P.get("version") or 1) + 1
    C, rutas = _dibujar(a.config, P.get("titulo") or "pieza", nv)
    placas = _placas(C, rutas)
    pend = [c["id"] for c in P.get("comentarios") or [] if not c.get("resuelto")]
    resolver = pend if a.resolver == "todos" else [] if a.resolver == "ninguno" else [x for x in a.resolver.split(",") if x]
    cuerpo = {"placas": placas, "cambio": a.cambio, "resolver": resolver}
    if C.get("copy") is not None:
        cuerpo["copy"] = C.get("copy") or ""
    felia.request("POST", f"/api/est/pieza/{eid}/version", cuerpo)
    felia.request("PATCH", f"/api/est/pieza/{eid}", {"trabajando": None})
    cfg = _guardar_config(eid, nv, C)
    print(json.dumps({"eid": eid, "version": nv, "link": link(eid), "resueltos": len(resolver), "carpeta": os.path.dirname(rutas[0]), "config": cfg}, ensure_ascii=False))


def _bajar(archivo, destino):
    import urllib.request
    req = urllib.request.Request(f"{felia.BASE}/raw/{archivo}")
    req.add_header("authorization", "Bearer local")
    with felia._local.open(req, timeout=120) as r, open(destino, "wb") as f:
        shutil.copyfileobj(r, f)
    return destino


def _imagen_de(pl, carpeta):
    from PIL import Image
    if not pl.get("archivo"):
        w, h = 1080, 1350
        return Image.new("RGB", (w, h), "#222")
    if pl.get("mime") == "video/mp4":
        mp4 = _bajar(pl["archivo"], os.path.join(carpeta, f"_placa_{pl['n']}.mp4"))
        jpg = os.path.join(carpeta, f"_placa_{pl['n']}.jpg")
        subprocess.run([ff.ffmpeg(), "-v", "error", "-y", "-ss", "0.5", "-i", mp4, "-frames:v", "1", jpg], check=False)
        os.remove(mp4)
        if os.path.exists(jpg):
            im = Image.open(jpg).convert("RGB")
            os.remove(jpg)
            return im
        return Image.new("RGB", (1080, 1920), "#222")
    p = _bajar(pl["archivo"], os.path.join(carpeta, f"_placa_{pl['n']}.jpg"))
    im = Image.open(p).convert("RGB")
    os.remove(p)
    return im


def _marcas(img, trazos, color):
    from PIL import ImageDraw, ImageFont
    d = ImageDraw.Draw(img)
    W, H = img.size
    lw = max(5, int(W * 0.006))
    P = lambda x, y: (x * W, y * H)
    for s in trazos or []:
        col = s.get("color") or color or "#EF4444"
        t = s.get("tool")
        if t == "pen" and s.get("pts"):
            d.line([P(*p) for p in s["pts"]], fill=col, width=lw, joint="curve")
        elif t in ("rect", "ellipse"):
            a, b = P(min(s["x1"], s["x2"]), min(s["y1"], s["y2"]))
            c, e = P(max(s["x1"], s["x2"]), max(s["y1"], s["y2"]))
            (d.rectangle if t == "rect" else d.ellipse)([a, b, c, e], outline=col, width=lw)
        elif t == "arrow":
            (a, b), (c, e) = P(s["x1"], s["y1"]), P(s["x2"], s["y2"])
            d.line([a, b, c, e], fill=col, width=lw)
            an, L = math.atan2(e - b, c - a), max(22, W * 0.03)
            d.polygon([(c, e), (c - L * math.cos(an - .45), e - L * math.sin(an - .45)), (c - L * math.cos(an + .45), e - L * math.sin(an + .45))], fill=col)
        elif t == "text":
            try:
                f = ImageFont.truetype(ff.font("Poppins-SemiBold"), int(H * 0.035))
            except SystemExit:
                f = None
            d.text(P(s["x1"], max(0, s["y1"] - 0.03)), s.get("text", ""), fill=col, font=f, stroke_width=3, stroke_fill="black")


def ver(a):
    felia.ensure_running()
    eid = _eid(a.eid)
    P = felia.request("GET", f"/api/est/pieza/{eid}")["pieza"]
    out = a.carpeta or os.path.join(DATOS, eid, "feedback")
    os.makedirs(out, exist_ok=True)
    v = int(P.get("version") or 1)
    coms = [c for c in P.get("comentarios") or [] if not c.get("resuelto")]
    cfg = os.path.join(DATOS, eid, f"v{v}.json")
    md = [f"# {P.get('titulo')} · {P['tipo']} · versión {v} · estado: {P.get('estado')}", f"Link: {link(eid)}",
          f"Tema: {P.get('tema') or '—'}", ""]
    if os.path.exists(cfg):
        md += [f"Config de esta versión (copialo, cambialo y subí la nueva con `estudio.py version {eid} <config>`): {cfg}", ""]
    else:
        md += ["No está el config de esta versión en esta compu: armalo de nuevo con los «datos» de cada placa (abajo).", ""]
    if P.get("copy"):
        md += ["## Texto de la publicación", P["copy"], ""]
    md += [f"## Comentarios sin resolver: {len(coms)}", ""]
    for pl in P.get("placas") or []:
        n = pl["n"]
        cs = [c for c in coms if c.get("placa") == n]
        img = _imagen_de(pl, out)
        for c in cs:
            _marcas(img, c.get("draw"), c.get("color"))
        ruta = os.path.join(out, f"placa_{n}.jpg")
        img.thumbnail((720, 1280))
        img.save(ruta, quality=85)
        md.append(f"### Placa {n} · {pl.get('rol') or ''} · {pl.get('resumen') or ''}")
        md.append(f"Imagen con las marcas: {ruta}")
        if pl.get("a_mano"):
            md.append(f"Se agrega a mano en Instagram: {pl['a_mano']}")
        for c in cs:
            marcas = f" (con {len(c.get('draw') or [])} marca(s) dibujada(s))" if c.get("draw") else ""
            md.append(f"- [{c['id']}] {c.get('name') or ''}: {c.get('text') or '(solo marcas)'}{marcas}")
        if not cs:
            md.append("- sin comentarios")
        md.append("Datos: " + json.dumps(pl.get("datos"), ensure_ascii=False))
        md.append("")
    generales = [c for c in coms if not c.get("placa")]
    if generales:
        md.append("### Comentarios de toda la pieza")
        md += [f"- [{c['id']}] {c.get('name') or ''}: {c.get('text') or ''}" for c in generales]
    p = os.path.join(out, "feedback.md")
    open(p, "w", encoding="utf-8").write("\n".join(md) + "\n")
    print("\n".join(md))
    print(f"\n✔ {p}")


def empezar(a):
    felia.ensure_running()
    eid = _eid(a.eid)
    felia.request("PATCH", f"/api/est/pieza/{eid}", {"trabajando": {"que": a.que or "Claude está rehaciendo esta pieza"}})
    print(f"✔ la página muestra que estás trabajando en {eid}")


def lista(a):
    felia.ensure_running()
    ps = felia.request("GET", "/api/est/piezas")["piezas"]
    for p in ps:
        if a.estado and p.get("estado") != a.estado:
            continue
        print(f"{p['id']}  {p.get('tipo'):9s} {p.get('estado') or '':15s} v{p.get('version')}  {p.get('n')} placas  {p.get('titulo')}  →  {link(p['id'])}")


def bajar(a):
    felia.ensure_running()
    arch = re.search(r"([a-f0-9]{10})", a.id)
    if not arch:
        sys.exit("Ese no es el id de un archivo de Felia")
    destino = a.archivo or os.path.join(DATOS, "referencias", arch.group(1) + ".jpg")
    os.makedirs(os.path.dirname(os.path.abspath(destino)), exist_ok=True)
    print(f"✔ {_bajar(arch.group(1), destino)}")


def fondos(a):
    from PIL import Image, ImageDraw
    trabajo = felia.work_folder()
    carpeta = a.carpeta or os.path.join(trabajo, "1 Referencias", "Fondos")
    os.makedirs(carpeta, exist_ok=True)
    fotos = sorted(f for f in os.listdir(carpeta) if f.lower().endswith((".jpg", ".jpeg", ".png", ".webp", ".heic")))
    if not fotos:
        print(f"La carpeta de fondos está vacía: {carpeta}\nSi la persona quiere usar sus fotos, que las ponga ahí. Si no, usá cuadros del video (placas.py cuadros).")
        return
    a_, cols = 240, 6
    filas = math.ceil(len(fotos) / cols)
    hoja = Image.new("RGB", (cols * (a_ + 8) + 8, filas * (a_ + 40) + 8), (30, 30, 30))
    d = ImageDraw.Draw(hoja)
    ok = []
    for i, f in enumerate(fotos):
        try:
            im = Image.open(os.path.join(carpeta, f)).convert("RGB")
        except Exception:
            continue
        im.thumbnail((a_, a_))
        x, y = 8 + (i % cols) * (a_ + 8), 8 + (i // cols) * (a_ + 40)
        hoja.paste(im, (x + (a_ - im.width) // 2, y + (a_ - im.height) // 2))
        d.text((x + 4, y + a_ + 6), f[:30], fill=(255, 255, 255))
        ok.append(os.path.join(carpeta, f))
    p = os.path.join(DATOS, "hoja_de_fondos.jpg")
    os.makedirs(DATOS, exist_ok=True)
    hoja.save(p, quality=85)
    print("\n".join(ok))
    print(f"✔ {p}  (miralas todas juntas acá; en el config van como \"imagen\": \"<ruta>\")")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sp = ap.add_subparsers(dest="cmd", required=True)
    s = sp.add_parser("nueva"); s.add_argument("config"); s.add_argument("--titulo", required=True); s.add_argument("--tema", default="")
    s.add_argument("--subtipo", choices=["educativo", "podcast", "inspirado"])
    s = sp.add_parser("version"); s.add_argument("eid"); s.add_argument("config"); s.add_argument("--cambio", default="Cambios del feedback")
    s.add_argument("--resolver", default="todos")
    s = sp.add_parser("ver"); s.add_argument("eid"); s.add_argument("carpeta", nargs="?")
    s = sp.add_parser("empezar"); s.add_argument("eid"); s.add_argument("que", nargs="?")
    s = sp.add_parser("lista"); s.add_argument("--estado")
    s = sp.add_parser("bajar"); s.add_argument("id"); s.add_argument("archivo", nargs="?")
    s = sp.add_parser("fondos"); s.add_argument("carpeta", nargs="?")
    a = ap.parse_args()
    {"nueva": nueva, "version": version, "ver": ver, "empezar": empezar, "lista": lista, "bajar": bajar, "fondos": fondos}[a.cmd](a)
