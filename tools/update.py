"""Actualizar el kit Editar con IA desde Claude, sin bajar nada a mano.

  python update.py check [--now]
      ¿Hay una versión nueva? Contesta en una línea y no cambia nada. Mira internet como mucho cada 6 horas.
        NUEVA <versión> · <novedades>   → ofrecé «Actualizar el kit» con un botón
        AL_DIA <versión>                → no digas nada
        POSPUESTA <versión>             → no digas nada (eligió «Más tarde»)
        SIN_CONEXION                    → no digas nada
  python update.py install [--folder "<la carpeta Editar con IA donde trabaja>"]
      Baja la versión nueva (unos 12 MB), revisa su firma, la instala y prueba que todo ande. Tarda unos minutos.
      Lo pesado (Python, el modelo de transcripción, Node) no se vuelve a bajar.
  python update.py postpone
      No vuelve a ofrecer esta versión por 3 días.

Lo de la persona no se toca: sus videos (en sus carpetas y en Felia), «Mi estilo», las reglas guardadas en cada
skill («Mis reglas») y sus guiones. Lo que se reemplaza queda copiado en ~/ekia/respaldos/.

Cómo funciona: la versión instalada baja la nueva y le pasa la posta a la nueva (su propio update.py «apply»),
así cada versión sabe cómo instalarse a sí misma.
"""
import hashlib, json, os, re, shutil, ssl, subprocess, sys, time, urllib.error, urllib.request, zipfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ff

# A new version is announced in a small file (version, zip link, signature and release notes) whose address goes in EIA_ACTUALIZACIONES.
# Since 28/11/2026 there is no default one: the kit is maintained in its repo (ekia) and does not update itself.
MANIFEST_URL = os.environ.get("EIA_ACTUALIZACIONES", "")
STATE_FILE = os.path.join(ff.KIT_DIR, ".actualizacion.json")
DOWNLOADS_DIR = os.path.join(ff.KIT_DIR, "actualizacion")
CHECK_INTERVAL_SECONDS = 6 * 3600
LOG = os.path.join(ff.KIT_DIR, "actualizacion.log")


def log_line(t=""):
    print(t, flush=True)
    try:
        with open(LOG, "a", encoding="utf-8") as f:
            f.write(t + "\n")
    except OSError:
        pass


def installed_info():
    try:
        return dict(l.rstrip("\n").split("=", 1) for l in open(os.path.join(ff.KIT_DIR, ".instalado"), encoding="utf-8") if "=" in l)
    except OSError:
        return {}


def version_numbers(v):
    return tuple(int(x) for x in re.findall(r"\d+", str(v or "").split("(")[0])) or (0,)


def read_state():
    try:
        with open(STATE_FILE, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


def save_state(e):
    try:
        with open(STATE_FILE, "w", encoding="utf-8") as f:
            json.dump(e, f, ensure_ascii=False, indent=1)
    except OSError:
        pass


def ssl_context():
    try:
        import certifi
        return ssl.create_default_context(cafile=certifi.where())
    except Exception:
        return ssl.create_default_context()


def open_url(url, timeout=8, ctx=None):
    v = installed_info().get("version", "?").split(" ")[0]
    sep = "&" if "?" in url else "?"
    req = urllib.request.Request(url + (f"{sep}t={int(time.time())}" if url.startswith("http") else ""), headers={"User-Agent": f"ekia/{v}"})
    return urllib.request.urlopen(req, context=(ctx or ssl_context()) if url.startswith("https") else None, timeout=timeout)


# (2.7.2, 23-11) Some antivirus programs (Avast, AVG, Kaspersky, ESET…) inspect secure connections with their own certificate that
# the kit's Python does not know: the connection fails even with internet. A student with Avast could not see the new version.
# On failure it retries with the system certificates (which do accept the antivirus) and, last, with curl.
def _curl():
    return shutil.which("curl") or shutil.which("curl.exe")


def read_url(url, timeout=8):
    """The content at an address, trying the three ways before giving up."""
    if os.environ.get("EIA_PRUEBA_SIN_PYTHON_SSL") != "1":   # only to test this path
        for ctx in (ssl_context(), ssl.create_default_context()):
            try:
                with open_url(url, timeout=timeout, ctx=ctx) as r:
                    return r.read()
            except Exception:
                continue
    c = _curl()
    if c and url.startswith("http"):
        r = subprocess.run([c, "-fsSL", "--max-time", str(int(timeout) + 4), url + ("&" if "?" in url else "?") + f"t={int(time.time())}"],
                           capture_output=True, timeout=timeout + 10)
        if r.returncode == 0 and r.stdout:
            return r.stdout
    raise OSError(f"no pude abrir {url}")


def fetch_manifest():
    if not MANIFEST_URL:
        raise OSError("no hay dirección de actualizaciones (EIA_ACTUALIZACIONES): el kit se mantiene en su repo")
    m = json.loads(read_url(MANIFEST_URL, timeout=6).decode("utf-8"))
    if not m.get("version") or not m.get("zip") or not re.fullmatch(r"[0-9a-f]{64}", str(m.get("sha256", ""))):
        raise ValueError("el anuncio de la versión nueva vino incompleto")
    return m


# ---------------------------------------------------------------- check
def check(now=False):
    v = installed_info().get("version")
    if not v:
        print("NO_INSTALADO El kit no está instalado: seguí instalador/INSTALAR.md")
        return
    e = read_state()
    m = e.get("ultima")
    if now or not m or time.time() - e.get("revisado", 0) > CHECK_INTERVAL_SECONDS:
        try:
            m = fetch_manifest()
            e.update(revisado=time.time(), ultima=m)
            save_state(e)
        except Exception:
            if not m or now:   # (2.7.2) when asked explicitly, never answer from the saved state: it would say «up to date» without looking
                print("SIN_CONEXION No pude revisar si hay una versión nueva: no hay internet, o un antivirus (como Avast) "
                      "bloquea la conexión. No le digas que tiene la última versión.")
                return
    if version_numbers(m["version"]) <= version_numbers(v):
        if time.time() - e.get("revisado", 0) > CHECK_INTERVAL_SECONDS:   # (2.7.2) internet could not be checked: «up to date» would be a guess
            print("SIN_CONEXION No pude revisar si hay una versión nueva: no hay internet, o un antivirus (como Avast) "
                  "bloquea la conexión. No le digas que tiene la última versión.")
            return
        print(f"AL_DIA {v.split(' ')[0]}")
    elif not now and e.get("pospuesta") == m["version"] and time.time() < e.get("hasta", 0):
        print(f"POSPUESTA {m['version']}")
    else:
        print(f"NUEVA {m['version']} · {m.get('novedades', '').strip()} · tarda unos minutos y no se pierde nada tuyo")


def postpone(days=3):
    e = read_state()
    m = e.get("ultima") or {}
    e.update(pospuesta=m.get("version"), hasta=time.time() + days * 86400)
    save_state(e)
    print(f"✔ Listo: te la vuelvo a ofrecer en {days} días.")


# ---------------------------------------------------------------- install (run by the version already installed)
def download(url, destination, signature):
    """Downloads the zip, resuming where it stopped if it gets cut, and checks it against its signature."""
    if os.path.exists(destination) and sha256_of(destination) == signature:
        return
    partial_path = destination + ".parte"
    ctxs = [ssl_context(), ssl.create_default_context()] if os.environ.get("EIA_PRUEBA_SIN_PYTHON_SSL") != "1" else []
    for attempt in range(5):
        if not ctxs and _curl() and url.startswith("http"):   # (2.7.2) antivirus: curl uses the system certificates
            r = subprocess.run([_curl(), "-fsSL", "-C", "-", "--max-time", "900", "-o", partial_path, url], capture_output=True)
            if r.returncode == 0:
                break
        try:
            if not ctxs:
                raise OSError("sin conexión segura desde Python")
            downloaded = os.path.getsize(partial_path) if os.path.exists(partial_path) else 0
            req = urllib.request.Request(url, headers={"User-Agent": "ekia", **({"Range": f"bytes={downloaded}-"} if downloaded else {})})
            with urllib.request.urlopen(req, context=ctxs[0] if url.startswith("https") else None, timeout=120) as r:
                if downloaded and r.status != 206:
                    downloaded = 0
                with open(partial_path, "ab" if downloaded else "wb") as f:
                    shutil.copyfileobj(r, f, 1024 * 1024)
            break
        except urllib.error.HTTPError as x:
            if x.code == 416:
                break
            last_error = x
        except Exception as x:
            last_error = x
            if ctxs and (isinstance(x, ssl.SSLError) or isinstance(getattr(x, "reason", None), ssl.SSLError)):
                ctxs.pop(0)   # the secure connection failed (an antivirus in the middle): try the next way right away
                continue
        log_line("  … se cortó la descarga, reintentando")
        time.sleep(3 * (attempt + 1))
    else:
        sys.exit(f"✗ No pude bajar la versión nueva. Revisá internet y probá de nuevo: no cambió nada. ({last_error})")
    if sha256_of(partial_path) != signature:
        os.remove(partial_path)
        sys.exit("✗ La descarga vino incompleta o distinta. Probá de nuevo: no cambió nada.")
    os.replace(partial_path, destination)


def sha256_of(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for b in iter(lambda: f.read(1024 * 1024), b""):
            h.update(b)
    return h.hexdigest()


def is_kit_work_folder(c):
    """The kit's work folder: its rules live in AGENTS.md (CLAUDE.md only imports it) and start with «# Editar con IA»."""
    try:
        return bool(c) and open(os.path.join(c, "AGENTS.md"), encoding="utf-8").read(200).startswith("# Editar con IA")
    except OSError:
        return False


def install(work_folder=None, force=False):
    v0 = installed_info().get("version", "?")
    try:
        m = fetch_manifest()
    except Exception as x:
        sys.exit(f"✗ No pude ver si hay una versión nueva ({x}). Revisá internet y probá de nuevo.")
    if version_numbers(m["version"]) <= version_numbers(v0) and not force:
        print(f"AL_DIA {v0.split(' ')[0]} Ya tenés la última versión.")
        return
    free_space = shutil.disk_usage(ff.KIT_DIR).free
    if free_space < 3 * int(m.get("tamano") or 15_000_000) + 400 * 1024 * 1024:
        sys.exit("✗ Falta espacio para actualizar: hacen falta unos 0,5 GB libres y hay " + f"{free_space / 1024 ** 3:.1f}".replace(".", ",") + " GB.")
    log_line(f"\n═══ Actualizando el kit: {v0} → {m['version']} · {time.strftime('%Y-%m-%d %H:%M')} ═══")
    os.makedirs(DOWNLOADS_DIR, exist_ok=True)
    zipf = os.path.join(DOWNLOADS_DIR, f"kit-{m['version']}.zip")
    log_line(f"▸ Bajando la versión {m['version']} ({round(int(m.get('tamano') or 0) / 1024 ** 2)} MB)…")
    download(m["zip"], zipf, m["sha256"])
    destination = os.path.join(DOWNLOADS_DIR, m["version"])
    if os.path.exists(destination):
        shutil.rmtree(destination)
    with zipfile.ZipFile(zipf) as z:
        z.extractall(destination)
    kit = next((os.path.join(destination, d) for d in os.listdir(destination) if os.path.isfile(os.path.join(destination, d, "instalador", "instalar.py"))), None)
    if not kit:
        sys.exit("✗ El zip nuevo no tiene la forma esperada. Avisale a Guido: no cambió nada.")
    log_line("  ✔ bajada y revisada su firma")
    if not is_kit_work_folder(work_folder):
        work_folder = installed_info().get("kit") or ""
    new_updater = os.path.join(kit, "instalador", "tools", "update.py")
    r = subprocess.run([sys.executable, new_updater, "apply", "--kit", kit, "--folder", work_folder, "--from-version", v0, "--zip", zipf])
    if r.returncode == 0:
        e = read_state()
        e.pop("pospuesta", None)
        e["revisado"] = 0   # the next check looks again
        save_state(e)
    sys.exit(r.returncode)


# ---------------------------------------------------------------- apply (run by the new version, just downloaded)
def apply(kit, work_folder, previous_version, zipf):
    inst = os.path.join(kit, "instalador")
    env = dict(os.environ)
    if is_kit_work_folder(work_folder):
        env["EIA_CARPETA_DE_TRABAJO"] = work_folder   # the installer updates that folder and keeps its «Mi estilo»
    if ff.IS_WINDOWS:
        cmd = ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", os.path.join(inst, "instalar.ps1")]
    else:
        cmd = ["bash", os.path.join(inst, "instalar.sh")]
    log_line("▸ Instalando (lo que ya está no se vuelve a bajar)")
    p = subprocess.Popen(cmd, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8", errors="replace")
    for line in p.stdout:
        print(line.rstrip("\n"), flush=True)
    if p.wait():
        log_line("\n✗ La actualización no terminó. Lo tuyo está intacto. Corré de nuevo «update.py install»: sigue desde donde quedó.")
        sys.exit(1)
    py = sys.executable
    work_dir = installed_info().get("kit") or kit
    verify_script = os.path.join(work_dir, "instalador", "verificar.py")
    if not os.path.exists(verify_script):
        verify_script = os.path.join(inst, "verificar.py")
    log_line("\n▸ Probando que todo ande")
    r = subprocess.run([py, verify_script, "--sin-navegador"], text=True, encoding="utf-8", errors="replace", stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    print(r.stdout)
    for x in (zipf, os.path.dirname(kit)):   # what was downloaded for the update (nothing of the person's)
        try:
            shutil.rmtree(x) if os.path.isdir(x) else os.remove(x)
        except OSError:
            pass
    new_version = installed_info().get("version", "?")
    log_line(f"\n═══ {'✔' if r.returncode == 0 else '⚠️'} Kit actualizado: {previous_version.split(' ')[0]} → {new_version.split(' ')[0]} ═══")
    if r.returncode:
        log_line("Algo de la prueba no anduvo (mirá los ❌ de arriba). Lo demás quedó actualizado.")
    log_line("PARA CLAUDE: pedile que abra una sesión nueva y escriba «hola», así se carga lo nuevo (mostrale el GIF, como en el paso 4 de instalador/INSTALAR.md).")
    sys.exit(r.returncode)


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(prog="update.py", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = parser.add_subparsers(dest="command", required=True, metavar="COMANDO")
    check_parser = commands.add_parser("check", help="¿hay una versión nueva?")
    check_parser.add_argument("--now", action="store_true", help="mirar internet ya, sin esperar 6 horas")
    commands.add_parser("postpone", help="no ofrecer esta versión por 3 días")
    install_parser = commands.add_parser("install", help="baja e instala la versión nueva")
    install_parser.add_argument("--folder", default=""); install_parser.add_argument("--force", action="store_true")
    apply_parser = commands.add_parser("apply", help="lo corre la versión recién bajada")
    apply_parser.add_argument("--kit", required=True); apply_parser.add_argument("--folder", default="")
    apply_parser.add_argument("--from-version", default="?"); apply_parser.add_argument("--zip", default="")
    a = parser.parse_args()
    if a.command == "check":
        check(a.now)
    elif a.command == "postpone":
        postpone()
    elif a.command == "install":
        install(a.folder, a.force)
    else:
        apply(a.kit, a.folder, a.from_version, a.zip)
