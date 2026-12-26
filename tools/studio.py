"""El Estudio de Reloop: historias y carruseles que se revisan placa por placa. Lo usa la skill carruseles-e-historias.

  python studio.py new config.json --title "Historias del martes" [--topic "de qué trata"] [--subtype educativo|podcast|inspirado]
      Dibuja las placas con slides.py (el mismo config), las sube a Reloop y crea la pieza en el Estudio (página /studio).
      La página la abre sola. Dice el id de la pieza (e + 10 letras) y el link.
      Ningún texto se corta: antes de dibujar, si uno pasa su límite, no hace nada y dice cuál, cuánto tiene y cuánto se
      admite (título 200, tema 500, «copy» 2200, «sticker» de una placa 60; --change 200 y lo de «start» 120).
  python studio.py version <eid> config.json --change "Placa 2 más corta" [--resolve all|none|cid,cid]
      Versión nueva de una pieza (por ejemplo después de "Hacer de nuevo"): la dibuja, la sube y la deja en "Revisar".
      Por defecto marca como resueltos todos los comentarios que estaban sin resolver.
  python studio.py show <eid> [carpeta_salida]
      Lo que hay que saber para rehacerla: placas, comentarios sin resolver por placa, el config de la versión actual
      y una imagen por placa con las marcas dibujadas encima (feedback.md + placa_N.jpg).
  python studio.py start <eid> ["Rehaciendo las placas"]
      Avisa en la página que estás trabajando en esa pieza (se va solo cuando subís la versión nueva).
  python studio.py list [--status hacer_de_nuevo]
  python studio.py download <id> [archivo]
      Baja de Reloop un archivo (por ejemplo una captura de referencia que subió la persona desde el Estudio).
  python studio.py backgrounds [carpeta]
      Las fotos de la carpeta "Fondos" (Editar con IA > 1 References > Fondos) en una hoja, para elegirlas mirándolas.
"""
import argparse, copy, datetime, json, math, os, re, shutil, subprocess, sys, unicodedata, urllib.parse, uuid

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ff, reloop
from text_limits import checked, trim

DATA_DIR = os.path.join(ff.KIT_DIR, "studio")          # one config per version: ~/ekia/studio/<eid>/v<N>.json
PIECE_TYPES = {"carrusel": "carrusel", "historias": "historias"}
SIZES = {"carrusel": (1080, 1350), "historias": (1080, 1920)}
EID_PATTERN = re.compile(r"^e[a-f0-9]{10}$")


def _eid(x):
    m = re.search(r"(e[a-f0-9]{10})", x or "")
    if not m:
        sys.exit(f"«{x}» no es el id de una pieza del Estudio (es una e seguida de 10 letras y números)")
    return m.group(1)


def _slug(t):
    t = unicodedata.normalize("NFKD", t).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", t).strip("-")[:40] or "pieza"


def _strip_marks(t):
    if isinstance(t, list):
        t = " ".join(str(x) for x in t)
    return re.sub(r"\s+", " ", str(t or "").replace("*", "")).strip()


def _summary(card):
    for k in ("titulo", "texto", "tarjetas", "bajada", "antetitulo"):
        if card.get(k):
            return _strip_marks(card[k])[:300]
    return ""


def config_texts(config):
    """Stops the command when a text the config sends to Reloop as is (the post's, what goes by hand on a slide) is over its limit."""
    copy_text = trim(str(config.get("copy") or ""))
    checked(copy_text, 2200, "El texto del post", len(copy_text))   # Instagram counts an emoji as one character
    for number, card in enumerate(config.get("placas") or [], 1):
        checked(trim(str(card.get("sticker") or "")), 60, f"La placa {number}: lo que va a mano")


def piece_texts(title, topic, config):
    """Stops the command when a text of a new piece is over its limit."""
    checked(trim(title), 200, "El título")
    checked(trim(topic or ""), 500, "El tema")
    config_texts(config)


def version_change(change):
    return checked(trim(change), 200, "El cambio")


def working_text(what):
    return checked(trim(what), 120, "Lo que se está haciendo")


def _reserve_output_dir(title, version):
    """Claim a new folder before drawing. Titles and version numbers are not unique across pieces."""
    work_folder = reloop.work_folder()
    base = os.path.join(work_folder, "3 Edited", "Estudio") if work_folder and os.path.isdir(work_folder) else os.path.join(DATA_DIR, "slides")
    os.makedirs(base, exist_ok=True)
    name = f"{_slug(title)} v{version}"
    number = 1
    while True:
        folder = os.path.join(base, name if number == 1 else f"{name} ({number})")
        try:
            os.mkdir(folder)
            return folder
        except FileExistsError:
            number += 1


def _draw(config_path, title, version):
    """Draws with slides.py into a new folder → (config used, [card paths in order])."""
    with open(config_path, encoding="utf-8") as f:
        C = json.load(f)
    if C.get("formato") not in SIZES:
        sys.exit("«formato» tiene que ser carrusel o historias")
    if not C.get("placas"):
        sys.exit("El config no tiene placas")
    if len(C["placas"]) > 10:
        sys.exit("En el Estudio una pieza lleva hasta 10 placas")
    base = os.path.dirname(os.path.abspath(config_path))
    for k in ("video",):   # absolute paths: the config is saved in another folder
        if C.get(k) and not os.path.isabs(C[k]) and os.path.exists(os.path.join(base, C[k])):
            C[k] = os.path.abspath(os.path.join(base, C[k]))
    for card in C["placas"]:
        for k in ("imagen", "imagen_tarjeta"):
            if card.get(k) and not os.path.isabs(card[k]) and os.path.exists(os.path.join(base, card[k])):
                card[k] = os.path.abspath(os.path.join(base, card[k]))
    output_dir = _reserve_output_dir(title, version)
    C["salida"] = output_dir
    tmp = os.path.join(DATA_DIR, "tmp", uuid.uuid4().hex[:8] + ".json")
    os.makedirs(os.path.dirname(tmp), exist_ok=True)
    json.dump(C, open(tmp, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    r = subprocess.run([sys.executable, os.path.join(ff.TOOLS_DIR, "slides.py"), "build", tmp], capture_output=True, text=True, encoding="utf-8")
    if r.returncode != 0:
        sys.exit("slides.py no pudo dibujar las placas:\n" + (r.stderr or r.stdout)[-1500:])
    os.remove(tmp)
    paths = []
    for i in range(1, len(C["placas"]) + 1):
        candidates = [os.path.join(output_dir, f"placa_{i:02d}.{x}") for x in ("mp4", "png", "jpg")]
        p = next((c for c in candidates if os.path.exists(c)), None)
        if not p:
            sys.exit(f"slides.py no dejó la placa {i} en {output_dir}")
        paths.append(p)
    return C, paths


def _upload_file(path):
    """Uploads a hidden file to Reloop (it does not show in the Library) → (id, mime)."""
    from PIL import Image
    if path.endswith(".mp4"):
        mime, data = "video/mp4", open(path, "rb").read()
    else:
        im = Image.open(path).convert("RGB")
        jpg = os.path.splitext(path)[0] + ".jpg"
        im.save(jpg, quality=92)
        mime, data = "image/jpeg", open(jpg, "rb").read()
    vid = uuid.uuid4().hex[:10]
    up = reloop.request("POST", f"/api/upload/open?vid={vid}&type={urllib.parse.quote(mime)}&hidden=1", {})["uploadId"]
    parts, n = [], 1
    for i in range(0, max(len(data), 1), reloop.PART_SIZE):
        r = reloop.request("PUT", f"/api/upload/part?vid={vid}&uploadId={urllib.parse.quote(up)}&n={n}", raw=data[i:i + reloop.PART_SIZE], content_type="application/octet-stream")
        parts.append({"partNumber": r.get("partNumber", n), "etag": r.get("etag")})
        n += 1
    reloop.request("POST", "/api/upload/finish", {"vid": vid, "uploadId": up, "parts": parts, "kind": "v"})
    return vid, mime


def _upload_cards(C, paths):
    out = []
    for i, (card, path) in enumerate(zip(C["placas"], paths)):
        file_id, mime = _upload_file(path)
        dur = None
        if mime == "video/mp4":
            try:
                dur = round(min(120.0, ff.duration(path)), 2)
            except BaseException:
                dur = None
        role = card.get("tipo") or ("historia" if C["formato"] == "historias" else "placa")
        out.append({"rol": role, "resumen": _summary(card), "datos": card, "archivo": file_id, "mime": mime, "dur": dur,
                    "a_mano": card.get("sticker") or None, "fondo": (f"segundo {card['segundo']} del video" if card.get("segundo") is not None
                                                                     else os.path.basename(card["imagen"]) if card.get("imagen") else None)})
        print(f"✔ placa {i + 1} subida", flush=True)
    return out


def _save_config(eid, version, C):
    d = os.path.join(DATA_DIR, eid)
    os.makedirs(d, exist_ok=True)
    p = os.path.join(d, f"v{version}.json")
    json.dump(C, open(p, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    return p


def link(eid):
    return f"{reloop.BASE}/studio#/pieza/{eid}"


def new_piece(a):
    with open(a.config, encoding="utf-8") as f:
        config = json.load(f)
    piece_texts(a.title, a.topic, config)
    reloop.ensure_running()
    format_name = config.get("formato")
    piece_type = PIECE_TYPES.get(format_name) or sys.exit("«formato» tiene que ser carrusel o historias")
    eid = "e" + uuid.uuid4().hex[:10]
    C, paths = _draw(a.config, a.title, 1)
    cards = _upload_cards(C, paths)
    w, h = SIZES[format_name]
    piece = {"id": eid, "tipo": piece_type, "subtipo": a.subtype or None, "titulo": a.title, "tema": a.topic or "",
             "fecha": datetime.date.today().isoformat(), "hora": datetime.datetime.now().strftime("%H:%M"), "formato": {"w": w, "h": h}, "placas": cards,
             "copy": C.get("copy") or "", "cambio": "Primer borrador", "autor": "Claude"}
    reloop.request("POST", "/api/studio/pieces", {"pieza": piece})
    cfg = _save_config(eid, 1, C)
    print(json.dumps({"eid": eid, "link": link(eid), "carpeta": os.path.dirname(paths[0]), "config": cfg}, ensure_ascii=False))


def version(a):
    version_change(a.change)
    with open(a.config, encoding="utf-8") as f:
        config = json.load(f)
    config_texts(config)
    reloop.ensure_running()
    eid = _eid(a.eid)
    P = reloop.request("GET", f"/api/studio/piece/{eid}")["pieza"]
    format_name = config.get("formato")
    if PIECE_TYPES.get(format_name) != P["tipo"]:
        sys.exit(f"Esa pieza es {P['tipo']}: el config tiene que tener \"formato\": \"{P['tipo']}\"")
    next_version = int(P.get("version") or 1) + 1
    C, paths = _draw(a.config, P.get("titulo") or "pieza", next_version)
    cards = _upload_cards(C, paths)
    pending = [c["id"] for c in P.get("comentarios") or [] if not c.get("resuelto")]
    resolved_ids = pending if a.resolve == "all" else [] if a.resolve == "none" else [x for x in a.resolve.split(",") if x]
    body = {"placas": cards, "cambio": a.change, "resolver": resolved_ids}
    if C.get("copy") is not None:
        body["copy"] = C.get("copy") or ""
    reloop.request("POST", f"/api/studio/piece/{eid}/version", body)
    reloop.request("PATCH", f"/api/studio/piece/{eid}", {"trabajando": None})
    cfg = _save_config(eid, next_version, C)
    print(json.dumps({"eid": eid, "version": next_version, "link": link(eid), "resueltos": len(resolved_ids), "carpeta": os.path.dirname(paths[0]), "config": cfg}, ensure_ascii=False))


def _download(file_id, destination):
    import urllib.request
    req = urllib.request.Request(f"{reloop.BASE}/raw/{file_id}")
    req.add_header("authorization", "Bearer local")
    with reloop.local_http.open(req, timeout=120) as r, open(destination, "wb") as f:
        shutil.copyfileobj(r, f)
    return destination


def _card_image(card, folder):
    from PIL import Image
    if not card.get("archivo"):
        w, h = 1080, 1350
        return Image.new("RGB", (w, h), "#222")
    if card.get("mime") == "video/mp4":
        mp4 = _download(card["archivo"], os.path.join(folder, f"_placa_{card['n']}.mp4"))
        jpg = os.path.join(folder, f"_placa_{card['n']}.jpg")
        subprocess.run([ff.ffmpeg(), "-v", "error", "-y", "-ss", "0.5", "-i", mp4, "-frames:v", "1", jpg], check=False)
        os.remove(mp4)
        if os.path.exists(jpg):
            im = Image.open(jpg).convert("RGB")
            os.remove(jpg)
            return im
        return Image.new("RGB", (1080, 1920), "#222")
    p = _download(card["archivo"], os.path.join(folder, f"_placa_{card['n']}.jpg"))
    im = Image.open(p).convert("RGB")
    os.remove(p)
    return im


def _draw_marks(img, strokes, color):
    from PIL import ImageDraw, ImageFont
    d = ImageDraw.Draw(img)
    W, H = img.size
    lw = max(5, int(W * 0.006))
    P = lambda x, y: (x * W, y * H)
    for s in strokes or []:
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
            angle, L = math.atan2(e - b, c - a), max(22, W * 0.03)
            d.polygon([(c, e), (c - L * math.cos(angle - .45), e - L * math.sin(angle - .45)), (c - L * math.cos(angle + .45), e - L * math.sin(angle + .45))], fill=col)
        elif t == "text":
            try:
                f = ImageFont.truetype(ff.font("Poppins-SemiBold"), int(H * 0.035))
            except SystemExit:
                f = None
            d.text(P(s["x1"], max(0, s["y1"] - 0.03)), s.get("text", ""), fill=col, font=f, stroke_width=3, stroke_fill="black")


def show(a):
    reloop.ensure_running()
    eid = _eid(a.eid)
    P = reloop.request("GET", f"/api/studio/piece/{eid}")["pieza"]
    out = a.folder or os.path.join(DATA_DIR, eid, "feedback")
    os.makedirs(out, exist_ok=True)
    v = int(P.get("version") or 1)
    comments = [c for c in P.get("comentarios") or [] if not c.get("resuelto")]
    cfg = os.path.join(DATA_DIR, eid, f"v{v}.json")
    md = [f"# {P.get('titulo')} · {P['tipo']} · versión {v} · estado: {P.get('estado')}", f"Link: {link(eid)}",
          f"Tema: {P.get('tema') or '—'}", ""]
    if os.path.exists(cfg):
        md += [f"Config de esta versión (copialo, cambialo y subí la nueva con `studio.py version {eid} <config>`): {cfg}", ""]
    else:
        md += ["No está el config de esta versión en esta compu: armalo de nuevo con los «datos» de cada placa (abajo).", ""]
    if P.get("copy"):
        md += ["## Texto de la publicación", P["copy"], ""]
    md += [f"## Comentarios sin resolver: {len(comments)}", ""]
    for card in P.get("placas") or []:
        n = card["n"]
        cs = [c for c in comments if c.get("placa") == n]
        img = _card_image(card, out)
        for c in cs:
            _draw_marks(img, c.get("draw"), c.get("color"))
        path = os.path.join(out, f"placa_{n}.jpg")
        img.thumbnail((720, 1280))
        img.save(path, quality=85)
        md.append(f"### Placa {n} · {card.get('rol') or ''} · {card.get('resumen') or ''}")
        md.append(f"Imagen con las marcas: {path}")
        if card.get("a_mano"):
            md.append(f"Se agrega a mano en Instagram: {card['a_mano']}")
        for c in cs:
            marks_note = f" (con {len(c.get('draw') or [])} marca(s) dibujada(s))" if c.get("draw") else ""
            md.append(f"- [{c['id']}] {c.get('name') or ''}: {c.get('text') or '(solo marcas)'}{marks_note}")
        if not cs:
            md.append("- sin comentarios")
        md.append("Datos: " + json.dumps(card.get("datos"), ensure_ascii=False))
        md.append("")
    general_comments = [c for c in comments if not c.get("placa")]
    if general_comments:
        md.append("### Comentarios de toda la pieza")
        md += [f"- [{c['id']}] {c.get('name') or ''}: {c.get('text') or ''}" for c in general_comments]
    p = os.path.join(out, "feedback.md")
    open(p, "w", encoding="utf-8").write("\n".join(md) + "\n")
    print("\n".join(md))
    print(f"\n✔ {p}")


def start_work(a):
    what = working_text(a.what or "Claude está rehaciendo esta pieza")
    reloop.ensure_running()
    eid = _eid(a.eid)
    reloop.request("PATCH", f"/api/studio/piece/{eid}", {"trabajando": {"que": what}})
    print(f"✔ la página muestra que estás trabajando en {eid}")


def list_pieces(a):
    reloop.ensure_running()
    pieces = reloop.request("GET", "/api/studio/pieces")["piezas"]
    for p in pieces:
        if a.status and p.get("estado") != a.status:
            continue
        print(f"{p['id']}  {p.get('tipo'):9s} {p.get('estado') or '':15s} v{p.get('version')}  {p.get('n')} placas  {p.get('titulo')}  →  {link(p['id'])}")


def download(a):
    reloop.ensure_running()
    file_match = re.search(r"([a-f0-9]{10})", a.id)
    if not file_match:
        sys.exit("Ese no es el id de un archivo de Reloop")
    destination = a.file or os.path.join(DATA_DIR, "references", file_match.group(1) + ".jpg")
    os.makedirs(os.path.dirname(os.path.abspath(destination)), exist_ok=True)
    print(f"✔ {_download(file_match.group(1), destination)}")


def backgrounds(a):
    from PIL import Image, ImageDraw
    work_folder = reloop.work_folder()
    folder = a.folder or os.path.join(work_folder, "1 References", "Fondos")
    os.makedirs(folder, exist_ok=True)
    photos = sorted(f for f in os.listdir(folder) if f.lower().endswith((".jpg", ".jpeg", ".png", ".webp", ".heic")))
    if not photos:
        print(f"La carpeta de fondos está vacía: {folder}\nSi la persona quiere usar sus fotos, que las ponga ahí. Si no, usá cuadros del video (slides.py frames).")
        return
    a_, cols = 240, 6
    rows = math.ceil(len(photos) / cols)
    sheet = Image.new("RGB", (cols * (a_ + 8) + 8, rows * (a_ + 40) + 8), (30, 30, 30))
    d = ImageDraw.Draw(sheet)
    ok = []
    for i, f in enumerate(photos):
        try:
            im = Image.open(os.path.join(folder, f)).convert("RGB")
        except Exception:
            continue
        im.thumbnail((a_, a_))
        x, y = 8 + (i % cols) * (a_ + 8), 8 + (i // cols) * (a_ + 40)
        sheet.paste(im, (x + (a_ - im.width) // 2, y + (a_ - im.height) // 2))
        d.text((x + 4, y + a_ + 6), f[:30], fill=(255, 255, 255))
        ok.append(os.path.join(folder, f))
    p = os.path.join(DATA_DIR, "backgrounds-sheet.jpg")
    os.makedirs(DATA_DIR, exist_ok=True)
    sheet.save(p, quality=85)
    print("\n".join(ok))
    print(f"✔ {p}  (miralas todas juntas acá; en el config van como \"imagen\": \"<ruta>\")")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(prog="studio.py", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = parser.add_subparsers(dest="command", required=True, metavar="COMANDO")
    s = commands.add_parser("new", help="pieza nueva en el Estudio")
    s.add_argument("config"); s.add_argument("--title", required=True); s.add_argument("--topic", default="")
    s.add_argument("--subtype", choices=["educativo", "podcast", "inspirado"])
    s = commands.add_parser("version", help="versión nueva de una pieza")
    s.add_argument("eid"); s.add_argument("config"); s.add_argument("--change", default="Cambios del feedback")
    s.add_argument("--resolve", default="all", help="all (por defecto), none o los ids de comentario separados por coma")
    s = commands.add_parser("show", help="lo que hay que saber para rehacer una pieza"); s.add_argument("eid"); s.add_argument("folder", nargs="?")
    s = commands.add_parser("start", help="avisa en la página que estás trabajando en la pieza"); s.add_argument("eid"); s.add_argument("what", nargs="?")
    s = commands.add_parser("list", help="las piezas del Estudio"); s.add_argument("--status")
    s = commands.add_parser("download", help="baja un archivo de Reloop"); s.add_argument("id"); s.add_argument("file", nargs="?")
    s = commands.add_parser("backgrounds", help="hoja con las fotos de Fondos"); s.add_argument("folder", nargs="?")
    a = parser.parse_args()
    {"new": new_piece, "version": version, "show": show, "start": start_work, "list": list_pieces, "download": download,
     "backgrounds": backgrounds}[a.command](a)
