"""Felia en tu compu: subir versiones para revisar y leer el feedback que dejaste.

  python felia.py abrir
      Levanta Felia (si no está corriendo) y lo abre en el navegador. Antes de prenderla la compila (felia/web →
      felia/dist): si la compilación falla, no la prende y muestra el error.
  python felia.py compilar
      Compila felia/web y pone al día felia/dist sin apagar Felia (solo lo que cambió, con el servidor al final).
  python felia.py cerrar
      Apaga Felia. Tus videos quedan guardados.
  python felia.py subir VIDEO.mp4 --titulo "Reel 1 · v1" [--carpeta Reels] [--estado revisar] [--fps 25]
                       [--skill reel] [--transcripcion VIDEO.words.json] [--codigo tienda_producto_v1]
      Sube el video, le pone miniatura, lo mete en la carpeta (la crea si no existe), le pone el estado,
      la skill que aprende con ese feedback y, si se la pasás, la transcripción para verla al lado del video.
      Con --codigo, el video se engancha con su lugar en el tablero de Contenido a escala.
      Skills: reel, intro-podcast, podcast, carrusel-podcast, ugly-ads, ecommerce, escala, historias, otro,
      y las que la persona creó y sumó a Felia (felia.py skills).
  python felia.py esperar ["hacer de nuevo"] ["aprobado"]
      Se queda mirando Felia y termina apenas un video pasa a ese estado (por defecto «hacer de nuevo»): dice cuál.
      Para trabajar con los botones de Felia: Claude lo deja corriendo y, cuando termina, lee el feedback y hace la versión nueva.
  python felia.py skills
  python felia.py skills sumar <carpeta-de-la-skill> "Nombre en Felia"
  python felia.py skills sacar <carpeta-de-la-skill>
      Las skills que se eligen en Felia al revisar: las del kit y las suyas. «sumar» agrega una skill que creó la persona
      (la de ~/.claude/skills/<carpeta>) a la lista de Felia, en la compu y en el celu; su feedback va a «Mis reglas» de su
      SKILL.md. La lista vive en ~/ekia/felia/datos/mis-skills.json: las actualizaciones del kit no la tocan.
  python felia.py lista
      Videos con estado y cantidad de comentarios.
  python felia.py feedback <id o link> [carpeta_salida] [--todos]
      Genera feedback.md (comentarios, tiempos, respuestas, estado) y una imagen por comentario con el
      cuadro del video y los dibujos encima. Sin --todos solo trae los que no están resueltos.
  python felia.py responder <id> <id_comentario> "texto"
  python felia.py resolver <id> <id_comentario>
      Contesta en el hilo como "Claude" y marca el comentario como resuelto.
  python felia.py celu prender [--sin-navegador] [--codigo-nuevo]
  python felia.py celu apagar
  python felia.py celu estado
      Felia en tu celu, en la misma wifi: prende la puerta que pide un código y abre la página con el QR (celu.py).
  python felia.py papelera
  python felia.py recuperar <id o link> [<id> ...]
      Los videos borrados van a la papelera con sus comentarios y se borran del todo a los 30 días.
      «papelera» los lista y «recuperar» los devuelve a la biblioteca (en la compu también: «Papelera», en la biblioteca).
  python felia.py respaldo [lista]
  python felia.py respaldo hacer
  python felia.py respaldo restaurar <copia> [--clave m/abc1234567.json ...]
      Copias de seguridad de comentarios, estados, guiones, tableros y carpetas (no de los videos: esos están en
      «3 Editados»). Se hace una sola cada día, al prender Felia, y se guardan las últimas 30 en felia/respaldos.
      «restaurar» repone una copia entera o solo esas claves: antes copia lo de ahora y apaga Felia un momento.
  python felia.py sandbox start [--with-my-data] | build | deploy [--dry-run] [--yes] | stop | status
      Copia de prueba de Felia en otra carpeta y otro puerto, para probar cambios sin colgar Felia real.
      Se editan sus fuentes (web/) y «build» la vuelve a compilar. «deploy» pasa las fuentes que cambiaron, compila
      Felia real (el servidor al final), comprueba que responda y, si no, vuelve atrás.
      Detalle: python felia.py sandbox --help
"""
import json, math, os, re, shutil, signal, subprocess, sys, tempfile, time, unicodedata, urllib.error, urllib.parse, urllib.request, webbrowser

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ff, celu, felia_build, respaldo

PORT = os.environ.get("FELIA_PORT", "8795")
BASE = os.environ.get("FELIA_URL", "http://127.0.0.1:" + PORT)
PART_SIZE = 8 * 1024 * 1024   # partes de 8 MB (R2 pide 5 MB o más, menos la última)
PID_FILE = os.path.join(ff.FELIA, "felia.pid")
_local = urllib.request.build_opener(urllib.request.ProxyHandler({}))   # Felia está en esta compu: nunca por un proxy

# Las skills del kit en Felia: valor que guarda el video → (nombre, carpeta de la skill que aprende con ese feedback).
KIT_SKILLS = {"reel": ("Reel", "editar-reels"), "intro-podcast": ("Intro de podcast", "intro-podcast"),
              "podcast": ("Edición de podcast", "editar-podcast"), "carrusel-podcast": ("Video para carrusel", "carrusel-de-video"),
              "ugly-ads": ("Anuncio ugly ads", "ugly-ads"), "ecommerce": ("Anuncio de e-commerce", "anuncios-ecommerce"),
              "escala": ("Contenido a escala", "contenido-a-escala"), "historias": ("Carrusel o historias", "carruseles-e-historias"),
              "otro": ("Otro", None)}
# Las skills que creó la persona y sumó a Felia: valor (= la carpeta de su skill) → nombre. Queda en «datos», con sus
# videos: las actualizaciones del kit no lo tocan. Felia recibe una copia cada vez que se prende o cambia la lista.
MY_SKILLS_FILE = os.path.join(ff.FELIA, "datos", "mis-skills.json")
SKILL_VALUE_PATTERN = re.compile(r"^[a-z0-9][a-z0-9-]{0,59}$")
SKILLS_DIR = os.path.expanduser("~/.claude/skills")


def request(method, path, data=None, raw=None, content_type="application/json"):
    body = raw if raw is not None else (json.dumps(data).encode() if data is not None else None)
    req = urllib.request.Request(BASE + path, data=body, method=method)
    if body is not None:
        req.add_header("content-type", content_type)
    req.add_header("authorization", "Bearer local")
    try:
        with _local.open(req, timeout=600) as r:
            return json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        sys.exit(f"Felia respondió {e.code} en {path}: {e.read()[:300].decode(errors='ignore')}")
    except (urllib.error.URLError, ConnectionError, TimeoutError) as e:
        sys.exit(f"Se cortó la conexión con Felia ({getattr(e, 'reason', e)}). Fijate que esté prendido (felia.py abrir) y probá de nuevo: no queda nada duplicado.")


def is_running():
    try:
        _local.open(BASE + "/api/me", timeout=3)
        return True
    except Exception:
        return False


def start():
    """Compila Felia (felia/web → felia/dist) y la prende en segundo plano, sin ventanas, aunque se cierre Claude.

    Si la compilación falla, no la prende (sería una Felia vieja): sale con el error de Vite y qué hacer.
    """
    try:
        felia_build.build_and_sync()
    except felia_build.FeliaBuildError as error:
        sys.exit(f"✗ No pude compilar Felia, así que no la prendí (seguiría la versión de antes).\n{error}\n"
                 f"Corregí el error en {ff.FELIA_WEB} y volvé a probar con: python felia.py abrir")
    missing = ff.wrangler_missing_reason()
    if missing:
        sys.exit(f"✗ No puedo prender Felia: {missing}. Después volvé a probar con: python felia.py abrir")
    log = open(os.path.join(ff.FELIA, "felia.log"), "ab")
    cmd = ff.wrangler("pages", "dev", felia_build.OUT_FOLDER, "--ip", "127.0.0.1", "--port", PORT, "--persist-to", "datos")
    kw = dict(cwd=ff.FELIA, env=ff.environment(), stdin=subprocess.DEVNULL, stdout=log, stderr=log)
    if ff.IS_WINDOWS:
        sin_ventana = subprocess.CREATE_NO_WINDOW | subprocess.CREATE_NEW_PROCESS_GROUP
        try:
            p = subprocess.Popen(cmd, creationflags=sin_ventana | subprocess.CREATE_BREAKAWAY_FROM_JOB, **kw)
        except OSError:   # algunas sesiones no dejan separarse: sin eso también anda
            p = subprocess.Popen(cmd, creationflags=sin_ventana, **kw)
    else:
        p = subprocess.Popen(cmd, start_new_session=True, **kw)
    with open(PID_FILE, "w") as f:
        f.write(str(p.pid))
    for _ in range(120):
        if is_running():
            return True
        if p.poll() is not None:
            return False
        time.sleep(1)
    return False


def build():
    """Compila felia/web y pone al día felia/dist sin apagar Felia: solo copia lo que cambió, con el servidor al final."""
    try:
        cambios = felia_build.build_and_sync()
    except felia_build.FeliaBuildError as error:
        sys.exit(f"✗ No pude compilar Felia: lo que está sirviendo quedó como estaba.\n{error}")
    if not cambios["changed"] and not cambios["removed"]:
        print("✔ Felia compilada: no cambió nada")
        return
    for ruta in cambios["changed"]:
        print(f"  ↻ {ruta}")
    for ruta in cambios["removed"]:
        print(f"  · {ruta} (ya no está)")
    print(f"✔ Felia compilada: {len(cambios['changed'])} archivo(s) al día en {ff.FELIA_DIST}")


def duenos_del_puerto():
    """Qué programas están escuchando en el puerto de Felia."""
    if ff.IS_WINDOWS:
        r = subprocess.run(["netstat", "-ano", "-p", "TCP"], capture_output=True, text=True, errors="replace")
        # el estado sale traducido según el idioma de Windows («ESCUCHANDO»): se reconoce por la dirección remota vacía
        return {int(c[-1]) for c in (l.split() for l in r.stdout.splitlines()) if len(c) >= 5 and c[1].endswith(":" + PORT) and c[2] in ("0.0.0.0:0", "[::]:0") and c[-1].isdigit()}
    if shutil.which("lsof"):
        r = subprocess.run(["lsof", "-t", "-iTCP:" + PORT, "-sTCP:LISTEN"], capture_output=True, text=True)
        return {int(x) for x in r.stdout.split()}
    # en Linux, si no está lsof: ss, que viene siempre (… users:(("workerd",pid=1234,fd=3)))
    r = subprocess.run(["ss", "-ltnpH", f"sport = :{PORT}"], capture_output=True, text=True, errors="replace")
    return {int(x) for x in re.findall(r"pid=(\d+)", r.stdout)}


def comando_de(pid):
    """La línea de comando de un programa (vacío si no se puede saber)."""
    try:
        if ff.IS_WINDOWS:
            r = subprocess.run(["powershell", "-NoProfile", "-Command", f"(Get-CimInstance Win32_Process -Filter 'ProcessId={int(pid)}').CommandLine"],
                               capture_output=True, text=True, errors="replace", timeout=30)
        else:
            r = subprocess.run(["ps", "-o", "args=", "-p", str(int(pid))], capture_output=True, text=True, errors="replace")
        return r.stdout.strip()
    except Exception:
        return ""


def es_nuestro(pid):
    """¿Ese programa es Felia de esta carpeta? Si no se puede saber, se asume que sí (como antes)."""
    linea = comando_de(pid)
    return not linea or os.path.normcase(ff.FELIA) in os.path.normcase(linea)


def huerfanos():
    """Copias de Felia de esta carpeta que quedaron vivas sin escuchar el puerto (solo en Mac: en Windows se apaga el árbol entero)."""
    if ff.IS_WINDOWS:
        return set()
    r = subprocess.run(["ps", "-eo", "pid=,args="], capture_output=True, text=True, errors="replace")
    raiz = os.path.join(ff.FELIA, "node_modules")
    # solo el «pages dev» de Felia: otros programas que usan el mismo wrangler no se tocan
    return {int(l.split(None, 1)[0]) for l in r.stdout.splitlines()
            if raiz in l and " pages dev " in l and l.split(None, 1)[0].isdigit() and int(l.split(None, 1)[0]) != os.getpid()}


def stop():
    """Apaga Felia (solo el de esta carpeta: si otro programa usa el puerto, no lo toca). Los videos quedan guardados en la carpeta datos."""
    todos = duenos_del_puerto()
    pids = {p for p in todos if es_nuestro(p)} | huerfanos()
    ajenos = todos - pids
    guardado = None
    if os.path.exists(PID_FILE):
        try:
            guardado = int(open(PID_FILE).read().strip())
        except ValueError:
            pass
    if not pids and guardado is None:
        celu.stop_gate()
        print("Felia ya estaba apagada" + (f" (el puerto {PORT} lo usa otro programa: no lo toqué)" if ajenos else ""))
        return
    if ff.IS_WINDOWS:
        for p in pids | ({guardado} if guardado and es_nuestro(guardado) else set()):
            subprocess.run(["taskkill", "/PID", str(p), "/T", "/F"], capture_output=True)
    else:
        if guardado and es_nuestro(guardado):
            try:
                os.killpg(guardado, signal.SIGTERM)
            except (ProcessLookupError, PermissionError):
                pass
        for p in pids:
            try:
                os.kill(p, signal.SIGTERM)
            except (ProcessLookupError, PermissionError):
                pass
    if os.path.exists(PID_FILE):
        os.remove(PID_FILE)
    for _ in range(50):   # espera a que se apague de verdad, así nadie lo prende de nuevo mientras se cierra
        if not ({p for p in duenos_del_puerto() if p not in ajenos} | huerfanos()):
            break
        time.sleep(0.2)
    celu.stop_gate()   # sin Felia, la puerta del celu no tiene a quién pasarle los pedidos (vuelve a prenderse con Felia)
    try:   # el ayudante de Contenido a escala también descansa (vuelve a prenderse con Felia si lo habías dejado prendido)
        import escala
        escala.stop_helper()
    except Exception:
        pass
    if ajenos:
        print(f"⚠️  El puerto {PORT} lo usa otro programa que no es tu Felia: no lo toqué.")
    print("✔ Felia apagada")


def ensure_running(open_browser=False):
    """Si Felia no está corriendo, lo levanta (y le pasa la lista de skills de la persona)."""
    if not is_running():
        if not start():
            ultimas = ""
            try:
                ultimas = open(os.path.join(ff.FELIA, "felia.log"), encoding="utf-8", errors="replace").read()[-1500:]
            except OSError:
                pass
            sys.exit(f"Felia no arrancó. Pedile a Claude que lo revise (mirá {os.path.join(ff.FELIA, 'felia.log')}).\n{ultimas}")
        pasar_mis_skills()
    respaldo.create_if_due()   # 28/11/2026: la copia de seguridad de todos los días (comentarios, guiones, estados); si falla, solo avisa
    celu.start_if_enabled()
    try:   # el ayudante de Contenido a escala, si lo dejaste prendido (escala.py ayudante prender)
        import escala
        escala.start_helper_if_enabled()
    except Exception:
        pass
    if open_browser:
        print(f"✔ Felia lista: {BASE}")
        webbrowser.open(BASE)


# ---------------------------------------------------------------- tus skills en Felia
def leer_mis_skills():
    try:
        with open(MY_SKILLS_FILE, encoding="utf-8") as f:
            m = json.load(f)
    except (OSError, ValueError):
        return {}
    if not isinstance(m, dict):
        return {}
    return {v: str((n.get("nombre") if isinstance(n, dict) else n) or v).strip()[:60] or v for v, n in m.items() if SKILL_VALUE_PATTERN.match(str(v)) and v not in KIT_SKILLS}


def guardar_mis_skills(m):
    os.makedirs(os.path.dirname(MY_SKILLS_FILE), exist_ok=True)
    tmp = MY_SKILLS_FILE + ".tmp"
    with open(tmp, "w", encoding="utf-8", newline="\n") as f:
        json.dump(m, f, ensure_ascii=False, indent=1)
        f.write("\n")
    os.replace(tmp, MY_SKILLS_FILE)


def pasar_mis_skills():
    """Le pasa a Felia la lista de la persona (la de datos/mis-skills.json). Si Felia es de una versión sin skills propias, no hace nada."""
    req = urllib.request.Request(BASE + "/api/skills", data=json.dumps(leer_mis_skills()).encode(), method="PUT",
                                 headers={"content-type": "application/json", "authorization": "Bearer local"})
    try:
        with _local.open(req, timeout=20) as r:
            return json.loads(r.read() or b"{}").get("skills")
    except Exception:
        return None


def all_skills():
    """valor → (nombre, carpeta de la skill o None, ¿es suya?), en el orden de Felia: las del kit, las suyas y «Otro»."""
    out = {v: (n, c, False) for v, (n, c) in KIT_SKILLS.items() if v != "otro"}
    out.update({v: (n, v, True) for v, n in leer_mis_skills().items()})
    out["otro"] = (KIT_SKILLS["otro"][0], None, False)
    return out


def work_folder():
    try:
        for l in open(os.path.join(ff.KIT_DIR, ".instalado"), encoding="utf-8"):
            if l.startswith("kit="):
                return l.strip()[4:]
    except OSError:
        pass
    return ""


def skill_md(skill_folder):
    """Dónde está el SKILL.md de una skill: en ~/.claude/skills o en la carpeta de trabajo (.claude/skills)."""
    for raiz in (SKILLS_DIR, os.path.join(work_folder(), ".claude", "skills"), os.path.join(os.getcwd(), ".claude", "skills")):
        p = os.path.join(raiz, skill_folder, "SKILL.md")
        if skill_folder and os.path.isfile(p):
            return p
    return None


def skills_creadas():
    """Las skills que hay en la compu y no son del kit (las candidatas a sumar a Felia)."""
    del_kit = {c for _, c in KIT_SKILLS.values() if c} | {"feedback-felia", "ayuda", "preproduccion"}
    vistas = []
    for raiz in (SKILLS_DIR, os.path.join(work_folder(), ".claude", "skills")):
        try:
            vistas += [d for d in sorted(os.listdir(raiz)) if d not in del_kit and os.path.isfile(os.path.join(raiz, d, "SKILL.md"))]
        except OSError:
            pass
    return list(dict.fromkeys(vistas))


def _slug(t):
    t = unicodedata.normalize("NFD", str(t).strip().lower())
    t = "".join(c for c in t if unicodedata.category(c) != "Mn")
    return re.sub(r"-+", "-", re.sub(r"[^a-z0-9]+", "-", t)).strip("-")


def asegurar_mis_reglas(p):
    """Si la skill no tiene la sección «Mis reglas», se agrega al final: ahí va lo que se aprende del feedback de Felia."""
    t = open(p, encoding="utf-8").read()
    if "## Mis reglas" in t:
        return False
    with open(p, "a", encoding="utf-8", newline="\n") as f:
        f.write(("" if t.endswith("\n") else "\n") + "\n## Mis reglas\n(Acá se suman las correcciones que dejes en Felia, con la fecha. "
                "Si alguna choca con una regla de arriba, gana la tuya.)\n")
    return True


def skills_cmd(rest):
    sub_ = rest[0] if rest else "lista"
    if sub_ == "sumar":
        if len(rest) < 2:
            sys.exit('Uso: felia.py skills sumar <carpeta-de-la-skill> "Nombre en Felia"')
        pedido = rest[1]
        nombre = " ".join(rest[2:]).strip().strip("«»\"'")[:60]
        valor = next((v for v in (pedido, pedido.lower(), _slug(pedido)) if skill_md(v)), None)
        if not valor:   # por el nombre: «Estilo Kallaway» → estilo-kallaway, sin importar mayúsculas
            valor = next((d for d in skills_creadas() if _slug(d) == _slug(pedido)), None)
        if _slug(pedido) in KIT_SKILLS or pedido in {c for _, c in KIT_SKILLS.values()}:
            v = _slug(pedido) if _slug(pedido) in KIT_SKILLS else next(k for k, (_, c) in KIT_SKILLS.items() if c == pedido)
            sys.exit(f"«{pedido}» ya es del kit: en Felia aparece como «{KIT_SKILLS[v][0]}».")
        if not valor:
            otras = skills_creadas()
            sys.exit(f"No encontré la skill «{pedido}» en {SKILLS_DIR}. Primero hay que crearla (una carpeta con su SKILL.md)."
                     + (f"\nSkills tuyas que encontré: {', '.join(otras)}" if otras else "\nNo encontré ninguna skill tuya todavía."))
        if not SKILL_VALUE_PATTERN.match(valor):
            sys.exit(f"La carpeta de la skill se llama «{valor}»: para Felia tiene que ser en minúsculas, sin espacios ni acentos "
                     f"(por ejemplo «{_slug(valor)}»). Renombrala y probá de nuevo.")
        if valor in KIT_SKILLS or valor in {c for _, c in KIT_SKILLS.values()}:
            sys.exit(f"«{valor}» ya es una skill del kit: ya está en Felia.")
        m = leer_mis_skills()
        m[valor] = nombre or m.get(valor) or valor.replace("-", " ").capitalize()
        guardar_mis_skills(m)
        md = skill_md(valor)
        agregada = asegurar_mis_reglas(md)
        ensure_running()
        ok = pasar_mis_skills()
        print(f"✔ «{m[valor]}» está en la lista de Felia (en la compu y en el celu). Elegila en «Skill» al revisar un video, "
              f"o subí con --skill {valor}.")
        print(f"  El feedback de esos videos va a «Mis reglas» de {md}" + (" (le agregué esa sección al final)." if agregada else "."))
        print(f"  Tu lista queda guardada en {MY_SKILLS_FILE}: las actualizaciones del kit no la tocan.")
        if ok is None:
            print("⚠️  La Felia que está prendida es de una versión anterior: cerrala y abrila de nuevo (felia.py cerrar y felia.py abrir).")
    elif sub_ == "sacar":
        if len(rest) < 2:
            sys.exit("Uso: felia.py skills sacar <carpeta-de-la-skill>")
        m = leer_mis_skills()
        v = rest[1] if rest[1] in m else next((k for k, n in m.items() if _slug(n) == _slug(rest[1]) or k == _slug(rest[1])), None)
        if not v:
            sys.exit(f"«{rest[1]}» no está en tu lista de Felia. Tu lista: {', '.join(m) or 'vacía'}")
        n = m.pop(v)
        guardar_mis_skills(m)
        ensure_running()
        pasar_mis_skills()
        print(f"✔ Saqué «{n}» de la lista de Felia. La skill sigue en tu compu, y los videos que la tenían quedan sin skill elegida.")
    else:
        for v, (n, c, mia) in all_skills().items():
            donde = skill_md(c) if c else None
            print(f"{v:22s} {n}" + (" · TUYA" if mia else "") + (f" → {donde}" if donde else (" (no encontré su SKILL.md)" if mia else "")))
        print(f"\nTu lista: {MY_SKILLS_FILE}")
        otras = [d for d in skills_creadas() if d not in leer_mis_skills()]
        if otras:
            print(f"Skills tuyas que todavía no están en Felia: {', '.join(otras)}")


def _norm(t):
    t = unicodedata.normalize("NFD", t.lower())
    return " ".join("".join(c for c in t if c.isalnum() or c == " ").split())


def folder_id(nombre):
    """La carpeta con ese nombre (sin importar mayúsculas ni acentos); si no existe, se crea."""
    fs = request("GET", "/api/folders")
    for f in fs:
        if _norm(f["name"]) == _norm(nombre):
            return f["id"]
    return request("POST", "/api/folders", {"name": nombre})["id"]


def segments(words):
    """Palabras de transcribir.py → frases cortas con tiempo (para el panel de transcripción de Felia)."""
    out, cur = [], None
    for w in words:
        if cur and (w["start"] - cur["e"] > 0.6 or len(cur["t"].split()) >= 12):
            out.append(cur)
            cur = None
        if not cur:
            cur = {"s": w["start"], "e": w["end"], "t": w["word"]}
        else:
            cur["t"] += " " + w["word"]
            cur["e"] = w["end"]
        if w["word"][-1:] in ".?!":
            out.append(cur)
            cur = None
    if cur:
        out.append(cur)
    return out


def transcripcion_de(video, transcripcion, dur):
    """Las palabras con tiempos del video que se sube. Si la que pasaron no existe o es de otro video, se transcribe este."""
    if transcripcion and os.path.exists(transcripcion):
        with open(transcripcion, encoding="utf-8") as f:
            words = json.load(f)
        if not words or words[-1]["end"] <= dur + 0.5:
            return words
        print(f"⚠️  «{transcripcion}» es más larga que el video (seguramente es la del crudo): transcribo el video que subo.", flush=True)
    else:
        print(f"… no encontré «{transcripcion}»: transcribo el video que subo.", flush=True)
    with tempfile.TemporaryDirectory() as td:
        subprocess.run([sys.executable, os.path.join(os.path.dirname(os.path.abspath(__file__)), "transcribir.py"), video, "--salida", td],
                       check=True, stdout=subprocess.DEVNULL)
        with open(os.path.join(td, os.path.splitext(os.path.basename(video))[0] + ".words.json"), encoding="utf-8") as f:
            return json.load(f)


def upload(video, titulo, nombre_carpeta, estado, fps, skill, transcripcion, codigo=""):
    if not os.path.exists(video):
        sys.exit(f"No encuentro el video «{video}»")
    ensure_running()
    if skill and skill not in all_skills():
        sys.exit(f"La skill «{skill}» no está en Felia. Usá una de estas: {', '.join(all_skills())}. "
                 f"Si es una skill que creó la persona, primero sumala: felia.py skills sumar {skill} \"Nombre\"")
    # todo lo que puede fallar se prepara ANTES de crear el video en Felia: así nunca queda uno a medias ni duplicado
    info = json.loads(subprocess.run([ff.ffprobe(), "-v", "error", "-select_streams", "v:0", "-show_entries",
                                      "stream=width,height:format=duration", "-of", "json", video],
                                     capture_output=True, text=True, encoding="utf-8", errors="replace", check=True).stdout)
    w, h = info["streams"][0]["width"], info["streams"][0]["height"]
    dur = float(info["format"]["duration"])
    cambios = {}
    if estado:
        cambios["status"] = estado
    if skill:
        cambios["skill"] = skill
    if codigo:
        cambios["code"] = codigo
    if transcripcion:
        cambios["tx"] = {"segments": segments(transcripcion_de(video, transcripcion, dur))}
    with tempfile.TemporaryDirectory() as td:   # miniatura: un cuadro del primer segundo
        jpg = os.path.join(td, "t.jpg")
        subprocess.run([ff.ffmpeg(), "-v", "error", "-y", "-ss", "0.6", "-i", video, "-frames:v", "1", "-vf", "scale=480:-2", jpg], check=True)
        with open(jpg, "rb") as f:
            miniatura = f.read()
    fid = folder_id(nombre_carpeta) if nombre_carpeta else None
    vid = request("POST", "/api/upload/start", {"title": titulo, "type": "video/mp4", "duration": dur, "w": w, "h": h,
                                              "fps": fps, "folder": fid, "cam": False, "camIn": False})["vid"]
    try:
        up = request("POST", f"/api/upload/open?vid={vid}&type=video/mp4", {})["uploadId"]
        partes = []
        with open(video, "rb") as f:
            n = 1
            while True:
                trozo = f.read(PART_SIZE)
                if not trozo:
                    break
                r = request("PUT", f"/api/upload/part?vid={vid}&uploadId={urllib.parse.quote(up)}&n={n}", raw=trozo,
                          content_type="application/octet-stream")
                partes.append({"partNumber": r.get("partNumber", n), "etag": r.get("etag")})
                n += 1
        link = request("POST", "/api/upload/finish", {"vid": vid, "uploadId": up, "parts": partes, "kind": "v"})["url"]
        request("PUT", f"/api/thumb/{vid}", raw=miniatura, content_type="image/jpeg")
        if cambios:
            request("PATCH", f"/api/meta/{vid}", cambios)
    except BaseException:
        try:   # si se cortó a la mitad, se saca de Felia: al reintentar no queda duplicado
            request("POST", "/api/videos/bulk", {"vids": [vid], "action": "delete"})
        except BaseException:
            pass
        raise
    print(json.dumps({"vid": vid, "link": link, "carpeta": nombre_carpeta or None, "estado": estado or None, "skill": skill or None}, ensure_ascii=False))


def wait_for_status(estados, desde_ahora=True, cada=10):
    """Se queda mirando Felia hasta que un video pase a uno de esos estados (por ejemplo «hacer de nuevo») y lo dice.
    Para que tu Claude trabaje con los botones de Felia: lo corre en segundo plano y, cuando termina, hace lo que pediste."""
    ensure_running()
    # también las piezas del Estudio (historias y carruseles): allá los estados se escriben con guion bajo
    est_estados = {e.replace(" ", "_") for e in estados}

    def piezas():
        try:
            return request("GET", "/api/est/piezas").get("piezas") or []
        except SystemExit:   # una Felia vieja, sin Estudio
            return []

    antes = {} if not desde_ahora else {v["vid"]: v.get("status") for v in request("GET", "/api/videos")}
    antes_est = {} if not desde_ahora else {p["id"]: p.get("estado") for p in piezas()}
    while True:
        for v in request("GET", "/api/videos"):
            s = v.get("status")
            if s in estados and antes.get(v["vid"]) != s:
                print(json.dumps({"vid": v["vid"], "estado": s, "titulo": v.get("title"), "link": f"{BASE}/v/{v['vid']}",
                                  "comentarios": v.get("comments", 0)}, ensure_ascii=False), flush=True)
                return
            antes[v["vid"]] = s
        for p in piezas():
            s = p.get("estado")
            if s in est_estados and antes_est.get(p["id"]) != s:
                print(json.dumps({"pieza": p["id"], "estado": s.replace("_", " "), "tipo": p.get("tipo"), "titulo": p.get("titulo"),
                                  "link": f"{BASE}/estudio#/pieza/{p['id']}",
                                  "siguiente": f"estudio.py ver {p['id']} y después estudio.py version {p['id']} <config>"}, ensure_ascii=False), flush=True)
                return
            antes_est[p["id"]] = s
        time.sleep(cada)


def list_videos():
    ensure_running()
    for v in request("GET", "/api/videos"):
        print(f"{v['vid']}  {v.get('status') or 'sin estado':15s} {v.get('comments', 0):3d} coment.  {v['title']}  →  {BASE}/v/{v['vid']}")


def feedback(args, todos):
    ensure_running()
    vid = re.search(r"([a-f0-9]{10})", args[0]).group(1)
    out = args[1] if len(args) > 1 else f"felia_feedback_{vid}"
    os.makedirs(out, exist_ok=True)
    from PIL import Image, ImageDraw, ImageFont
    meta = request("GET", f"/api/meta/{vid}")
    fps = meta.get("fps") or 30
    tc = lambda s: "%02d:%02d:%02d:%02d" % (int(s) // 3600, int(s) // 60 % 60, int(s) % 60, int((s % 1) * fps + 1e-6))
    coms = sorted(meta.get("comments") or [], key=lambda c: c["t"])
    if not todos:
        coms = [c for c in coms if not c.get("resolved")]

    def frame(t, path):
        for tt in (t, max(0, t - 0.3), max(0, t - 1.0)):   # un comentario justo al final no tiene cuadro: se prueba antes
            r = subprocess.run([ff.ffmpeg(), "-v", "error", "-y", "-ss", f"{tt:.3f}", "-i", f"{BASE}/raw/{vid}", "-frames:v", "1", path], capture_output=True)
            if r.returncode == 0 and os.path.exists(path):
                return
        Image.new("RGB", (640, 360), "black").save(path)

    def shapes(img, lista_):
        d = ImageDraw.Draw(img)
        W, H = img.size
        lw = max(4, int(W * 0.004))
        P = lambda x, y: (x * W, y * H)
        for s in lista_:
            col = s.get("color", "#22C55E")
            if s["tool"] == "pen" and s.get("pts"):
                d.line([P(*p) for p in s["pts"]], fill=col, width=lw, joint="curve")
            elif s["tool"] in ("rect", "ellipse"):
                a, b = P(min(s["x1"], s["x2"]), min(s["y1"], s["y2"]))
                c, e = P(max(s["x1"], s["x2"]), max(s["y1"], s["y2"]))
                (d.rectangle if s["tool"] == "rect" else d.ellipse)([a, b, c, e], outline=col, width=lw)
            elif s["tool"] == "arrow":
                (a, b), (c, e) = P(s["x1"], s["y1"]), P(s["x2"], s["y2"])
                d.line([a, b, c, e], fill=col, width=lw)
                an, L = math.atan2(e - b, c - a), max(18, W * 0.022)
                d.polygon([(c, e), (c - L * math.cos(an - .45), e - L * math.sin(an - .45)), (c - L * math.cos(an + .45), e - L * math.sin(an + .45))], fill=col)
            elif s["tool"] == "text":
                try:
                    f = ImageFont.truetype(ff.font("Poppins-SemiBold"), int(H * 0.045))
                except SystemExit:
                    f = None
                d.text(P(s["x1"], s["y1"] - 0.04), s.get("text", ""), fill=col, font=f, stroke_width=3, stroke_fill="black")

    def pin(img, p, col):
        d = ImageDraw.Draw(img)
        W, H = img.size
        x, y, r = p["x"] * W, p["y"] * H, max(12, int(W * 0.012))
        d.ellipse([x - r, y - 2.6 * r, x + r, y - 0.6 * r], fill=col, outline="white", width=3)
        d.polygon([(x - r * 0.75, y - 1.2 * r), (x + r * 0.75, y - 1.2 * r), (x, y)], fill=col)
        d.ellipse([x - 4, y - 4, x + 4, y + 4], fill="white")

    sk = meta.get("skill")
    n_sk, c_sk, mia = all_skills().get(sk, (None, None, False))
    if not sk:
        aprende = "sin elegir"
    elif sk == "otro":
        aprende = "otra (preguntale a la persona en qué skill guardar las reglas)"
    elif not c_sk:
        aprende = f"«{sk}», que ya no está en la lista de Felia (preguntale a la persona en qué skill guardar las reglas)"
    else:
        donde = skill_md(c_sk)
        aprende = (f"{'tu skill' if mia else 'skill'} {c_sk} («{n_sk}»): las reglas van a «Mis reglas» de "
                   + (donde or f"~/.claude/skills/{c_sk}/SKILL.md (no encontré ese archivo: preguntale a la persona dónde está su skill)"))
    md = [f"# Feedback de \"{meta.get('title')}\" ({BASE}/v/{vid})",
          f"{len(coms)} comentario(s){'' if todos else ' sin resolver'} · {fps} fps",
          f"Skill que aprende: {aprende} · Estado: {meta.get('status') or 'sin estado'}", ""]
    for i, c in enumerate(coms, 1):
        t = c["t"] if c.get("out") is None else c["t"] + min(0.5, (c["out"] - c["t"]) / 2)
        img_path = os.path.join(out, f"{i:02d}_{tc(c['t']).replace(':', '-')}.jpg")
        frame(t, img_path)
        if c.get("draw") or c.get("pin"):
            im = Image.open(img_path).convert("RGB")
            if c.get("draw"):
                shapes(im, c["draw"])
            if c.get("pin"):
                pin(im, c["pin"], c.get("color") or "#EF4444")
            im.save(img_path, quality=88)
        rng = f"{tc(c['t'])} → {tc(c['out'])}" if c.get("out") is not None else tc(c["t"])
        vd = {"bien": " · ✓ BIEN", "mal": " · ✗ MAL"}.get(c.get("verdict"), "")
        pn = f" · 📍 x {round(c['pin']['x'] * 100)}%, y {round(c['pin']['y'] * 100)}%" if c.get("pin") else ""
        md += [f"## {i}. {c['name']} · {rng}{vd}{' · RESUELTO' if c.get('resolved') else ''}  (id {c['id']})",
               c.get("text") or "(solo dibujo)",
               f"Dibujos: {', '.join(s['tool'] for s in c.get('draw') or []) or 'ninguno'}{pn} · imagen: {os.path.basename(img_path)}"]
        for r in c.get("replies") or []:
            md.append(f"  - ↳ **{r['name']}**: {r['text']}")
        md.append("")
    open(os.path.join(out, "feedback.md"), "w", encoding="utf-8").write("\n".join(md))
    print(os.path.abspath(out))
    print("\n".join(md))


if __name__ == "__main__":
    import argparse
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    cmd, rest = sys.argv[1], sys.argv[2:]
    if cmd == "abrir":
        ensure_running(open_browser=True)
    elif cmd == "levantar":
        ensure_running()
    elif cmd == "compilar":
        build()
    elif cmd == "cerrar":
        stop()
    elif cmd == "subir":
        ap = argparse.ArgumentParser(prog="felia.py subir")
        ap.add_argument("video"); ap.add_argument("--titulo", required=True); ap.add_argument("--carpeta", default="")
        ap.add_argument("--estado", default="revisar"); ap.add_argument("--fps", type=int, default=25)
        ap.add_argument("--skill", default=""); ap.add_argument("--transcripcion", default=""); ap.add_argument("--codigo", default="")
        a = ap.parse_args(rest)
        upload(a.video, a.titulo, a.carpeta, a.estado, a.fps, a.skill, a.transcripcion, a.codigo)
    elif cmd == "lista":
        list_videos()
    elif cmd == "feedback":
        feedback([x for x in rest if not x.startswith("--")], "--todos" in rest)
    elif cmd == "skills":
        skills_cmd(rest)
    elif cmd == "esperar":
        quiero = [x for x in rest if not x.startswith("--")] or ["hacer de nuevo"]
        wait_for_status(set(quiero))
    elif cmd == "celu":
        sub_ = rest[0] if rest else "estado"
        if sub_ == "prender":
            celu.start(open_browser="--sin-navegador" not in rest, new_code="--codigo-nuevo" in rest)
        elif sub_ == "apagar":
            celu.stop()
        else:
            celu.status()
    elif cmd == "papelera":
        ensure_running()
        datos = request("GET", "/api/papelera")
        if not datos["videos"]:
            print("La papelera está vacía.")
        for v in datos["videos"]:
            print(f"{v['vid']}  borrado {v['papelera'][:10]} · {v.get('comments', 0)} coment.  {v['title']}")
        if datos.get("vaciados"):
            print(f"(se borraron del todo {datos['vaciados']} que llevaban más de {datos['dias']} días)")
    elif cmd == "recuperar":
        ensure_running()
        vids = [m.group(1) for x in rest for m in [re.search(r"([a-f0-9]{10})", x)] if m]
        if not vids:
            sys.exit("Decime qué video recuperar: felia.py recuperar <id o link> (los ves con felia.py papelera)")
        r = request("POST", "/api/videos/bulk", {"vids": vids, "action": "restore"})
        print(f"✔ {r['n']} video(s) de vuelta en la biblioteca" if r["n"] else "Ninguno de esos videos estaba en la papelera")
    elif cmd == "respaldo":
        sub_ = rest[0] if rest else "lista"
        if sub_ == "hacer":
            backup_folder, manifiesto = respaldo.create()
            print(f"✔ Copia hecha: {backup_folder} ({len(manifiesto['objetos'])} objetos)")
        elif sub_ == "restaurar":
            if len(rest) < 2:
                sys.exit("Decime qué copia: felia.py respaldo restaurar <copia> (las ves con felia.py respaldo lista)")
            copia = rest[1] if os.path.isdir(rest[1]) else os.path.join(respaldo.BACKUPS_DIR, rest[1])
            if not os.path.isfile(os.path.join(copia, respaldo.MANIFEST_FILE)):
                sys.exit(f"No encontré la copia «{rest[1]}» (las ves con felia.py respaldo lista)")
            claves = [rest[i + 1] for i, x in enumerate(rest) if x == "--clave" and i + 1 < len(rest)]
            antes, _ = respaldo.create(reason=f"antes de restaurar {os.path.basename(copia)}")
            print(f"✔ Copié lo de ahora en {antes} (para deshacer: felia.py respaldo restaurar {os.path.basename(antes)})")
            stop()
            try:
                repuestos = respaldo.restore(copia, claves or None)
            finally:
                ensure_running()
            print(f"✔ Repuse {len(repuestos)} objeto(s) de la copia {os.path.basename(copia)}")
        else:
            respaldo.list_backups()
    elif cmd == "sandbox":
        import felia_sandbox
        sys.exit(felia_sandbox.main(rest))
    elif cmd in ("responder", "resolver"):
        ensure_running()
        vid = re.search(r"([a-f0-9]{10})", rest[0]).group(1)
        if cmd == "responder":
            request("POST", f"/api/reply/{vid}", {"cid": rest[1], "name": "Claude", "text": rest[2]})
        else:
            request("POST", f"/api/resolve/{vid}", {"cid": rest[1], "resolved": True, "name": "Claude"})
        print("✔ listo")
    else:
        sys.exit(__doc__)
