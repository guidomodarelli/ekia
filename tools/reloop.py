"""Reloop en tu compu: subir versiones para revisar y leer el feedback que dejaste.

  python reloop.py open
      Levanta Reloop (si no está corriendo) y lo abre en el navegador. Antes de prenderlo lo compila (reloop/web →
      reloop/dist): si la compilación falla, no lo prende y muestra el error.
  python reloop.py start
      Lo mismo que «open», sin abrir el navegador.
  python reloop.py build
      Compila reloop/web y pone al día reloop/dist sin apagar Reloop (solo lo que cambió, con el servidor al final).
      Lo que ya no está se borra recién cuando Reloop atiende con el servidor nuevo (si no aparece en 60 s, falla
      sin borrar nada).
  python reloop.py stop
      Apaga Reloop. Tus videos quedan guardados.
  python reloop.py upload VIDEO.mp4 --title "Reel 1 · v1" [--folder Reels] [--status review] [--fps 25]
                       [--skill reel] [--transcript VIDEO.words.json] [--code tienda_producto_v1]
      Sube el video, le pone miniatura, lo mete en la carpeta (la crea si no existe), le pone el estado,
      la skill que aprende con ese feedback y, si se la pasás, la transcripción para verla al lado del video.
      Con --code, el video se engancha con su lugar en el tablero de Contenido a escala.
      Skills: reel, intro-podcast, podcast, carrusel-podcast, ugly-ads, ecommerce, escala, historias, otro,
      y las que la persona creó y sumó a Reloop (reloop.py skills).
  python reloop.py wait [redo] [approved]
      Se queda mirando Reloop y termina apenas un video pasa a ese estado (por defecto redo, «Hacer de nuevo»): dice cuál.
      Estados: review (Revisar), redo (Hacer de nuevo), approved (Aprobado), rejected (Rechazado).
      Para trabajar con los botones de Reloop: Claude lo deja corriendo y, cuando termina, lee el feedback y hace la versión nueva.
  python reloop.py skills [list]
  python reloop.py skills add <carpeta-de-la-skill> "Nombre en Reloop"
  python reloop.py skills remove <carpeta-de-la-skill>
      Las skills que se eligen en Reloop al revisar: las del kit y las suyas. «add» agrega una skill que creó la persona
      (la de ~/.claude/skills/<carpeta>) a la lista de Reloop, en la compu y en el celu; su feedback va a «Mis reglas» de su
      SKILL.md. La lista vive en ~/ekia/reloop/data/custom-skills.json: las actualizaciones del kit no la tocan.
  python reloop.py list
      Videos con estado y cantidad de comentarios.
  python reloop.py feedback <id o link> [carpeta_salida] [--all]
      Genera feedback.md (comentarios, tiempos, respuestas, estado) y una imagen por comentario con el
      cuadro del video y los dibujos encima. Sin --all solo trae los que no están resueltos.
  python reloop.py reply <id> <id_comentario> "texto"
  python reloop.py resolve <id> <id_comentario>
      Contesta en el hilo como "Claude" y marca el comentario como resuelto.
  python reloop.py phone start [--no-browser] [--new-code]
  python reloop.py phone stop
  python reloop.py phone status
      Reloop en tu celu, en la misma wifi: prende la puerta que pide un código y abre la página con el QR (phone.py).
  python reloop.py trash
  python reloop.py restore <id o link> [<id> ...]
      Los videos borrados van a la papelera con sus comentarios y se borran del todo a los 30 días.
      «trash» los lista y «restore» los devuelve a la biblioteca (en la compu también: «Papelera», en la biblioteca).
  python reloop.py backup [list]
  python reloop.py backup create
  python reloop.py backup restore <copia> [--key m/abc1234567.json ...]
      Copias de seguridad de comentarios, estados, guiones, tableros y carpetas (no de los videos: esos están en
      «3 Editados»). Se hace una sola cada día, al prender Reloop, y se guardan las últimas 30 en reloop/backups.
      «restore» repone una copia entera o solo esas claves: antes copia lo de ahora y apaga Reloop un momento.
  python reloop.py migrate [--restore <respaldo>]
      Pasa tus datos al formato nuevo (nombres en inglés, esquema 2) si todavía no se pasaron, y antes, si el kit
      todavía tiene la carpeta de Felia (felia/), pasa lo tuyo a reloop/ (folder_migration.py). No hace falta
      correrlo: «open» y «start» lo hacen solos antes de prender Reloop. Antes hace un respaldo completo en
      reloop/backups/before-schema-2-<fecha>; con --restore vuelve a ese respaldo (con Reloop apagado).
  python reloop.py sandbox start [--with-my-data] | build | deploy [--dry-run] [--yes] | stop | status
      Copia de prueba de Reloop en otra carpeta y otro puerto, para probar cambios sin colgar Reloop real.
      Se editan sus fuentes (web/) y «build» la vuelve a compilar. «deploy» pasa las fuentes que cambiaron, compila
      Reloop real (el servidor al final), comprueba que responda y, si no, vuelve atrás.
      Detalle: python reloop.py sandbox --help
  python reloop.py dev [--no-browser]
      La app de React (reloop/web/src/app) con recarga en vivo: corre «bun run dev» de reloop/ con el Bun y el Node del kit
      y abre el navegador. Vite, en un puerto libre propio (nunca 8795 ni 8796), sirve la app y, en el mismo proceso,
      el servidor de Reloop con sus propios datos de prueba (reloop/dev-data): no usa ni toca el Reloop prendido. No
      prende otro wrangler. Editar un componente se ve al instante, sin recargar la página. Ctrl+C lo apaga.
"""
import json, math, os, re, shutil, signal, subprocess, sys, tempfile, time, unicodedata, urllib.error, urllib.parse, urllib.request, webbrowser

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ff, phone, reloop_build, backup, data_migration, folder_migration

PORT = os.environ.get("RELOOP_PORT", "8795")
BASE = os.environ.get("RELOOP_URL", "http://127.0.0.1:" + PORT)
PART_SIZE = 8 * 1024 * 1024   # 8 MB parts (R2 needs 5 MB or more, except the last one)
PID_FILE = os.path.join(ff.RELOOP, "server.pid")
LOG_FILE = os.path.join(ff.RELOOP, "server.log")
VIDEO_STATUS_LABELS = {"review": "Revisar", "redo": "Hacer de nuevo", "approved": "Aprobado", "rejected": "Rechazado"}   # saved value → what the person reads
VIDEO_STATUSES = tuple(VIDEO_STATUS_LABELS)
# The Estudio still saves its pieces' status in Spanish (its documents move to English with the skills): the same buttons
STUDIO_STATUSES = {"review": "revisar", "redo": "hacer_de_nuevo", "approved": "aprobado", "rejected": "rechazado"}
_local = urllib.request.build_opener(urllib.request.ProxyHandler({}))   # Reloop runs on this computer: never through a proxy

# The kit's skills in Reloop: value stored on the video → (name, folder of the skill that learns from that feedback).
KIT_SKILLS = {"reel": ("Reel", "editar-reels"), "intro-podcast": ("Intro de podcast", "intro-podcast"),
              "podcast": ("Edición de podcast", "editar-podcast"), "carrusel-podcast": ("Video para carrusel", "carrusel-de-video"),
              "ugly-ads": ("Anuncio ugly ads", "ugly-ads"), "ecommerce": ("Anuncio de e-commerce", "anuncios-ecommerce"),
              "escala": ("Contenido a escala", "contenido-a-escala"), "historias": ("Carrusel o historias", "carruseles-e-historias"),
              "otro": ("Otro", None)}
# The skills the person created and added to Reloop: value (= their skill's folder) → name. Lives in «data», next to
# their videos: kit updates do not touch it. Reloop gets a copy every time it starts or the list changes.
MY_SKILLS_FILE = os.path.join(ff.RELOOP, data_migration.DATA_FOLDER, "custom-skills.json")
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
        sys.exit(f"Reloop respondió {e.code} en {path}: {e.read()[:300].decode(errors='ignore')}")
    except (urllib.error.URLError, ConnectionError, TimeoutError) as e:
        sys.exit(f"Se cortó la conexión con Reloop ({getattr(e, 'reason', e)}). Fijate que esté prendido (reloop.py open) y probá de nuevo: no queda nada duplicado.")


def is_running():
    try:
        _local.open(BASE + "/api/me", timeout=3)
        return True
    except Exception:
        return False


def folder_locations():
    """Where this kit kept its things under the app's old name (felia/, Claude atento's felia-atento) and where they go."""
    import watcher
    return folder_migration.Locations(ff.KIT_DIR, watcher_dir=watcher.DIR, legacy_watcher_dir=watcher.LEGACY_DIR,
                                      ports=(int(PORT), phone.PORT))


def prepare_folders():
    """Moves once what the kit still has under Felia's name to Reloop's folders (folder_migration), before anything reads
    them. If it cannot (the same file in both folders, the old Felia still running), exits saying what to do."""
    try:
        result = folder_migration.migrate(folder_locations())
    except folder_migration.FolderMigrationError as error:
        sys.exit(f"✗ No prendí Reloop: {error}")
    if result.moved or result.deleted:
        moved = sorted({os.path.relpath(old, ff.KIT_DIR).replace(os.sep, "/") for old, _ in result.moved})
        print(f"✔ Felia ahora se llama Reloop: pasé lo tuyo de felia/ a reloop/ ({', '.join(moved) or 'nada más que lo que se rearma'}).")
    return result


def prepare_data(paths=None):
    """Moves the folders (folder_migration) and then the saved data to the current schema (data_migration), once each,
    before Reloop starts.

    If it fails, Reloop is not started with data halfway: exits with what happened and how to go back to the backup."""
    prepare_folders()
    try:
        result = data_migration.migrate(paths or data_migration.Paths(ff.KIT_DIR))
    except data_migration.MigrationError as error:
        sys.exit(f"✗ No prendí Reloop: {error}")
    if result.migrated:
        print(f"✔ Tus datos pasaron al formato nuevo (respaldo de antes en {result.backup_dir})")
    return result


def data_needs_migration():
    """The data is still under the old folder or in an older schema (or a migration was cut halfway): only a restart moves it."""
    return folder_migration.needs_migration(folder_locations()) or data_migration.needs_migration(data_migration.Paths(ff.KIT_DIR))


def start():
    """Moves the data if needed, builds Reloop (reloop/web → reloop/dist) and starts it in the background, with no windows,
    even if Claude closes.

    If the migration or the build fails it does not start it (it would be a stale Reloop): exits with the error and what to do.
    """
    prepare_data()
    try:
        reloop_build.build_and_sync()
    except reloop_build.ReloopBuildError as error:
        sys.exit(f"✗ No pude compilar Reloop, así que no lo prendí (seguiría la versión de antes).\n{error}\n"
                 f"Corregí el error en {ff.RELOOP_WEB} y volvé a probar con: python reloop.py open")
    missing = ff.wrangler_missing_reason()
    if missing:
        sys.exit(f"✗ No puedo prender Reloop: {missing}. Después volvé a probar con: python reloop.py open")
    log = open(LOG_FILE, "ab")
    cmd = reloop_build.server_command(PORT, data_migration.DATA_FOLDER)
    kw = dict(cwd=ff.RELOOP, env=ff.environment(), stdin=subprocess.DEVNULL, stdout=log, stderr=log)
    if ff.IS_WINDOWS:
        no_window_flags = subprocess.CREATE_NO_WINDOW | subprocess.CREATE_NEW_PROCESS_GROUP
        try:
            p = subprocess.Popen(cmd, creationflags=no_window_flags | subprocess.CREATE_BREAKAWAY_FROM_JOB, **kw)
        except OSError:   # some sessions do not allow breaking away: it works without it too
            p = subprocess.Popen(cmd, creationflags=no_window_flags, **kw)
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
    """Builds reloop/web and updates reloop/dist without stopping Reloop: copies only what changed, the server last, and
    removes what is gone once Reloop (if it is on) already serves the new server."""
    if data_needs_migration():
        sys.exit("✗ No compilé Reloop: tus datos todavía no pasaron al formato nuevo y el servidor nuevo no los leería. "
                 "Apagalo y prendelo de nuevo (python reloop.py stop y después python reloop.py start): al prender los pasa solo.")
    try:
        changes = reloop_build.build_and_sync(server_url=BASE, progress=lambda line: print(f"  ⏳ {line}", flush=True))
    except reloop_build.ReloopBuildError as error:
        sys.exit(f"✗ No pude compilar Reloop: lo que está sirviendo quedó como estaba.\n{error}")
    if not changes["changed"] and not changes["removed"]:
        print("✔ Reloop compilado: no cambió nada")
        return
    for path in changes["changed"]:
        print(f"  ↻ {path}")
    for path in changes["removed"]:
        print(f"  · {path} (ya no está)")
    print(f"✔ Reloop compilado: {len(changes['changed'])} archivo(s) al día en {ff.RELOOP_DIST}")


def port_owners():
    """The processes listening on Reloop's port."""
    return ff.listening_pids(PORT)


def command_line_of(pid):
    """A process's command line (empty if it cannot be found out)."""
    try:
        if ff.IS_WINDOWS:
            r = subprocess.run(["powershell", "-NoProfile", "-Command", f"(Get-CimInstance Win32_Process -Filter 'ProcessId={int(pid)}').CommandLine"],
                               capture_output=True, text=True, errors="replace", timeout=30)
        else:
            r = subprocess.run(["ps", "-o", "args=", "-p", str(int(pid))], capture_output=True, text=True, errors="replace")
        return r.stdout.strip()
    except Exception:
        return ""


def is_ours(pid):
    """Is that process this folder's Reloop? If it cannot be found out, assume it is (as before)."""
    line = command_line_of(pid)
    return not line or os.path.normcase(ff.RELOOP) in os.path.normcase(line)


def orphans():
    """Reloop processes from this folder left alive without listening on the port (Mac only: on Windows the whole tree is killed)."""
    if ff.IS_WINDOWS:
        return set()
    r = subprocess.run(["ps", "-eo", "pid=,args="], capture_output=True, text=True, errors="replace")
    root = os.path.join(ff.RELOOP, "node_modules")
    # only Reloop's «wrangler dev -c dist/reloop/wrangler.json»: other programs using the same wrangler are left alone
    marker = reloop_build.served_config_path()
    return {int(l.split(None, 1)[0]) for l in r.stdout.splitlines()
            if root in l and " dev " in l and marker in l and l.split(None, 1)[0].isdigit() and int(l.split(None, 1)[0]) != os.getpid()}


def stop():
    """Stops Reloop (only this folder's: if another program uses the port, it is left alone). Videos stay saved in the data folder."""
    port_pids = port_owners()
    pids = {p for p in port_pids if is_ours(p)} | orphans()
    foreign_pids = port_pids - pids
    saved_pid = None
    if os.path.exists(PID_FILE):
        try:
            saved_pid = int(open(PID_FILE).read().strip())
        except ValueError:
            pass
    if not pids and saved_pid is None:
        phone.stop_gate()
        stop_watcher()
        print("Reloop ya estaba apagado" + (f" (el puerto {PORT} lo usa otro programa: no lo toqué)" if foreign_pids else ""))
        return
    if ff.IS_WINDOWS:
        for p in pids | ({saved_pid} if saved_pid and is_ours(saved_pid) else set()):
            subprocess.run(["taskkill", "/PID", str(p), "/T", "/F"], capture_output=True)
    else:
        if saved_pid and is_ours(saved_pid):
            try:
                os.killpg(saved_pid, signal.SIGTERM)
            except (ProcessLookupError, PermissionError):
                pass
        for p in pids:
            try:
                os.kill(p, signal.SIGTERM)
            except (ProcessLookupError, PermissionError):
                pass
    if os.path.exists(PID_FILE):
        os.remove(PID_FILE)
    for _ in range(50):   # wait until it is really down, so nobody starts it again while it closes
        if not ({p for p in port_owners() if p not in foreign_pids} | orphans()):
            break
        time.sleep(0.2)
    phone.stop_gate()   # without Reloop the phone gate has nobody to forward requests to (it starts again with Reloop)
    stop_watcher()
    try:   # the Contenido a escala helper rests too (it starts again with Reloop if it was left on)
        import scale
        scale.stop_helper()
    except Exception:
        pass
    if foreign_pids:
        print(f"⚠️  El puerto {PORT} lo usa otro programa que no es tu Reloop: no lo toqué.")
    print("✔ Reloop apagado")


# ---------------------------------------------------------------- «Claude atento»: the kit launches it with Reloop (Windows, Mac and Linux alike)
WATCHER_SCRIPT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "watcher.py")


def watcher_enabled():
    """«Claude atento» was set up for this Reloop (watcher.py install --kit writes its config)."""
    import watcher
    return any(f.get("tipo") == "kit" and f.get("url", "").rstrip("/") == BASE for f in watcher.sources())


def launch_watcher():
    """Starts «Claude atento» in place, in the background and without a window (it knows the kit and its Python from here).

    It tells Reloop it is starting so the card says «arrancando» (and not «no está corriendo») until its first poll."""
    import watcher
    os.makedirs(watcher.DIR, exist_ok=True)
    log = open(os.path.join(watcher.DIR, "reloop-lanzo.log"), "ab")
    cmd = [sys.executable, WATCHER_SCRIPT, "run", "--with-reloop"]
    kw = dict(cwd=watcher.DIR, stdin=subprocess.DEVNULL, stdout=log, stderr=log, env={**ff.environment(), "EKIA_HOME": ff.KIT_DIR})
    if ff.IS_WINDOWS:
        no_window = subprocess.CREATE_NO_WINDOW | subprocess.CREATE_NEW_PROCESS_GROUP
        try:
            p = subprocess.Popen(cmd, creationflags=no_window | subprocess.CREATE_BREAKAWAY_FROM_JOB, **kw)
        except OSError:   # some sessions do not allow breaking away: it works without it too
            p = subprocess.Popen(cmd, creationflags=no_window, **kw)
    else:
        p = subprocess.Popen(cmd, start_new_session=True, **kw)
    with open(watcher.HEARTBEAT_FILE, "w") as f:
        f.write(str(p.pid))   # just launched: it counts as alive until its first heartbeat
    try:
        request("POST", "/api/watch/starting", {})
    except SystemExit as error:   # the card says «no está corriendo» for a few seconds: Claude atento itself is fine
        print(f"⚠️  reloop.launch_watcher: Reloop no anotó que Claude atento está arrancando ({error})", file=sys.stderr)
    return p


def start_watcher_if_enabled():
    """If «Claude atento» is set up, it starts together with Reloop (a second one would exit: there is one per computer)."""
    import watcher
    if watcher_enabled() and not watcher.heartbeat_alive():
        launch_watcher()


def stop_watcher():
    """«Claude atento» rests with Reloop, and so does the Claude working for it (it starts again with Reloop).

    If it also listens to an online Reloop, it belongs to launchd and keeps going for that one."""
    import watcher
    if any(f.get("tipo") != "kit" for f in watcher.sources()):
        return False
    return watcher.stop_running()


def ensure_running(open_browser=False):
    """Starts Reloop if it is not running (and pushes the person's skill list to it)."""
    prepare_folders()   # first: after the rename, what answers on the port can be the old Felia (it says how to stop it)
    if is_running() and data_needs_migration():
        sys.exit("✗ Reloop está prendido con tus datos en el formato viejo. Apagalo y prendelo de nuevo "
                 "(python reloop.py stop y después python reloop.py start): al prender pasa los datos al formato nuevo.")
    if not is_running():
        if not start():
            log_tail = ""
            try:
                log_tail = open(LOG_FILE, encoding="utf-8", errors="replace").read()[-1500:]
            except OSError:
                pass
            sys.exit(f"Reloop no arrancó. Pedile a Claude que lo revise (mirá {LOG_FILE}).\n{log_tail}")
        push_my_skills()
    backup.create_if_due()   # 28/11/2026: the daily backup (comments, scripts, statuses); on failure it only warns
    phone.start_if_enabled()
    try:   # the Contenido a escala helper, if it was left on (scale.py helper start)
        import scale
        scale.start_helper_if_enabled()
    except Exception:
        pass
    start_watcher_if_enabled()
    if open_browser:
        print(f"✔ Reloop listo: {BASE}")
        webbrowser.open(BASE)


# ---------------------------------------------------------------- the person's skills in Reloop
def read_my_skills():
    try:
        with open(MY_SKILLS_FILE, encoding="utf-8") as f:
            m = json.load(f)
    except (OSError, ValueError):
        return {}
    if not isinstance(m, dict):
        return {}
    return {v: str(n or v).strip()[:60] or v for v, n in m.items() if SKILL_VALUE_PATTERN.match(str(v)) and v not in KIT_SKILLS}


def save_my_skills(m):
    os.makedirs(os.path.dirname(MY_SKILLS_FILE), exist_ok=True)
    tmp = MY_SKILLS_FILE + ".tmp"
    with open(tmp, "w", encoding="utf-8", newline="\n") as f:
        json.dump(m, f, ensure_ascii=False, indent=1)
        f.write("\n")
    os.replace(tmp, MY_SKILLS_FILE)


def push_my_skills():
    """Pushes the person's list (data/custom-skills.json) to Reloop. Does nothing if Reloop is a version without custom skills."""
    req = urllib.request.Request(BASE + "/api/skills", data=json.dumps(read_my_skills()).encode(), method="PUT",
                                 headers={"content-type": "application/json", "authorization": "Bearer local"})
    try:
        with _local.open(req, timeout=20) as r:
            return json.loads(r.read() or b"{}").get("skills")
    except Exception:
        return None


def all_skills():
    """value → (name, skill folder or None, is it the person's own?), in Reloop's order: the kit's, the person's and «Otro»."""
    out = {v: (n, c, False) for v, (n, c) in KIT_SKILLS.items() if v != "otro"}
    out.update({v: (n, v, True) for v, n in read_my_skills().items()})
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
    """Where a skill's SKILL.md is: in ~/.claude/skills or in the work folder (.claude/skills)."""
    for root in (SKILLS_DIR, os.path.join(work_folder(), ".claude", "skills"), os.path.join(os.getcwd(), ".claude", "skills")):
        p = os.path.join(root, skill_folder, "SKILL.md")
        if skill_folder and os.path.isfile(p):
            return p
    return None


def created_skills():
    """The skills on this computer that are not the kit's (candidates to add to Reloop)."""
    kit_skill_folders = {c for _, c in KIT_SKILLS.values() if c} | {"feedback-reloop", "ayuda", "preproduccion"}
    found = []
    for root in (SKILLS_DIR, os.path.join(work_folder(), ".claude", "skills")):
        try:
            found += [d for d in sorted(os.listdir(root)) if d not in kit_skill_folders and os.path.isfile(os.path.join(root, d, "SKILL.md"))]
        except OSError:
            pass
    return list(dict.fromkeys(found))


def _slug(t):
    t = unicodedata.normalize("NFD", str(t).strip().lower())
    t = "".join(c for c in t if unicodedata.category(c) != "Mn")
    return re.sub(r"-+", "-", re.sub(r"[^a-z0-9]+", "-", t)).strip("-")


def ensure_my_rules_section(p):
    """Appends the «Mis reglas» section if the skill lacks it: that is where Reloop's feedback lessons go."""
    t = open(p, encoding="utf-8").read()
    if "## Mis reglas" in t:
        return False
    with open(p, "a", encoding="utf-8", newline="\n") as f:
        f.write(("" if t.endswith("\n") else "\n") + "\n## Mis reglas\n(Acá se suman las correcciones que dejes en Reloop, con la fecha. "
                "Si alguna choca con una regla de arriba, gana la tuya.)\n")
    return True


def skills_cmd(rest):
    sub_ = rest[0] if rest else "list"
    if sub_ == "add":
        if len(rest) < 2:
            sys.exit('Uso: reloop.py skills add <carpeta-de-la-skill> "Nombre en Reloop"')
        requested = rest[1]
        name = " ".join(rest[2:]).strip().strip("«»\"'")[:60]
        value = next((v for v in (requested, requested.lower(), _slug(requested)) if skill_md(v)), None)
        if not value:   # by name: «Estilo Kallaway» → estilo-kallaway, case-insensitive
            value = next((d for d in created_skills() if _slug(d) == _slug(requested)), None)
        if _slug(requested) in KIT_SKILLS or requested in {c for _, c in KIT_SKILLS.values()}:
            v = _slug(requested) if _slug(requested) in KIT_SKILLS else next(k for k, (_, c) in KIT_SKILLS.items() if c == requested)
            sys.exit(f"«{requested}» ya es del kit: en Reloop aparece como «{KIT_SKILLS[v][0]}».")
        if not value:
            others = created_skills()
            sys.exit(f"No encontré la skill «{requested}» en {SKILLS_DIR}. Primero hay que crearla (una carpeta con su SKILL.md)."
                     + (f"\nSkills tuyas que encontré: {', '.join(others)}" if others else "\nNo encontré ninguna skill tuya todavía."))
        if not SKILL_VALUE_PATTERN.match(value):
            sys.exit(f"La carpeta de la skill se llama «{value}»: para Reloop tiene que ser en minúsculas, sin espacios ni acentos "
                     f"(por ejemplo «{_slug(value)}»). Renombrala y probá de nuevo.")
        if value in KIT_SKILLS or value in {c for _, c in KIT_SKILLS.values()}:
            sys.exit(f"«{value}» ya es una skill del kit: ya está en Reloop.")
        m = read_my_skills()
        m[value] = name or m.get(value) or value.replace("-", " ").capitalize()
        save_my_skills(m)
        md = skill_md(value)
        section_added = ensure_my_rules_section(md)
        ensure_running()
        ok = push_my_skills()
        print(f"✔ «{m[value]}» está en la lista de Reloop (en la compu y en el celu). Elegila en «Skill» al revisar un video, "
              f"o subí con --skill {value}.")
        print(f"  El feedback de esos videos va a «Mis reglas» de {md}" + (" (le agregué esa sección al final)." if section_added else "."))
        print(f"  Tu lista queda guardada en {MY_SKILLS_FILE}: las actualizaciones del kit no la tocan.")
        if ok is None:
            print("⚠️  El Reloop que está prendido es de una versión anterior: cerralo y abrilo de nuevo (reloop.py stop y reloop.py open).")
    elif sub_ == "remove":
        if len(rest) < 2:
            sys.exit("Uso: reloop.py skills remove <carpeta-de-la-skill>")
        m = read_my_skills()
        v = rest[1] if rest[1] in m else next((k for k, n in m.items() if _slug(n) == _slug(rest[1]) or k == _slug(rest[1])), None)
        if not v:
            sys.exit(f"«{rest[1]}» no está en tu lista de Reloop. Tu lista: {', '.join(m) or 'vacía'}")
        n = m.pop(v)
        save_my_skills(m)
        ensure_running()
        push_my_skills()
        print(f"✔ Saqué «{n}» de la lista de Reloop. La skill sigue en tu compu, y los videos que la tenían quedan sin skill elegida.")
    else:
        for v, (n, c, is_own) in all_skills().items():
            location = skill_md(c) if c else None
            print(f"{v:22s} {n}" + (" · TUYA" if is_own else "") + (f" → {location}" if location else (" (no encontré su SKILL.md)" if is_own else "")))
        print(f"\nTu lista: {MY_SKILLS_FILE}")
        others = [d for d in created_skills() if d not in read_my_skills()]
        if others:
            print(f"Skills tuyas que todavía no están en Reloop: {', '.join(others)}")


def _norm(t):
    t = unicodedata.normalize("NFD", t.lower())
    return " ".join("".join(c for c in t if c.isalnum() or c == " ").split())


def folder_id(name):
    """The id of the folder with that name (ignoring case and accents); creates it if it does not exist."""
    fs = request("GET", "/api/folders")
    for f in fs:
        if _norm(f["name"]) == _norm(name):
            return f["id"]
    return request("POST", "/api/folders", {"name": name})["id"]


def segments(words):
    """Words from transcribe.py → short timed phrases (for Reloop's transcript panel)."""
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


def transcript_for(video, transcript, dur):
    """The timed words of the uploaded video. If the given transcript is missing or belongs to another video, this one is transcribed."""
    if transcript and os.path.exists(transcript):
        with open(transcript, encoding="utf-8") as f:
            words = json.load(f)
        if not words or words[-1]["end"] <= dur + 0.5:
            return words
        print(f"⚠️  «{transcript}» es más larga que el video (seguramente es la del crudo): transcribo el video que subo.", flush=True)
    else:
        print(f"… no encontré «{transcript}»: transcribo el video que subo.", flush=True)
    with tempfile.TemporaryDirectory() as td:
        subprocess.run([sys.executable, os.path.join(os.path.dirname(os.path.abspath(__file__)), "transcribe.py"), video, "--output", td],
                       check=True, stdout=subprocess.DEVNULL)
        with open(os.path.join(td, os.path.splitext(os.path.basename(video))[0] + ".words.json"), encoding="utf-8") as f:
            return json.load(f)


def upload(video, title, folder_name, status, fps, skill, transcript, code=""):
    if not os.path.exists(video):
        sys.exit(f"No encuentro el video «{video}»")
    ensure_running()
    if skill and skill not in all_skills():
        sys.exit(f"La skill «{skill}» no está en Reloop. Usá una de estas: {', '.join(all_skills())}. "
                 f"Si es una skill que creó la persona, primero sumala: reloop.py skills add {skill} \"Nombre\"")
    # everything that can fail is prepared BEFORE creating the video in Reloop: never a half-made or duplicate one
    info = json.loads(subprocess.run([ff.ffprobe(), "-v", "error", "-select_streams", "v:0", "-show_entries",
                                      "stream=width,height:format=duration", "-of", "json", video],
                                     capture_output=True, text=True, encoding="utf-8", errors="replace", check=True).stdout)
    w, h = info["streams"][0]["width"], info["streams"][0]["height"]
    dur = float(info["format"]["duration"])
    changes = {}
    if status:
        changes["status"] = status
    if skill:
        changes["skill"] = skill
    if code:
        changes["code"] = code
    if transcript:
        changes["tx"] = {"segments": segments(transcript_for(video, transcript, dur))}
    with tempfile.TemporaryDirectory() as td:   # thumbnail: a frame from the first second
        jpg = os.path.join(td, "t.jpg")
        subprocess.run([ff.ffmpeg(), "-v", "error", "-y", "-ss", "0.6", "-i", video, "-frames:v", "1", "-vf", "scale=480:-2", jpg], check=True)
        with open(jpg, "rb") as f:
            thumbnail = f.read()
    fid = folder_id(folder_name) if folder_name else None
    vid = request("POST", "/api/upload/start", {"title": title, "type": "video/mp4", "duration": dur, "w": w, "h": h,
                                              "fps": fps, "folder": fid, "cam": False, "camIn": False})["vid"]
    try:
        up = request("POST", f"/api/upload/open?vid={vid}&type=video/mp4", {})["uploadId"]
        parts = []
        with open(video, "rb") as f:
            n = 1
            while True:
                chunk = f.read(PART_SIZE)
                if not chunk:
                    break
                r = request("PUT", f"/api/upload/part?vid={vid}&uploadId={urllib.parse.quote(up)}&n={n}", raw=chunk,
                          content_type="application/octet-stream")
                parts.append({"partNumber": r.get("partNumber", n), "etag": r.get("etag")})
                n += 1
        link = request("POST", "/api/upload/finish", {"vid": vid, "uploadId": up, "parts": parts, "kind": "v"})["url"]
        request("PUT", f"/api/thumb/{vid}", raw=thumbnail, content_type="image/jpeg")
        if changes:
            request("PATCH", f"/api/meta/{vid}", changes)
    except BaseException:
        try:   # if it broke halfway, remove it from Reloop: retrying leaves no duplicate
            request("POST", "/api/videos/bulk", {"vids": [vid], "action": "delete"})
        except BaseException:
            pass
        raise
    print(json.dumps({"vid": vid, "link": link, "folder": folder_name or None, "status": status or None, "skill": skill or None}, ensure_ascii=False))


def wait_for_status(statuses, from_now=True, interval=10):
    """Watches Reloop until a video moves to one of those statuses (for example «redo») and prints it.

    Lets Claude work with Reloop's buttons: it runs this in the background and, when it returns, does what was asked.
    """
    ensure_running()
    studio_statuses = {STUDIO_STATUSES[s]: s for s in statuses}   # Estudio pieces too (stories and carousels)

    def studio_pieces():
        try:
            return request("GET", "/api/studio/pieces").get("piezas") or []
        except SystemExit:   # an old Reloop, without Estudio
            return []

    previous = {} if not from_now else {v["vid"]: v.get("status") for v in request("GET", "/api/videos")}
    previous_studio = {} if not from_now else {p["id"]: p.get("estado") for p in studio_pieces()}
    while True:
        for v in request("GET", "/api/videos"):
            s = v.get("status")
            if s in statuses and previous.get(v["vid"]) != s:
                print(json.dumps({"vid": v["vid"], "status": s, "title": v.get("title"), "link": f"{BASE}/v/{v['vid']}",
                                  "comments": v.get("comments", 0)}, ensure_ascii=False), flush=True)
                return
            previous[v["vid"]] = s
        for p in studio_pieces():
            s = p.get("estado")
            if s in studio_statuses and previous_studio.get(p["id"]) != s:
                print(json.dumps({"piece": p["id"], "status": studio_statuses[s], "type": p.get("tipo"), "title": p.get("titulo"),
                                  "link": f"{BASE}/studio#/pieza/{p['id']}",
                                  "next": f"studio.py show {p['id']} y después studio.py version {p['id']} <config>"}, ensure_ascii=False), flush=True)
                return
            previous_studio[p["id"]] = s
        time.sleep(interval)


def list_videos():
    ensure_running()
    for v in request("GET", "/api/videos"):
        print(f"{v['vid']}  {VIDEO_STATUS_LABELS.get(v.get('status'), v.get('status')) or 'sin estado':15s} {v.get('comments', 0):3d} coment.  {v['title']}  →  {BASE}/v/{v['vid']}")


def feedback(args, include_resolved):
    ensure_running()
    vid = re.search(r"([a-f0-9]{10})", args[0]).group(1)
    out = args[1] if len(args) > 1 else f"reloop_feedback_{vid}"
    os.makedirs(out, exist_ok=True)
    from PIL import Image, ImageDraw, ImageFont
    meta = request("GET", f"/api/meta/{vid}")
    fps = meta.get("fps") or 30
    tc = lambda s: "%02d:%02d:%02d:%02d" % (int(s) // 3600, int(s) // 60 % 60, int(s) % 60, int((s % 1) * fps + 1e-6))
    comments = sorted(meta.get("comments") or [], key=lambda c: c["t"])
    if not include_resolved:
        comments = [c for c in comments if not c.get("resolved")]

    def frame(t, path):
        for tt in (t, max(0, t - 0.3), max(0, t - 1.0)):   # a comment right at the end has no frame: try earlier
            r = subprocess.run([ff.ffmpeg(), "-v", "error", "-y", "-ss", f"{tt:.3f}", "-i", f"{BASE}/raw/{vid}", "-frames:v", "1", path], capture_output=True)
            if r.returncode == 0 and os.path.exists(path):
                return
        Image.new("RGB", (640, 360), "black").save(path)

    def shapes(img, strokes):
        d = ImageDraw.Draw(img)
        W, H = img.size
        lw = max(4, int(W * 0.004))
        P = lambda x, y: (x * W, y * H)
        for s in strokes:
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
    n_sk, c_sk, is_own = all_skills().get(sk, (None, None, False))
    if not sk:
        learns = "sin elegir"
    elif sk == "otro":
        learns = "otra (preguntale a la persona en qué skill guardar las reglas)"
    elif not c_sk:
        learns = f"«{sk}», que ya no está en la lista de Reloop (preguntale a la persona en qué skill guardar las reglas)"
    else:
        location = skill_md(c_sk)
        learns = (f"{'tu skill' if is_own else 'skill'} {c_sk} («{n_sk}»): las reglas van a «Mis reglas» de "
                   + (location or f"~/.claude/skills/{c_sk}/SKILL.md (no encontré ese archivo: preguntale a la persona dónde está su skill)"))
    md = [f"# Feedback de \"{meta.get('title')}\" ({BASE}/v/{vid})",
          f"{len(comments)} comentario(s){'' if include_resolved else ' sin resolver'} · {fps} fps",
          f"Skill que aprende: {learns} · Estado: {VIDEO_STATUS_LABELS.get(meta.get('status'), meta.get('status')) or 'sin estado'}", ""]
    for i, c in enumerate(comments, 1):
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


def show_trash():
    ensure_running()
    trash = request("GET", "/api/trash")
    if not trash["videos"]:
        print("La papelera está vacía.")
    for v in trash["videos"]:
        print(f"{v['vid']}  borrado {v['trashedAt'][:10]} · {v.get('comments', 0)} coment.  {v['title']}")
    if trash.get("purged"):
        print(f"(se borraron del todo {trash['purged']} que llevaban más de {trash['days']} días)")


def restore_videos(links):
    ensure_running()
    vids = [m.group(1) for x in links for m in [re.search(r"([a-f0-9]{10})", x)] if m]
    if not vids:
        sys.exit("Decime qué video recuperar: reloop.py restore <id o link> (los ves con reloop.py trash)")
    r = request("POST", "/api/videos/bulk", {"vids": vids, "action": "restore"})
    print(f"✔ {r['n']} video(s) de vuelta en la biblioteca" if r["n"] else "Ninguno de esos videos estaba en la papelera")


def restore_backup(copy_name, keys):
    """Restores a backup (all of it or only `keys`), after copying what there is now so the restore can be undone."""
    backup_dir = copy_name if os.path.isdir(copy_name) else os.path.join(backup.BACKUPS_DIR, copy_name)
    if not os.path.isfile(os.path.join(backup_dir, backup.MANIFEST_FILE)):
        sys.exit(f"No encontré la copia «{copy_name}» (las ves con reloop.py backup list)")
    pre_restore_backup, _ = backup.create(reason=f"antes de restaurar {os.path.basename(backup_dir)}")
    print(f"✔ Copié lo de ahora en {pre_restore_backup} (para deshacer: reloop.py backup restore {os.path.basename(pre_restore_backup)})")
    stop()
    try:
        restored = backup.restore(backup_dir, keys or None)
    finally:
        ensure_running()
    print(f"✔ Repuse {len(restored)} objeto(s) de la copia {os.path.basename(backup_dir)}")


def answer_comment(link, comment_id, text=None):
    """Replies in a comment's thread as «Claude» (with `text`) or marks it resolved (without it)."""
    ensure_running()
    vid = re.search(r"([a-f0-9]{10})", link).group(1)
    if text is not None:
        request("POST", f"/api/reply/{vid}", {"cid": comment_id, "name": "Claude", "text": text})
    else:
        request("POST", f"/api/resolve/{vid}", {"cid": comment_id, "resolved": True, "name": "Claude"})
    print("✔ listo")


def migrate_command(restore_from=None):
    """`reloop.py migrate`: moves the data now (Reloop off), or with --restore puts a before-schema-2 backup back."""
    paths = data_migration.Paths(ff.KIT_DIR)
    # before asking whether it runs: what answers can be the old Felia, which reloop.py stop does not know
    folders = None if restore_from else prepare_folders()
    if is_running():
        sys.exit("✗ Reloop está prendido: apagalo primero (python reloop.py stop) y volvé a probar.")
    if restore_from:
        backup_dir = restore_from if os.path.isdir(restore_from) else os.path.join(paths.backups_dir, restore_from)
        try:
            data_migration.restore(paths, backup_dir)
        except (data_migration.MigrationError, OSError) as error:
            sys.exit(f"✗ No pude volver al respaldo: {error}")
        print(f"✔ Volví a tus datos de antes ({backup_dir}). Lo que tenía el formato nuevo quedó al lado, en reloop/data.after-migration-*. "
              "Para usarlos, volvé a la versión anterior del kit.")
        return
    result = prepare_data(paths)
    if not result.migrated and not folders.moved:
        print(f"✔ Tus datos ya están en el formato nuevo (esquema {data_migration.SCHEMA_VERSION}): no hice nada.")


def build_parser():
    """The command line: one subcommand per action (the old Spanish names no longer exist)."""
    import argparse
    parser = argparse.ArgumentParser(prog="reloop.py", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = parser.add_subparsers(dest="command", required=True, metavar="COMANDO")
    commands.add_parser("open", help="prende Reloop (si hace falta) y lo abre en el navegador")
    commands.add_parser("start", help="prende Reloop sin abrir el navegador")
    commands.add_parser("build", help="compila reloop/web sin apagar Reloop")
    commands.add_parser("stop", help="apaga Reloop")
    upload_parser = commands.add_parser("upload", help="sube una versión para revisar")
    upload_parser.add_argument("video")
    upload_parser.add_argument("--title", required=True, help="el título en Reloop")
    upload_parser.add_argument("--folder", default="", help="la carpeta (se crea si no existe)")
    upload_parser.add_argument("--status", default="review", choices=VIDEO_STATUSES, help="el estado (por defecto review, «Revisar»)")
    upload_parser.add_argument("--fps", type=int, default=25)
    upload_parser.add_argument("--skill", default="", help="la skill que aprende con ese feedback")
    upload_parser.add_argument("--transcript", default="", help="el .words.json del video, para verlo al lado")
    upload_parser.add_argument("--code", default="", help="el código de su lugar en el tablero de Contenido a escala")
    commands.add_parser("list", help="los videos con estado y comentarios")
    feedback_parser = commands.add_parser("feedback", help="baja el feedback de un video a feedback.md con imágenes")
    feedback_parser.add_argument("video", help="id o link del video")
    feedback_parser.add_argument("output", nargs="?", help="carpeta donde dejarlo")
    feedback_parser.add_argument("--all", action="store_true", help="también los comentarios resueltos")
    reply_parser = commands.add_parser("reply", help="contesta un comentario como «Claude»")
    reply_parser.add_argument("video")
    reply_parser.add_argument("comment_id")
    reply_parser.add_argument("text")
    resolve_parser = commands.add_parser("resolve", help="marca un comentario como resuelto")
    resolve_parser.add_argument("video")
    resolve_parser.add_argument("comment_id")
    wait_parser = commands.add_parser("wait", help="espera a que un video pase a un estado")
    wait_parser.add_argument("statuses", nargs="*", default=["redo"], choices=VIDEO_STATUSES, metavar="ESTADO",
                             help="review, redo, approved o rejected (por defecto redo, «Hacer de nuevo»)")
    skills_parser = commands.add_parser("skills", help="las skills de Reloop: list, add, remove")
    skills_parser.add_argument("action", nargs="?", default="list", choices=("list", "add", "remove"))
    skills_parser.add_argument("skill", nargs="?", help="la carpeta de la skill")
    skills_parser.add_argument("name", nargs="*", help="el nombre en Reloop (con add)")
    phone_parser = commands.add_parser("phone", help="Reloop en el celu: start, stop, status")
    phone_parser.add_argument("action", nargs="?", default="status", choices=("start", "stop", "status"))
    phone_parser.add_argument("--no-browser", action="store_true", help="no abrir la página con el QR")
    phone_parser.add_argument("--new-code", action="store_true", help="cambiar el código (los celus viejos dejan de entrar)")
    commands.add_parser("trash", help="los videos en la papelera")
    restore_parser = commands.add_parser("restore", help="devuelve videos de la papelera a la biblioteca")
    restore_parser.add_argument("videos", nargs="*", metavar="VIDEO")
    backup_parser = commands.add_parser("backup", help="copias de seguridad: list, create, restore")
    backup_parser.add_argument("action", nargs="?", default="list", choices=("list", "create", "restore"))
    backup_parser.add_argument("copy", nargs="?", help="la copia a restaurar (con restore)")
    backup_parser.add_argument("--key", action="append", default=[], help="restaurar solo esa clave (se repite)")
    migrate_parser = commands.add_parser("migrate", help="pasa tus datos al formato nuevo (lo hace solo al prender Reloop)")
    migrate_parser.add_argument("--restore", metavar="RESPALDO", help="vuelve a un respaldo before-schema-2-<fecha> (con Reloop apagado)")
    commands.add_parser("sandbox", help="copia de prueba de Reloop (python reloop.py sandbox --help)")   # main() hands it to reloop_sandbox
    commands.add_parser("dev", help="la app de React con recarga en vivo y sus propios datos de prueba (python reloop.py dev --help)")   # main() hands it to reloop_dev
    return parser


def main(argv):
    if argv[:1] == ["sandbox"]:   # sandbox has its own parser (with its own --help): it gets the rest of the line as is
        import reloop_sandbox
        return reloop_sandbox.main(argv[1:])
    if argv[:1] == ["dev"]:   # same: its own parser and output; bun run dev finds Reloop by RELOOP_URL or RELOOP_PORT, like BASE
        import reloop_dev
        return reloop_dev.main(argv[1:])
    options = build_parser().parse_args(argv)
    command = options.command
    if command == "open":
        ensure_running(open_browser=True)
    elif command == "start":
        ensure_running()
    elif command == "build":
        build()
    elif command == "stop":
        stop()
    elif command == "upload":
        upload(options.video, options.title, options.folder, options.status, options.fps, options.skill, options.transcript, options.code)
    elif command == "list":
        list_videos()
    elif command == "feedback":
        feedback([options.video] + ([options.output] if options.output else []), options.all)
    elif command == "skills":
        skills_cmd([options.action] + ([options.skill] if options.skill else []) + options.name)
    elif command == "wait":
        wait_for_status(set(options.statuses))
    elif command == "phone":
        if options.action == "start":
            phone.start(open_browser=not options.no_browser, new_code=options.new_code)
        elif options.action == "stop":
            phone.stop()
        else:
            phone.status()
    elif command == "trash":
        show_trash()
    elif command == "restore":
        restore_videos(options.videos)
    elif command == "backup":
        if options.action == "create":
            backup_folder, manifest = backup.create()
            print(f"✔ Copia hecha: {backup_folder} ({len(manifest['objects'])} objetos)")
        elif options.action == "restore":
            if not options.copy:
                sys.exit("Decime qué copia: reloop.py backup restore <copia> (las ves con reloop.py backup list)")
            restore_backup(options.copy, options.key)
        else:
            backup.list_backups()
    elif command == "migrate":
        migrate_command(options.restore)
    elif command in ("reply", "resolve"):
        answer_comment(options.video, options.comment_id, options.text if command == "reply" else None)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
