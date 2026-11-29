"""Preproducción: de tu idea a un guion para grabar, a tu ritmo de habla. Lo escribe Claude en el chat; Felia lo muestra.

  python preproduccion.py ritmo [VIDEO o .words.json …]
      Mide tu ritmo de habla (palabras por segundo) y lo guarda en Felia. Sin archivos, usa tus últimos videos
      editados (los .words.json de «3 Editados»). Con un video, lo transcribe en tu compu y mide ese.
  python preproduccion.py guardar guion.json [--id <id>] [--abrir]
      Revisa el guion, lo guarda en Felia y dice cuánto dura a tu ritmo. Con --id reemplaza ese guion.
  python preproduccion.py lista
      Tus guiones, tus estilos y tu ritmo.
  python preproduccion.py ver <id>
      El guion completo (para escribir otra versión o un gancho extra).
  python preproduccion.py gancho <id> --dice "…" --placa "Línea uno<br>con <em>clave</em>" [--angulo "desde el dolor"]
      Suma un gancho extra (hasta 2, para Trial Reels). El resto del video no cambia.
  python preproduccion.py estilo VIDEO
      Mide el video (cuánto dura y cada cuánto cambia de plano) y lo transcribe en tu compu, para que Claude saque
      cómo está armado. Deja estilos/<id>.json y te dice cómo guardarlo.
  python preproduccion.py estilo-guardar <id> estilo.json
      Guarda el estilo que escribió Claude, con lo que midió «estilo».
  python preproduccion.py grabado <id>
      Lo marca como grabado (también se marca desde la página).
  python preproduccion.py abrir [<id>]
      Abre Preproducción en Felia (en ese guion).
  python preproduccion.py borrar <id> --confirmar

guion.json (lo escribe Claude). Desde la v2.5 es el guion simple de la página Guiones: el gancho y las líneas.
{
  "titulo": "3 a 6 palabras",
  "idea": "lo que contó la persona, tal cual",
  "segundos": 30,
  "gancho": "lo primero que dice: una afirmación fuerte y una promesa (12 a 25 palabras)",
  "lineas": ["una frase por línea, que se dice de un tirón (5 a 12 palabras)", "…"],
  "ganchos_extra": ["otra forma de arrancar el mismo video (para Trial Reels o el armador)", "…"],   (opcional, hasta 2)
  "cierre": "la pregunta final: una pregunta abierta sobre el tema, para que comenten (6 a 25 palabras)",
  "cierres_extra": ["otra pregunta final para elegir en la página", "…"]   (opcional, hasta 2)
}
Los textos llevan solo <em> para la palabra clave. Se sigue aceptando el formato anterior (v2.2 a v2.4), con 3 ganchos y partes:
{
  "titulo": "3 a 6 palabras",
  "idea": "lo que contó la persona, tal cual",
  "forma": "pasos | caso | error | mito | comentario | historia",
  "segundos": 45,
  "estilo": {"id": "", "nombre": "Ritmo rápido"},
  "pedido": {"tipo": "comenta | seguime | mensaje | ninguno", "palabra": "GUIA", "que": "la guía en PDF"},
  "ganchos": [{"placa": "Línea uno<br>con <em>clave</em>", "dice": "…", "porque": "…", "sugerido": true}, … 3 en total],
  "partes": [{"texto": "Primero, grabá en <em>tanda</em>.", "formato": "cara | grafcara | placa | grafico | iphone",
              "pantalla": "qué se ve", "dato": false}],
  "falta": "si le falta un dato real para quedar mejor, en una línea; si no, vacío"
}
"""
import argparse, json, os, re, statistics, subprocess, sys, tempfile, time, webbrowser

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ff, felia

CARPETA = os.path.join(ff.KIT_DIR, "preproduccion")
ESTILOS = os.path.join(CARPETA, "estilos")
RITMO_PROMEDIO = 2.7   # palabras por segundo de alguien que habla a cámara, hasta medir el tuyo
FORMAS = {"pasos": "Lista de pasos", "caso": "Caso real", "error": "Error común", "mito": "Mito o verdad",
          "comentario": "Respondo un comentario", "historia": "Historia"}
FORMATOS = ("cara", "grafcara", "placa", "grafico", "iphone")
CIERRE_MIN, CIERRE_MAX = 6, 25   # palabras de la pregunta final (28/11/2026)
ID = re.compile(r"\d{8}-\d{6}(-\d+)?")


def palabras(t):
    return len([w for w in re.sub(r"<[^>]+>|&[a-z#0-9]+;", " ", t or "").split() if re.search(r"\w", w)])


def mmss(s):
    s = max(0, round(s))
    return f"{s // 60}:{s % 60:02d}"


def coma(x, d=1):
    return f"{x:.{d}f}".replace(".", ",")


def nuevo_id():
    return time.strftime("%Y%m%d-%H%M%S")


def id_libre():
    """Un id nuevo que no use otro guion: con la hora al segundo, dos guardados en el mismo segundo se pisaban (28/11/2026)."""
    base = nuevo_id()
    usados = {g.get("id") for g in felia.request("GET", "/api/pre").get("guiones") or []}
    gid, n = base, 2
    while gid in usados:
        gid, n = f"{base}-{n}", n + 1
    return gid


def link(gid=None):
    return f"{felia.BASE}/preproduccion" + (f"#/g/{gid}" if gid else "")


def leer_json(ruta):
    try:
        with open(ruta, encoding="utf-8") as f:
            return json.load(f)
    except FileNotFoundError:
        sys.exit(f"No encuentro «{ruta}»")
    except json.JSONDecodeError as e:
        sys.exit(f"«{ruta}» no es un JSON válido: {e}")


# ---------------------------------------------------------------- tu ritmo de habla
def ritmo_de(words):
    """Palabras por segundo mientras hablás: cada palabra cuenta hasta que arranca la siguiente, y las pausas largas
    cuentan como mucho 0,6 s (respirar sí, quedarse pensando no)."""
    ws = [w for w in words if str(w.get("word", "")).strip()]
    if len(ws) < 25:
        return None
    t = sum(min(b["start"] - a["start"], 0.95) for a, b in zip(ws, ws[1:]) if b["start"] >= a["start"]) + 0.35
    return len(ws) / t if t > 0 else None


def palabras_de(ruta):
    if ruta.endswith(".json"):
        return leer_json(ruta)
    with tempfile.TemporaryDirectory() as td:
        r = subprocess.run([sys.executable, os.path.join(ff.TOOLS_DIR, "transcribir.py"), ruta, "--salida", td],
                           capture_output=True, text=True, encoding="utf-8", errors="replace")
        js = os.path.join(td, os.path.splitext(os.path.basename(ruta))[0] + ".words.json")
        if r.returncode or not os.path.exists(js):
            sys.exit(f"No pude transcribir «{ruta}»: {(r.stderr or r.stdout)[-300:]}")
        return leer_json(js)


def carpeta_del_kit():
    try:
        datos = dict(l.strip().split("=", 1) for l in open(os.path.join(ff.KIT_DIR, ".instalado"), encoding="utf-8") if "=" in l)
        return datos.get("kit") or ""
    except OSError:
        return ""


def ritmo(archivos):
    medidos = []
    if not archivos:   # tus últimos videos editados: los .words.json que dejó reel.py en «3 Editados»
        editados = os.path.join(carpeta_del_kit(), "3 Editados")
        candidatos = []
        for raiz, _, fs in os.walk(editados):
            for f in fs:
                if f.endswith(".words.json"):
                    p = os.path.join(raiz, f)
                    candidatos.append((os.path.getmtime(p), p))
        archivos = [p for _, p in sorted(candidatos, reverse=True)[:5]]
        if not archivos:
            print(f"SIN_VIDEOS Todavía no hay videos editados con el kit para medir tu ritmo. Usamos {coma(RITMO_PROMEDIO)} palabras por "
                  "segundo, el promedio. Para medirlo ya, pasale a Claude un video donde hables vos (unos 30 segundos alcanzan).")
            return
    for a in archivos:
        w = palabras_de(a)
        v = ritmo_de(w)
        nombre = os.path.basename(a).replace(".words.json", "")
        if v:
            medidos.append(v)
            print(f"  · {nombre}: {coma(v, 2)} palabras por segundo ({len(w)} palabras)")
        else:
            print(f"  · {nombre}: muy corto para medir (hacen falta unas 25 palabras)")
    if not medidos:
        sys.exit("No pude medir: los videos son muy cortos o no se escucha a nadie hablando.")
    v = statistics.median(medidos)
    if not 1.2 <= v <= 5:
        sys.exit(f"Me dio {coma(v, 2)} palabras por segundo, que no parece alguien hablando. ¿Es un video con voz?")
    fuente = f"medido en {len(medidos)} video{'s' if len(medidos) > 1 else ''} tuyo{'s' if len(medidos) > 1 else ''}"
    felia.ensure_running()
    felia.request("PUT", "/api/pre/ritmo", {"valor": round(v, 2), "fuente": fuente})
    print(f"✔ Tu ritmo: {coma(v, 2)} palabras por segundo ({fuente}). Un guion de 30 s tiene unas {round(30 * v)} palabras; uno de 60 s, unas {round(60 * v)}.")


def ritmo_guardado():
    try:
        r = felia.request("GET", "/api/pre").get("ritmo")
        return (r["valor"], r.get("fuente") or "") if r and r.get("valor") else (RITMO_PROMEDIO, "")
    except SystemExit:
        return RITMO_PROMEDIO, ""


# ---------------------------------------------------------------- guiones
def simple_a_completo(g):
    """El guion simple (gancho + líneas) pasa a la forma que guarda Felia (un gancho elegido + partes), como en la página."""
    if isinstance(g.get("gancho"), str) and isinstance(g.get("lineas"), list):
        g = dict(g)
        g["ganchos"] = [{"placa": "", "dice": g.pop("gancho"), "porque": "", "sugerido": True}]
        g["partes"] = [{"texto": str(x), "formato": "cara", "pantalla": "", "dato": False} for x in g.pop("lineas") if str(x).strip()]
        extra = g.pop("ganchos_extra", None) or []
        g["variantes"] = [{"dice": str(x), "placa": "", "angulo": ""} for x in extra if str(x).strip()][:2]
        g["simple"] = True
    g["cierre"] = str(g.get("cierre") or "").strip()
    g["cierres_extra"] = [str(x).strip() for x in g.get("cierres_extra") or [] if str(x).strip()][:2]
    return g


def revisar(g):
    """Lo que hay que corregir antes de guardar (frena) y lo que conviene mirar (avisa)."""
    errores, avisos = [], []
    simple = bool(g.get("simple"))
    ganchos = [x for x in g.get("ganchos") or [] if isinstance(x, dict) and palabras(x.get("dice"))]
    partes = [x for x in g.get("partes") or [] if isinstance(x, dict) and palabras(x.get("texto"))]
    if not ganchos:
        errores.append("falta el gancho")
    elif not simple and len(ganchos) != 3:
        avisos.append(f"hay {len(ganchos)} gancho(s): lo normal son 3 para elegir")
    if len(partes) < 2:
        errores.append("faltan las partes del guion")
    if not str(g.get("titulo") or "").strip():
        avisos.append("no tiene «titulo»")
    for i, x in enumerate(ganchos, 1):
        placa = str(x.get("placa") or "")
        lineas = [re.sub(r"<[^>]+>", "", l).strip() for l in placa.split("<br>")]
        if len(lineas) > 2 or any(len(l) > 26 for l in lineas):
            avisos.append(f"la placa del gancho {i} es larga: 2 líneas de hasta unas 22 letras")
        if "¿" in placa or "¡" in placa:
            avisos.append(f"la placa del gancho {i} lleva «¿» o «¡»: en pantalla van sin")
    for i, x in enumerate(partes, 1):
        if palabras(x.get("texto")) > 15:
            avisos.append(f"la parte {i} tiene {palabras(x.get('texto'))} palabras: partila (hasta 12, 15 como mucho)")
        if not simple and x.get("formato") not in FORMATOS:
            avisos.append(f"la parte {i} no tiene un formato válido ({', '.join(FORMATOS)}): queda «cara»")
    cierre = g.get("cierre") or ""
    if not palabras(cierre):
        avisos.append("falta la pregunta final («cierre»): una pregunta abierta sobre el tema, para que comenten")
    elif "?" not in cierre:
        avisos.append("la pregunta final («cierre») no tiene «?»: tiene que ser una pregunta")
    elif not CIERRE_MIN <= palabras(cierre) <= CIERRE_MAX:
        avisos.append(f"la pregunta final tiene {palabras(cierre)} palabras: que tenga de {CIERRE_MIN} a {CIERRE_MAX}")
    for k, otra in enumerate(g.get("cierres_extra") or [], 2):
        if "?" not in otra:
            avisos.append(f"la pregunta final {k} no tiene «?»: tiene que ser una pregunta")
    em = sum(1 for x in partes if "<em>" in str(x.get("texto")))
    if partes and em > len(partes) / 2 + 0.5:
        avisos.append(f"hay palabra resaltada en {em} de {len(partes)} partes: dejala en la mitad o menos")
    seguidas = 1
    for a, b in zip(partes, partes[1:]):
        seguidas = seguidas + 1 if a.get("formato") == b.get("formato") else 1
        if seguidas == 3 and not simple:
            avisos.append(f"el formato «{b.get('formato')}» se repite 3 partes seguidas")
            break
    return errores, avisos


def guardar(ruta, gid=None, abrir=False):
    g = simple_a_completo(leer_json(ruta))
    errores, avisos = revisar(g)
    if errores:
        sys.exit("✗ No lo guardé: " + "; ".join(errores) + ".")
    if gid and not ID.fullmatch(gid):
        sys.exit("El id tiene que ser como 20261108-153000")
    felia.ensure_running()
    v, fuente = ritmo_guardado()
    sug = next((x for x in g["ganchos"] if x.get("sugerido")), g["ganchos"][0])
    total = palabras(sug.get("dice")) + sum(palabras(p.get("texto")) for p in g["partes"]) + palabras(g.get("cierre"))
    dura, pedido = total / v, float(g.get("segundos") or 0)
    g["ritmo"] = round(v, 2)
    gid = gid or id_libre()
    d = felia.request("PUT", f"/api/pre/guiones/{gid}", g)
    print(f"✔ Guion guardado: «{re.sub('<[^>]+>', '', d['titulo'])}» · {total} palabras ≈ {mmss(dura)} a tu ritmo "
          f"({coma(v, 2)} palabras por segundo{', ' + fuente if fuente else ', el promedio: todavía no lo medimos'})"
          + (f" · pediste {round(pedido)} s" if pedido else ""))
    if pedido and abs(dura - pedido) / pedido > 0.1:
        sobra = round(total - pedido * v)
        avisos.insert(0, f"dura {mmss(dura)} y pediste {round(pedido)} s: {'sacá' if sobra > 0 else 'sumá'} unas {abs(sobra)} palabras "
                         f"y guardalo de nuevo con --id {gid}")
    for a in avisos:
        print(f"  ⚠️  {a}")
    print(f"ID {gid}")
    print(f"LINK {link(gid)}")
    if abrir:
        webbrowser.open(link(gid))


def lista():
    felia.ensure_running()
    d = felia.request("GET", "/api/pre")
    r = d.get("ritmo")
    print(f"Tu ritmo: {coma(r['valor'], 2)} palabras por segundo ({r.get('fuente')})" if r else
          f"Tu ritmo: sin medir (se usa {coma(RITMO_PROMEDIO)}, el promedio)")
    print(f"\nGuiones ({len(d['guiones'])}):")
    for g in d["guiones"]:
        print(f"  {g['id']}  {g['estado']:10s} {g['segundos']} s · {g['palabras']} palabras · {g['ganchos']} gancho(s) · "
              f"{re.sub('<[^>]+>', '', g['titulo'])}  →  {link(g['id'])}")
    print(f"\nEstilos ({len(d['estilos'])}):")
    for e in d["estilos"]:
        print(f"  {e['id']}  {e['nombre']} · {e.get('segundos') or '?'} s · cambia cada {e.get('cambio') or '?'} s")


def ver(gid):
    felia.ensure_running()
    g = felia.request("GET", f"/api/pre/guiones/{gid}")
    sin = lambda t: re.sub(r"<[^>]+>", "", (t or "").replace("<br>", " / "))
    gh = g["ganchos"][g.get("elegido", 0)]
    print(f"# {sin(g['titulo'])}  ({g['estado']}, {g['segundos']} s, estilo {g['estilo'].get('nombre')}, forma {FORMAS.get(g.get('forma'), g.get('forma'))})")
    print(f"Idea: {g.get('idea') or '(sin idea guardada)'}\n")
    for i, x in enumerate(g["ganchos"]):
        print(f"{'→' if i == g.get('elegido', 0) else ' '} Gancho {i + 1}: {sin(x['dice'])}  [placa: {sin(x['placa'])}]")
    for k, v in enumerate(g.get("variantes") or [], 2):
        print(f"  Gancho extra {k}: {sin(v['dice'])}  [placa: {sin(v.get('placa'))}]")
    print()
    for i, p in enumerate(g["partes"], 1):
        print(f"{i:2d}. [{p['formato']}] {sin(p['texto'])}  ({sin(p.get('pantalla'))})")
    print(f"\nPregunta final: {sin(g.get('cierre')) or '(falta)'}")
    for k, otra in enumerate(g.get("cierres_extra") or [], 2):
        print(f"  Opción {k}: {sin(otra)}")
    print("\n" + json.dumps(g, ensure_ascii=False, indent=1))
    return gh


def gancho(gid, dice, placa, angulo):
    felia.ensure_running()
    g = felia.request("GET", f"/api/pre/guiones/{gid}")
    vs = [v for v in g.get("variantes") or [] if v.get("dice")]
    if len(vs) >= 2:
        sys.exit("Ya tiene 3 ganchos: con eso alcanza para Trial Reels (van los 3 y el que más enganche pasa al perfil).")
    vs.append({"dice": dice, "placa": placa, "angulo": angulo})
    felia.request("POST", f"/api/pre/guiones/{gid}", {"variantes": vs})
    print(f"✔ Gancho extra {len(vs) + 1} guardado en «{re.sub('<[^>]+>', '', g['titulo'])}» → {link(gid)}")


# ---------------------------------------------------------------- copiar el estilo de un video
def cambios_de_plano(video):
    """Los segundos donde cambia el plano (detección de escena de ffmpeg, en chiquito para que sea rápido)."""
    r = subprocess.run([ff.ffmpeg(), "-hide_banner", "-nostats", "-i", video, "-an", "-vf", "scale=160:-2,select='gt(scene,0.3)',showinfo",
                        "-f", "null", "-"], capture_output=True, text=True, encoding="utf-8", errors="replace")
    out = []
    for t in (float(x) for x in re.findall(r"pts_time:([\d.]+)", r.stderr)):
        if not out or t - out[-1] > 0.4:   # dos cortes pegados (un flash) cuentan como uno
            out.append(t)
    return out


def estilo(video):
    if not os.path.exists(video):
        sys.exit(f"No encuentro el video «{video}»")
    os.makedirs(ESTILOS, exist_ok=True)
    dur = ff.duration(video)
    if dur <= 0:
        sys.exit("No pude leer ese video. Probá con un MP4 o un MOV.")
    print(f"… midiendo y transcribiendo «{os.path.basename(video)}» ({mmss(dur)})", flush=True)
    words = palabras_de(video)
    if len(words) < 8:
        sys.exit("En este video casi no se escucha a nadie hablando: para copiar un estilo de guion hace falta un video con voz.")
    planos = len(cambios_de_plano(video)) + 1
    frases = [{"de": round(s["s"], 1), "a": round(s["e"], 1), "texto": s["t"]} for s in felia.segments(words)]
    eid = nuevo_id()
    datos = {"id": eid, "archivo": os.path.basename(video), "segundos": round(dur), "planos": planos, "cambio": round(dur / planos, 1),
             "palabras": len(words), "ritmo_ref": round(ritmo_de(words) or 0, 2), "transcripcion": " ".join(w["word"] for w in words)[:8000],
             "frases": frases}
    with open(os.path.join(ESTILOS, f"{eid}.json"), "w", encoding="utf-8") as f:
        json.dump(datos, f, ensure_ascii=False, indent=1)
    print(f"✔ Dura {mmss(dur)}, tiene {planos} planos (cambia cada {coma(dur / planos)} s) y {len(words)} palabras.")
    print("\nLo que dice, frase por frase (puede estar en otro idioma: se copia la forma, nunca el texto):")
    for x in frases:
        print(f"  [{mmss(x['de'])}] {x['texto']}")
    print(f"\nID {eid}")
    print("Ahora escribí estilo.json con: nombre (2 a 4 palabras), resumen (una línea), estructura "
          "[{parte, de, a, que_hace}], ritmo, forma (pasos|caso|error|mito|comentario|historia), pedido (comenta|seguime|mensaje|ninguno), "
          f"gancho y cierre (una línea cada uno). Guardalo con: preproduccion.py estilo-guardar {eid} estilo.json")


def estilo_guardar(eid, ruta):
    if not ID.fullmatch(eid):
        sys.exit("El id tiene que ser el que te dio «estilo» (como 20261108-153000)")
    p = os.path.join(ESTILOS, f"{eid}.json")
    medido = leer_json(p) if os.path.exists(p) else {}
    e = {**medido, **leer_json(ruta)}
    for k in ("segundos", "planos", "cambio", "archivo", "transcripcion"):   # lo medido manda
        if k in medido:
            e[k] = medido[k]
    if not e.get("nombre") or not e.get("estructura"):
        sys.exit("Al estilo le falta «nombre» o «estructura».")
    felia.ensure_running()
    d = felia.request("PUT", f"/api/pre/estilos/{eid}", e)
    print(f"✔ Estilo «{d['nombre']}» guardado ({d.get('segundos')} s, cambia cada {coma(d.get('cambio') or 0)} s). Ya se puede usar en un guion → {link()}")


def ver_estilo(eid):
    felia.ensure_running()
    print(json.dumps(felia.request("GET", f"/api/pre/estilos/{eid}"), ensure_ascii=False, indent=1))


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    cmd, rest = sys.argv[1], sys.argv[2:]
    if cmd == "ritmo":
        ritmo(rest)
    elif cmd == "guardar":
        ap = argparse.ArgumentParser(prog="preproduccion.py guardar")
        ap.add_argument("archivo"); ap.add_argument("--id"); ap.add_argument("--abrir", action="store_true")
        a = ap.parse_args(rest)
        guardar(a.archivo, a.id, a.abrir)
    elif cmd == "lista":
        lista()
    elif cmd == "ver" and rest:
        ver(rest[0])
    elif cmd == "gancho":
        ap = argparse.ArgumentParser(prog="preproduccion.py gancho")
        ap.add_argument("id"); ap.add_argument("--dice", required=True); ap.add_argument("--placa", default=""); ap.add_argument("--angulo", default="")
        a = ap.parse_args(rest)
        gancho(a.id, a.dice, a.placa, a.angulo)
    elif cmd == "estilo" and rest:
        estilo(rest[0])
    elif cmd == "estilo-guardar" and len(rest) == 2:
        estilo_guardar(rest[0], rest[1])
    elif cmd == "ver-estilo" and rest:
        ver_estilo(rest[0])
    elif cmd == "grabado" and rest:
        felia.ensure_running()
        g = felia.request("POST", f"/api/pre/guiones/{rest[0]}", {"estado": "grabado"})
        print(f"✔ «{re.sub('<[^>]+>', '', g['titulo'])}» quedó como grabado")
    elif cmd == "abrir":
        felia.ensure_running()
        webbrowser.open(link(rest[0] if rest else None))
        print(f"✔ {link(rest[0] if rest else None)}")
    elif cmd == "borrar" and rest and "--confirmar" in rest:
        felia.ensure_running()
        felia.request("DELETE", f"/api/pre/guiones/{rest[0]}")
        print("✔ Guion borrado")
    else:
        sys.exit(__doc__)
