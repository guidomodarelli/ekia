"""Contenido a escala: de un mismo crudo salen muchos videos, de forma ordenada. El tablero queda en la página Contenido a escala de Felia.

  python escala.py subir plan.json
      Revisa el plan y lo sube al tablero (con una miniatura de cada crudo). Se puede subir de nuevo cuando cambie.
  python escala.py armar plan.json <codigo> --salida "3 Editados/<proyecto>"
      Corta las piezas de ese video en el orden de su receta y deja <codigo>_base.mp4, sin textos: el crudo no se toca.
      Con --ganador H2 reemplaza la pieza GANADOR de la receta por ese hook.
  python escala.py borrar <id>
      Saca un tablero de Felia (los videos no se tocan).

El armador (v2.5): el mismo video en varias versiones, una por gancho (o por cierre), ya editadas y subidas a Felia.
  python escala.py ficha <vid A> <vid B> [<vid C>…] --id mi-reel --nombre "Mi reel" [--carpeta Reels] [--guion <id>]
      Baja y transcribe cada versión, separa los ganchos, las líneas del cuerpo y los cierres, y arma el tablero con
      armador: una variante por versión. En la página se mueven piezas, «Ver cómo queda» y «Renderizar con Claude».
      Con --guion (si las grabó leyendo un guion de la página Guiones), las líneas del guion marcan los cortes.
  python escala.py ayudante prender | apagar | estado | una
      El ayudante hace solo los pedidos de «Renderizar con Claude»: corta las piezas de las versiones ya editadas, las une,
      sube el video a Felia («revisar») y marca el pedido listo. Corre en segundo plano y se prende junto con Felia.
      «una» hace un solo pedido y termina (sin dejar nada prendido).
  python escala.py ver <tablero>
      Las piezas de la ficha (con su duración y si son para orgánico) y las combinaciones que ya están hechas o pedidas.
  python escala.py pedir <tablero> H2,C1,C3,CTA1 [--nombre "…"] [--igual]
      Manda esa combinación a la cola, como «Renderizar con Claude». Frena si ya existe tal cual y avisa si es parecida.
  python escala.py render <tablero> H2,C1,C2,CTA1 --salida video.mp4
      Lo mismo que hace el ayudante, a mano: arma ese video con esas piezas. Una pieza de otro tablero va como otro-tablero/C3.

Los pedidos que esperan a Claude (v2.6): los que tienen notas, escenas nuevas o partes de otro contenido, y los simples cuando
el ayudante está apagado. En la página dicen «Espera a Claude» y tienen el botón «Copiar para Claude».
  python escala.py cola
      Todos los pedidos que faltan, de todos los tableros: los que esperan a Claude, los pendientes y los que fallaron.
  python escala.py pedido <tablero> <id>
      El detalle de un pedido: cada paso con su texto, su nota, de qué versión y en qué segundos sale, y las escenas nuevas.
  python escala.py hacer <tablero> <id> [--pieza N=archivo.mp4 …]
      Lo hace: corta y une los pasos (también los de otros contenidos), sube el video a Felia («revisar») y marca el pedido listo.
      Con --pieza N=archivo el paso N (empieza en 1) es ese archivo: una escena nueva que hiciste, o una pieza con su nota aplicada.
      Frena antes de tocar nada si falta el archivo de una escena nueva.
      Con --video final.mp4 no corta nada: sube ese video ya terminado (por ejemplo, editado con un estilo) y marca el pedido listo.
      Con --chat LINK --nombre TÍTULO la página muestra «Ir al chat que lo hace» (el link sale de get_session("self") → link).

Proyectos nuevos, estilos y «Claude atento» (v2.7):
  python escala.py proyectos
      Los proyectos nuevos que esperan a Claude (los que se crearon en la página con «+ Nuevo proyecto», desde una carpeta o
      desde Guiones con «Editar a escala»): sus crudos, si van como «Crudo cortado» o «Editado» con un estilo, el guion si lo
      tienen, en qué carpeta van los videos y cómo se arman.
  python escala.py bajar <id> [archivo]
      Baja un video de Felia (un crudo cargado en la página) y dice dónde quedó.
  python escala.py cortado <tablero> piezas.json
      El crudo cortado: corta y une la mejor toma de cada parte, en orden y solo con cortes, lo sube a Felia y arma la ficha
      del proyecto (con armador: las variantes las arma la persona). Si el proyecto es «Editado», además deja en la cola un
      video por gancho (gancho + cuerpo y oferta + el primer cierre) con ese estilo.
      piezas.json: {"piezas": [{"id": "H1", "tipo": "hook", "archivo": "crudo.mp4", "t": [12.4, 15.9], "texto": "lo que dice"},
                               {"id": "H2", …}, {"id": "C1", "tipo": "cuerpo", …}, {"id": "CTA1", "tipo": "cta", …}]}
      "archivo" es relativo al piezas.json (o "vid": "<id de Felia>" para un crudo cargado en la página).
  python escala.py tomar <tablero> <id> [--chat LINK] [--nombre TÍTULO]
      Toma un pedido de la cola antes de empezar: en la página dice que lo está haciendo Claude, con «Ir al chat que lo hace».
  python escala.py unir <tablero> <id> --salida base.mp4 [--pieza N=archivo.mp4 …]
      Corta y une los pasos de un pedido sin subir nada: la base de un pedido con estilo, para editarla con esa skill.
  python escala.py atento [desde] [--chat LINK] [--nombre TÍTULO] [--horas 12]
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

TIPOS = {"hook", "cuerpo", "oferta", "cta", "ext", "rmk", "pausa"}


def cargar(ruta):
    with open(ruta, encoding="utf-8") as f:
        E = json.load(f)
    errores = []
    if not re.fullmatch(r"[a-z0-9-]{2,40}", str(E.get("id") or "")):
        errores.append("«id» tiene que tener entre 2 y 40 minúsculas, números o guiones")
    for k in ("nombre", "carpeta", "grupos", "fuentes", "videos"):
        if not E.get(k):
            errores.append(f"falta «{k}»")
    if errores:
        sys.exit("✗ El plan tiene problemas:\n  · " + "\n  · ".join(errores))
    grupos = {g.get("id") for g in E["grupos"]}
    fuentes = {f.get("id"): f for f in E["fuentes"]}
    for f in E["fuentes"]:
        ids = set()
        for p in f.get("partes") or []:
            if p.get("tipo") not in TIPOS:
                errores.append(f"crudo {f.get('id')}, pieza {p.get('id')}: el tipo «{p.get('tipo')}» no existe")
            if p.get("id") in ids:
                errores.append(f"crudo {f.get('id')}: la pieza {p.get('id')} está repetida")
            ids.add(p.get("id"))
            if not p.get("falta") and not (isinstance(p.get("t"), list) and len(p["t"]) == 2 and p["t"][1] > p["t"][0]):
                errores.append(f"crudo {f.get('id')}, pieza {p.get('id')}: faltan los tiempos [inicio, fin]")
    codigos = set()
    for v in E["videos"]:
        c = v.get("code")
        if c in codigos:
            errores.append(f"el código {c} está repetido")
        codigos.add(c)
        if v.get("grupo") not in grupos:
            errores.append(f"{c}: el grupo «{v.get('grupo')}» no está en «grupos»")
        f = fuentes.get(v.get("fuente"))
        if not f:
            errores.append(f"{c}: el crudo «{v.get('fuente')}» no está en «fuentes»")
            continue
        for r in v.get("receta") or []:
            if r not in ("CUERPO", "GANADOR") and r not in {p.get("id") for p in f.get("partes") or []}:
                errores.append(f"{c}: la receta usa «{r}», que no es una pieza de ese crudo")
    if errores:
        sys.exit("✗ El plan tiene problemas:\n  · " + "\n  · ".join(errores))
    return E


def ruta_crudo(plan, f):
    return f["archivo"] if os.path.isabs(f["archivo"]) else os.path.join(os.path.dirname(os.path.abspath(plan)), f["archivo"])


def mini(video):
    with tempfile.TemporaryDirectory() as td:
        p = os.path.join(td, "m.jpg")
        r = subprocess.run([ff.ffmpeg(), "-v", "error", "-y", "-ss", "1", "-i", video, "-frames:v", "1", "-vf", "scale=116:-2", p], capture_output=True)
        if r.returncode:
            return ""
        with open(p, "rb") as f:
            return "data:image/jpeg;base64," + base64.b64encode(f.read()).decode()


def subir(plan):
    felia.ensure_running()
    E = cargar(plan)
    E["carpeta"] = felia.folder_id(E["carpeta"])
    for f in E["fuentes"]:
        v = ruta_crudo(plan, f)
        if os.path.exists(v):
            f["dur"] = ff.duration(v)
            f["mini"] = mini(v)
        else:
            print(f"⚠️  No encuentro el crudo {v}: el tablero queda sin su miniatura")
            f.setdefault("dur", 0)
            f.setdefault("mini", "")
    felia.request("PUT", f"/api/escala/{E['id']}", E)
    print(f"✔ Tablero listo con {len(E['videos'])} videos: {felia.BASE}/escala")


def piezas(E, v, ganador):
    f = next(x for x in E["fuentes"] if x["id"] == v["fuente"])
    out = []
    for r in v["receta"]:
        if r == "CUERPO":
            out += [p for p in f["partes"] if p["tipo"] in ("cuerpo", "oferta")]
        elif r == "GANADOR":
            if not ganador:
                sys.exit(f"{v['code']} usa el hook GANADOR: elegilo con --ganador H1")
            out += [p for p in f["partes"] if p["id"] == ganador]
        else:
            out += [p for p in f["partes"] if p["id"] == r]
    return f, out


def armar(plan, codigo, salida, ganador):
    E = cargar(plan)
    v = next((x for x in E["videos"] if x["code"] == codigo), None)
    if not v:
        sys.exit(f"El código {codigo} no está en el plan")
    f, ps = piezas(E, v, ganador)
    faltan = [p["id"] for p in ps if p.get("falta")]
    if faltan:
        sys.exit(f"{codigo}: todavía no están grabadas estas piezas: {', '.join(faltan)}")
    os.makedirs(salida, exist_ok=True)
    fin = os.path.join(salida, f"{codigo}_base.mp4")
    origen = ruta_crudo(plan, f)
    if os.path.abspath(fin) == os.path.abspath(origen):
        sys.exit("La salida no puede ser el crudo")
    cad, ent = [], ""
    for i, p in enumerate(ps):
        a, b = p["t"]
        n = max(b - a - 0.012, 0)
        cad.append(f"[0:v]trim=start={a}:end={b},setpts=PTS-STARTPTS[v{i}]")
        cad.append(f"[0:a]atrim=start={a}:end={b},asetpts=PTS-STARTPTS,afade=t=in:d=0.012,afade=t=out:st={n:.3f}:d=0.012[a{i}]")   # 12 ms: el corte no hace clic
        ent += f"[v{i}][a{i}]"
    cad.append(f"{ent}concat=n={len(ps)}:v=1:a=1[v][a]")
    r = subprocess.run([ff.ffmpeg(), "-v", "error", "-y", "-i", origen, "-filter_complex", ";".join(cad), "-map", "[v]", "-map", "[a]",
                        "-c:v", "libx264", "-crf", "17", "-preset", "medium", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", fin],
                       capture_output=True, text=True, encoding="utf-8", errors="replace")
    if r.returncode:
        sys.exit(f"ffmpeg falló: {r.stderr[-800:]}")
    print(f"✔ {os.path.abspath(fin)} ({' + '.join(p['id'] for p in ps)}, {ff.duration(fin):.1f} s)")


# ================================================================ el armador (v2.5)
# De tus versiones de un mismo video (una por gancho, o una por cierre) sale una «ficha»: los ganchos, las líneas del cuerpo y los
# cierres, con dónde está cada una en cada versión. En la página Contenido a escala movés piezas, tocás «Ver cómo queda» y
# «Renderizar con Claude»: el ayudante corta esas piezas de las versiones ya editadas, las une y sube el video a Felia.
H = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(ff.KIT_DIR, "escala", "versiones")
AYUDANTE = os.path.join(ff.KIT_DIR, "escala", "ayudante.json")
AYUDANTE_PID = os.path.join(ff.KIT_DIR, "escala", "ayudante.pid")
AYUDANTE_LOG = os.path.join(ff.KIT_DIR, "escala", "ayudante.log")
MOTOR = "ayudante del kit"   # así firma el ayudante los pedidos que toma; Claude firma «Claude»
COLGADO_MIN = 15             # un pedido del ayudante que lleva más que esto «renderizando» se cortó (se apagó la compu o se cerró Felia)
LETRAS_VER = "ABCDEFGH"
PALABRAS_CTA = re.compile(r"coment|seguime|segu[ií] |link|clic|click|escrib[ií]me|mandame|guard[aá]|compart[ií]|agend", re.I)


def _norm(w):
    import unicodedata
    w = unicodedata.normalize("NFD", str(w).lower())
    return "".join(c for c in w if c.isalnum())


def bajar_version(vid):
    """El video de Felia, guardado una vez en ~/ekia/escala/versiones/<vid>.mp4: de ahí corta el ayudante."""
    os.makedirs(CACHE, exist_ok=True)
    p = os.path.join(CACHE, f"{vid}.mp4")
    if not (os.path.exists(p) and os.path.getsize(p) > 0):
        import shutil
        tmp = p + ".parte"
        with felia._local.open(felia.BASE + f"/raw/{vid}", timeout=900) as r, open(tmp, "wb") as f:
            shutil.copyfileobj(r, f, 1 << 20)
        os.replace(tmp, p)
    return p


def palabras_de(video):
    """Las palabras con su tiempo (Parakeet, en tu compu). Quedan guardadas al lado del video para no repetir."""
    guardadas = os.path.splitext(video)[0] + ".words.json"
    if os.path.exists(guardadas):
        with open(guardadas, encoding="utf-8") as f:
            return json.load(f)
    r = subprocess.run([sys.executable, os.path.join(H, "transcribir.py"), video, "--salida", os.path.dirname(video)],
                       capture_output=True, text=True, encoding="utf-8", errors="replace")
    if r.returncode or not os.path.exists(guardadas):
        sys.exit(f"No pude transcribir {os.path.basename(video)}:\n{(r.stdout + r.stderr)[-600:]}")
    with open(guardadas, encoding="utf-8") as f:
        return json.load(f)


def _mm(s):
    s = int(round(s))
    return f"{s // 60}:{s % 60:02d}"


def _corte(ws, i, lado, dur):
    """Dónde cortar antes (lado=-1) o después (lado=+1) de la palabra i: en la mitad del silencio, sin comerse ninguna palabra."""
    if lado < 0:
        if i <= 0:
            return 0.0
        a, b = ws[i - 1]["end"], ws[i]["start"]
        return round(max(a, min(b - 0.02, (a + b) / 2, b - 0.04)), 3) if b > a else round(b, 3)
    if i >= len(ws) - 1:
        return round(dur, 3)
    a, b = ws[i]["end"], ws[i + 1]["start"]
    return round(min(b, max(a + 0.02, (a + b) / 2)), 3) if b > a else round(a, 3)


def _norm_frase(ws, i, n=3):
    return " ".join(str(w["word"]).lower().strip(",.;:¡!¿?") for w in ws[i:i + n])


def ficha(vids, tid, nombre, carpeta_nombre="", que="Reel", guion=""):
    """Arma el tablero con armador a partir de tus versiones en Felia (ids en orden: A, B, C…)."""
    import difflib, time
    if not re.fullmatch(r"[a-z0-9-]{2,40}", tid):
        sys.exit("El id del tablero tiene que tener entre 2 y 40 minúsculas, números o guiones (por ejemplo: reel-tienda-junio)")
    if not 1 <= len(vids) <= len(LETRAS_VER):
        sys.exit(f"Pasame entre 1 y {len(LETRAS_VER)} versiones (sus ids de Felia)")
    felia.ensure_running()
    A = _tablero(tid)   # v2.7: un proyecto creado en la página (+ Nuevo proyecto, una carpeta o Guiones) ya tiene su carpeta y su pedido
    V = []
    for k, v in enumerate(vids):
        v = re.search(r"([a-f0-9]{10})", v).group(1)
        meta = felia.request("GET", f"/api/meta/{v}")
        print(f"▸ Versión {LETRAS_VER[k]}: «{meta.get('title')}» (bajando y transcribiendo…)", flush=True)
        archivo = bajar_version(v)
        ws = [w for w in palabras_de(archivo) if str(w.get("word", "")).strip()]
        if len(ws) < 6:
            sys.exit(f"La versión {LETRAS_VER[k]} casi no tiene voz: el armador necesita videos hablados")
        V.append({"ver": LETRAS_VER[k], "vid": v, "meta": meta, "archivo": archivo, "ws": ws, "dur": round(ff.duration(archivo), 3)})
    base = V[0]
    nb = [_norm(w["word"]) for w in base["ws"]]
    # qué palabras de la versión A están también en todas las demás, y dónde (lo que se repite es el cuerpo)
    mapa = [dict() for _ in V]
    mapa[0] = {i: i for i in range(len(nb))}
    normas = [nb] + [[_norm(w["word"]) for w in x["ws"]] for x in V[1:]]
    for k in range(1, len(V)):
        nk = normas[k]
        for bl in difflib.SequenceMatcher(None, nb, nk, autojunk=False).get_matching_blocks():
            if bl.size >= 3:   # tramos de 3 palabras o más: una palabra suelta igual no alcanza
                for j in range(bl.size):
                    mapa[k][bl.a + j] = bl.b + j
    comunes = [i for i in range(len(nb)) if all(i in m for m in mapa)]
    if len(V) > 1 and len(comunes) < 6:
        sys.exit("Estas versiones no comparten el cuerpo: el armador es para el mismo video con distintos ganchos o cierres")
    ini, fin = (comunes[0], comunes[-1]) if len(V) > 1 else (0, len(nb) - 1)
    # la transcripción de la misma frase puede variar un poco entre versiones («entendé» / «entende»): el borde del cuerpo se
    # corre mientras las palabras vecinas se parezcan en todas las versiones
    parecida = lambda a, b: a == b or (len(a) > 3 and len(b) > 3 and difflib.SequenceMatcher(None, a, b).ratio() >= 0.75)
    while len(V) > 1 and ini > 0 and all(mapa[k].get(ini, 0) > 0 and parecida(nb[ini - 1], normas[k][mapa[k][ini] - 1]) for k in range(1, len(V))):
        for k in range(1, len(V)):
            mapa[k][ini - 1] = mapa[k][ini] - 1
        ini -= 1
    while len(V) > 1 and fin < len(nb) - 1 and all(fin in mapa[k] and mapa[k][fin] + 1 < len(normas[k]) and parecida(nb[fin + 1], normas[k][mapa[k][fin] + 1])
                                                    for k in range(1, len(V))):
        for k in range(1, len(V)):
            mapa[k][fin + 1] = mapa[k][fin] + 1
        fin += 1
    if len(V) == 1:   # una sola versión: la primera frase es el gancho
        ini = next((i + 1 for i, w in enumerate(base["ws"][:-1]) if w["word"][-1:] in ".?!" and i >= 3), 0)

    def en(k, i, lado):   # la palabra i de A en la versión k (si esa justo no coincide, la vecina que sí)
        rango = range(i, fin + 1) if lado < 0 else range(i, ini - 1, -1)
        return next((mapa[k][j] for j in rango if j in mapa[k]), None)

    # el cuerpo en líneas, como en un guion: primero se corta en cada fin de frase o silencio largo, y después cada pedacito
    # (menos de 5 palabras o de 1,4 s) se une al vecino con el que está más pegado (el silencio más corto)
    bw = base["ws"]
    hueco = lambda i: (bw[i + 1]["start"] - bw[i]["end"]) if i + 1 < len(bw) else 9.0   # silencio después de la palabra i
    ORDINAL = re.compile(r"^(primero|segundo|tercero|cuarto|quinto|sexto|[uú]ltimo|por [uú]ltimo)\b", re.I)
    lineas, cur = [], []
    if guion:   # las versiones salieron de un guion de la página Guiones: sus líneas marcan los cortes (lo más fiel)
        g = felia.request("GET", f"/api/pre/guiones/{guion}")
        gl = [re.sub(r"<[^>]+>", "", p["texto"]) for p in g.get("partes") or []]
        gw = [(n, _norm(w)) for n, l in enumerate(gl) for w in l.split() if _norm(w)]
        cuerpo_n = nb[ini:fin + 1]
        linea_de = {}
        for bl in difflib.SequenceMatcher(None, [w for _, w in gw], cuerpo_n, autojunk=False).get_matching_blocks():
            for j in range(bl.size):
                linea_de[ini + bl.b + j] = gw[bl.a + j][0]
        ultima = None
        for i in range(ini, fin + 1):
            n = linea_de.get(i, ultima)
            if cur and n is not None and ultima is not None and n != ultima:
                lineas.append(cur); cur = []
            cur.append(i); ultima = n if n is not None else ultima
    else:
        for i in range(ini, fin + 1):
            if cur and ORDINAL.match(_norm_frase(bw, i)):   # «Primero…», «Segundo…»: arranca una línea nueva
                lineas.append(cur); cur = []
            cur.append(i)
            if bw[i]["word"][-1:] in ".?!" or hueco(i) > 0.6 or len(cur) >= 16:
                lineas.append(cur); cur = []
    if cur:
        lineas.append(cur)
    corta = lambda li: not guion and (len(li) < 5 or bw[li[-1]]["end"] - bw[li[0]]["start"] < 1.4)
    while len(lineas) > 1:
        cortas = [k for k, li in enumerate(lineas) if corta(li)]
        if not cortas:
            break
        k = min(cortas, key=lambda k: len(lineas[k]))
        izq = hueco(lineas[k - 1][-1]) if k > 0 else 99
        der = hueco(lineas[k][-1]) if k < len(lineas) - 1 else 99
        j = k - 1 if izq <= der else k + 1
        if k < len(lineas) - 1 and ORDINAL.match(_norm_frase(bw, lineas[k][0])):
            j = k + 1   # «Tercero.» suelto va con lo que sigue
        elif k > 0 and bw[lineas[k][0]]["word"][:1].islower():
            j = k - 1   # arranca en minúscula: sigue la frase de antes
        if len(lineas[k]) + len(lineas[j]) > 22:   # no entra: queda corta
            j = k + 1 if j == k - 1 and k < len(lineas) - 1 else k - 1 if k > 0 else None
            if j is None or len(lineas[k]) + len(lineas[j]) > 22:
                break
        a, b = min(j, k), max(j, k)
        lineas[a:b + 1] = [lineas[a] + lineas[b]]
    texto = lambda ws: re.sub(r"\s+", " ", " ".join(w["word"] for w in ws)).strip()
    partes = []
    for x in V:   # un gancho por versión: lo que dice antes del cuerpo
        a = en(V.index(x), ini, -1)
        if a and a > 0:
            b = _corte(x["ws"], a, -1, x["dur"])
            partes.append({"id": f"H{V.index(x) + 1}", "tipo": "hook", "t": [0.0, b], "d": b, "texto": texto(x["ws"][:a]), "play": {x["ver"]: [0.0, b]},
                           "donde": f"0:00–{_mm(b)} de la versión {x['ver']}", "ver": x["ver"]})
    n_cta = 0
    # dónde arranca cada línea en cada versión; cada una termina justo antes de la siguiente (así no se pierde ninguna palabra,
    # aunque la transcripción de una palabra cambie entre versiones)
    arranques = [[en(k, li[0], -1) for li in lineas] for k in range(len(V))]
    finales = [en(k, fin, +1) for k in range(len(V))]
    for n, li in enumerate(lineas):
        play = {}
        for k, x in enumerate(V):
            a = arranques[k][n]
            sig = next((s for s in arranques[k][n + 1:] if s is not None), None)
            b = sig - 1 if sig is not None else finales[k]
            if a is None or b is None or b < a:
                continue
            play[x["ver"]] = [_corte(x["ws"], a, -1, x["dur"]), _corte(x["ws"], b, +1, x["dur"])]
        if base["ver"] not in play:
            continue
        t = texto(base["ws"][li[0]:li[-1] + 1])
        es_cta = bool(PALABRAS_CTA.search(t))   # un pedido (comentá, seguime, clic…), esté donde esté
        n_cta += es_cta
        pid = f"CTA{n_cta}" if es_cta else f"C{n + 1 - n_cta}"
        a, b = play[base["ver"]]
        p = {"id": pid, "tipo": "cta" if es_cta else "cuerpo", "t": [a, b], "d": round(b - a, 3), "texto": t, "play": play,
             "donde": f"{_mm(a)}–{_mm(b)} del video"}
        if es_cta and re.search(r"coment", t, re.I):
            p["organico"] = True
        if es_cta and re.search(r"clic|click|link", t, re.I):
            p["clic"] = True
        partes.append(p)
    for x in V:   # cierres distintos en cada versión: lo que dice después del cuerpo
        k = V.index(x)
        b = en(k, fin, +1)
        if len(V) > 1 and b is not None and b < len(x["ws"]) - 1:
            a = _corte(x["ws"], b + 1, -1, x["dur"])
            t = texto(x["ws"][b + 1:])
            partes.append({"id": f"CIERRE{k + 1}", "tipo": "cta", "t": [a, x["dur"]], "d": round(x["dur"] - a, 3), "texto": t,
                           "play": {x["ver"]: [a, x["dur"]]}, "donde": f"{_mm(a)}–{_mm(x['dur'])} de la versión {x['ver']}", "ver": x["ver"],
                           **({"organico": True} if re.search(r"coment", t, re.I) else {}), **({"clic": True} if re.search(r"clic|click|link", t, re.I) else {})})
    for n, p in enumerate(partes):
        p["n"] = n
    cuerpo = [p["id"] for p in partes if p["tipo"] in ("cuerpo", "cta") and "ver" not in p]
    videos = []
    for k, x in enumerate(V):
        h = [p["id"] for p in partes if p["tipo"] == "hook" and p.get("ver") == x["ver"]]
        c = [p["id"] for p in partes if p["id"].startswith("CIERRE") and p.get("ver") == x["ver"]]
        arranque = next((p["texto"] for p in partes if p["id"] in h), texto(x["ws"][:8]))
        corto = " ".join(arranque.split()[:6]) + ("…" if len(arranque.split()) > 6 else "")
        videos.append({"code": f"{tid}_{x['ver'].lower()}", "nombre": f"Versión {x['ver']} · \"{corto}\"", "grupo": "completo", "fuente": "f1",
                       "receta": h + cuerpo + c, "campana": que, "combo": False, "vid": x["vid"],
                       "nota": "La versión que editaste: " + ("este gancho + el cuerpo." if h else "el cuerpo con este cierre.")})
    carpeta_id = (felia.folder_id(carpeta_nombre) if carpeta_nombre else None) or (A or {}).get("carpeta") or base["meta"].get("folder") or felia.folder_id("Reels")
    if not carpeta_nombre and carpeta_id:
        carpeta_nombre = next((x["name"] for x in felia.request("GET", "/api/folders") if x["id"] == carpeta_id), "")
    E = {"id": tid, "nombre": nombre, "campana": que, "creadora": "", "quien": "Grabó", "carpeta": carpeta_id, "carpetaNombre": carpeta_nombre,
         "skill": base["meta"].get("skill") or "", "imagenes": False, "armador": True, "actualizado": time.strftime("%Y-%m-%d"),
         "resumen": (f"Tus {len(V)} versiones de \"{nombre}\" separadas en piezas: {sum(p['tipo'] == 'hook' for p in partes)} ganchos, "
                     f"{len(cuerpo)} líneas y {sum(p['id'].startswith('CIERRE') for p in partes)} cierres distintos. Arrastrá piezas al armador, "
                     "tocá \"Ver cómo queda\" y, si te gusta, \"Renderizar con Claude\": el video aparece en Felia para revisar."),
         "grupos": [{"id": "completo", "nombre": "Tus versiones", "largo": "Las versiones que editaste", "donde": "Reels y Trial Reels",
                     "como": "Una por gancho (o por cierre). De acá salen todas las piezas."}],
         "fuentes": [{"id": "f1", "nombre": nombre, "perfume": nombre, "archivo": base["meta"].get("title") or nombre, "que": que, "dur": base["dur"],
                      "mini": mini(base["archivo"]), "partes": partes, "base": base["ver"],
                      "versiones": {x["ver"]: {"vid": x["vid"], "dur": x["dur"]} for x in V}}],
         "videos": videos}
    if A:   # lo que eligió la persona en la página se conserva; el pedido de proyecto nuevo queda hecho
        for k in ("grupo", "oculto", "modo", "estilo", "creado", "por", "crudosCarpeta"):
            if k in A and k not in E:
                E[k] = A[k]
        if isinstance(A.get("pedido"), dict):
            E["pedido"] = {**A["pedido"], "estado": "listo", "listo": time.strftime("%Y-%m-%dT%H:%M:%S")}
    felia.request("PUT", f"/api/escala/{tid}", E)
    print(f"✔ Ficha lista: {len(partes)} piezas ({', '.join(p['id'] for p in partes)}) y {len(videos)} versiones en el tablero «{nombre}»")
    print(f"  {felia.BASE}/escala (elegí «{nombre}»)")
    for p in partes:
        print(f"  {p['id']:7s} {p['d']:5.1f} s  {p['texto'][:90]}")


# ---------------------------------------------------------------- combinaciones: lo que ya existe y pedir nuevas
def combinaciones(E, tid):
    """Lo que ya está hecho o pedido en ese tablero: sus videos y la cola de «Renderizar con Claude» (sin los que fallaron)."""
    out = [{"piezas": v.get("receta") or [], "nombre": v.get("nombre") or v.get("code"), "donde": "tablero"} for v in E.get("videos") or []]
    for t in felia.request("GET", f"/api/escala/{tid}/render").get("trabajos") or []:
        if t.get("estado") != "error":
            out.append({"piezas": t.get("piezas") or [], "nombre": t.get("nombre"), "donde": t.get("estado")})
    return out


def ver(tid):
    felia.ensure_running()
    E = felia.request("GET", f"/api/escala/{tid}")
    f = E["fuentes"][0]
    vs = f.get("versiones") or {}
    print(f"Tablero «{E.get('nombre')}»" + (" · versiones " + ", ".join(f"{k} ({v['vid']})" for k, v in vs.items()) if vs else ""))
    for p in f.get("partes") or []:
        marcas = [m for m, ok in (("orgánico", p.get("organico")), ("clic", p.get("clic")), ("falta grabar", p.get("falta"))) if ok]
        print(f"  {p['id']:7s} {float(p.get('d') or 0):5.1f} s  {p.get('tipo', ''):7s} {p.get('texto', '')}" + (f"  [{', '.join(marcas)}]" if marcas else ""))
    print("\nYa hechas o pedidas:")
    for c in combinaciones(E, tid):
        print(f"  {c['donde']:13s} {','.join(c['piezas'])}  · {c['nombre']}")


def pedir(tid, piezas, nombre="", igual=False):
    """Manda una combinación a la cola, como el botón «Renderizar con Claude». Frena si ya existe tal cual."""
    felia.ensure_running()
    E = felia.request("GET", f"/api/escala/{tid}")
    hechas = combinaciones(E, tid)
    iguales = [c for c in hechas if c["piezas"] == piezas]
    parecidas = [c for c in hechas if c["piezas"] != piezas and sorted(c["piezas"]) == sorted(piezas)]
    if iguales and not igual:
        sys.exit(f"Esta combinación ya existe: «{iguales[0]['nombre']}» ({iguales[0]['donde']}). Si igual la querés, sumá --igual")
    if parecidas:
        print(f"⚠️  Parecida a «{parecidas[0]['nombre']}»: las mismas piezas en otro orden")
    t = felia.request("POST", f"/api/escala/{tid}/render", {"fuente": E["fuentes"][0]["id"], "piezas": piezas, **({"nombre": nombre} if nombre else {})})["trabajo"]
    print(f"✔ En la cola: «{t['nombre']}» ({t['estado']}). "
          + ("El ayudante la hace en un rato y aparece en Felia para revisar." if _vivo() else
             "El ayudante está apagado: prendelo con «escala.py ayudante prender», o hacela ya con «escala.py ayudante una»."))


# ---------------------------------------------------------------- el ayudante: hace los pedidos de «Renderizar con Claude»
def _de_version(g, p, ver=None):
    """De qué versión editada y en qué segundos sale una pieza: de la misma versión que la anterior si la tiene (menos saltos), o de la suya."""
    if not p.get("play"):
        raise RuntimeError(f"{p['id']} todavía no tiene una versión editada de donde cortarla")
    v = ver if ver in p["play"] else (p.get("ver") or next(iter(p["play"])))
    a, b = p["play"][v]
    return v, g["versiones"][v]["vid"], float(a), float(b)


def pasos_de(tid, E, t):
    """Cada paso de un pedido, en orden. Un corte: {n, id, texto, nota?, de?, deNombre?, vid, a, b}. Una escena nueva:
    {n, nuevo, d, texto, musica, sfx, nota?}. t = {"piezas": [...]} o un pedido de la cola (con «pasos» si tiene notas,
    escenas nuevas o partes de otro contenido). Una pieza de otro tablero en «piezas» va como «otro-tablero/C3»."""
    f = next((g for g in E["fuentes"] if g.get("id") == t.get("fuente")), E["fuentes"][0])
    partes = {p["id"]: p for p in f["partes"]}
    pasos = t.get("pasos") or [({"de": str(x).split("/")[0], "id": str(x).split("/")[1]} if "/" in str(x) else {"id": x}) for x in t.get("piezas") or []]
    falta = [x["id"] for x in pasos if not x.get("nuevo") and (not x.get("de") or x["de"] == tid) and x["id"] not in partes]
    if falta:
        raise RuntimeError(f"Estas piezas no están en la ficha: {', '.join(falta)}")
    otros, out, ver = {}, [], None
    for n, x in enumerate(pasos, 1):
        if x.get("nuevo"):
            out.append({"n": n, "nuevo": True, "d": float(x.get("d") or 0), "texto": x.get("texto") or "", "musica": bool(x.get("musica")),
                        "sfx": bool(x.get("sfx")), **({"nota": x["nota"]} if x.get("nota") else {})})
            ver = None
            continue
        if x.get("de") and x["de"] != tid:   # una parte importada de otro de tus contenidos
            if x["de"] not in otros:
                otros[x["de"]] = felia.request("GET", f"/api/escala/{x['de']}")
            B = otros[x["de"]]
            g = next((g for g in B.get("fuentes") or [] if g.get("id") == x.get("f")), (B.get("fuentes") or [None])[0])
            p = g and next((q for q in g.get("partes") or [] if q["id"] == x["id"]), None)
            if not p:
                raise RuntimeError(f"{x['id']} ya no está en «{B.get('nombre') or x['de']}»")
            _, vid, a, b = _de_version(g, p)
            ver = None
            out.append({"n": n, "id": x["id"], "texto": p.get("texto") or "", "de": x["de"], "deNombre": B.get("nombre") or x["de"],
                        "vid": vid, "a": a, "b": b, **({"nota": x["nota"]} if x.get("nota") else {})})
            continue
        p = partes[x["id"]]
        ver, vid, a, b = _de_version(f, p, ver)
        out.append({"n": n, "id": x["id"], "texto": p.get("texto") or "", "vid": vid, "a": a, "b": b, **({"nota": x["nota"]} if x.get("nota") else {})})
    return out


def tramos_de(pasos, archivos=None):
    """Lo que se une, en orden: un corte {arch, a, b} de una versión editada o un archivo entero {arch} (--pieza N=archivo).
    Devuelve (tramos, pasos de escenas nuevas que no tienen archivo)."""
    archivos = archivos or {}
    tramos, faltan = [], []
    for p in pasos:
        if p["n"] in archivos:
            tramos.append({"arch": archivos[p["n"]]})
        elif p.get("nuevo"):
            faltan.append(p)
        else:
            tramos.append({"arch": bajar_version(p["vid"]), "a": p["a"], "b": p["b"]})
    return tramos, faltan


def _tiene_audio(arch):
    r = subprocess.run([ff.ffprobe(), "-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0", arch],
                       capture_output=True, text=True)
    return bool(r.stdout.strip())


def render_receta(E, piezas, salida, tid=""):
    """Corta las piezas de las versiones ya editadas y las une (sin tocar nada más). Devuelve el video."""
    tramos, _ = tramos_de(pasos_de(tid or E.get("id") or "", E, {"piezas": piezas}))
    return unir(tramos, salida)


def unir(tramos, salida):
    """Une los tramos sin tocar nada más: cortes de versiones ya editadas y archivos enteros (escenas nuevas, piezas con su
    nota aplicada). Todo queda del tamaño y los cuadros por segundo del primer corte. Devuelve el video."""
    if not tramos:
        raise RuntimeError("El pedido no tiene piezas")
    entradas = list(dict.fromkeys(t["arch"] for t in tramos))
    base = next((t["arch"] for t in tramos if "a" in t), entradas[0])
    info = json.loads(subprocess.run([ff.ffprobe(), "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height,r_frame_rate",
                                      "-of", "json", base], capture_output=True, text=True, check=True).stdout)["streams"][0]
    W, Hh, fps = info["width"], info["height"], info["r_frame_rate"]
    cad, ent = [], ""
    for k, t in enumerate(tramos):
        i = entradas.index(t["arch"])
        if "a" in t:
            a, b = t["a"], t["b"]
            n = max(b - a - 0.015, 0)
            cad.append(f"[{i}:v]trim=start={a}:end={b},setpts=PTS-STARTPTS,scale={W}:{Hh}:force_original_aspect_ratio=decrease,"
                       f"pad={W}:{Hh}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps={fps}[v{k}]")
            cad.append(f"[{i}:a]atrim=start={a}:end={b},asetpts=PTS-STARTPTS,aresample=48000,afade=t=in:d=0.015,afade=t=out:st={n:.3f}:d=0.015[a{k}]")   # sin clics en las uniones
        else:   # un archivo entero
            d = ff.duration(t["arch"])
            cad.append(f"[{i}:v]setpts=PTS-STARTPTS,scale={W}:{Hh}:force_original_aspect_ratio=decrease,pad={W}:{Hh}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps={fps}[v{k}]")
            if _tiene_audio(t["arch"]):
                cad.append(f"[{i}:a]asetpts=PTS-STARTPTS,aresample=48000,afade=t=in:d=0.015,afade=t=out:st={max(d - 0.015, 0):.3f}:d=0.015[a{k}]")
            else:
                cad.append(f"anullsrc=r=48000:cl=stereo,atrim=duration={d:.3f}[a{k}]")   # sin sonido: silencio del mismo largo
        ent += f"[v{k}][a{k}]"
    cad.append(f"{ent}concat=n={len(tramos)}:v=1:a=1[v][a]")
    cmd = [ff.ffmpeg(), "-v", "error", "-y"]
    for e in entradas:
        cmd += ["-i", e]
    cmd += ["-filter_complex", ";".join(cad), "-map", "[v]", "-map", "[a]", "-c:v", "libx264", "-crf", "18", "-preset", "medium",
            "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", salida]
    r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if r.returncode:
        raise RuntimeError("ffmpeg falló: " + r.stderr[-500:])
    return salida


def _carpeta_trabajo():
    c = felia.work_folder()
    return c if c and os.path.isdir(c) else os.path.join(ff.KIT_DIR, "escala")


def _carpeta_salida(E, tid):
    """Dónde quedan los videos que hace el ayudante: en tu carpeta, en 3 Editados/<nombre del tablero>."""
    if os.environ.get("EIA_ESCALA_SALIDA"):   # la prueba completa del kit usa su propia carpeta
        return os.environ["EIA_ESCALA_SALIDA"]
    return os.path.join(_carpeta_trabajo(), "3 Editados", E.get("nombre") or tid)


def _nombre_archivo(t):
    import unicodedata
    s = unicodedata.normalize("NFD", t.get("nombre") or "variante")
    s = re.sub(r"[^a-zA-Z0-9]+", "_", "".join(c for c in s if unicodedata.category(c) != "Mn")).strip("_").lower()[:60] or "variante"
    return s


def _chat(link="", nombre=""):
    """El chat de Claude que hace el pedido (Felia lo muestra como «Ir al chat»): {link, nombre} o None."""
    link, nombre = (link or "").strip(), " ".join((nombre or "").split())[:80]
    return {**({"link": link} if link else {}), **({"nombre": nombre} if nombre else {})} or None


def hacer_trabajo(tid, E, t, motor=MOTOR, archivos=None, chat=None, video=None):
    """Un pedido de la cola: lo toma, lo renderiza, lo sube a Felia y lo marca listo. Si falla, el ayudante deja el error en la
    tarjeta; si lo estaba haciendo Claude, el pedido vuelve a «Espera a Claude» y el error se muestra acá.
    Con video (un archivo ya terminado, por ejemplo editado con un estilo) no corta nada: sube ese."""
    base = f"/api/escala/{tid}/render/{t['id']}"
    try:
        felia.request("POST", base + "/tomar", {"motor": motor, **({"chat": chat} if chat else {})})
    except SystemExit as x:
        if motor != MOTOR:
            raise
        return False   # lo tomó otro (o ya no está)
    try:
        if video:
            salida = video
        else:
            carpeta = _carpeta_salida(E, tid)
            os.makedirs(carpeta, exist_ok=True)
            n = 1
            while os.path.exists(os.path.join(carpeta, f"{_nombre_archivo(t)}_v{n}.mp4")):
                n += 1
            tramos, faltan = tramos_de(pasos_de(tid, E, t), archivos)
            if faltan:
                raise RuntimeError("Faltan las escenas nuevas de los pasos " + ", ".join(str(p["n"]) for p in faltan))
            salida = unir(tramos, os.path.join(carpeta, f"{_nombre_archivo(t)}_v{n}.mp4"))
        subprocess.run([sys.executable, os.path.join(H, "transcribir.py"), salida], capture_output=True)
        fr = subprocess.run([ff.ffprobe(), "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=r_frame_rate", "-of", "csv=p=0", salida],
                            capture_output=True, text=True).stdout.strip() or "30/1"
        from fractions import Fraction
        fps = round(float(Fraction(fr))) if re.fullmatch(r"\d+(/\d+)?", fr) else 30
        cmd = [sys.executable, os.path.join(H, "felia.py"), "subir", salida, "--titulo", t.get("nombre") or "Variante",
               "--estado", "revisar", "--fps", str(fps)]
        if E.get("carpetaNombre"):
            cmd += ["--carpeta", E["carpetaNombre"]]
        skill = t.get("estilo") or E.get("skill")   # con estilo, el feedback de ese video le enseña a esa skill
        if skill and skill in felia.all_skills():
            cmd += ["--skill", skill]
        if t.get("codigo"):
            cmd += ["--codigo", t["codigo"]]
        words = os.path.splitext(salida)[0] + ".words.json"
        if os.path.exists(words):
            cmd += ["--transcripcion", words]
        r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")
        if r.returncode:
            raise RuntimeError((r.stdout + r.stderr).strip()[-300:] or "no se pudo subir a Felia")
        vid = json.loads(r.stdout.strip().splitlines()[-1])["vid"]
        felia.request("POST", base + "/listo", {"vid": vid})
        print(f"✔ {t.get('nombre')} → {felia.BASE}/v/{vid} ({salida})", flush=True)
        return True
    except BaseException as x:
        motivo = str(x.args[0] if isinstance(x, SystemExit) and x.args else x)[:280]
        try:
            if motor == MOTOR:
                felia.request("POST", base + "/error", {"error": motivo})
            else:   # lo hacía Claude: vuelve a esperar, y Claude ve el error y lo arregla
                felia.request("POST", base + "/reintentar", {})
        except BaseException:
            pass
        print(f"✗ {t.get('nombre')}: {motivo}", flush=True)
        return False


def _hace(iso):
    """Cuántos segundos pasaron desde esa fecha de Felia (ISO); mucho si no se entiende."""
    import time
    from datetime import datetime
    try:
        return time.time() - datetime.fromisoformat(str(iso).replace("Z", "+00:00")).timestamp()
    except Exception:
        return 1e9


def _solo_cortar_y_unir(E, t):
    """Lo que hace el ayudante solo: piezas de este mismo tablero, sin notas, sin escenas nuevas ni partes de otro contenido."""
    return E.get("armador") and not t.get("aMano") and not t.get("pasos") and not any("/" in str(x) or x == "NUEVA" for x in t.get("piezas") or [])


def una_vuelta():
    """Busca en todos los tableros con armador los pedidos pendientes (el más viejo primero) y hace uno. True si hizo algo.
    Nada queda colgado: un render del ayudante que se cortó a la mitad vuelve a la cola, y lo que el ayudante no sabe hacer
    pasa a «Espera a Claude»."""
    if not felia.is_running():
        return False
    for b in felia.request("GET", "/api/escala"):
        cola = felia.request("GET", f"/api/escala/{b['id']}/render").get("trabajos") or []
        if not any(t.get("estado") in ("pendiente", "renderizando") for t in cola):
            continue
        E = felia.request("GET", f"/api/escala/{b['id']}")
        base = f"/api/escala/{b['id']}/render/"
        for t in cola:   # se apagó la compu o se cerró Felia mientras renderizaba: vuelve a la cola
            if t.get("estado") == "renderizando" and t.get("motor") == MOTOR and _hace(t.get("tomado")) > COLGADO_MIN * 60:
                try:
                    felia.request("POST", base + t["id"] + "/reintentar", {})
                    t["estado"] = "aclaude" if t.get("aMano") else "pendiente"
                except SystemExit:
                    pass
        for t in sorted((t for t in cola if t.get("estado") == "pendiente"), key=lambda t: t.get("creado") or ""):
            if not _solo_cortar_y_unir(E, t):
                try:
                    felia.request("POST", base + t["id"] + "/aclaude", {"motivo": "el ayudante solo corta y une piezas de este mismo contenido"})
                except SystemExit:
                    pass
                continue
            if hacer_trabajo(b["id"], E, t):
                return True
    return False


ESTADOS_COLA = {"aclaude": "espera a Claude", "pendiente": "pendiente", "renderizando": "renderizando", "error": "falló"}


def _pedido(tid, jid):
    t = next((x for x in felia.request("GET", f"/api/escala/{tid}/render").get("trabajos") or [] if x.get("id") == jid), None)
    if not t:
        sys.exit(f"El pedido {jid} ya no está en la cola de «{tid}». Mirá los que hay con: escala.py cola")
    return t


def cola():
    """Lo que falta hacer, de todos los tableros."""
    felia.ensure_running()
    hay = 0
    for b in felia.request("GET", "/api/escala"):
        for t in sorted(felia.request("GET", f"/api/escala/{b['id']}/render").get("trabajos") or [], key=lambda t: t.get("creado") or ""):
            if t.get("estado") not in ESTADOS_COLA:
                continue
            hay += 1
            extra = f"  [tiene {', '.join(t['aMano'])}]" if t.get("aMano") else ""
            extra += f"  [{t['error']}]" if t.get("estado") == "error" and t.get("error") else ""
            print(f"  {b['id']:22s} {t['id']:14s} {ESTADOS_COLA[t['estado']]:16s} {t.get('nombre')}{extra}")
    print("No hay pedidos esperando." if not hay else "\nPara ver uno: escala.py pedido <tablero> <id> · para hacerlo: escala.py hacer <tablero> <id>")
    print("Render automático: " + ("prendido (hace solo los pedidos simples)" if _vivo() else "apagado (para prenderlo: escala.py ayudante prender)"))


def pedido(tid, jid):
    """El detalle de un pedido, para hacerlo: cada paso con su texto, su nota y de dónde sale."""
    felia.ensure_running()
    E, t = felia.request("GET", f"/api/escala/{tid}"), _pedido(tid, jid)
    print(f"Pedido {jid} · «{t.get('nombre')}» · {ESTADOS_COLA.get(t.get('estado'), t.get('estado'))}" + (f" · tiene {', '.join(t['aMano'])}" if t.get("aMano") else ""))
    for p in pasos_de(tid, E, t):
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
    print(f"\nCómo se hace (primero tomalo: escala.py tomar {tid} {jid} --chat \"<link de este chat>\" --nombre \"<título de este chat>\"):\n"
          "  · un paso con nota: cortá esa pieza (escala.py cortar <tablero> <id> <N> --salida pieza.mp4), aplicale la nota y pasala con --pieza N=pieza.mp4\n"
          "  · una escena nueva: armala del largo pedido (con música o efectos si lo pide) y pasala con --pieza N=escena.mp4")
    if t.get("estilo"):
        print(f"  · con estilo: escala.py unir {tid} {jid} --salida base.mp4 [--pieza N=archivo …] te deja la base cortada y unida.\n"
              f"    Editala con la skill {t['estilo']} y subí el resultado: escala.py hacer {tid} {jid} --video final.mp4 --chat … --nombre …")
    else:
        print(f"  · después: escala.py hacer {tid} {jid} --pieza N=archivo … --chat … --nombre …  (corta y une el resto, lo sube a Felia y marca el pedido listo)")


def cortar(tid, jid, n, salida):
    """Deja un paso de un pedido como archivo (de su versión editada), para aplicarle la nota."""
    felia.ensure_running()
    E, t = felia.request("GET", f"/api/escala/{tid}"), _pedido(tid, jid)
    ps = pasos_de(tid, E, t)
    if not 1 <= n <= len(ps):
        sys.exit(f"El pedido tiene {len(ps)} pasos: elegí uno del 1 al {len(ps)}")
    if ps[n - 1].get("nuevo"):
        sys.exit(f"El paso {n} es una escena nueva: no sale de ninguna versión, la armás vos")
    tramos, _ = tramos_de([ps[n - 1]])
    print("✔ " + unir(tramos, salida))


def tomar(tid, jid, chat=None):
    """Claude toma un pedido antes de empezar: la página dice que lo está haciendo, con «Ir al chat que lo hace»."""
    felia.ensure_running()
    t = _pedido(tid, jid)
    if t.get("vid") or t.get("estado") in ("revisar", "listo"):
        sys.exit(f"Ese pedido ya está hecho: {felia.BASE}/v/{t.get('vid')}")
    if t.get("estado") == "renderizando" and t.get("motor") == MOTOR and _hace(t.get("tomado")) < COLGADO_MIN * 60:
        sys.exit("Lo está haciendo el render automático en este momento: en un minuto aparece en Felia para revisar.")
    if t.get("estado") in ("renderizando", "error"):   # lo tenía otro chat, se cortó o falló: vuelve a la cola para tomarlo
        felia.request("POST", f"/api/escala/{tid}/render/{jid}/reintentar", {})
    felia.request("POST", f"/api/escala/{tid}/render/{jid}/tomar", {"motor": "Claude", **({"chat": chat} if chat else {})})
    print(f"✔ Tomado: «{t.get('nombre')}». En Felia dice que lo está haciendo Claude" + (" (con «Ir al chat que lo hace»)." if chat and chat.get("link") else "."))


def unir_pedido(tid, jid, salida, archivos):
    """Corta y une todos los pasos de un pedido en un archivo, sin subir nada: la base para editarla con un estilo."""
    felia.ensure_running()
    E, t = felia.request("GET", f"/api/escala/{tid}"), _pedido(tid, jid)
    tramos, faltan = tramos_de(pasos_de(tid, E, t), archivos)
    if faltan:
        sys.exit("Primero armá las escenas nuevas y pasalas con --pieza N=archivo.mp4: pasos " + ", ".join(str(p["n"]) for p in faltan))
    print("✔ " + unir(tramos, salida))
    if t.get("estilo"):
        print(f"  Ahora editalo con la skill {t['estilo']} y subilo con: escala.py hacer {tid} {jid} --video <el final>.mp4")


def hacer(tid, jid, archivos, chat=None, video=None):
    """Claude hace un pedido de la cola (los de «Espera a Claude» o uno simple con el ayudante apagado)."""
    felia.ensure_running()
    E, t = felia.request("GET", f"/api/escala/{tid}"), _pedido(tid, jid)
    if t.get("vid") or t.get("estado") in ("revisar", "listo"):
        sys.exit(f"Ese pedido ya está hecho: {felia.BASE}/v/{t.get('vid')}")
    if video and not os.path.isfile(video):
        sys.exit(f"--video: no encuentro {video}")
    ps = pasos_de(tid, E, t)
    for n, ruta in archivos.items():
        if not 1 <= n <= len(ps):
            sys.exit(f"--pieza {n}: el pedido tiene {len(ps)} pasos")
        if not os.path.isfile(ruta):
            sys.exit(f"--pieza {n}: no encuentro {ruta}")
    faltan = [] if video else [p for p in ps if p.get("nuevo") and p["n"] not in archivos]
    if faltan:   # antes de tocar nada
        sys.exit("Primero armá las escenas nuevas y pasalas con --pieza N=archivo.mp4:\n"
                 + "\n".join(f"  paso {p['n']} ({p['d']:.1f} s, música: {'sí' if p['musica'] else 'no'}, efectos: {'sí' if p['sfx'] else 'no'}): {p['texto']}" for p in faltan))
    if t.get("estado") == "renderizando" and t.get("motor") == MOTOR and _hace(t.get("tomado")) < COLGADO_MIN * 60:
        sys.exit("Lo está haciendo el render automático en este momento: en un minuto aparece en Felia para revisar.")
    if t.get("estilo") and not video:   # sin editar no es lo que pidió: antes de tocar nada
        sys.exit(f"Este pedido es «Editado · {t['estilo']}»: armá la base con escala.py unir {tid} {jid} --salida base.mp4, "
                 f"editala con la skill {t['estilo']} y subila con escala.py hacer {tid} {jid} --video final.mp4")
    chat = chat or t.get("chat")   # si lo tomó este chat con «tomar», sigue diciendo «Ir al chat que lo hace»
    if t.get("estado") in ("renderizando", "error"):   # se cortó, falló o lo tomó Claude antes: vuelve a la cola para tomarlo
        felia.request("POST", f"/api/escala/{tid}/render/{jid}/reintentar", {})
    sin_nota = [] if video else [str(p["n"]) for p in ps if p.get("nota") and p["n"] not in archivos]
    if sin_nota:
        print(f"⚠️  Los pasos {', '.join(sin_nota)} tienen nota y van tal cual: si la nota pide un cambio, aplicalo y pasalo con --pieza.")
    if not hacer_trabajo(tid, E, t, motor="Claude", archivos=archivos, chat=chat, video=video):
        sys.exit(1)


# ---------------------------------------------------------------- v2.7: proyectos nuevos desde la página y «Claude atento»
MODOS = {"cortes": "Crudo cortado (solo cortes)", "estilo": "Editado con un estilo"}


def _tablero(tid):
    """El tablero si existe (sin cortar el programa si no está)."""
    req = urllib.request.Request(felia.BASE + f"/api/escala/{tid}", headers={"authorization": "Bearer local"})
    try:
        with felia._local.open(req, timeout=60) as r:
            return json.loads(r.read() or b"null")
    except Exception:
        return None


def _nombre_carpeta(fid):
    return next((x.get("name") for x in felia.request("GET", "/api/folders") if x.get("id") == fid), "") if fid else ""


def bajar(vid, destino=""):
    """Un video de Felia (por ejemplo, un crudo cargado en la página) a un archivo de tu compu."""
    felia.ensure_running()
    m = re.search(r"([a-f0-9]{10})", vid or "")
    if not m:
        sys.exit("Pasame el id del video de Felia (10 letras y números, está en su link)")
    p = bajar_version(m.group(1))
    if destino:
        import shutil
        os.makedirs(os.path.dirname(os.path.abspath(destino)), exist_ok=True)
        shutil.copyfile(p, destino)
        p = os.path.abspath(destino)
    print(f"✔ {p}")


def proyectos():
    """Los proyectos nuevos de la página que esperan a Claude, con todo lo que hace falta para armarlos."""
    felia.ensure_running()
    lista = [b for b in felia.request("GET", "/api/escala") if b.get("pedido") in ("aclaude", "esperando", "subiendo")]
    if not lista:
        print("No hay proyectos nuevos esperando a Claude.")
        return
    estilos = {e.get("v"): e.get("n") for e in (felia.request("GET", "/api/estilos").get("estilos") or [])}
    for b in sorted(lista, key=lambda b: b.get("creado") or ""):
        if b["pedido"] != "aclaude":
            print(f"· «{b.get('nombre')}» ({b['id']}): todavía no está listo para vos "
                  + ("(se están subiendo los crudos)." if b["pedido"] == "subiendo" else "(falta que elija en la página si va «Crudo cortado» o «Editado» con un estilo)."))
            continue
        E = felia.request("GET", f"/api/escala/{b['id']}")
        P = E.get("pedido") or {}
        carpeta = _nombre_carpeta(E.get("carpeta"))
        print(f"\n▸ Proyecto «{E.get('nombre')}» · tablero {E['id']}")
        if E.get("modo") == "estilo" and E.get("estilo"):
            print(f"  Cómo: Editado · {estilos.get(E['estilo'], E['estilo'])} → cada video se edita con la skill {E['estilo']}.")
        else:
            print("  Cómo: Crudo cortado → solo cortes: cada toma tal cual se grabó, sin zoom, sin subtítulos ni retoques.")
        crudos = list(P.get("crudos") or [])
        if not crudos and P.get("desde") == "carpeta" and E.get("carpeta"):   # vino de una carpeta de la biblioteca: sus videos son los crudos
            crudos = [v["vid"] for v in felia.request("GET", "/api/videos") if v.get("folder") == E["carpeta"]]
        for v in crudos:
            meta = felia.request("GET", f"/api/meta/{v}")
            print(f"  Crudo: «{meta.get('title')}» ({v}, {round(meta.get('duration') or 0)} s) → escala.py bajar {v}")
        if P.get("ruta"):
            print(f"  Crudo en tu compu (pesaba mucho para subirlo): {P['ruta']}")
        g = P.get("guion") or {}
        if g:
            print(f"  Guion «{g.get('titulo')}» (lo grabó leyendo):")
            for x in g.get("lineas") or []:
                print(f"    - {x}")
            for i, x in enumerate(g.get("ganchos") or [], 1):
                print(f"    Gancho extra {i}: {x}")
        print(f"  Carpeta de Felia para los videos: «{carpeta}»")
    print("\nCómo se arma cada uno (skill contenido-a-escala, «Proyectos nuevos de la página»):\n"
          "  1. Bajá y transcribí cada crudo (escala.py bajar <id> y transcribir.py).\n"
          "  2. Elegí la MEJOR TOMA de cada parte, en el orden del guion: cada gancho (H1, H2…), cada línea del cuerpo (C1…),\n"
          "     la oferta (O1…) y cada cierre (CTA1…). Si un gancho se grabó 5 veces, queda solo la mejor. Anotalas en un piezas.json.\n"
          "  3. escala.py cortado <tablero> piezas.json → corta y une esas tomas en orden (solo cortes: el crudo cortado), lo sube\n"
          "     a Felia y arma la ficha. Con «Crudo cortado» termina ahí: las variantes las arma la persona en el armador.\n"
          "     Con «Editado», además deja en la cola un video por gancho con ese estilo: hacelos con escala.py cola.")


def _ruta_pieza(x, carpeta_json):
    """La toma de una pieza: un archivo de tu compu (relativo al piezas.json) o un video de Felia ("vid")."""
    if x.get("vid"):
        return bajar_version(re.search(r"([a-f0-9]{10})", str(x["vid"])).group(1))
    r = os.path.expanduser(str(x.get("archivo") or ""))
    r = r if os.path.isabs(r) else os.path.join(carpeta_json, r)
    if not os.path.isfile(r):
        sys.exit(f"{x.get('id')}: no encuentro el crudo {r}")
    return r


def cortado(tid, ruta_json):
    """El crudo cortado de un proyecto: la mejor toma de cada parte, en orden y solo con cortes. Lo sube a Felia, arma la ficha
    (la pila de la izquierda, con armador) y marca el pedido listo. Con «Editado», deja en la cola un video por gancho."""
    import time
    felia.ensure_running()
    A = _tablero(tid)
    if not A:
        sys.exit(f"No existe el tablero «{tid}». Mirá los proyectos con: escala.py proyectos")
    J = json.load(open(ruta_json, encoding="utf-8"))
    ps = J.get("piezas") if isinstance(J, dict) else J
    if not ps:
        sys.exit("piezas.json no tiene piezas: va {\"piezas\": [{\"id\": \"H1\", \"tipo\": \"hook\", \"archivo\": …, \"t\": [a, b], \"texto\": …}, …]}")
    ids = [str(x.get("id") or "") for x in ps]
    mal = [i for i in ids if not re.fullmatch(r"[A-Z]{1,4}\d{0,3}", i)]
    if mal or len(set(ids)) != len(ids):
        sys.exit("Cada pieza necesita un id único, como H1, H2, C1, O1, CTA1" + (f" (revisá: {', '.join(mal)})" if mal else " (hay ids repetidos)"))
    for x in ps:
        if x.get("tipo") not in TIPOS:
            sys.exit(f"{x['id']}: el tipo tiene que ser uno de {', '.join(sorted(TIPOS))}")
        t = x.get("t") or []
        if len(t) != 2 or not 0 <= float(t[0]) < float(t[1]):
            sys.exit(f"{x['id']}: «t» va como [desde, hasta] en segundos del crudo")
    if not any(x["tipo"] == "hook" for x in ps):
        sys.exit("Falta al menos un gancho (tipo hook)")
    carpeta_json = os.path.dirname(os.path.abspath(ruta_json))
    tramos = [{"arch": _ruta_pieza(x, carpeta_json), "a": float(x["t"][0]), "b": float(x["t"][1])} for x in ps]
    for x, tr in zip(ps, tramos):
        d = ff.duration(tr["arch"])
        if tr["b"] > d + 0.05:
            sys.exit(f"{x['id']}: termina en {tr['b']:.2f} s y ese crudo dura {d:.2f} s")
    nombre = A.get("nombre") or tid
    carpeta = _carpeta_salida(A, tid)
    os.makedirs(carpeta, exist_ok=True)
    n = 1
    while os.path.exists(os.path.join(carpeta, f"crudo_cortado_v{n}.mp4")):
        n += 1
    salida = os.path.join(carpeta, f"crudo_cortado_v{n}.mp4")
    print(f"▸ Cortando y uniendo {len(ps)} tomas (solo cortes)…", flush=True)
    unir(tramos, salida)
    subprocess.run([sys.executable, os.path.join(H, "transcribir.py"), salida], capture_output=True)
    carpeta_nombre = _nombre_carpeta(A.get("carpeta")) or nombre
    cmd = [sys.executable, os.path.join(H, "felia.py"), "subir", salida, "--titulo", f"{nombre} · crudo cortado", "--carpeta", carpeta_nombre, "--estado", "revisar"]
    words = os.path.splitext(salida)[0] + ".words.json"
    if os.path.exists(words):
        cmd += ["--transcripcion", words]
    r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if r.returncode:
        sys.exit("No se pudo subir el crudo cortado a Felia: " + (r.stdout + r.stderr).strip()[-300:])
    vid = json.loads(r.stdout.strip().splitlines()[-1])["vid"]
    dur = round(ff.duration(salida), 3)
    partes, pos = [], 0.0
    for k, x in enumerate(ps):
        d = float(x["t"][1]) - float(x["t"][0])
        a, b = round(pos, 3), round(min(pos + d, dur), 3)
        pos += d
        texto = " ".join(str(x.get("texto") or "").split())
        partes.append({"id": x["id"], "tipo": x["tipo"], "t": [a, b], "d": round(b - a, 3), "texto": texto, "n": k, "play": {"A": [a, b]},
                       "donde": f"{_mm(a)}–{_mm(b)} del crudo cortado",
                       **({"nota": x["nota"]} if x.get("nota") else {}),
                       **({"organico": True} if x["tipo"] in ("cta", "ext", "rmk") and re.search(r"coment", texto, re.I) else {}),
                       **({"clic": True} if x["tipo"] in ("cta", "ext", "rmk") and re.search(r"clic|click|link", texto, re.I) else {})})
    E = {k: A[k] for k in ("id", "nombre", "carpeta", "grupo", "oculto", "modo", "estilo", "creado", "por", "crudosCarpeta", "campana") if k in A}
    hooks = [p for p in partes if p["tipo"] == "hook"]
    E.update({"id": tid, "nombre": nombre, "campana": A.get("campana") or "Reel", "creadora": "", "quien": "Grabó", "carpetaNombre": carpeta_nombre,
              "skill": A.get("estilo") or "", "imagenes": False, "armador": True, "actualizado": time.strftime("%Y-%m-%d"),
              "resumen": (f"El crudo cortado de \"{nombre}\": {len(hooks)} ganchos y {len(partes) - len(hooks)} partes más, con la mejor toma de cada una, "
                          "en orden. Arrastrá piezas al armador, tocá \"Ver cómo queda\" y, si te gusta, \"Renderizar con Claude\"."),
              "grupos": [{"id": "completo", "nombre": "Tu crudo cortado", "largo": "La mejor toma de cada parte", "donde": "Reels y Trial Reels",
                          "como": "De acá salen todas las piezas para armar variantes."}],
              "fuentes": [{"id": "f1", "nombre": nombre, "perfume": nombre, "archivo": f"{nombre} · crudo cortado", "que": "Reel", "dur": dur,
                           "mini": mini(salida), "partes": partes, "base": "A", "versiones": {"A": {"vid": vid, "dur": dur}}, "cortado": vid}],
              "videos": []})
    if isinstance(A.get("pedido"), dict):
        E["pedido"] = {**A["pedido"], "estado": "listo", "listo": time.strftime("%Y-%m-%dT%H:%M:%S")}
    felia.request("PUT", f"/api/escala/{tid}", E)
    print(f"✔ Crudo cortado: {salida}\n  En Felia: {felia.BASE}/v/{vid} · la ficha quedó en {felia.BASE}/escala (proyecto «{nombre}»)")
    for p in partes:
        print(f"  {p['id']:5s} {p['d']:5.1f} s  {p['texto'][:90]}")
    if A.get("modo") == "estilo" and A.get("estilo"):   # «Editado»: además, un video por gancho con ese estilo
        medio = [p["id"] for p in partes if p["tipo"] in ("cuerpo", "oferta")]
        cierre = next((p["id"] for p in partes if p["tipo"] == "cta"), None)
        lote = [{"piezas": [h["id"], *medio, *([cierre] if cierre else [])], "nombre": f"{nombre} · gancho {h['id'][1:] or h['id']}"} for h in hooks]
        d = felia.request("POST", f"/api/escala/{tid}/render", {"fuente": "f1", "estilo": A["estilo"], "lote": lote[:30]})
        print(f"\n▸ «Editado · {A['estilo']}»: {d.get('creados', 0)} pedidos en la cola, uno por gancho. Hacé cada uno con la skill {A['estilo']}:\n"
              f"  escala.py cola · escala.py tomar … · escala.py unir … --salida base.mp4 · editala · escala.py hacer … --video final.mp4")


def atento(desde=0, chat=None, horas=12.0):
    """«Claude atento»: pregunta a Felia cada unos segundos si hay algo para Claude. Cuando hay, lo imprime y termina (código 0)."""
    import time
    felia.ensure_running()
    desde = desde or int(time.time() * 1000)
    fin = time.time() + horas * 3600
    print(f"Atento: esperando cambios en Felia (desde {desde}). Mientras espera no gasta nada.", flush=True)
    while time.time() < fin:
        q = urllib.parse.urlencode({"desde": desde, **({"chat": chat["link"]} if chat and chat.get("link") else {}), **({"nombre": chat["nombre"]} if chat and chat.get("nombre") else {})})
        req = urllib.request.Request(felia.BASE + "/api/atento/escuchar?" + q, headers={"authorization": "Bearer local"})
        try:
            with felia._local.open(req, timeout=25) as r:
                cuerpo = r.read().decode("utf-8", "replace").strip()
        except Exception:   # Felia cerrada o reiniciándose: vuelve a probar
            time.sleep(30)
            continue
        linea = (cuerpo.splitlines() or [""])[0].split()
        if linea and linea[0] == "cambios":
            print(cuerpo, flush=True)
            hasta = linea[1] if len(linea) > 1 and linea[1].isdigit() else str(desde)
            extra = "".join(f' --{a} "{(chat or {})[k]}"' for k, a in (("link", "chat"), ("nombre", "nombre")) if (chat or {}).get(k))
            print(f"\nPara volver a escuchar (de fondo): {sys.executable} {os.path.abspath(__file__)} atento {hasta}{extra}", flush=True)
            sys.exit(0)
        if linea and linea[0] in ("esperar", "dormir"):
            time.sleep(max(5, min(120, int(linea[1]) if len(linea) > 1 and linea[1].isdigit() else 15)))
            continue
        time.sleep(30)
    print(f"Sin cambios en {horas:g} h: si seguís trabajando, volvé a lanzar el escucha con {desde}.")


def _vivo(pid=None):
    """Vivo = su archivo tiene un latido de hace menos de 45 s (el ayudante lo toca cada 15 s, también mientras renderiza)."""
    import time
    try:
        return time.time() - os.path.getmtime(AYUDANTE_PID) < 45
    except OSError:
        return False


def ayudante(accion):
    import time
    os.makedirs(os.path.dirname(AYUDANTE), exist_ok=True)
    if accion == "bucle":   # lo que corre en segundo plano: mira Felia cada 10 s
        import threading

        def latido():
            while True:
                with open(AYUDANTE_PID, "w") as f:
                    f.write(str(os.getpid()))
                _avisar_a_felia(True)   # la página sabe que estás prendido (si no avisa, muestra los pedidos como «Espera a Claude»)
                time.sleep(15)
        threading.Thread(target=latido, daemon=True).start()
        while True:
            try:
                if not una_vuelta():
                    time.sleep(10)
            except BaseException as x:
                if isinstance(x, KeyboardInterrupt):
                    raise
                time.sleep(20)   # Felia apagada o reiniciándose: se vuelve a mirar en un rato
    if accion == "una":
        felia.ensure_running()
        print("✔ Hice un pedido" if una_vuelta() else "No hay pedidos pendientes")
        return
    if accion == "prender":
        with open(AYUDANTE, "w", encoding="utf-8") as f:
            json.dump({"activo": True}, f)
        felia.ensure_running()
        if not _vivo():
            lanzar_ayudante()
        print("✔ El render automático está prendido: cada vez que toques \"Renderizar con Claude\" en Contenido a escala, hace el video solo y lo sube a Felia para revisar.")
        print("  Se prende solo con Felia. Para apagarlo: escala.py ayudante apagar")
        return
    if accion == "apagar":
        with open(AYUDANTE, "w", encoding="utf-8") as f:
            json.dump({"activo": False}, f)
        stop_helper()
        print("✔ Render automático apagado. Los pedidos quedan esperando en la cola.")
        return
    activo = json.load(open(AYUDANTE, encoding="utf-8")).get("activo") if os.path.exists(AYUDANTE) else False
    print(("PRENDIDO" if _vivo() else "CAIDO (se prende solo con Felia)") if activo else "APAGADO (para prenderlo: escala.py ayudante prender)")


def lanzar_ayudante():
    log = open(AYUDANTE_LOG, "ab")
    cmd = [sys.executable, os.path.abspath(__file__), "ayudante", "bucle"]
    kw = dict(cwd=os.path.dirname(AYUDANTE), stdin=subprocess.DEVNULL, stdout=log, stderr=log, env=ff.environment())
    if ff.IS_WINDOWS:
        sin_ventana = subprocess.CREATE_NO_WINDOW | subprocess.CREATE_NEW_PROCESS_GROUP
        try:
            p = subprocess.Popen(cmd, creationflags=sin_ventana | subprocess.CREATE_BREAKAWAY_FROM_JOB, **kw)
        except OSError:
            p = subprocess.Popen(cmd, creationflags=sin_ventana, **kw)
    else:
        p = subprocess.Popen(cmd, start_new_session=True, **kw)
    with open(AYUDANTE_PID, "w") as f:
        f.write(str(p.pid))   # recién lanzado: cuenta como vivo hasta su primer latido


def stop_helper():
    import signal
    try:
        pid = int(open(AYUDANTE_PID).read().strip())
    except (OSError, ValueError):
        pid = 0
    if pid and _vivo():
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
    if os.path.exists(AYUDANTE_PID):
        os.remove(AYUDANTE_PID)
    _avisar_a_felia(False)


def _avisar_a_felia(vivo):
    """Le dice a Felia si el ayudante está prendido (cada 15 s) o si se apagó. Corto y sin errores: si Felia no está, no pasa nada."""
    import urllib.request
    try:
        req = urllib.request.Request(felia.BASE + "/api/ayudante-escala", data=json.dumps({} if vivo else {"vivo": False}).encode(), method="POST")
        req.add_header("content-type", "application/json")
        req.add_header("authorization", "Bearer local")
        felia._local.open(req, timeout=3).read()
    except Exception:
        pass


def start_helper_if_enabled():
    """Si lo dejaste prendido, el ayudante arranca junto con Felia (lo llama felia.py)."""
    try:
        activo = json.load(open(AYUDANTE, encoding="utf-8")).get("activo") if os.path.exists(AYUDANTE) else False
        if activo and not _vivo():
            lanzar_ayudante()
    except Exception:
        pass


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sp = ap.add_subparsers(dest="cmd", required=True)
    a1 = sp.add_parser("subir")
    a1.add_argument("plan")
    a2 = sp.add_parser("armar")
    a2.add_argument("plan")
    a2.add_argument("codigo")
    a2.add_argument("--salida", required=True)
    a2.add_argument("--ganador", default="")
    a3 = sp.add_parser("borrar")
    a3.add_argument("id")
    a4 = sp.add_parser("ficha")
    a4.add_argument("vids", nargs="+")
    a4.add_argument("--id", required=True)
    a4.add_argument("--nombre", required=True)
    a4.add_argument("--carpeta", default="")
    a4.add_argument("--que", default="Reel")
    a4.add_argument("--guion", default="", help="id del guion de la página Guiones del que salieron las versiones")
    a5 = sp.add_parser("ayudante")
    a5.add_argument("accion", nargs="?", default="estado", choices=["prender", "apagar", "estado", "una", "bucle"])
    a7 = sp.add_parser("ver")
    a7.add_argument("tablero")
    a8 = sp.add_parser("pedir")
    a8.add_argument("tablero")
    a8.add_argument("piezas")
    a8.add_argument("--nombre", default="")
    a8.add_argument("--igual", action="store_true")
    a6 = sp.add_parser("render")
    a6.add_argument("tablero")
    a6.add_argument("piezas")
    a6.add_argument("--salida", required=True)
    sp.add_parser("cola")
    a9 = sp.add_parser("pedido")
    a9.add_argument("tablero")
    a9.add_argument("id")
    a10 = sp.add_parser("cortar")
    a10.add_argument("tablero")
    a10.add_argument("id")
    a10.add_argument("paso", type=int)
    a10.add_argument("--salida", required=True)
    a11 = sp.add_parser("hacer")
    a11.add_argument("tablero")
    a11.add_argument("id")
    a11.add_argument("--pieza", action="append", default=[], help="N=archivo.mp4: el paso N es ese archivo (escena nueva o pieza con su nota aplicada)")
    a11.add_argument("--video", default="", help="el video ya terminado (por ejemplo, editado con el estilo): se sube tal cual")
    a12 = sp.add_parser("tomar")
    a12.add_argument("tablero")
    a12.add_argument("id")
    a13 = sp.add_parser("unir")
    a13.add_argument("tablero")
    a13.add_argument("id")
    a13.add_argument("--salida", required=True)
    a13.add_argument("--pieza", action="append", default=[])
    sp.add_parser("proyectos")
    a16 = sp.add_parser("cortado")
    a16.add_argument("tablero")
    a16.add_argument("piezas", help="piezas.json: la mejor toma de cada parte, en orden")
    a14 = sp.add_parser("bajar")
    a14.add_argument("vid")
    a14.add_argument("destino", nargs="?", default="")
    a15 = sp.add_parser("atento")
    a15.add_argument("desde", nargs="?", type=int, default=0)
    a15.add_argument("--horas", type=float, default=12)
    for x in (a11, a12, a15):   # el chat de Claude que lo hace: Felia muestra «Ir al chat»
        x.add_argument("--chat", default="", help="el link de este chat (get_session con \"self\" → link)")
        x.add_argument("--nombre", default="", help="el título de este chat")
    a = ap.parse_args()
    if a.cmd in ("hacer", "unir"):
        archivos = {}
        for x in a.pieza:
            n, _, ruta = x.partition("=")
            if not n.strip().isdigit() or not ruta.strip():
                sys.exit(f"--pieza {x}: va como N=archivo.mp4 (N es el número de paso, empieza en 1)")
            archivos[int(n)] = os.path.abspath(ruta.strip())
        if a.cmd == "unir":
            unir_pedido(a.tablero, a.id, a.salida, archivos)
        else:
            hacer(a.tablero, a.id, archivos, _chat(a.chat, a.nombre), os.path.abspath(a.video) if a.video else None)
        sys.exit(0)
    if a.cmd == "tomar":
        tomar(a.tablero, a.id, _chat(a.chat, a.nombre))
        sys.exit(0)
    if a.cmd == "proyectos":
        proyectos()
        sys.exit(0)
    if a.cmd == "cortado":
        cortado(a.tablero, a.piezas)
        sys.exit(0)
    if a.cmd == "bajar":
        bajar(a.vid, a.destino)
        sys.exit(0)
    if a.cmd == "atento":
        atento(a.desde, _chat(a.chat, a.nombre), a.horas)
        sys.exit(0)
    if a.cmd in ("cola", "pedido", "cortar"):
        cola() if a.cmd == "cola" else pedido(a.tablero, a.id) if a.cmd == "pedido" else cortar(a.tablero, a.id, a.paso, a.salida)
        sys.exit(0)
    if a.cmd == "ficha":
        ficha(a.vids, a.id, a.nombre, a.carpeta, a.que, a.guion)
    elif a.cmd == "ayudante":
        ayudante(a.accion)
    elif a.cmd == "ver":
        ver(a.tablero)
    elif a.cmd == "pedir":
        pedir(a.tablero, [x.strip() for x in a.piezas.split(",") if x.strip()], a.nombre, a.igual)
    elif a.cmd == "render":
        felia.ensure_running()
        E = felia.request("GET", f"/api/escala/{a.tablero}")
        print("✔ " + render_receta(E, [x.strip() for x in a.piezas.split(",") if x.strip()], a.salida, a.tablero))
    elif a.cmd == "subir":
        subir(a.plan)
    elif a.cmd == "armar":
        armar(a.plan, a.codigo, a.salida, a.ganador)
    else:
        felia.ensure_running()
        felia.request("DELETE", f"/api/escala/{a.id}")
        print("✔ Tablero borrado")
