"""Contenido a escala: de un mismo crudo salen muchos videos, de forma ordenada. El tablero queda en la página Contenido a escala de Felia.

  python scale.py upload plan.json
      Revisa el plan y lo sube al tablero (con una miniatura de cada crudo). Se puede subir de nuevo cuando cambie.
  python scale.py assemble plan.json <codigo> --output "3 Editados/<proyecto>"
      Corta las piezas de ese video en el orden de su receta y deja <codigo>_base.mp4, sin textos: el crudo no se toca.
      Con --winner H2 reemplaza la pieza GANADOR de la receta por ese hook.
  python scale.py delete <id>
      Saca un tablero de Felia (los videos no se tocan).

El armador (v2.5): el mismo video en varias versiones, una por gancho (o por cierre), ya editadas y subidas a Felia.
  python scale.py sheet <vid A> <vid B> [<vid C>…] --id mi-reel --name "Mi reel" [--folder Reels] [--script <id>]
      Baja y transcribe cada versión, separa los ganchos, las líneas del cuerpo y los cierres, y arma el tablero con
      armador: una variante por versión. En la página se mueven piezas, «Ver cómo queda» y «Renderizar con Claude».
      Con --script (si las grabó leyendo un guion de la página Guiones), las líneas del guion marcan los cortes.
  python scale.py helper start | stop | status | once
      El ayudante hace solo los pedidos de «Renderizar con Claude»: corta las piezas de las versiones ya editadas, las une,
      sube el video a Felia («revisar») y marca el pedido listo. Corre en segundo plano y se prende junto con Felia.
      «once» hace un solo pedido y termina (sin dejar nada prendido).
  python scale.py show <tablero>
      Las piezas de la ficha (con su duración y si son para orgánico) y las combinaciones que ya están hechas o pedidas.
  python scale.py request <tablero> H2,C1,C3,CTA1 [--name "…"] [--same]
      Manda esa combinación a la cola, como «Renderizar con Claude». Frena si ya existe tal cual y avisa si es parecida.
  python scale.py render <tablero> H2,C1,C2,CTA1 --output video.mp4
      Lo mismo que hace el ayudante, a mano: arma ese video con esas piezas. Una pieza de otro tablero va como otro-tablero/C3.

Los pedidos que esperan a Claude (v2.6): los que tienen notas, escenas nuevas o partes de otro contenido, y los simples cuando
el ayudante está apagado. En la página dicen «Espera a Claude» y tienen el botón «Copiar para Claude».
  python scale.py queue
      Todos los pedidos que faltan, de todos los tableros: los que esperan a Claude, los pendientes y los que fallaron.
  python scale.py job <tablero> <id>
      El detalle de un pedido: cada paso con su texto, su nota, de qué versión y en qué segundos sale, y las escenas nuevas.
  python scale.py make <tablero> <id> [--piece N=archivo.mp4 …]
      Lo hace: corta y une los pasos (también los de otros contenidos), sube el video a Felia («revisar») y marca el pedido listo.
      Con --piece N=archivo el paso N (empieza en 1) es ese archivo: una escena nueva que hiciste, o una pieza con su nota aplicada.
      Frena antes de tocar nada si falta el archivo de una escena nueva.
      Con --video final.mp4 no corta nada: sube ese video ya terminado (por ejemplo, editado con un estilo) y marca el pedido listo.
      Con --chat LINK --name TÍTULO la página muestra «Ir al chat que lo hace» (el link sale de get_session("self") → link).

Proyectos nuevos, estilos y «Claude atento» (v2.7):
  python scale.py projects
      Los proyectos nuevos que esperan a Claude (los que se crearon en la página con «+ Nuevo proyecto», desde una carpeta o
      desde Guiones con «Editar a escala»): sus crudos, si van como «Crudo cortado» o «Editado» con un estilo, el guion si lo
      tienen, en qué carpeta van los videos y cómo se arman.
  python scale.py download <id> [archivo]
      Baja un video de Felia (un crudo cargado en la página) y dice dónde quedó.
  python scale.py trimmed <tablero> piezas.json
      El crudo cortado: corta y une la mejor toma de cada parte, en orden y solo con cortes, lo sube a Felia y arma la ficha
      del proyecto (con armador: las variantes las arma la persona). Si el proyecto es «Editado», además deja en la cola un
      video por gancho (gancho + cuerpo y oferta + el primer cierre) con ese estilo.
      piezas.json: {"piezas": [{"id": "H1", "tipo": "hook", "archivo": "crudo.mp4", "t": [12.4, 15.9], "texto": "lo que dice"},
                               {"id": "H2", …}, {"id": "C1", "tipo": "cuerpo", …}, {"id": "CTA1", "tipo": "cta", …}]}
      "archivo" es relativo al piezas.json (o "vid": "<id de Felia>" para un crudo cargado en la página).
  python scale.py claim <tablero> <id> [--chat LINK] [--name TÍTULO]
      Toma un pedido de la cola antes de empezar: en la página dice que lo está haciendo Claude, con «Ir al chat que lo hace».
  python scale.py join <tablero> <id> --output base.mp4 [--piece N=archivo.mp4 …]
      Corta y une los pasos de un pedido sin subir nada: la base de un pedido con estilo, para editarla con esa skill.
  python scale.py watch [desde] [--chat LINK] [--name TÍTULO] [--hours 12]
      El escucha de «Claude atento»: se corre DE FONDO y pregunta a Felia cada unos segundos si hay algo nuevo (Hacer de nuevo,
      Aprobado, Renderizar con Claude o un proyecto nuevo). Mientras espera no gasta nada. Cuando hay algo, imprime qué pasó y
      qué hacer, y termina: Claude lo hace y lo vuelve a lanzar con el número que imprimió.

plan.json:
{
  "id": "mi-tienda-junio",                 # minúsculas, números y guiones
  "nombre": "Mi tienda · junio",
  "campana": "Lanzamiento",                # opcional
  "creadora": "Ana",                       # quién graba, opcional
  "resumen": "De 2 crudos salen 12 videos.",
  "carpeta": "Mi tienda",                  # carpeta de Felia donde van los videos (se crea si no existe)
  "grupos": [{"id": "frio", "nombre": "Público nuevo", "largo": "Videos para público nuevo", "como": "cómo se arman", "donde": "dónde se usan"}],
  "fuentes": [{"id": "a", "nombre": "Producto A", "archivo": "2 Crudos/producto_a.mp4",
               "partes": [{"id": "H1", "tipo": "hook", "t": [0.0, 3.8], "texto": "lo que dice", "nota": "opcional"},
                          {"id": "C1", "tipo": "cuerpo", "t": [3.8, 12.0], "texto": "…"},
                          {"id": "O1", "tipo": "oferta", "t": [12.0, 16.5], "texto": "…"},
                          {"id": "CTA", "tipo": "cta", "t": [16.5, 19.0], "texto": "…"}]}],
  "videos": [{"code": "tienda_a_v1", "fuente": "a", "grupo": "frio", "campana": "ABO", "receta": ["H1", "CUERPO", "CTA"], "nota": "opcional"}]
}
Tipos de pieza: hook, cuerpo, oferta, cta, ext (cierre de extensión), rmk (cierre para quien ya vio), pausa (acción).
En la receta, CUERPO son todas las piezas de cuerpo y oferta en orden; GANADOR es el hook que se elige después con los datos.
Una pieza con "falta": true está planeada pero todavía no se grabó (va sin tiempos o con los que tenga).
Las rutas de "archivo" son relativas a la carpeta del plan.
"""
import argparse, base64, io, json, os, re, subprocess, sys, tempfile, urllib.parse, urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ff, felia
from PIL import Image

PIECE_TYPES = {"hook", "cuerpo", "oferta", "cta", "ext", "rmk", "pausa"}


def load_plan(path):
    with open(path, encoding="utf-8") as f:
        E = json.load(f)
    errors = []
    if not re.fullmatch(r"[a-z0-9-]{2,40}", str(E.get("id") or "")):
        errors.append("«id» tiene que tener entre 2 y 40 minúsculas, números o guiones")
    for k in ("nombre", "carpeta", "grupos", "fuentes", "videos"):
        if not E.get(k):
            errors.append(f"falta «{k}»")
    if errors:
        sys.exit("✗ El plan tiene problemas:\n  · " + "\n  · ".join(errors))
    groups = {g.get("id") for g in E["grupos"]}
    sources = {f.get("id"): f for f in E["fuentes"]}
    for f in E["fuentes"]:
        ids = set()
        for p in f.get("partes") or []:
            if p.get("tipo") not in PIECE_TYPES:
                errors.append(f"crudo {f.get('id')}, pieza {p.get('id')}: el tipo «{p.get('tipo')}» no existe")
            if p.get("id") in ids:
                errors.append(f"crudo {f.get('id')}: la pieza {p.get('id')} está repetida")
            ids.add(p.get("id"))
            if not p.get("falta") and not (isinstance(p.get("t"), list) and len(p["t"]) == 2 and p["t"][1] > p["t"][0]):
                errors.append(f"crudo {f.get('id')}, pieza {p.get('id')}: faltan los tiempos [inicio, fin]")
    codes = set()
    for v in E["videos"]:
        c = v.get("code")
        if c in codes:
            errors.append(f"el código {c} está repetido")
        codes.add(c)
        if v.get("grupo") not in groups:
            errors.append(f"{c}: el grupo «{v.get('grupo')}» no está en «grupos»")
        f = sources.get(v.get("fuente"))
        if not f:
            errors.append(f"{c}: el crudo «{v.get('fuente')}» no está en «fuentes»")
            continue
        for r in v.get("receta") or []:
            if r not in ("CUERPO", "GANADOR") and r not in {p.get("id") for p in f.get("partes") or []}:
                errors.append(f"{c}: la receta usa «{r}», que no es una pieza de ese crudo")
    if errors:
        sys.exit("✗ El plan tiene problemas:\n  · " + "\n  · ".join(errors))
    return E


def raw_path(plan, f):
    return f["archivo"] if os.path.isabs(f["archivo"]) else os.path.join(os.path.dirname(os.path.abspath(plan)), f["archivo"])


def thumbnail(video):
    with tempfile.TemporaryDirectory() as td:
        p = os.path.join(td, "m.jpg")
        r = subprocess.run([ff.ffmpeg(), "-v", "error", "-y", "-ss", "1", "-i", video, "-frames:v", "1", "-vf", "scale=116:-2", p], capture_output=True)
        if r.returncode:
            return ""
        with open(p, "rb") as f:
            return "data:image/jpeg;base64," + base64.b64encode(f.read()).decode()


def upload_plan(plan):
    felia.ensure_running()
    E = load_plan(plan)
    E["carpeta"] = felia.folder_id(E["carpeta"])
    for f in E["fuentes"]:
        v = raw_path(plan, f)
        if os.path.exists(v):
            f["dur"] = ff.duration(v)
            f["mini"] = thumbnail(v)
        else:
            print(f"⚠️  No encuentro el crudo {v}: el tablero queda sin su miniatura")
            f.setdefault("dur", 0)
            f.setdefault("mini", "")
    felia.request("PUT", f"/api/escala/{E['id']}", E)
    print(f"✔ Tablero listo con {len(E['videos'])} videos: {felia.BASE}/scale")


def recipe_pieces(E, v, winner):
    f = next(x for x in E["fuentes"] if x["id"] == v["fuente"])
    out = []
    for r in v["receta"]:
        if r == "CUERPO":
            out += [p for p in f["partes"] if p["tipo"] in ("cuerpo", "oferta")]
        elif r == "GANADOR":
            if not winner:
                sys.exit(f"{v['code']} usa el hook GANADOR: elegilo con --winner H1")
            out += [p for p in f["partes"] if p["id"] == winner]
        else:
            out += [p for p in f["partes"] if p["id"] == r]
    return f, out


def assemble(plan, code, output, winner):
    E = load_plan(plan)
    v = next((x for x in E["videos"] if x["code"] == code), None)
    if not v:
        sys.exit(f"El código {code} no está en el plan")
    f, ps = recipe_pieces(E, v, winner)
    missing = [p["id"] for p in ps if p.get("falta")]
    if missing:
        sys.exit(f"{code}: todavía no están grabadas estas piezas: {', '.join(missing)}")
    os.makedirs(output, exist_ok=True)
    output_file = os.path.join(output, f"{code}_base.mp4")
    source = raw_path(plan, f)
    if os.path.abspath(output_file) == os.path.abspath(source):
        sys.exit("La salida no puede ser el crudo")
    filters, concat_inputs = [], ""
    for i, p in enumerate(ps):
        a, b = p["t"]
        n = max(b - a - 0.012, 0)
        filters.append(f"[0:v]trim=start={a}:end={b},setpts=PTS-STARTPTS[v{i}]")
        filters.append(f"[0:a]atrim=start={a}:end={b},asetpts=PTS-STARTPTS,afade=t=in:d=0.012,afade=t=out:st={n:.3f}:d=0.012[a{i}]")   # 12 ms: the cut does not click
        concat_inputs += f"[v{i}][a{i}]"
    filters.append(f"{concat_inputs}concat=n={len(ps)}:v=1:a=1[v][a]")
    r = subprocess.run([ff.ffmpeg(), "-v", "error", "-y", "-i", source, "-filter_complex", ";".join(filters), "-map", "[v]", "-map", "[a]",
                        "-c:v", "libx264", "-crf", "17", "-preset", "medium", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", output_file],
                       capture_output=True, text=True, encoding="utf-8", errors="replace")
    if r.returncode:
        sys.exit(f"ffmpeg falló: {r.stderr[-800:]}")
    print(f"✔ {os.path.abspath(output_file)} ({' + '.join(p['id'] for p in ps)}, {ff.duration(output_file):.1f} s)")


# ================================================================ the assembler (v2.5)
# Your versions of the same video (one per hook, or one per closing) become a «sheet»: the hooks, the body lines and the
# closings, with where each one is in each version. On the Contenido a escala page you move pieces, press «Ver cómo queda» and
# «Renderizar con Claude»: the helper cuts those pieces from the already edited versions, joins them and uploads the video to Felia.
H = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(ff.KIT_DIR, "escala", "versiones")
HELPER_STATE_FILE = os.path.join(ff.KIT_DIR, "escala", "ayudante.json")
HELPER_PID_FILE = os.path.join(ff.KIT_DIR, "escala", "ayudante.pid")
HELPER_LOG_FILE = os.path.join(ff.KIT_DIR, "escala", "ayudante.log")
HELPER_ENGINE = "ayudante del kit"   # how the helper signs the jobs it claims; Claude signs «Claude»
STALE_RENDER_MINUTES = 15             # a helper job «renderizando» for longer than this was cut off (the computer shut down or Felia closed)
VERSION_LETTERS = "ABCDEFGH"
CTA_WORDS = re.compile(r"coment|seguime|segu[ií] |link|clic|click|escrib[ií]me|mandame|guard[aá]|compart[ií]|agend", re.I)


def _norm(w):
    import unicodedata
    w = unicodedata.normalize("NFD", str(w).lower())
    return "".join(c for c in w if c.isalnum())


def download_version(vid):
    """The Felia video, saved once in ~/ekia/escala/versiones/<vid>.mp4: the helper cuts from there."""
    os.makedirs(CACHE, exist_ok=True)
    p = os.path.join(CACHE, f"{vid}.mp4")
    if not (os.path.exists(p) and os.path.getsize(p) > 0):
        import shutil
        tmp = p + ".parte"
        with felia._local.open(felia.BASE + f"/raw/{vid}", timeout=900) as r, open(tmp, "wb") as f:
            shutil.copyfileobj(r, f, 1 << 20)
        os.replace(tmp, p)
    return p


def transcript_words(video):
    """The words with their timing (Parakeet, on your computer). Saved next to the video so it is not repeated."""
    cached_words = os.path.splitext(video)[0] + ".words.json"
    if os.path.exists(cached_words):
        with open(cached_words, encoding="utf-8") as f:
            return json.load(f)
    r = subprocess.run([sys.executable, os.path.join(H, "transcribe.py"), video, "--output", os.path.dirname(video)],
                       capture_output=True, text=True, encoding="utf-8", errors="replace")
    if r.returncode or not os.path.exists(cached_words):
        sys.exit(f"No pude transcribir {os.path.basename(video)}:\n{(r.stdout + r.stderr)[-600:]}")
    with open(cached_words, encoding="utf-8") as f:
        return json.load(f)


def _mm(s):
    s = int(round(s))
    return f"{s // 60}:{s % 60:02d}"


def _cut_point(ws, i, side, dur):
    """Where to cut before (side=-1) or after (side=+1) word i: in the middle of the silence, without eating any word."""
    if side < 0:
        if i <= 0:
            return 0.0
        a, b = ws[i - 1]["end"], ws[i]["start"]
        return round(max(a, min(b - 0.02, (a + b) / 2, b - 0.04)), 3) if b > a else round(b, 3)
    if i >= len(ws) - 1:
        return round(dur, 3)
    a, b = ws[i]["end"], ws[i + 1]["start"]
    return round(min(b, max(a + 0.02, (a + b) / 2)), 3) if b > a else round(a, 3)


def _phrase_key(ws, i, n=3):
    return " ".join(str(w["word"]).lower().strip(",.;:¡!¿?") for w in ws[i:i + n])


def build_sheet(vids, tid, name, folder_name="", kind="Reel", script_id=""):
    """Builds the board with the assembler from your versions in Felia (ids in order: A, B, C…)."""
    import difflib, time
    if not re.fullmatch(r"[a-z0-9-]{2,40}", tid):
        sys.exit("El id del tablero tiene que tener entre 2 y 40 minúsculas, números o guiones (por ejemplo: reel-tienda-junio)")
    if not 1 <= len(vids) <= len(VERSION_LETTERS):
        sys.exit(f"Pasame entre 1 y {len(VERSION_LETTERS)} versiones (sus ids de Felia)")
    felia.ensure_running()
    A = _get_board(tid)   # v2.7: a project created on the page (+ Nuevo proyecto, a folder or Guiones) already has its folder and its request
    V = []
    for k, v in enumerate(vids):
        v = re.search(r"([a-f0-9]{10})", v).group(1)
        meta = felia.request("GET", f"/api/meta/{v}")
        print(f"▸ Versión {VERSION_LETTERS[k]}: «{meta.get('title')}» (bajando y transcribiendo…)", flush=True)
        file_path = download_version(v)
        ws = [w for w in transcript_words(file_path) if str(w.get("word", "")).strip()]
        if len(ws) < 6:
            sys.exit(f"La versión {VERSION_LETTERS[k]} casi no tiene voz: el armador necesita videos hablados")
        V.append({"ver": VERSION_LETTERS[k], "vid": v, "meta": meta, "archivo": file_path, "ws": ws, "dur": round(ff.duration(file_path), 3)})
    base = V[0]
    nb = [_norm(w["word"]) for w in base["ws"]]
    # which words of version A are also in all the others, and where (what repeats is the body)
    word_maps = [dict() for _ in V]
    word_maps[0] = {i: i for i in range(len(nb))}
    normalized = [nb] + [[_norm(w["word"]) for w in x["ws"]] for x in V[1:]]
    for k in range(1, len(V)):
        nk = normalized[k]
        for bl in difflib.SequenceMatcher(None, nb, nk, autojunk=False).get_matching_blocks():
            if bl.size >= 3:   # runs of 3 words or more: a single matching word is not enough
                for j in range(bl.size):
                    word_maps[k][bl.a + j] = bl.b + j
    common = [i for i in range(len(nb)) if all(i in m for m in word_maps)]
    if len(V) > 1 and len(common) < 6:
        sys.exit("Estas versiones no comparten el cuerpo: el armador es para el mismo video con distintos ganchos o cierres")
    body_start, body_end = (common[0], common[-1]) if len(V) > 1 else (0, len(nb) - 1)
    # the transcript of the same phrase can vary a bit between versions («entendé» / «entende»): the body edge moves
    # while the neighboring words look alike in every version
    similar = lambda a, b: a == b or (len(a) > 3 and len(b) > 3 and difflib.SequenceMatcher(None, a, b).ratio() >= 0.75)
    while len(V) > 1 and body_start > 0 and all(word_maps[k].get(body_start, 0) > 0 and similar(nb[body_start - 1], normalized[k][word_maps[k][body_start] - 1]) for k in range(1, len(V))):
        for k in range(1, len(V)):
            word_maps[k][body_start - 1] = word_maps[k][body_start] - 1
        body_start -= 1
    while len(V) > 1 and body_end < len(nb) - 1 and all(body_end in word_maps[k] and word_maps[k][body_end] + 1 < len(normalized[k]) and similar(nb[body_end + 1], normalized[k][word_maps[k][body_end] + 1])
                                                    for k in range(1, len(V))):
        for k in range(1, len(V)):
            word_maps[k][body_end + 1] = word_maps[k][body_end] + 1
        body_end += 1
    if len(V) == 1:   # a single version: the first sentence is the hook
        body_start = next((i + 1 for i, w in enumerate(base["ws"][:-1]) if w["word"][-1:] in ".?!" and i >= 3), 0)

    def in_version(k, i, side):   # word i of A in version k (if that one does not match, the nearest one that does)
        span = range(i, body_end + 1) if side < 0 else range(i, body_start - 1, -1)
        return next((word_maps[k][j] for j in span if j in word_maps[k]), None)

    # the body in lines, like a script: first it splits at each sentence end or long silence, and then each small bit
    # (under 5 words or 1.4 s) joins the neighbor it is closest to (the shortest silence)
    bw = base["ws"]
    gap = lambda i: (bw[i + 1]["start"] - bw[i]["end"]) if i + 1 < len(bw) else 9.0   # silence after word i
    ORDINAL = re.compile(r"^(primero|segundo|tercero|cuarto|quinto|sexto|[uú]ltimo|por [uú]ltimo)\b", re.I)
    lines, cur = [], []
    if script_id:   # the versions came from a script on the Guiones page: its lines mark the cuts (the most faithful option)
        g = felia.request("GET", f"/api/pre/guiones/{script_id}")
        gl = [re.sub(r"<[^>]+>", "", p["texto"]) for p in g.get("partes") or []]
        gw = [(n, _norm(w)) for n, l in enumerate(gl) for w in l.split() if _norm(w)]
        body_words = nb[body_start:body_end + 1]
        line_of = {}
        for bl in difflib.SequenceMatcher(None, [w for _, w in gw], body_words, autojunk=False).get_matching_blocks():
            for j in range(bl.size):
                line_of[body_start + bl.b + j] = gw[bl.a + j][0]
        last_line = None
        for i in range(body_start, body_end + 1):
            n = line_of.get(i, last_line)
            if cur and n is not None and last_line is not None and n != last_line:
                lines.append(cur); cur = []
            cur.append(i); last_line = n if n is not None else last_line
    else:
        for i in range(body_start, body_end + 1):
            if cur and ORDINAL.match(_phrase_key(bw, i)):   # «Primero…», «Segundo…»: a new line starts
                lines.append(cur); cur = []
            cur.append(i)
            if bw[i]["word"][-1:] in ".?!" or gap(i) > 0.6 or len(cur) >= 16:
                lines.append(cur); cur = []
    if cur:
        lines.append(cur)
    too_short = lambda li: not script_id and (len(li) < 5 or bw[li[-1]]["end"] - bw[li[0]]["start"] < 1.4)
    while len(lines) > 1:
        short_lines = [k for k, li in enumerate(lines) if too_short(li)]
        if not short_lines:
            break
        k = min(short_lines, key=lambda k: len(lines[k]))
        left_gap = gap(lines[k - 1][-1]) if k > 0 else 99
        right_gap = gap(lines[k][-1]) if k < len(lines) - 1 else 99
        j = k - 1 if left_gap <= right_gap else k + 1
        if k < len(lines) - 1 and ORDINAL.match(_phrase_key(bw, lines[k][0])):
            j = k + 1   # a lone «Tercero.» goes with what follows
        elif k > 0 and bw[lines[k][0]]["word"][:1].islower():
            j = k - 1   # starts lowercase: it continues the previous sentence
        if len(lines[k]) + len(lines[j]) > 22:   # it does not fit: it stays short
            j = k + 1 if j == k - 1 and k < len(lines) - 1 else k - 1 if k > 0 else None
            if j is None or len(lines[k]) + len(lines[j]) > 22:
                break
        a, b = min(j, k), max(j, k)
        lines[a:b + 1] = [lines[a] + lines[b]]
    text_of = lambda ws: re.sub(r"\s+", " ", " ".join(w["word"] for w in ws)).strip()
    parts = []
    for x in V:   # one hook per version: what is said before the body
        a = in_version(V.index(x), body_start, -1)
        if a and a > 0:
            b = _cut_point(x["ws"], a, -1, x["dur"])
            parts.append({"id": f"H{V.index(x) + 1}", "tipo": "hook", "t": [0.0, b], "d": b, "texto": text_of(x["ws"][:a]), "play": {x["ver"]: [0.0, b]},
                           "donde": f"0:00–{_mm(b)} de la versión {x['ver']}", "ver": x["ver"]})
    cta_count = 0
    # where each line starts in each version; each one ends right before the next (so no word is lost,
    # even if the transcript of a word changes between versions)
    line_starts = [[in_version(k, li[0], -1) for li in lines] for k in range(len(V))]
    line_ends = [in_version(k, body_end, +1) for k in range(len(V))]
    for n, li in enumerate(lines):
        play = {}
        for k, x in enumerate(V):
            a = line_starts[k][n]
            next_start = next((s for s in line_starts[k][n + 1:] if s is not None), None)
            b = next_start - 1 if next_start is not None else line_ends[k]
            if a is None or b is None or b < a:
                continue
            play[x["ver"]] = [_cut_point(x["ws"], a, -1, x["dur"]), _cut_point(x["ws"], b, +1, x["dur"])]
        if base["ver"] not in play:
            continue
        t = text_of(base["ws"][li[0]:li[-1] + 1])
        is_cta = bool(CTA_WORDS.search(t))   # a call to action (comentá, seguime, clic…), wherever it is
        cta_count += is_cta
        pid = f"CTA{cta_count}" if is_cta else f"C{n + 1 - cta_count}"
        a, b = play[base["ver"]]
        p = {"id": pid, "tipo": "cta" if is_cta else "cuerpo", "t": [a, b], "d": round(b - a, 3), "texto": t, "play": play,
             "donde": f"{_mm(a)}–{_mm(b)} del video"}
        if is_cta and re.search(r"coment", t, re.I):
            p["organico"] = True
        if is_cta and re.search(r"clic|click|link", t, re.I):
            p["clic"] = True
        parts.append(p)
    for x in V:   # different closings in each version: what is said after the body
        k = V.index(x)
        b = in_version(k, body_end, +1)
        if len(V) > 1 and b is not None and b < len(x["ws"]) - 1:
            a = _cut_point(x["ws"], b + 1, -1, x["dur"])
            t = text_of(x["ws"][b + 1:])
            parts.append({"id": f"CIERRE{k + 1}", "tipo": "cta", "t": [a, x["dur"]], "d": round(x["dur"] - a, 3), "texto": t,
                           "play": {x["ver"]: [a, x["dur"]]}, "donde": f"{_mm(a)}–{_mm(x['dur'])} de la versión {x['ver']}", "ver": x["ver"],
                           **({"organico": True} if re.search(r"coment", t, re.I) else {}), **({"clic": True} if re.search(r"clic|click|link", t, re.I) else {})})
    for n, p in enumerate(parts):
        p["n"] = n
    body_ids = [p["id"] for p in parts if p["tipo"] in ("cuerpo", "cta") and "ver" not in p]
    videos = []
    for k, x in enumerate(V):
        h = [p["id"] for p in parts if p["tipo"] == "hook" and p.get("ver") == x["ver"]]
        c = [p["id"] for p in parts if p["id"].startswith("CIERRE") and p.get("ver") == x["ver"]]
        opening = next((p["texto"] for p in parts if p["id"] in h), text_of(x["ws"][:8]))
        short_opening = " ".join(opening.split()[:6]) + ("…" if len(opening.split()) > 6 else "")
        videos.append({"code": f"{tid}_{x['ver'].lower()}", "nombre": f"Versión {x['ver']} · \"{short_opening}\"", "grupo": "completo", "fuente": "f1",
                       "receta": h + body_ids + c, "campana": kind, "combo": False, "vid": x["vid"],
                       "nota": "La versión que editaste: " + ("este gancho + el cuerpo." if h else "el cuerpo con este cierre.")})
    folder_id = (felia.folder_id(folder_name) if folder_name else None) or (A or {}).get("carpeta") or base["meta"].get("folder") or felia.folder_id("Reels")
    if not folder_name and folder_id:
        folder_name = next((x["name"] for x in felia.request("GET", "/api/folders") if x["id"] == folder_id), "")
    E = {"id": tid, "nombre": name, "campana": kind, "creadora": "", "quien": "Grabó", "carpeta": folder_id, "carpetaNombre": folder_name,
         "skill": base["meta"].get("skill") or "", "imagenes": False, "armador": True, "actualizado": time.strftime("%Y-%m-%d"),
         "resumen": (f"Tus {len(V)} versiones de \"{name}\" separadas en piezas: {sum(p['tipo'] == 'hook' for p in parts)} ganchos, "
                     f"{len(body_ids)} líneas y {sum(p['id'].startswith('CIERRE') for p in parts)} cierres distintos. Arrastrá piezas al armador, "
                     "tocá \"Ver cómo queda\" y, si te gusta, \"Renderizar con Claude\": el video aparece en Felia para revisar."),
         "grupos": [{"id": "completo", "nombre": "Tus versiones", "largo": "Las versiones que editaste", "donde": "Reels y Trial Reels",
                     "como": "Una por gancho (o por cierre). De acá salen todas las piezas."}],
         "fuentes": [{"id": "f1", "nombre": name, "perfume": name, "archivo": base["meta"].get("title") or name, "que": kind, "dur": base["dur"],
                      "mini": thumbnail(base["archivo"]), "partes": parts, "base": base["ver"],
                      "versiones": {x["ver"]: {"vid": x["vid"], "dur": x["dur"]} for x in V}}],
         "videos": videos}
    if A:   # what the person chose on the page is kept; the new-project request is marked done
        for k in ("grupo", "oculto", "modo", "estilo", "creado", "por", "crudosCarpeta"):
            if k in A and k not in E:
                E[k] = A[k]
        if isinstance(A.get("pedido"), dict):
            E["pedido"] = {**A["pedido"], "estado": "listo", "listo": time.strftime("%Y-%m-%dT%H:%M:%S")}
    felia.request("PUT", f"/api/escala/{tid}", E)
    print(f"✔ Ficha lista: {len(parts)} piezas ({', '.join(p['id'] for p in parts)}) y {len(videos)} versiones en el tablero «{name}»")
    print(f"  {felia.BASE}/scale (elegí «{name}»)")
    for p in parts:
        print(f"  {p['id']:7s} {p['d']:5.1f} s  {p['texto'][:90]}")


# ---------------------------------------------------------------- combinations: what already exists and requesting new ones
def combinations(E, tid):
    """What is already done or requested on that board: its videos and the «Renderizar con Claude» queue (without failed ones)."""
    out = [{"piezas": v.get("receta") or [], "nombre": v.get("nombre") or v.get("code"), "donde": "tablero"} for v in E.get("videos") or []]
    for t in felia.request("GET", f"/api/escala/{tid}/render").get("trabajos") or []:
        if t.get("estado") != "error":
            out.append({"piezas": t.get("piezas") or [], "nombre": t.get("nombre"), "donde": t.get("estado")})
    return out


def show_board(tid):
    felia.ensure_running()
    E = felia.request("GET", f"/api/escala/{tid}")
    f = E["fuentes"][0]
    vs = f.get("versiones") or {}
    print(f"Tablero «{E.get('nombre')}»" + (" · versiones " + ", ".join(f"{k} ({v['vid']})" for k, v in vs.items()) if vs else ""))
    for p in f.get("partes") or []:
        marks = [m for m, ok in (("orgánico", p.get("organico")), ("clic", p.get("clic")), ("falta grabar", p.get("falta"))) if ok]
        print(f"  {p['id']:7s} {float(p.get('d') or 0):5.1f} s  {p.get('tipo', ''):7s} {p.get('texto', '')}" + (f"  [{', '.join(marks)}]" if marks else ""))
    print("\nYa hechas o pedidas:")
    for c in combinations(E, tid):
        print(f"  {c['donde']:13s} {','.join(c['piezas'])}  · {c['nombre']}")


def request_combination(tid, pieces, name="", allow_duplicate=False):
    """Sends a combination to the queue, like the «Renderizar con Claude» button. Stops if it already exists as is."""
    felia.ensure_running()
    E = felia.request("GET", f"/api/escala/{tid}")
    existing = combinations(E, tid)
    identical = [c for c in existing if c["piezas"] == pieces]
    similar_combos = [c for c in existing if c["piezas"] != pieces and sorted(c["piezas"]) == sorted(pieces)]
    if identical and not allow_duplicate:
        sys.exit(f"Esta combinación ya existe: «{identical[0]['nombre']}» ({identical[0]['donde']}). Si igual la querés, sumá --same")
    if similar_combos:
        print(f"⚠️  Parecida a «{similar_combos[0]['nombre']}»: las mismas piezas en otro orden")
    t = felia.request("POST", f"/api/escala/{tid}/render", {"fuente": E["fuentes"][0]["id"], "piezas": pieces, **({"nombre": name} if name else {})})["trabajo"]
    print(f"✔ En la cola: «{t['nombre']}» ({t['estado']}). "
          + ("El ayudante la hace en un rato y aparece en Felia para revisar." if _helper_alive() else
             "El ayudante está apagado: prendelo con «scale.py helper start», o hacela ya con «scale.py helper once»."))


# ---------------------------------------------------------------- the helper: runs the «Renderizar con Claude» jobs
def _version_span(g, p, version=None):
    """Which edited version and which seconds a piece comes from: the same version as the previous one if it has it (fewer jumps), or its own."""
    if not p.get("play"):
        raise RuntimeError(f"{p['id']} todavía no tiene una versión editada de donde cortarla")
    v = version if version in p["play"] else (p.get("ver") or next(iter(p["play"])))
    a, b = p["play"][v]
    return v, g["versiones"][v]["vid"], float(a), float(b)


def job_steps(tid, E, t):
    """Each step of a job, in order. A cut: {n, id, texto, nota?, de?, deNombre?, vid, a, b}. A new scene:
    {n, nuevo, d, texto, musica, sfx, nota?}. t = {"piezas": [...]} or a queue job (with «pasos» if it has notes,
    new scenes or parts of another content). A piece from another board in «piezas» goes as «otro-tablero/C3»."""
    f = next((g for g in E["fuentes"] if g.get("id") == t.get("fuente")), E["fuentes"][0])
    parts = {p["id"]: p for p in f["partes"]}
    steps = t.get("pasos") or [({"de": str(x).split("/")[0], "id": str(x).split("/")[1]} if "/" in str(x) else {"id": x}) for x in t.get("piezas") or []]
    missing = [x["id"] for x in steps if not x.get("nuevo") and (not x.get("de") or x["de"] == tid) and x["id"] not in parts]
    if missing:
        raise RuntimeError(f"Estas piezas no están en la ficha: {', '.join(missing)}")
    other_boards, out, version = {}, [], None
    for n, x in enumerate(steps, 1):
        if x.get("nuevo"):
            out.append({"n": n, "nuevo": True, "d": float(x.get("d") or 0), "texto": x.get("texto") or "", "musica": bool(x.get("musica")),
                        "sfx": bool(x.get("sfx")), **({"nota": x["nota"]} if x.get("nota") else {})})
            version = None
            continue
        if x.get("de") and x["de"] != tid:   # a part imported from another of your contents
            if x["de"] not in other_boards:
                other_boards[x["de"]] = felia.request("GET", f"/api/escala/{x['de']}")
            B = other_boards[x["de"]]
            g = next((g for g in B.get("fuentes") or [] if g.get("id") == x.get("f")), (B.get("fuentes") or [None])[0])
            p = g and next((q for q in g.get("partes") or [] if q["id"] == x["id"]), None)
            if not p:
                raise RuntimeError(f"{x['id']} ya no está en «{B.get('nombre') or x['de']}»")
            _, vid, a, b = _version_span(g, p)
            version = None
            out.append({"n": n, "id": x["id"], "texto": p.get("texto") or "", "de": x["de"], "deNombre": B.get("nombre") or x["de"],
                        "vid": vid, "a": a, "b": b, **({"nota": x["nota"]} if x.get("nota") else {})})
            continue
        p = parts[x["id"]]
        version, vid, a, b = _version_span(f, p, version)
        out.append({"n": n, "id": x["id"], "texto": p.get("texto") or "", "vid": vid, "a": a, "b": b, **({"nota": x["nota"]} if x.get("nota") else {})})
    return out


def step_segments(steps, step_files=None):
    """What gets joined, in order: a cut {arch, a, b} of an edited version or a whole file {arch} (--piece N=archivo).
    Returns (segments, new-scene steps that have no file)."""
    step_files = step_files or {}
    segments, missing = [], []
    for p in steps:
        if p["n"] in step_files:
            segments.append({"arch": step_files[p["n"]]})
        elif p.get("nuevo"):
            missing.append(p)
        else:
            segments.append({"arch": download_version(p["vid"]), "a": p["a"], "b": p["b"]})
    return segments, missing


def _has_audio(video_path):
    r = subprocess.run([ff.ffprobe(), "-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0", video_path],
                       capture_output=True, text=True)
    return bool(r.stdout.strip())


def render_recipe(E, pieces, output, tid=""):
    """Cuts the pieces from the already edited versions and joins them (touching nothing else). Returns the video."""
    segments, _ = step_segments(job_steps(tid or E.get("id") or "", E, {"piezas": pieces}))
    return join_segments(segments, output)


def join_segments(segments, output):
    """Joins the segments touching nothing else: cuts of already edited versions and whole files (new scenes, pieces with their
    note applied). Everything gets the size and frame rate of the first cut. Returns the video."""
    if not segments:
        raise RuntimeError("El pedido no tiene piezas")
    inputs = list(dict.fromkeys(t["arch"] for t in segments))
    base = next((t["arch"] for t in segments if "a" in t), inputs[0])
    info = json.loads(subprocess.run([ff.ffprobe(), "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height,r_frame_rate",
                                      "-of", "json", base], capture_output=True, text=True, check=True).stdout)["streams"][0]
    W, Hh, fps = info["width"], info["height"], info["r_frame_rate"]
    filters, concat_inputs = [], ""
    for k, t in enumerate(segments):
        i = inputs.index(t["arch"])
        if "a" in t:
            a, b = t["a"], t["b"]
            n = max(b - a - 0.015, 0)
            filters.append(f"[{i}:v]trim=start={a}:end={b},setpts=PTS-STARTPTS,scale={W}:{Hh}:force_original_aspect_ratio=decrease,"
                       f"pad={W}:{Hh}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps={fps}[v{k}]")
            filters.append(f"[{i}:a]atrim=start={a}:end={b},asetpts=PTS-STARTPTS,aresample=48000,afade=t=in:d=0.015,afade=t=out:st={n:.3f}:d=0.015[a{k}]")   # no clicks at the joins
        else:   # a whole file
            d = ff.duration(t["arch"])
            filters.append(f"[{i}:v]setpts=PTS-STARTPTS,scale={W}:{Hh}:force_original_aspect_ratio=decrease,pad={W}:{Hh}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps={fps}[v{k}]")
            if _has_audio(t["arch"]):
                filters.append(f"[{i}:a]asetpts=PTS-STARTPTS,aresample=48000,afade=t=in:d=0.015,afade=t=out:st={max(d - 0.015, 0):.3f}:d=0.015[a{k}]")
            else:
                filters.append(f"anullsrc=r=48000:cl=stereo,atrim=duration={d:.3f}[a{k}]")   # no sound: silence of the same length
        concat_inputs += f"[v{k}][a{k}]"
    filters.append(f"{concat_inputs}concat=n={len(segments)}:v=1:a=1[v][a]")
    cmd = [ff.ffmpeg(), "-v", "error", "-y"]
    for e in inputs:
        cmd += ["-i", e]
    cmd += ["-filter_complex", ";".join(filters), "-map", "[v]", "-map", "[a]", "-c:v", "libx264", "-crf", "18", "-preset", "medium",
            "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", output]
    r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if r.returncode:
        raise RuntimeError("ffmpeg falló: " + r.stderr[-500:])
    return output


def _work_folder():
    c = felia.work_folder()
    return c if c and os.path.isdir(c) else os.path.join(ff.KIT_DIR, "escala")


def _output_folder(E, tid):
    """Where the helper's videos go: in your folder, in 3 Editados/<board name>."""
    if os.environ.get("EIA_ESCALA_SALIDA"):   # the kit's full test uses its own folder
        return os.environ["EIA_ESCALA_SALIDA"]
    return os.path.join(_work_folder(), "3 Editados", E.get("nombre") or tid)


def _file_stem(t):
    import unicodedata
    s = unicodedata.normalize("NFD", t.get("nombre") or "variante")
    s = re.sub(r"[^a-zA-Z0-9]+", "_", "".join(c for c in s if unicodedata.category(c) != "Mn")).strip("_").lower()[:60] or "variante"
    return s


def _chat(link="", name=""):
    """The Claude chat doing the job (Felia shows it as «Ir al chat»): {link, nombre} or None."""
    link, name = (link or "").strip(), " ".join((name or "").split())[:80]
    return {**({"link": link} if link else {}), **({"nombre": name} if name else {})} or None


def run_job(tid, E, t, engine=HELPER_ENGINE, step_files=None, chat=None, video=None):
    """A queue job: claims it, renders it, uploads it to Felia and marks it done. If it fails, the helper leaves the error on the
    card; if Claude was doing it, the job goes back to «Espera a Claude» and the error is shown here.
    With video (an already finished file, for example edited with a style) it cuts nothing: it uploads that one."""
    base = f"/api/escala/{tid}/render/{t['id']}"
    try:
        felia.request("POST", base + "/tomar", {"motor": engine, **({"chat": chat} if chat else {})})
    except SystemExit as x:
        if engine != HELPER_ENGINE:
            raise
        return False   # someone else claimed it (or it is gone)
    try:
        if video:
            output = video
        else:
            output_dir = _output_folder(E, tid)
            os.makedirs(output_dir, exist_ok=True)
            n = 1
            while os.path.exists(os.path.join(output_dir, f"{_file_stem(t)}_v{n}.mp4")):
                n += 1
            segments, missing = step_segments(job_steps(tid, E, t), step_files)
            if missing:
                raise RuntimeError("Faltan las escenas nuevas de los pasos " + ", ".join(str(p["n"]) for p in missing))
            output = join_segments(segments, os.path.join(output_dir, f"{_file_stem(t)}_v{n}.mp4"))
        subprocess.run([sys.executable, os.path.join(H, "transcribe.py"), output], capture_output=True)
        fr = subprocess.run([ff.ffprobe(), "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=r_frame_rate", "-of", "csv=p=0", output],
                            capture_output=True, text=True).stdout.strip() or "30/1"
        from fractions import Fraction
        fps = round(float(Fraction(fr))) if re.fullmatch(r"\d+(/\d+)?", fr) else 30
        cmd = [sys.executable, os.path.join(H, "felia.py"), "upload", output, "--title", t.get("nombre") or "Variante",
               "--status", "revisar", "--fps", str(fps)]
        if E.get("carpetaNombre"):
            cmd += ["--folder", E["carpetaNombre"]]
        skill = t.get("estilo") or E.get("skill")   # with a style, the feedback on that video teaches that skill
        if skill and skill in felia.all_skills():
            cmd += ["--skill", skill]
        if t.get("codigo"):
            cmd += ["--code", t["codigo"]]
        words = os.path.splitext(output)[0] + ".words.json"
        if os.path.exists(words):
            cmd += ["--transcript", words]
        r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")
        if r.returncode:
            raise RuntimeError((r.stdout + r.stderr).strip()[-300:] or "no se pudo subir a Felia")
        vid = json.loads(r.stdout.strip().splitlines()[-1])["vid"]
        felia.request("POST", base + "/listo", {"vid": vid})
        print(f"✔ {t.get('nombre')} → {felia.BASE}/v/{vid} ({output})", flush=True)
        return True
    except BaseException as x:
        reason = str(x.args[0] if isinstance(x, SystemExit) and x.args else x)[:280]
        try:
            if engine == HELPER_ENGINE:
                felia.request("POST", base + "/error", {"error": reason})
            else:   # Claude was doing it: it goes back to waiting, and Claude sees the error and fixes it
                felia.request("POST", base + "/reintentar", {})
        except BaseException:
            pass
        print(f"✗ {t.get('nombre')}: {reason}", flush=True)
        return False


def _seconds_since(iso):
    """How many seconds have passed since that Felia date (ISO); a lot if it cannot be parsed."""
    import time
    from datetime import datetime
    try:
        return time.time() - datetime.fromisoformat(str(iso).replace("Z", "+00:00")).timestamp()
    except Exception:
        return 1e9


def _is_plain_cut_and_join(E, t):
    """What the helper does on its own: pieces of this same board, without notes, new scenes or parts of another content."""
    return E.get("armador") and not t.get("aMano") and not t.get("pasos") and not any("/" in str(x) or x == "NUEVA" for x in t.get("piezas") or [])


def run_once():
    """Looks for pending jobs on every board with the assembler (oldest first) and does one. True if it did something.
    Nothing stays stuck: a helper render cut off halfway goes back to the queue, and what the helper cannot do
    moves to «Espera a Claude»."""
    if not felia.is_running():
        return False
    for b in felia.request("GET", "/api/escala"):
        queue = felia.request("GET", f"/api/escala/{b['id']}/render").get("trabajos") or []
        if not any(t.get("estado") in ("pendiente", "renderizando") for t in queue):
            continue
        E = felia.request("GET", f"/api/escala/{b['id']}")
        base = f"/api/escala/{b['id']}/render/"
        for t in queue:   # the computer shut down or Felia closed while rendering: back to the queue
            if t.get("estado") == "renderizando" and t.get("motor") == HELPER_ENGINE and _seconds_since(t.get("tomado")) > STALE_RENDER_MINUTES * 60:
                try:
                    felia.request("POST", base + t["id"] + "/reintentar", {})
                    t["estado"] = "aclaude" if t.get("aMano") else "pendiente"
                except SystemExit:
                    pass
        for t in sorted((t for t in queue if t.get("estado") == "pendiente"), key=lambda t: t.get("creado") or ""):
            if not _is_plain_cut_and_join(E, t):
                try:
                    felia.request("POST", base + t["id"] + "/aclaude", {"motivo": "el ayudante solo corta y une piezas de este mismo contenido"})
                except SystemExit:
                    pass
                continue
            if run_job(b["id"], E, t):
                return True
    return False


QUEUE_STATUS_LABELS = {"aclaude": "espera a Claude", "pendiente": "pendiente", "renderizando": "renderizando", "error": "falló"}


def _find_job(tid, jid):
    t = next((x for x in felia.request("GET", f"/api/escala/{tid}/render").get("trabajos") or [] if x.get("id") == jid), None)
    if not t:
        sys.exit(f"El pedido {jid} ya no está en la cola de «{tid}». Mirá los que hay con: scale.py queue")
    return t


def show_queue():
    """What is left to do, across all boards."""
    felia.ensure_running()
    pending_count = 0
    for b in felia.request("GET", "/api/escala"):
        for t in sorted(felia.request("GET", f"/api/escala/{b['id']}/render").get("trabajos") or [], key=lambda t: t.get("creado") or ""):
            if t.get("estado") not in QUEUE_STATUS_LABELS:
                continue
            pending_count += 1
            extra = f"  [tiene {', '.join(t['aMano'])}]" if t.get("aMano") else ""
            extra += f"  [{t['error']}]" if t.get("estado") == "error" and t.get("error") else ""
            print(f"  {b['id']:22s} {t['id']:14s} {QUEUE_STATUS_LABELS[t['estado']]:16s} {t.get('nombre')}{extra}")
    print("No hay pedidos esperando." if not pending_count else "\nPara ver uno: scale.py job <tablero> <id> · para hacerlo: scale.py make <tablero> <id>")
    print("Render automático: " + ("prendido (hace solo los pedidos simples)" if _helper_alive() else "apagado (para prenderlo: scale.py helper start)"))


def show_job(tid, jid):
    """The details of a job, to do it: each step with its text, its note and where it comes from."""
    felia.ensure_running()
    E, t = felia.request("GET", f"/api/escala/{tid}"), _find_job(tid, jid)
    print(f"Pedido {jid} · «{t.get('nombre')}» · {QUEUE_STATUS_LABELS.get(t.get('estado'), t.get('estado'))}" + (f" · tiene {', '.join(t['aMano'])}" if t.get("aMano") else ""))
    for p in job_steps(tid, E, t):
        if p.get("nuevo"):
            print(f"  {p['n']:2d}. ESCENA NUEVA · {p['d']:.1f} s · música: {'sí' if p['musica'] else 'no'} · efectos de sonido: {'sí' if p['sfx'] else 'no'}\n"
                  f"      Qué tiene que pasar: {p['texto']}")
        else:
            print(f"  {p['n']:2d}. {p['id']}" + (f" (de «{p['deNombre']}»)" if p.get("de") else "") + f" · {p['b'] - p['a']:.1f} s · versión {p['vid']} {p['a']:.2f}–{p['b']:.2f} s\n"
                  f"      {p['texto']}")
        if p.get("nota"):
            print(f"      Nota: {p['nota']}")
    if t.get("estilo"):
        print(f"\nEstilo: «Editado · {t['estilo']}». El video se edita con la skill {t['estilo']} (sus reglas y «Mis reglas»).")
    elif "estilo" in t:
        print("\nCrudo cortado: solo cortes. Cada pieza tal cual se grabó: sin zoom, sin subtítulos ni retoques.")
    print(f"\nCómo se hace (primero tomalo: scale.py claim {tid} {jid} --chat \"<link de este chat>\" --name \"<título de este chat>\"):\n"
          "  · un paso con nota: cortá esa pieza (scale.py cut <tablero> <id> <N> --output pieza.mp4), aplicale la nota y pasala con --piece N=pieza.mp4\n"
          "  · una escena nueva: armala del largo pedido (con música o efectos si lo pide) y pasala con --piece N=escena.mp4")
    if t.get("estilo"):
        print(f"  · con estilo: scale.py join {tid} {jid} --output base.mp4 [--piece N=archivo …] te deja la base cortada y unida.\n"
              f"    Editala con la skill {t['estilo']} y subí el resultado: scale.py make {tid} {jid} --video final.mp4 --chat … --name …")
    else:
        print(f"  · después: scale.py make {tid} {jid} --piece N=archivo … --chat … --name …  (corta y une el resto, lo sube a Felia y marca el pedido listo)")


def cut_step(tid, jid, n, output):
    """Saves one step of a job as a file (from its edited version), to apply the note to it."""
    felia.ensure_running()
    E, t = felia.request("GET", f"/api/escala/{tid}"), _find_job(tid, jid)
    ps = job_steps(tid, E, t)
    if not 1 <= n <= len(ps):
        sys.exit(f"El pedido tiene {len(ps)} pasos: elegí uno del 1 al {len(ps)}")
    if ps[n - 1].get("nuevo"):
        sys.exit(f"El paso {n} es una escena nueva: no sale de ninguna versión, la armás vos")
    segments, _ = step_segments([ps[n - 1]])
    print("✔ " + join_segments(segments, output))


def claim_job(tid, jid, chat=None):
    """Claude claims a job before starting: the page says it is doing it, with «Ir al chat que lo hace»."""
    felia.ensure_running()
    t = _find_job(tid, jid)
    if t.get("vid") or t.get("estado") in ("revisar", "listo"):
        sys.exit(f"Ese pedido ya está hecho: {felia.BASE}/v/{t.get('vid')}")
    if t.get("estado") == "renderizando" and t.get("motor") == HELPER_ENGINE and _seconds_since(t.get("tomado")) < STALE_RENDER_MINUTES * 60:
        sys.exit("Lo está haciendo el render automático en este momento: en un minuto aparece en Felia para revisar.")
    if t.get("estado") in ("renderizando", "error"):   # another chat had it, it was cut off or it failed: back to the queue to claim it
        felia.request("POST", f"/api/escala/{tid}/render/{jid}/reintentar", {})
    felia.request("POST", f"/api/escala/{tid}/render/{jid}/tomar", {"motor": "Claude", **({"chat": chat} if chat else {})})
    print(f"✔ Tomado: «{t.get('nombre')}». En Felia dice que lo está haciendo Claude" + (" (con «Ir al chat que lo hace»)." if chat and chat.get("link") else "."))


def join_job(tid, jid, output, step_files):
    """Cuts and joins all the steps of a job into a file, without uploading anything: the base to edit with a style."""
    felia.ensure_running()
    E, t = felia.request("GET", f"/api/escala/{tid}"), _find_job(tid, jid)
    segments, missing = step_segments(job_steps(tid, E, t), step_files)
    if missing:
        sys.exit("Primero armá las escenas nuevas y pasalas con --piece N=archivo.mp4: pasos " + ", ".join(str(p["n"]) for p in missing))
    print("✔ " + join_segments(segments, output))
    if t.get("estilo"):
        print(f"  Ahora editalo con la skill {t['estilo']} y subilo con: scale.py make {tid} {jid} --video <el final>.mp4")


def make_job(tid, jid, step_files, chat=None, video=None):
    """Claude does a queue job (the «Espera a Claude» ones or a simple one with the helper off)."""
    felia.ensure_running()
    E, t = felia.request("GET", f"/api/escala/{tid}"), _find_job(tid, jid)
    if t.get("vid") or t.get("estado") in ("revisar", "listo"):
        sys.exit(f"Ese pedido ya está hecho: {felia.BASE}/v/{t.get('vid')}")
    if video and not os.path.isfile(video):
        sys.exit(f"--video: no encuentro {video}")
    ps = job_steps(tid, E, t)
    for n, path in step_files.items():
        if not 1 <= n <= len(ps):
            sys.exit(f"--piece {n}: el pedido tiene {len(ps)} pasos")
        if not os.path.isfile(path):
            sys.exit(f"--piece {n}: no encuentro {path}")
    missing = [] if video else [p for p in ps if p.get("nuevo") and p["n"] not in step_files]
    if missing:   # before touching anything
        sys.exit("Primero armá las escenas nuevas y pasalas con --piece N=archivo.mp4:\n"
                 + "\n".join(f"  paso {p['n']} ({p['d']:.1f} s, música: {'sí' if p['musica'] else 'no'}, efectos: {'sí' if p['sfx'] else 'no'}): {p['texto']}" for p in missing))
    if t.get("estado") == "renderizando" and t.get("motor") == HELPER_ENGINE and _seconds_since(t.get("tomado")) < STALE_RENDER_MINUTES * 60:
        sys.exit("Lo está haciendo el render automático en este momento: en un minuto aparece en Felia para revisar.")
    if t.get("estilo") and not video:   # without editing it is not what was requested: before touching anything
        sys.exit(f"Este pedido es «Editado · {t['estilo']}»: armá la base con scale.py join {tid} {jid} --output base.mp4, "
                 f"editala con la skill {t['estilo']} y subila con scale.py make {tid} {jid} --video final.mp4")
    chat = chat or t.get("chat")   # if this chat claimed it with «tomar», it keeps showing «Ir al chat que lo hace»
    if t.get("estado") in ("renderizando", "error"):   # it was cut off, it failed or Claude claimed it before: back to the queue to claim it
        felia.request("POST", f"/api/escala/{tid}/render/{jid}/reintentar", {})
    noted_steps = [] if video else [str(p["n"]) for p in ps if p.get("nota") and p["n"] not in step_files]
    if noted_steps:
        print(f"⚠️  Los pasos {', '.join(noted_steps)} tienen nota y van tal cual: si la nota pide un cambio, aplicalo y pasalo con --piece.")
    if not run_job(tid, E, t, engine="Claude", step_files=step_files, chat=chat, video=video):
        sys.exit(1)


# ---------------------------------------------------------------- v2.7: new projects from the page and «Claude atento»
MODES = {"cortes": "Crudo cortado (solo cortes)", "estilo": "Editado con un estilo"}


def _get_board(tid):
    """The board if it exists (without exiting the program if it does not)."""
    req = urllib.request.Request(felia.BASE + f"/api/escala/{tid}", headers={"authorization": "Bearer local"})
    try:
        with felia._local.open(req, timeout=60) as r:
            return json.loads(r.read() or b"null")
    except Exception:
        return None


def _folder_name(fid):
    return next((x.get("name") for x in felia.request("GET", "/api/folders") if x.get("id") == fid), "") if fid else ""


def download_video(vid, destination=""):
    """A Felia video (for example, a raw clip loaded on the page) to a file on your computer."""
    felia.ensure_running()
    m = re.search(r"([a-f0-9]{10})", vid or "")
    if not m:
        sys.exit("Pasame el id del video de Felia (10 letras y números, está en su link)")
    p = download_version(m.group(1))
    if destination:
        import shutil
        os.makedirs(os.path.dirname(os.path.abspath(destination)), exist_ok=True)
        shutil.copyfile(p, destination)
        p = os.path.abspath(destination)
    print(f"✔ {p}")


def show_projects():
    """The new projects from the page waiting for Claude, with everything needed to build them."""
    felia.ensure_running()
    boards = [b for b in felia.request("GET", "/api/escala") if b.get("pedido") in ("aclaude", "esperando", "subiendo")]
    if not boards:
        print("No hay proyectos nuevos esperando a Claude.")
        return
    styles = {e.get("v"): e.get("n") for e in (felia.request("GET", "/api/estilos").get("estilos") or [])}
    for b in sorted(boards, key=lambda b: b.get("creado") or ""):
        if b["pedido"] != "aclaude":
            print(f"· «{b.get('nombre')}» ({b['id']}): todavía no está listo para vos "
                  + ("(se están subiendo los crudos)." if b["pedido"] == "subiendo" else "(falta que elija en la página si va «Crudo cortado» o «Editado» con un estilo)."))
            continue
        E = felia.request("GET", f"/api/escala/{b['id']}")
        P = E.get("pedido") or {}
        folder_name = _folder_name(E.get("carpeta"))
        print(f"\n▸ Proyecto «{E.get('nombre')}» · tablero {E['id']}")
        if E.get("modo") == "estilo" and E.get("estilo"):
            print(f"  Cómo: Editado · {styles.get(E['estilo'], E['estilo'])} → cada video se edita con la skill {E['estilo']}.")
        else:
            print("  Cómo: Crudo cortado → solo cortes: cada toma tal cual se grabó, sin zoom, sin subtítulos ni retoques.")
        raw_vids = list(P.get("crudos") or [])
        if not raw_vids and P.get("desde") == "carpeta" and E.get("carpeta"):   # it came from a library folder: its videos are the raw clips
            raw_vids = [v["vid"] for v in felia.request("GET", "/api/videos") if v.get("folder") == E["carpeta"]]
        for v in raw_vids:
            meta = felia.request("GET", f"/api/meta/{v}")
            print(f"  Crudo: «{meta.get('title')}» ({v}, {round(meta.get('duration') or 0)} s) → scale.py download {v}")
        if P.get("ruta"):
            print(f"  Crudo en tu compu (pesaba mucho para subirlo): {P['ruta']}")
        g = P.get("guion") or {}
        if g:
            print(f"  Guion «{g.get('titulo')}» (lo grabó leyendo):")
            for x in g.get("lineas") or []:
                print(f"    - {x}")
            for i, x in enumerate(g.get("ganchos") or [], 1):
                print(f"    Gancho extra {i}: {x}")
        print(f"  Carpeta de Felia para los videos: «{folder_name}»")
    print("\nCómo se arma cada uno (skill contenido-a-escala, «Proyectos nuevos de la página»):\n"
          "  1. Bajá y transcribí cada crudo (scale.py download <id> y transcribe.py).\n"
          "  2. Elegí la MEJOR TOMA de cada parte, en el orden del guion: cada gancho (H1, H2…), cada línea del cuerpo (C1…),\n"
          "     la oferta (O1…) y cada cierre (CTA1…). Si un gancho se grabó 5 veces, queda solo la mejor. Anotalas en un piezas.json.\n"
          "  3. scale.py trimmed <tablero> piezas.json → corta y une esas tomas en orden (solo cortes: el crudo cortado), lo sube\n"
          "     a Felia y arma la ficha. Con «Crudo cortado» termina ahí: las variantes las arma la persona en el armador.\n"
          "     Con «Editado», además deja en la cola un video por gancho con ese estilo: hacelos con scale.py queue.")


def _piece_path(x, json_dir):
    """The take of a piece: a file on your computer (relative to piezas.json) or a Felia video ("vid")."""
    if x.get("vid"):
        return download_version(re.search(r"([a-f0-9]{10})", str(x["vid"])).group(1))
    r = os.path.expanduser(str(x.get("archivo") or ""))
    r = r if os.path.isabs(r) else os.path.join(json_dir, r)
    if not os.path.isfile(r):
        sys.exit(f"{x.get('id')}: no encuentro el crudo {r}")
    return r


def build_trimmed_raw(tid, json_path):
    """The trimmed raw cut of a project: the best take of each part, in order and with cuts only. Uploads it to Felia, builds the
    sheet (the left stack, with the assembler) and marks the request done. With «Editado», queues one video per hook."""
    import time
    felia.ensure_running()
    A = _get_board(tid)
    if not A:
        sys.exit(f"No existe el tablero «{tid}». Mirá los proyectos con: scale.py projects")
    J = json.load(open(json_path, encoding="utf-8"))
    ps = J.get("piezas") if isinstance(J, dict) else J
    if not ps:
        sys.exit("piezas.json no tiene piezas: va {\"piezas\": [{\"id\": \"H1\", \"tipo\": \"hook\", \"archivo\": …, \"t\": [a, b], \"texto\": …}, …]}")
    ids = [str(x.get("id") or "") for x in ps]
    invalid = [i for i in ids if not re.fullmatch(r"[A-Z]{1,4}\d{0,3}", i)]
    if invalid or len(set(ids)) != len(ids):
        sys.exit("Cada pieza necesita un id único, como H1, H2, C1, O1, CTA1" + (f" (revisá: {', '.join(invalid)})" if invalid else " (hay ids repetidos)"))
    for x in ps:
        if x.get("tipo") not in PIECE_TYPES:
            sys.exit(f"{x['id']}: el tipo tiene que ser uno de {', '.join(sorted(PIECE_TYPES))}")
        t = x.get("t") or []
        if len(t) != 2 or not 0 <= float(t[0]) < float(t[1]):
            sys.exit(f"{x['id']}: «t» va como [desde, hasta] en segundos del crudo")
    if not any(x["tipo"] == "hook" for x in ps):
        sys.exit("Falta al menos un gancho (tipo hook)")
    json_dir = os.path.dirname(os.path.abspath(json_path))
    segments = [{"arch": _piece_path(x, json_dir), "a": float(x["t"][0]), "b": float(x["t"][1])} for x in ps]
    for x, tr in zip(ps, segments):
        d = ff.duration(tr["arch"])
        if tr["b"] > d + 0.05:
            sys.exit(f"{x['id']}: termina en {tr['b']:.2f} s y ese crudo dura {d:.2f} s")
    name = A.get("nombre") or tid
    output_dir = _output_folder(A, tid)
    os.makedirs(output_dir, exist_ok=True)
    n = 1
    while os.path.exists(os.path.join(output_dir, f"crudo_cortado_v{n}.mp4")):
        n += 1
    output = os.path.join(output_dir, f"crudo_cortado_v{n}.mp4")
    print(f"▸ Cortando y uniendo {len(ps)} tomas (solo cortes)…", flush=True)
    join_segments(segments, output)
    subprocess.run([sys.executable, os.path.join(H, "transcribe.py"), output], capture_output=True)
    folder_name = _folder_name(A.get("carpeta")) or name
    cmd = [sys.executable, os.path.join(H, "felia.py"), "upload", output, "--title", f"{name} · crudo cortado", "--folder", folder_name, "--status", "revisar"]
    words = os.path.splitext(output)[0] + ".words.json"
    if os.path.exists(words):
        cmd += ["--transcript", words]
    r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if r.returncode:
        sys.exit("No se pudo subir el crudo cortado a Felia: " + (r.stdout + r.stderr).strip()[-300:])
    vid = json.loads(r.stdout.strip().splitlines()[-1])["vid"]
    dur = round(ff.duration(output), 3)
    parts, pos = [], 0.0
    for k, x in enumerate(ps):
        d = float(x["t"][1]) - float(x["t"][0])
        a, b = round(pos, 3), round(min(pos + d, dur), 3)
        pos += d
        text = " ".join(str(x.get("texto") or "").split())
        parts.append({"id": x["id"], "tipo": x["tipo"], "t": [a, b], "d": round(b - a, 3), "texto": text, "n": k, "play": {"A": [a, b]},
                       "donde": f"{_mm(a)}–{_mm(b)} del crudo cortado",
                       **({"nota": x["nota"]} if x.get("nota") else {}),
                       **({"organico": True} if x["tipo"] in ("cta", "ext", "rmk") and re.search(r"coment", text, re.I) else {}),
                       **({"clic": True} if x["tipo"] in ("cta", "ext", "rmk") and re.search(r"clic|click|link", text, re.I) else {})})
    E = {k: A[k] for k in ("id", "nombre", "carpeta", "grupo", "oculto", "modo", "estilo", "creado", "por", "crudosCarpeta", "campana") if k in A}
    hooks = [p for p in parts if p["tipo"] == "hook"]
    E.update({"id": tid, "nombre": name, "campana": A.get("campana") or "Reel", "creadora": "", "quien": "Grabó", "carpetaNombre": folder_name,
              "skill": A.get("estilo") or "", "imagenes": False, "armador": True, "actualizado": time.strftime("%Y-%m-%d"),
              "resumen": (f"El crudo cortado de \"{name}\": {len(hooks)} ganchos y {len(parts) - len(hooks)} partes más, con la mejor toma de cada una, "
                          "en orden. Arrastrá piezas al armador, tocá \"Ver cómo queda\" y, si te gusta, \"Renderizar con Claude\"."),
              "grupos": [{"id": "completo", "nombre": "Tu crudo cortado", "largo": "La mejor toma de cada parte", "donde": "Reels y Trial Reels",
                          "como": "De acá salen todas las piezas para armar variantes."}],
              "fuentes": [{"id": "f1", "nombre": name, "perfume": name, "archivo": f"{name} · crudo cortado", "que": "Reel", "dur": dur,
                           "mini": thumbnail(output), "partes": parts, "base": "A", "versiones": {"A": {"vid": vid, "dur": dur}}, "cortado": vid}],
              "videos": []})
    if isinstance(A.get("pedido"), dict):
        E["pedido"] = {**A["pedido"], "estado": "listo", "listo": time.strftime("%Y-%m-%dT%H:%M:%S")}
    felia.request("PUT", f"/api/escala/{tid}", E)
    print(f"✔ Crudo cortado: {output}\n  En Felia: {felia.BASE}/v/{vid} · la ficha quedó en {felia.BASE}/scale (proyecto «{name}»)")
    for p in parts:
        print(f"  {p['id']:5s} {p['d']:5.1f} s  {p['texto'][:90]}")
    if A.get("modo") == "estilo" and A.get("estilo"):   # «Editado»: also one video per hook with that style
        middle = [p["id"] for p in parts if p["tipo"] in ("cuerpo", "oferta")]
        closing = next((p["id"] for p in parts if p["tipo"] == "cta"), None)
        batch = [{"piezas": [h["id"], *middle, *([closing] if closing else [])], "nombre": f"{name} · gancho {h['id'][1:] or h['id']}"} for h in hooks]
        d = felia.request("POST", f"/api/escala/{tid}/render", {"fuente": "f1", "estilo": A["estilo"], "lote": batch[:30]})
        print(f"\n▸ «Editado · {A['estilo']}»: {d.get('creados', 0)} pedidos en la cola, uno por gancho. Hacé cada uno con la skill {A['estilo']}:\n"
              f"  scale.py queue · scale.py claim … · scale.py join … --output base.mp4 · editala · scale.py make … --video final.mp4")


def watch(since=0, chat=None, hours=12.0):
    """«Claude atento»: asks Felia every few seconds whether there is something for Claude. When there is, prints it and exits (code 0)."""
    import time
    felia.ensure_running()
    since = since or int(time.time() * 1000)
    deadline = time.time() + hours * 3600
    print(f"Atento: esperando cambios en Felia (desde {since}). Mientras espera no gasta nada.", flush=True)
    while time.time() < deadline:
        q = urllib.parse.urlencode({"desde": since, **({"chat": chat["link"]} if chat and chat.get("link") else {}), **({"nombre": chat["nombre"]} if chat and chat.get("nombre") else {})})
        req = urllib.request.Request(felia.BASE + "/api/atento/escuchar?" + q, headers={"authorization": "Bearer local"})
        try:
            with felia._local.open(req, timeout=25) as r:
                response = r.read().decode("utf-8", "replace").strip()
        except Exception:   # Felia closed or restarting: try again
            time.sleep(30)
            continue
        head = (response.splitlines() or [""])[0].split()
        if head and head[0] == "cambios":
            print(response, flush=True)
            until = head[1] if len(head) > 1 and head[1].isdigit() else str(since)
            extra = "".join(f' --{a} "{(chat or {})[k]}"' for k, a in (("link", "chat"), ("nombre", "name")) if (chat or {}).get(k))
            print(f"\nPara volver a escuchar (de fondo): {sys.executable} {os.path.abspath(__file__)} watch {until}{extra}", flush=True)
            sys.exit(0)
        if head and head[0] in ("esperar", "dormir"):
            time.sleep(max(5, min(120, int(head[1]) if len(head) > 1 and head[1].isdigit() else 15)))
            continue
        time.sleep(30)
    print(f"Sin cambios en {hours:g} h: si seguís trabajando, volvé a lanzar el escucha con {since}.")


def _helper_alive(pid=None):
    """Alive = its file has a heartbeat less than 45 s old (the helper touches it every 15 s, also while rendering)."""
    import time
    try:
        return time.time() - os.path.getmtime(HELPER_PID_FILE) < 45
    except OSError:
        return False


def helper(action):
    import time
    os.makedirs(os.path.dirname(HELPER_STATE_FILE), exist_ok=True)
    if action == "loop":   # what runs in the background: checks Felia every 10 s
        import threading

        def heartbeat():
            while True:
                with open(HELPER_PID_FILE, "w") as f:
                    f.write(str(os.getpid()))
                _notify_felia(True)   # the page knows you are on (without it, it shows the jobs as «Espera a Claude»)
                time.sleep(15)
        threading.Thread(target=heartbeat, daemon=True).start()
        while True:
            try:
                if not run_once():
                    time.sleep(10)
            except BaseException as x:
                if isinstance(x, KeyboardInterrupt):
                    raise
                time.sleep(20)   # Felia off or restarting: check again in a while
    if action == "once":
        felia.ensure_running()
        print("✔ Hice un pedido" if run_once() else "No hay pedidos pendientes")
        return
    if action == "start":
        with open(HELPER_STATE_FILE, "w", encoding="utf-8") as f:
            json.dump({"activo": True}, f)
        felia.ensure_running()
        if not _helper_alive():
            launch_helper()
        print("✔ El render automático está prendido: cada vez que toques \"Renderizar con Claude\" en Contenido a escala, hace el video solo y lo sube a Felia para revisar.")
        print("  Se prende solo con Felia. Para apagarlo: scale.py helper stop")
        return
    if action == "stop":
        with open(HELPER_STATE_FILE, "w", encoding="utf-8") as f:
            json.dump({"activo": False}, f)
        stop_helper()
        print("✔ Render automático apagado. Los pedidos quedan esperando en la cola.")
        return
    enabled = json.load(open(HELPER_STATE_FILE, encoding="utf-8")).get("activo") if os.path.exists(HELPER_STATE_FILE) else False
    print(("PRENDIDO" if _helper_alive() else "CAIDO (se prende solo con Felia)") if enabled else "APAGADO (para prenderlo: scale.py helper start)")


def launch_helper():
    log = open(HELPER_LOG_FILE, "ab")
    cmd = [sys.executable, os.path.abspath(__file__), "helper", "loop"]
    kw = dict(cwd=os.path.dirname(HELPER_STATE_FILE), stdin=subprocess.DEVNULL, stdout=log, stderr=log, env=ff.environment())
    if ff.IS_WINDOWS:
        no_window = subprocess.CREATE_NO_WINDOW | subprocess.CREATE_NEW_PROCESS_GROUP
        try:
            p = subprocess.Popen(cmd, creationflags=no_window | subprocess.CREATE_BREAKAWAY_FROM_JOB, **kw)
        except OSError:
            p = subprocess.Popen(cmd, creationflags=no_window, **kw)
    else:
        p = subprocess.Popen(cmd, start_new_session=True, **kw)
    with open(HELPER_PID_FILE, "w") as f:
        f.write(str(p.pid))   # just launched: it counts as alive until its first heartbeat


def stop_helper():
    import signal
    try:
        pid = int(open(HELPER_PID_FILE).read().strip())
    except (OSError, ValueError):
        pid = 0
    if pid and _helper_alive():
        if ff.IS_WINDOWS:
            subprocess.run(["taskkill", "/PID", str(pid), "/T", "/F"], capture_output=True)
        else:
            try:
                os.killpg(pid, signal.SIGTERM)
            except (ProcessLookupError, PermissionError):
                try:
                    os.kill(pid, signal.SIGTERM)
                except (ProcessLookupError, PermissionError):
                    pass
    if os.path.exists(HELPER_PID_FILE):
        os.remove(HELPER_PID_FILE)
    _notify_felia(False)


def _notify_felia(alive):
    """Tells Felia whether the helper is on (every 15 s) or turned off. Short and error-free: if Felia is not there, nothing happens."""
    import urllib.request
    try:
        req = urllib.request.Request(felia.BASE + "/api/ayudante-escala", data=json.dumps({} if alive else {"vivo": False}).encode(), method="POST")
        req.add_header("content-type", "application/json")
        req.add_header("authorization", "Bearer local")
        felia._local.open(req, timeout=3).read()
    except Exception:
        pass


def start_helper_if_enabled():
    """If you left it on, the helper starts together with Felia (felia.py calls it)."""
    try:
        enabled = json.load(open(HELPER_STATE_FILE, encoding="utf-8")).get("activo") if os.path.exists(HELPER_STATE_FILE) else False
        if enabled and not _helper_alive():
            launch_helper()
    except Exception:
        pass


if __name__ == "__main__":
    parser = argparse.ArgumentParser(prog="scale.py", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = parser.add_subparsers(dest="command", required=True, metavar="COMANDO")
    upload_parser = commands.add_parser("upload", help="sube un plan al tablero")
    upload_parser.add_argument("plan")
    assemble_parser = commands.add_parser("assemble", help="corta las piezas de un video del plan")
    assemble_parser.add_argument("plan")
    assemble_parser.add_argument("code")
    assemble_parser.add_argument("--output", required=True)
    assemble_parser.add_argument("--winner", default="", help="el hook que reemplaza a GANADOR en la receta")
    delete_parser = commands.add_parser("delete", help="saca un tablero de Felia")
    delete_parser.add_argument("id")
    sheet_parser = commands.add_parser("sheet", help="arma la ficha de piezas desde varias versiones")
    sheet_parser.add_argument("vids", nargs="+")
    sheet_parser.add_argument("--id", required=True)
    sheet_parser.add_argument("--name", required=True)
    sheet_parser.add_argument("--folder", default="")
    sheet_parser.add_argument("--kind", default="Reel", help="qué es (Reel por defecto)")
    sheet_parser.add_argument("--script", default="", help="id del guion de la página Guiones del que salieron las versiones")
    helper_parser = commands.add_parser("helper", help="el render automático: start, stop, status, once")
    helper_parser.add_argument("action", nargs="?", default="status", choices=["start", "stop", "status", "once", "loop"])
    show_parser = commands.add_parser("show", help="las piezas de un tablero y sus combinaciones")
    show_parser.add_argument("board")
    request_parser = commands.add_parser("request", help="manda una combinación a la cola")
    request_parser.add_argument("board")
    request_parser.add_argument("pieces")
    request_parser.add_argument("--name", default="")
    request_parser.add_argument("--same", action="store_true", help="pedirla aunque ya exista una igual")
    render_parser = commands.add_parser("render", help="arma un video con esas piezas, a mano")
    render_parser.add_argument("board")
    render_parser.add_argument("pieces")
    render_parser.add_argument("--output", required=True)
    commands.add_parser("queue", help="los pedidos que faltan, de todos los tableros")
    job_parser = commands.add_parser("job", help="el detalle de un pedido")
    job_parser.add_argument("board")
    job_parser.add_argument("id")
    cut_parser = commands.add_parser("cut", help="corta un paso de un pedido")
    cut_parser.add_argument("board")
    cut_parser.add_argument("id")
    cut_parser.add_argument("step", type=int)
    cut_parser.add_argument("--output", required=True)
    make_parser = commands.add_parser("make", help="hace un pedido y lo sube a Felia")
    make_parser.add_argument("board")
    make_parser.add_argument("id")
    make_parser.add_argument("--piece", action="append", default=[], help="N=archivo.mp4: el paso N es ese archivo (escena nueva o pieza con su nota aplicada)")
    make_parser.add_argument("--video", default="", help="el video ya terminado (por ejemplo, editado con el estilo): se sube tal cual")
    claim_parser = commands.add_parser("claim", help="toma un pedido de la cola antes de empezar")
    claim_parser.add_argument("board")
    claim_parser.add_argument("id")
    join_parser = commands.add_parser("join", help="corta y une los pasos de un pedido sin subir nada")
    join_parser.add_argument("board")
    join_parser.add_argument("id")
    join_parser.add_argument("--output", required=True)
    join_parser.add_argument("--piece", action="append", default=[])
    commands.add_parser("projects", help="los proyectos nuevos que esperan a Claude")
    trimmed_parser = commands.add_parser("trimmed", help="el crudo cortado de un proyecto")
    trimmed_parser.add_argument("board")
    trimmed_parser.add_argument("pieces", help="piezas.json: la mejor toma de cada parte, en orden")
    download_parser = commands.add_parser("download", help="baja un video de Felia")
    download_parser.add_argument("vid")
    download_parser.add_argument("destination", nargs="?", default="")
    watch_parser = commands.add_parser("watch", help="el escucha de «Claude atento» (de fondo)")
    watch_parser.add_argument("since", nargs="?", type=int, default=0)
    watch_parser.add_argument("--hours", type=float, default=12)
    for chat_parser in (make_parser, claim_parser, watch_parser):   # the Claude chat doing it: Felia shows «Ir al chat»
        chat_parser.add_argument("--chat", default="", help="el link de este chat (get_session con \"self\" → link)")
        chat_parser.add_argument("--name", default="", help="el título de este chat")
    a = parser.parse_args()
    if a.command in ("make", "join"):
        step_files = {}
        for x in a.piece:
            n, _, path = x.partition("=")
            if not n.strip().isdigit() or not path.strip():
                sys.exit(f"--piece {x}: va como N=archivo.mp4 (N es el número de paso, empieza en 1)")
            step_files[int(n)] = os.path.abspath(path.strip())
        if a.command == "join":
            join_job(a.board, a.id, a.output, step_files)
        else:
            make_job(a.board, a.id, step_files, _chat(a.chat, a.name), os.path.abspath(a.video) if a.video else None)
    elif a.command == "claim":
        claim_job(a.board, a.id, _chat(a.chat, a.name))
    elif a.command == "projects":
        show_projects()
    elif a.command == "trimmed":
        build_trimmed_raw(a.board, a.pieces)
    elif a.command == "download":
        download_video(a.vid, a.destination)
    elif a.command == "watch":
        watch(a.since, _chat(a.chat, a.name), a.hours)
    elif a.command == "queue":
        show_queue()
    elif a.command == "job":
        show_job(a.board, a.id)
    elif a.command == "cut":
        cut_step(a.board, a.id, a.step, a.output)
    elif a.command == "sheet":
        build_sheet(a.vids, a.id, a.name, a.folder, a.kind, a.script)
    elif a.command == "helper":
        helper(a.action)
    elif a.command == "show":
        show_board(a.board)
    elif a.command == "request":
        request_combination(a.board, [x.strip() for x in a.pieces.split(",") if x.strip()], a.name, a.same)
    elif a.command == "render":
        felia.ensure_running()
        E = felia.request("GET", f"/api/escala/{a.board}")
        print("✔ " + render_recipe(E, [x.strip() for x in a.pieces.split(",") if x.strip()], a.output, a.board))
    elif a.command == "upload":
        upload_plan(a.plan)
    elif a.command == "assemble":
        assemble(a.plan, a.code, a.output, a.winner)
    else:
        felia.ensure_running()
        felia.request("DELETE", f"/api/escala/{a.id}")
        print("✔ Tablero borrado")
