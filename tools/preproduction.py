"""Preproducción: de tu idea a un guion para grabar, a tu ritmo de habla. Lo escribe Claude en el chat; Reloop lo muestra.

  python preproduction.py pace [VIDEO o .words.json …]
      Mide tu ritmo de habla (palabras por segundo) y lo guarda en Reloop. Sin archivos, usa tus últimos videos
      editados (los .words.json de «3 Editados»). Con un video, lo transcribe en tu compu y mide ese.
  python preproduction.py save guion.json [--id <id>] [--open]
      Revisa el guion, lo guarda en Reloop y dice cuánto dura a tu ritmo. Con --id reemplaza ese guion.
  python preproduction.py list
      Tus guiones, tus estilos y tu ritmo.
  python preproduction.py show <id>
      El guion completo (para escribir otra versión o un gancho extra).
  python preproduction.py hook <id> --says "…" --card "Línea uno<br>con <em>clave</em>" [--angle "desde el dolor"]
      Suma un gancho extra (hasta 2, para Trial Reels). El resto del video no cambia.
  python preproduction.py style VIDEO
      Mide el video (cuánto dura y cada cuánto cambia de plano) y lo transcribe en tu compu, para que Claude saque
      cómo está armado. Deja estilos/<id>.json y te dice cómo guardarlo.
  python preproduction.py save-style <id> estilo.json
      Guarda el estilo que escribió Claude, con lo que midió «style».
  python preproduction.py show-style <id>
      El estilo guardado, completo.
  python preproduction.py recorded <id>
      Lo marca como grabado (también se marca desde la página).
  python preproduction.py open [<id>]
      Abre Preproducción en Reloop (en ese guion).
  python preproduction.py delete <id> --confirm

guion.json (lo escribe Claude). Desde la v2.5 es el guion simple de la página Guiones: el gancho y las líneas.
{
  "titulo": "3 a 6 palabras",
  "idea": "lo que contó la persona, tal cual",
  "idea_id": "el id de la idea de la página Ideas, si el pedido dice «Sale de la idea <id>» (opcional)",
  "segundos": 30,
  "gancho": "lo primero que dice: una afirmación fuerte y una promesa (12 a 25 palabras)",
  "lineas": ["una frase por línea, que se dice de un tirón (5 a 12 palabras)", "…"],
  "ganchos_extra": ["otra forma de arrancar el mismo video (para Trial Reels o el armador)", "…"],   (opcional, hasta 2)
  "cierre": "la pregunta final: una pregunta abierta sobre el tema, para que comenten (6 a 25 palabras)",
  "cierres_extra": ["otra pregunta final para elegir en la página", "…"]   (opcional, hasta 2)
}
Los textos llevan solo <em> para la palabra clave.

Cómo grabar cada línea (opcional, desde el 30/11/2026): el gancho, cada gancho extra, cada línea y la pregunta final
pueden ir como objeto con sus «tomas» (el texto de siempre sigue andando). La página las muestra en «Ver movimiento de
cámara», con una simulación en 3D de cada toma.
  "gancho": {"dice": "…", "tomas": [ … ]}                         (el gancho suele tener de 2 a 4 tomas)
  "ganchos_extra": [{"dice": "…", "tomas": [ … ]}, "…"]
  "lineas": [{"texto": "…", "tomas": [ … ]}, "una línea sin tomas", …]   (una línea suele tener 1)
  "cierre": {"texto": "¿…?", "tomas": [ … ]}                      (Reloop lo guarda como «cierre» y «cierre_tomas»)
Cada toma (hasta 6 por línea; los campos que faltan los completa el visor, no se guardan):
  {"dice": "el fragmento de la línea que va en esta toma (si falta, la línea entera)",
   "plano": "general | medio | medio_corto | primer_plano | detalle | pantalla",
   "angulo": "frontal | tres_cuartos | perfil | picado | contrapicado | cenital | sobre_hombro",
   "movimiento": "fija | acercamiento | alejamiento | camina_hacia_camara | sigue | paneo | barrido | en_mano | orbita",
   "postura": "de_pie | sentado | caminando",
   "gesto": "ninguno | levanta_mano | senala | mano_al_lente | muestra_objeto | escribe | cuenta_con_dedos",
   "transicion": "corte | mano_al_lente | barrido | ninguna",
   "lugar": "texto corto (sillón, escritorio, otra pared)",
   "accion": "texto corto de lo que hace (tira el expediente sobre la mesa)"}
  acercamiento y alejamiento son zoom en la edición (el celu no se mueve); camina_hacia_camara: la persona entra
  caminando y el celu queda quieto; sigue: el celu acompaña a la persona; barrido: un giro brusco del celu (sirve de
  pase); en_mano: el celu en la mano, con un poco de movimiento; orbita: el celu gira alrededor de la persona;
  pantalla: se ve la pantalla de un celu o una compu; detalle: las manos o un objeto; sobre_hombro: el celu detrás de la
  persona, mirando lo que ella mira. Un valor que no está en la lista frena el guardado y dice cuál va.
Se sigue aceptando el formato anterior (v2.2 a v2.4), con 3 ganchos y partes:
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
import ff, reloop

DATA_DIR = os.path.join(ff.KIT_DIR, "preproduction")
STYLES_DIR = os.path.join(DATA_DIR, "styles")
AVERAGE_PACE = 2.7   # words per second of someone talking to camera, until the person's own pace is measured
SHAPES = {"pasos": "Lista de pasos", "caso": "Caso real", "error": "Error común", "mito": "Mito o verdad",
          "comentario": "Respondo un comentario", "historia": "Historia"}
PART_FORMATS = ("cara", "grafcara", "placa", "grafico", "iphone")
CLOSING_MIN_WORDS, CLOSING_MAX_WORDS = 6, 25   # words in the closing question (28/11/2026)
# How to record each line («tomas», 30/11/2026): the values of each field, the same lists the server accepts
# (reloop/web/src/server/storage/shots.ts) and the camera viewer of the page knows how to show.
SHOT_VALUES = {
    "plano": ("general", "medio", "medio_corto", "primer_plano", "detalle", "pantalla"),
    "angulo": ("frontal", "tres_cuartos", "perfil", "picado", "contrapicado", "cenital", "sobre_hombro"),
    "movimiento": ("fija", "acercamiento", "alejamiento", "camina_hacia_camara", "sigue", "paneo", "barrido", "en_mano",
                   "orbita"),
    "postura": ("de_pie", "sentado", "caminando"),
    "gesto": ("ninguno", "levanta_mano", "senala", "mano_al_lente", "muestra_objeto", "escribe", "cuenta_con_dedos"),
    "transicion": ("corte", "mano_al_lente", "barrido", "ninguna"),
}
SHOT_TEXTS = ("dice", "lugar", "accion")   # free text: the fragment said in that shot, where and what the person does
SHOT_FIELDS = ("dice", *SHOT_VALUES, "lugar", "accion")
MAX_SHOTS = 6   # shots of one line (a hook usually has 2 to 4)
# The 3 hooks of a script go to Trial Reels to learn which opening hooks more, so each one starts differently (30/11/2026).
# Earlier scripts are not compared: an opening that worked may be used again. These words do not open a hook on their
# own, so they are compared with the next one.
OPENING_FUNCTION_WORDS = {"a", "al", "con", "de", "del", "el", "en", "es", "la", "las", "le", "lo", "los", "me", "mi",
                          "mis", "no", "para", "por", "que", "se", "si", "te", "tu", "tus", "un", "una", "unos", "unas", "y"}
ID_PATTERN = re.compile(r"\d{8}-\d{6}(-\d+)?")


def word_count(t):
    return len([w for w in re.sub(r"<[^>]+>|&[a-z#0-9]+;", " ", t or "").split() if re.search(r"\w", w)])


def mmss(s):
    s = max(0, round(s))
    return f"{s // 60}:{s % 60:02d}"


def decimal_comma(x, d=1):
    return f"{x:.{d}f}".replace(".", ",")


def new_id():
    return time.strftime("%Y%m%d-%H%M%S")


def free_id():
    """A new id no other script uses: with the time down to the second, two saves in the same second overwrote each other (28/11/2026)."""
    base = new_id()
    used = {g.get("id") for g in reloop.request("GET", "/api/preproduction").get("guiones") or []}
    gid, n = base, 2
    while gid in used:
        gid, n = f"{base}-{n}", n + 1
    return gid


def link(gid=None):
    return f"{reloop.BASE}/preproduction" + (f"#/g/{gid}" if gid else "")


def read_json(path):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except FileNotFoundError:
        sys.exit(f"No encuentro «{path}»")
    except json.JSONDecodeError as e:
        sys.exit(f"«{path}» no es un JSON válido: {e}")


# ---------------------------------------------------------------- speaking pace
def pace_of(words):
    """Words per second while talking: each word lasts until the next one starts, and long pauses count
    at most 0.6 s (breathing counts, stopping to think does not)."""
    ws = [w for w in words if str(w.get("word", "")).strip()]
    if len(ws) < 25:
        return None
    t = sum(min(b["start"] - a["start"], 0.95) for a, b in zip(ws, ws[1:]) if b["start"] >= a["start"]) + 0.35
    return len(ws) / t if t > 0 else None


def words_of(path):
    if path.endswith(".json"):
        return read_json(path)
    with tempfile.TemporaryDirectory() as td:
        r = subprocess.run([sys.executable, os.path.join(ff.TOOLS_DIR, "transcribe.py"), path, "--output", td],
                           capture_output=True, text=True, encoding="utf-8", errors="replace")
        js = os.path.join(td, os.path.splitext(os.path.basename(path))[0] + ".words.json")
        if r.returncode or not os.path.exists(js):
            sys.exit(f"No pude transcribir «{path}»: {(r.stderr or r.stdout)[-300:]}")
        return read_json(js)


def work_folder():
    try:
        data = dict(l.strip().split("=", 1) for l in open(os.path.join(ff.KIT_DIR, ".instalado"), encoding="utf-8") if "=" in l)
        return data.get("kit") or ""
    except OSError:
        return ""


def measure_pace(files):
    measured = []
    if not files:   # the latest edited videos: the .words.json files reel.py left in «3 Editados»
        edited_dir = os.path.join(work_folder(), "3 Editados")
        candidates = []
        for root, _, fs in os.walk(edited_dir):
            for f in fs:
                if f.endswith(".words.json"):
                    p = os.path.join(root, f)
                    candidates.append((os.path.getmtime(p), p))
        files = [p for _, p in sorted(candidates, reverse=True)[:5]]
        if not files:
            print(f"SIN_VIDEOS Todavía no hay videos editados con el kit para medir tu ritmo. Usamos {decimal_comma(AVERAGE_PACE)} palabras por "
                  "segundo, el promedio. Para medirlo ya, pasale a Claude un video donde hables vos (unos 30 segundos alcanzan).")
            return
    for a in files:
        w = words_of(a)
        v = pace_of(w)
        name = os.path.basename(a).replace(".words.json", "")
        if v:
            measured.append(v)
            print(f"  · {name}: {decimal_comma(v, 2)} palabras por segundo ({len(w)} palabras)")
        else:
            print(f"  · {name}: muy corto para medir (hacen falta unas 25 palabras)")
    if not measured:
        sys.exit("No pude medir: los videos son muy cortos o no se escucha a nadie hablando.")
    v = statistics.median(measured)
    if not 1.2 <= v <= 5:
        sys.exit(f"Me dio {decimal_comma(v, 2)} palabras por segundo, que no parece alguien hablando. ¿Es un video con voz?")
    source = f"medido en {len(measured)} video{'s' if len(measured) > 1 else ''} tuyo{'s' if len(measured) > 1 else ''}"
    reloop.ensure_running()
    reloop.request("PUT", "/api/preproduction/pace", {"valor": round(v, 2), "fuente": source})
    print(f"✔ Tu ritmo: {decimal_comma(v, 2)} palabras por segundo ({source}). Un guion de 30 s tiene unas {round(30 * v)} palabras; uno de 60 s, unas {round(60 * v)}.")


def saved_pace():
    try:
        r = reloop.request("GET", "/api/preproduction").get("ritmo")
        return (r["valor"], r.get("fuente") or "") if r and r.get("valor") else (AVERAGE_PACE, "")
    except SystemExit:
        return AVERAGE_PACE, ""


# ---------------------------------------------------------------- scripts
def text_and_shots(item, text_field):
    """A line of the simple script: a plain text, or an object with its text (`texto` for the lines and the final
    question, `dice` for the hooks) and its `tomas`. Returns (text, shots or None)."""
    if isinstance(item, dict):
        return str(item.get(text_field) or ""), item.get("tomas")
    return str(item), None


def with_shots(entry, shots):
    """`entry` with its `tomas` when it has any (an empty list is no shots; anything else goes on, for check_script)."""
    if shots is not None and shots != []:
        entry["tomas"] = shots
    return entry


def simple_to_full(g):
    """Turns the simple script (hook + lines) into the shape Reloop stores (one chosen hook + parts), as the page does.
    Each line, hook and the final question may come as an object with its `tomas` (how to record it)."""
    if isinstance(g.get("gancho"), (str, dict)) and isinstance(g.get("lineas"), list):
        g = dict(g)
        hook, hook_shots = text_and_shots(g.pop("gancho"), "dice")
        g["ganchos"] = [with_shots({"placa": "", "dice": hook, "porque": "", "sugerido": True}, hook_shots)]
        g["partes"] = []
        for line in g.pop("lineas"):
            text, shots = text_and_shots(line, "texto")
            if text.strip():
                g["partes"].append(with_shots({"texto": text, "formato": "cara", "pantalla": "", "dato": False}, shots))
        g["variantes"] = []
        for extra in g.pop("ganchos_extra", None) or []:
            text, shots = text_and_shots(extra, "dice")
            fields = extra if isinstance(extra, dict) else {}
            if text.strip():
                g["variantes"].append(with_shots({"dice": text, "placa": str(fields.get("placa") or ""),
                                                  "angulo": str(fields.get("angulo") or "")}, shots))
        g["variantes"] = g["variantes"][:2]
        g["simple"] = True
    closing, closing_shots = text_and_shots(g.get("cierre") or "", "texto")
    g["cierre"] = closing.strip()
    if closing_shots is not None and closing_shots != []:
        g["cierre_tomas"] = closing_shots
    g["cierres_extra"] = [str(x).strip() for x in g.get("cierres_extra") or [] if str(x).strip()][:2]
    return g


def hook_opening(text):
    """How a hook starts: its first word, or the first two when the first one is an article or a preposition («la
    misma…» and «la diferencia…» start differently), in lowercase and without «¿», «¡» or punctuation."""
    words = [re.sub(r"^\W+|\W+$", "", w) for w in re.sub(r"<[^>]+>|&[a-z#0-9]+;", " ", text or "").lower().split()]
    words = [w for w in words if w]
    if not words:
        return ""
    return " ".join(words[:2]) if words[0] in OPENING_FUNCTION_WORDS else words[0]


def opening_warnings(hook_texts):
    """Hooks of this script that start like another one of the same script."""
    warnings, openings = [], [hook_opening(t) for t in hook_texts]
    for i, opening in enumerate(openings):
        twin = next((j for j in range(i) if opening and openings[j] == opening), None)
        if twin is not None:
            warnings.append(f"los ganchos {twin + 1} y {i + 1} arrancan igual («{opening}»): que cada uno empiece de otra forma")
    return warnings


def shot_errors(shots, where):
    """What is wrong with the shots of one line (`where`: «la línea 3», «el gancho»…): a value off its list, a field
    that does not exist, a shot that is not an object or too many of them. A missing field is fine (the viewer shows a
    sensible default); `null` or "" counts as missing."""
    if shots is None:
        return []
    if not isinstance(shots, list):
        return [f"las tomas de {where} tienen que ser una lista («tomas»: [{{\"plano\": \"medio\", …}}])"]
    errors = []
    if len(shots) > MAX_SHOTS:
        errors.append(f"{where} tiene {len(shots)} tomas y van hasta {MAX_SHOTS}: partila en dos líneas")
    for number, shot in enumerate(shots, 1):
        at = f"{where}, toma {number}"
        if not isinstance(shot, dict):
            errors.append(f"{at}: cada toma es un objeto con plano, angulo, movimiento… y vino "
                          f"{json.dumps(shot, ensure_ascii=False)[:60]}")
            continue
        for field, value in shot.items():
            if field not in SHOT_FIELDS:
                errors.append(f"{at}: «{field}» no es un campo de las tomas; los campos son {', '.join(SHOT_FIELDS)}")
            elif value is None or value == "":
                continue
            elif field in SHOT_VALUES and value not in SHOT_VALUES[field]:
                errors.append(f"{at}: «{field}» dice «{value}», que no es un valor válido; usá uno de estos: "
                              f"{', '.join(SHOT_VALUES[field])}")
            elif field in SHOT_TEXTS and not isinstance(value, str):
                errors.append(f"{at}: «{field}» tiene que ser un texto")
    return errors


def script_shot_errors(hooks, variants, parts, closing_shots):
    """The shot errors of the whole script, each one saying where it is."""
    errors = []
    for i, hook in enumerate(hooks, 1):
        errors += shot_errors(hook.get("tomas"), "el gancho" if len(hooks) == 1 else f"el gancho {i}")
    for k, variant in enumerate(variants, 2):
        errors += shot_errors(variant.get("tomas"), f"el gancho extra {k}")
    for i, part in enumerate(parts, 1):
        errors += shot_errors(part.get("tomas"), f"la línea {i}")
    return errors + shot_errors(closing_shots, "la pregunta final")


def shot_value_text(value):
    """A value of a shot as the person reads it: «primer_plano» → «primer plano»."""
    return str(value).replace("_", " ")


def shot_line(shot):
    """A shot in one line, for `show`: «[medio · frontal · fija · sillón] «lo que dice»», then the posture, the gesture,
    the action and the transition to the next shot."""
    framing = [shot_value_text(shot[f]) for f in ("plano", "angulo", "movimiento") if shot.get(f)]
    framing += [str(shot["lugar"])] if shot.get("lugar") else []
    rest = [f"«{re.sub(r'<[^>]+>', '', str(shot['dice']))}»"] if shot.get("dice") else []
    rest += [shot_value_text(shot[f]) for f in ("postura", "gesto") if shot.get(f) and shot[f] != "ninguno"]
    rest += [str(shot["accion"])] if shot.get("accion") else []
    rest += [f"pase: {shot_value_text(shot['transicion'])}"] if shot.get("transicion") and shot["transicion"] != "ninguna" else []
    return f"[{' · '.join(framing) or 'sin indicaciones'}]" + (" " + " · ".join(rest) if rest else "")


def check_script(g):
    """What must be fixed before saving (errors, they stop the save) and what is worth a look (warnings)."""
    errors, warnings = [], []
    simple = bool(g.get("simple"))
    hooks = [x for x in g.get("ganchos") or [] if isinstance(x, dict) and word_count(x.get("dice"))]
    parts = [x for x in g.get("partes") or [] if isinstance(x, dict) and word_count(x.get("texto"))]
    if not hooks:
        errors.append("falta el gancho")
    elif not simple and len(hooks) != 3:
        warnings.append(f"hay {len(hooks)} gancho(s): lo normal son 3 para elegir")
    if len(parts) < 2:
        errors.append("faltan las partes del guion")
    variants = [x for x in g.get("variantes") or [] if isinstance(x, dict)]
    errors.extend(script_shot_errors(hooks, variants, parts, g.get("cierre_tomas")))
    if not str(g.get("titulo") or "").strip():
        warnings.append("no tiene «titulo»")
    for i, x in enumerate(hooks, 1):
        card = str(x.get("placa") or "")
        lines = [re.sub(r"<[^>]+>", "", l).strip() for l in card.split("<br>")]
        if len(lines) > 2 or any(len(l) > 26 for l in lines):
            warnings.append(f"la placa del gancho {i} es larga: 2 líneas de hasta unas 22 letras")
        if "¿" in card or "¡" in card:
            warnings.append(f"la placa del gancho {i} lleva «¿» o «¡»: en pantalla van sin")
    hook_texts = [x.get("dice") for x in hooks] + [x.get("dice") for x in g.get("variantes") or [] if isinstance(x, dict)]
    warnings.extend(opening_warnings(hook_texts))
    for i, x in enumerate(parts, 1):
        if word_count(x.get("texto")) > 15:
            warnings.append(f"la parte {i} tiene {word_count(x.get('texto'))} palabras: partila (hasta 12, 15 como mucho)")
        if not simple and x.get("formato") not in PART_FORMATS:
            warnings.append(f"la parte {i} no tiene un formato válido ({', '.join(PART_FORMATS)}): queda «cara»")
    closing = g.get("cierre") or ""
    if not word_count(closing):
        warnings.append("falta la pregunta final («cierre»): una pregunta abierta sobre el tema, para que comenten")
    elif "?" not in closing:
        warnings.append("la pregunta final («cierre») no tiene «?»: tiene que ser una pregunta")
    elif not CLOSING_MIN_WORDS <= word_count(closing) <= CLOSING_MAX_WORDS:
        warnings.append(f"la pregunta final tiene {word_count(closing)} palabras: que tenga de {CLOSING_MIN_WORDS} a {CLOSING_MAX_WORDS}")
    for k, alternative in enumerate(g.get("cierres_extra") or [], 2):
        if "?" not in alternative:
            warnings.append(f"la pregunta final {k} no tiene «?»: tiene que ser una pregunta")
    em = sum(1 for x in parts if "<em>" in str(x.get("texto")))
    if parts and em > len(parts) / 2 + 0.5:
        warnings.append(f"hay palabra resaltada en {em} de {len(parts)} partes: dejala en la mitad o menos")
    streak = 1
    for a, b in zip(parts, parts[1:]):
        streak = streak + 1 if a.get("formato") == b.get("formato") else 1
        if streak == 3 and not simple:
            warnings.append(f"el formato «{b.get('formato')}» se repite 3 partes seguidas")
            break
    return errors, warnings


def save(path, gid=None, open_browser=False):
    g = simple_to_full(read_json(path))
    errors, warnings = check_script(g)
    if errors:
        sys.exit("✗ No lo guardé: " + "; ".join(errors) + ".")
    if gid and not ID_PATTERN.fullmatch(gid):
        sys.exit("El id tiene que ser como 20261108-153000")
    reloop.ensure_running()
    v, source = saved_pace()
    suggested = next((x for x in g["ganchos"] if x.get("sugerido")), g["ganchos"][0])
    total = word_count(suggested.get("dice")) + sum(word_count(p.get("texto")) for p in g["partes"]) + word_count(g.get("cierre"))
    duration, requested_seconds = total / v, float(g.get("segundos") or 0)
    g["ritmo"] = round(v, 2)
    gid = gid or free_id()
    d = reloop.request("PUT", f"/api/preproduction/scripts/{gid}", g)
    print(f"✔ Guion guardado: «{re.sub('<[^>]+>', '', d['titulo'])}» · {total} palabras ≈ {mmss(duration)} a tu ritmo "
          f"({decimal_comma(v, 2)} palabras por segundo{', ' + source if source else ', el promedio: todavía no lo medimos'})"
          + (f" · pediste {round(requested_seconds)} s" if requested_seconds else ""))
    if requested_seconds and abs(duration - requested_seconds) / requested_seconds > 0.1:
        extra_words = round(total - requested_seconds * v)
        warnings.insert(0, f"dura {mmss(duration)} y pediste {round(requested_seconds)} s: {'sacá' if extra_words > 0 else 'sumá'} unas {abs(extra_words)} palabras "
                         f"y guardalo de nuevo con --id {gid}")
    for a in warnings:
        print(f"  ⚠️  {a}")
    print(f"ID {gid}")
    print(f"LINK {link(gid)}")
    if open_browser:
        webbrowser.open(link(gid))


def list_all():
    reloop.ensure_running()
    d = reloop.request("GET", "/api/preproduction")
    r = d.get("ritmo")
    print(f"Tu ritmo: {decimal_comma(r['valor'], 2)} palabras por segundo ({r.get('fuente')})" if r else
          f"Tu ritmo: sin medir (se usa {decimal_comma(AVERAGE_PACE)}, el promedio)")
    print(f"\nGuiones ({len(d['guiones'])}):")
    for g in d["guiones"]:
        print(f"  {g['id']}  {g['estado']:10s} {g['segundos']} s · {g['palabras']} palabras · {g['ganchos']} gancho(s) · "
              f"{re.sub('<[^>]+>', '', g['titulo'])}  →  {link(g['id'])}")
    print(f"\nEstilos ({len(d['estilos'])}):")
    for e in d["estilos"]:
        print(f"  {e['id']}  {e['nombre']} · {e.get('segundos') or '?'} s · cambia cada {e.get('cambio') or '?'} s")


def show(gid):
    reloop.ensure_running()
    g = reloop.request("GET", f"/api/preproduction/scripts/{gid}")
    strip_tags = lambda t: re.sub(r"<[^>]+>", "", (t or "").replace("<br>", " / "))
    chosen_hook = g["ganchos"][g.get("elegido", 0)]
    print(f"# {strip_tags(g['titulo'])}  ({g['estado']}, {g['segundos']} s, estilo {g['estilo'].get('nombre')}, forma {SHAPES.get(g.get('forma'), g.get('forma'))})")
    print(f"Idea: {g.get('idea') or '(sin idea guardada)'}\n")
    def print_shots(shots):
        for shot in shots or []:
            print(f"      🎥 {shot_line(shot)}")

    for i, x in enumerate(g["ganchos"]):
        print(f"{'→' if i == g.get('elegido', 0) else ' '} Gancho {i + 1}: {strip_tags(x['dice'])}  [placa: {strip_tags(x['placa'])}]")
        print_shots(x.get("tomas"))
    for k, v in enumerate(g.get("variantes") or [], 2):
        print(f"  Gancho extra {k}: {strip_tags(v['dice'])}  [placa: {strip_tags(v.get('placa'))}]")
        print_shots(v.get("tomas"))
    print()
    for i, p in enumerate(g["partes"], 1):
        print(f"{i:2d}. [{p['formato']}] {strip_tags(p['texto'])}  ({strip_tags(p.get('pantalla'))})")
        print_shots(p.get("tomas"))
    print(f"\nPregunta final: {strip_tags(g.get('cierre')) or '(falta)'}")
    print_shots(g.get("cierre_tomas"))
    for k, alternative in enumerate(g.get("cierres_extra") or [], 2):
        print(f"  Opción {k}: {strip_tags(alternative)}")
    print("\n" + json.dumps(g, ensure_ascii=False, indent=1))
    return chosen_hook


def add_hook(gid, says, card, angle):
    reloop.ensure_running()
    g = reloop.request("GET", f"/api/preproduction/scripts/{gid}")
    vs = [v for v in g.get("variantes") or [] if v.get("dice")]
    if len(vs) >= 2:
        sys.exit("Ya tiene 3 ganchos: con eso alcanza para Trial Reels (van los 3 y el que más enganche pasa al perfil).")
    vs.append({"dice": says, "placa": card, "angulo": angle})
    reloop.request("POST", f"/api/preproduction/scripts/{gid}", {"variantes": vs})
    print(f"✔ Gancho extra {len(vs) + 1} guardado en «{re.sub('<[^>]+>', '', g['titulo'])}» → {link(gid)}")


# ---------------------------------------------------------------- copying a video's style
def shot_changes(video):
    """The seconds where the shot changes (ffmpeg scene detection, on a tiny scaled copy so it is fast)."""
    r = subprocess.run([ff.ffmpeg(), "-hide_banner", "-nostats", "-i", video, "-an", "-vf", "scale=160:-2,select='gt(scene,0.3)',showinfo",
                        "-f", "null", "-"], capture_output=True, text=True, encoding="utf-8", errors="replace")
    out = []
    for t in (float(x) for x in re.findall(r"pts_time:([\d.]+)", r.stderr)):
        if not out or t - out[-1] > 0.4:   # two cuts close together (a flash) count as one
            out.append(t)
    return out


def measure_style(video):
    if not os.path.exists(video):
        sys.exit(f"No encuentro el video «{video}»")
    os.makedirs(STYLES_DIR, exist_ok=True)
    dur = ff.duration(video)
    if dur <= 0:
        sys.exit("No pude leer ese video. Probá con un MP4 o un MOV.")
    print(f"… midiendo y transcribiendo «{os.path.basename(video)}» ({mmss(dur)})", flush=True)
    words = words_of(video)
    if len(words) < 8:
        sys.exit("En este video casi no se escucha a nadie hablando: para copiar un estilo de guion hace falta un video con voz.")
    shots = len(shot_changes(video)) + 1
    phrases = [{"de": round(s["s"], 1), "a": round(s["e"], 1), "texto": s["t"]} for s in reloop.segments(words)]
    eid = new_id()
    data = {"id": eid, "archivo": os.path.basename(video), "segundos": round(dur), "planos": shots, "cambio": round(dur / shots, 1),
             "palabras": len(words), "ritmo_ref": round(pace_of(words) or 0, 2), "transcripcion": " ".join(w["word"] for w in words)[:8000],
             "frases": phrases}
    with open(os.path.join(STYLES_DIR, f"{eid}.json"), "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
    print(f"✔ Dura {mmss(dur)}, tiene {shots} planos (cambia cada {decimal_comma(dur / shots)} s) y {len(words)} palabras.")
    print("\nLo que dice, frase por frase (puede estar en otro idioma: se copia la forma, nunca el texto):")
    for x in phrases:
        print(f"  [{mmss(x['de'])}] {x['texto']}")
    print(f"\nID {eid}")
    print("Ahora escribí estilo.json con: nombre (2 a 4 palabras), resumen (una línea), estructura "
          "[{parte, de, a, que_hace}], ritmo, forma (pasos|caso|error|mito|comentario|historia), pedido (comenta|seguime|mensaje|ninguno), "
          f"gancho y cierre (una línea cada uno). Guardalo con: preproduction.py save-style {eid} estilo.json")


def save_style(eid, path):
    if not ID_PATTERN.fullmatch(eid):
        sys.exit("El id tiene que ser el que te dio «style» (como 20261108-153000)")
    p = os.path.join(STYLES_DIR, f"{eid}.json")
    measured_style = read_json(p) if os.path.exists(p) else {}
    e = {**measured_style, **read_json(path)}
    for k in ("segundos", "planos", "cambio", "archivo", "transcripcion"):   # the measured values win
        if k in measured_style:
            e[k] = measured_style[k]
    if not e.get("nombre") or not e.get("estructura"):
        sys.exit("Al estilo le falta «nombre» o «estructura».")
    reloop.ensure_running()
    d = reloop.request("PUT", f"/api/preproduction/styles/{eid}", e)
    print(f"✔ Estilo «{d['nombre']}» guardado ({d.get('segundos')} s, cambia cada {decimal_comma(d.get('cambio') or 0)} s). Ya se puede usar en un guion → {link()}")


def show_style(eid):
    reloop.ensure_running()
    print(json.dumps(reloop.request("GET", f"/api/preproduction/styles/{eid}"), ensure_ascii=False, indent=1))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(prog="preproduction.py", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = parser.add_subparsers(dest="command", required=True, metavar="COMANDO")
    s = commands.add_parser("pace", help="mide tu ritmo de habla"); s.add_argument("files", nargs="*")
    s = commands.add_parser("save", help="revisa y guarda un guion en Reloop")
    s.add_argument("file"); s.add_argument("--id"); s.add_argument("--open", action="store_true", help="abrirlo en Reloop")
    commands.add_parser("list", help="tus guiones, estilos y ritmo")
    s = commands.add_parser("show", help="un guion completo"); s.add_argument("id")
    s = commands.add_parser("hook", help="suma un gancho extra")
    s.add_argument("id"); s.add_argument("--says", required=True); s.add_argument("--card", default=""); s.add_argument("--angle", default="")
    s = commands.add_parser("style", help="mide un video para copiar su estilo"); s.add_argument("video")
    s = commands.add_parser("save-style", help="guarda el estilo que escribió Claude"); s.add_argument("id"); s.add_argument("file")
    s = commands.add_parser("show-style", help="un estilo guardado"); s.add_argument("id")
    s = commands.add_parser("recorded", help="marca un guion como grabado"); s.add_argument("id")
    s = commands.add_parser("open", help="abre Guiones en Reloop"); s.add_argument("id", nargs="?")
    s = commands.add_parser("delete", help="borra un guion"); s.add_argument("id")
    s.add_argument("--confirm", action="store_true", required=True, help="hace falta para borrar")
    a = parser.parse_args()
    if a.command == "pace":
        measure_pace(a.files)
    elif a.command == "save":
        save(a.file, a.id, a.open)
    elif a.command == "list":
        list_all()
    elif a.command == "show":
        show(a.id)
    elif a.command == "hook":
        add_hook(a.id, a.says, a.card, a.angle)
    elif a.command == "style":
        measure_style(a.video)
    elif a.command == "save-style":
        save_style(a.id, a.file)
    elif a.command == "show-style":
        show_style(a.id)
    elif a.command == "recorded":
        reloop.ensure_running()
        g = reloop.request("POST", f"/api/preproduction/scripts/{a.id}", {"estado": "grabado"})
        print(f"✔ «{re.sub('<[^>]+>', '', g['titulo'])}» quedó como grabado")
    elif a.command == "open":
        reloop.ensure_running()
        webbrowser.open(link(a.id))
        print(f"✔ {link(a.id)}")
    elif a.command == "delete":
        reloop.ensure_running()
        reloop.request("DELETE", f"/api/preproduction/scripts/{a.id}")
        print("✔ Guion borrado")
