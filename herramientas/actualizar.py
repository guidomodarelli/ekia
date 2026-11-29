"""Actualizar el kit Editar con IA desde Claude, sin bajar nada a mano.

  python actualizar.py revisar [--ahora]
      ¿Hay una versión nueva? Contesta en una línea y no cambia nada. Mira internet como mucho cada 6 horas.
        NUEVA <versión> · <novedades>   → ofrecé «Actualizar el kit» con un botón
        AL_DIA <versión>                → no digas nada
        POSPUESTA <versión>             → no digas nada (eligió «Más tarde»)
        SIN_CONEXION                    → no digas nada
  python actualizar.py instalar [--carpeta "<la carpeta Editar con IA donde trabaja>"]
      Baja la versión nueva (unos 12 MB), revisa su firma, la instala y prueba que todo ande. Tarda unos minutos.
      Lo pesado (Python, el modelo de transcripción, Node) no se vuelve a bajar.
  python actualizar.py posponer
      No vuelve a ofrecer esta versión por 3 días.

Lo de la persona no se toca: sus videos (en sus carpetas y en Felia), «Mi estilo», las reglas guardadas en cada
skill («Mis reglas»), sus guiones y sus enlaces. Lo que se reemplaza queda copiado en ~/ekia/respaldos/.

Cómo funciona: la versión instalada baja la nueva y le pasa la posta a la nueva (su propio actualizar.py «aplicar»),
así cada versión sabe cómo instalarse a sí misma.
"""
import hashlib, json, os, re, shutil, ssl, subprocess, sys, time, urllib.error, urllib.request, zipfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ff

# la versión nueva se anuncia en un archivo chico (versión, link del zip, firma y novedades) cuya dirección va en EIA_ACTUALIZACIONES.
# Desde el 28/11/2026 no hay ninguna por defecto: el kit se mantiene en su repo (ekia) y no se actualiza solo.
MANIFIESTO = os.environ.get("EIA_ACTUALIZACIONES", "")
ESTADO = os.path.join(ff.EIA, ".actualizacion.json")
CARPETA = os.path.join(ff.EIA, "actualizacion")
CADA = 6 * 3600
LOG = os.path.join(ff.EIA, "actualizacion.log")


def escribir(t=""):
    print(t, flush=True)
    try:
        with open(LOG, "a", encoding="utf-8") as f:
            f.write(t + "\n")
    except OSError:
        pass


def instalado():
    try:
        return dict(l.rstrip("\n").split("=", 1) for l in open(os.path.join(ff.EIA, ".instalado"), encoding="utf-8") if "=" in l)
    except OSError:
        return {}


def numeros(v):
    return tuple(int(x) for x in re.findall(r"\d+", str(v or "").split("(")[0])) or (0,)


def leer_estado():
    try:
        with open(ESTADO, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


def guardar_estado(e):
    try:
        with open(ESTADO, "w", encoding="utf-8") as f:
            json.dump(e, f, ensure_ascii=False, indent=1)
    except OSError:
        pass


def contexto():
    try:
        import certifi
        return ssl.create_default_context(cafile=certifi.where())
    except Exception:
        return ssl.create_default_context()


def pedir(url, timeout=8, ctx=None):
    v = instalado().get("version", "?").split(" ")[0]
    sep = "&" if "?" in url else "?"
    req = urllib.request.Request(url + (f"{sep}t={int(time.time())}" if url.startswith("http") else ""), headers={"User-Agent": f"ekia/{v}"})
    return urllib.request.urlopen(req, context=(ctx or contexto()) if url.startswith("https") else None, timeout=timeout)


# (2.7.2, 23-11) Algunos antivirus (Avast, AVG, Kaspersky, ESET…) revisan las conexiones seguras con un certificado propio que
# el Python del kit no conoce: la conexión falla aunque haya internet. Una alumna con Avast no veía la versión nueva.
# Si falla, se prueba con los certificados del sistema (los que sí aceptan al antivirus) y, al final, con curl.
def _curl():
    return shutil.which("curl") or shutil.which("curl.exe")


def leer_url(url, timeout=8):
    """El contenido de una dirección, probando las tres formas antes de rendirse."""
    if os.environ.get("EIA_PRUEBA_SIN_PYTHON_SSL") != "1":   # solo para probar este camino
        for ctx in (contexto(), ssl.create_default_context()):
            try:
                with pedir(url, timeout=timeout, ctx=ctx) as r:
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


def manifiesto():
    if not MANIFIESTO:
        raise OSError("no hay dirección de actualizaciones (EIA_ACTUALIZACIONES): el kit se mantiene en su repo")
    m = json.loads(leer_url(MANIFIESTO, timeout=6).decode("utf-8"))
    if not m.get("version") or not m.get("zip") or not re.fullmatch(r"[0-9a-f]{64}", str(m.get("sha256", ""))):
        raise ValueError("el anuncio de la versión nueva vino incompleto")
    return m


# ---------------------------------------------------------------- revisar
def revisar(ahora=False):
    v = instalado().get("version")
    if not v:
        print("NO_INSTALADO El kit no está instalado: seguí instalador/INSTALAR.md")
        return
    e = leer_estado()
    m = e.get("ultima")
    if ahora or not m or time.time() - e.get("revisado", 0) > CADA:
        try:
            m = manifiesto()
            e.update(revisado=time.time(), ultima=m)
            guardar_estado(e)
        except Exception:
            if not m or ahora:   # (2.7.2) si lo pidieron, nunca contestar con lo guardado: diría «al día» sin haber mirado
                print("SIN_CONEXION No pude revisar si hay una versión nueva: no hay internet, o un antivirus (como Avast) "
                      "bloquea la conexión. No le digas que tiene la última versión.")
                return
    if numeros(m["version"]) <= numeros(v):
        if time.time() - e.get("revisado", 0) > CADA:   # (2.7.2) no se pudo mirar internet: «al día» sería adivinar
            print("SIN_CONEXION No pude revisar si hay una versión nueva: no hay internet, o un antivirus (como Avast) "
                  "bloquea la conexión. No le digas que tiene la última versión.")
            return
        print(f"AL_DIA {v.split(' ')[0]}")
    elif not ahora and e.get("pospuesta") == m["version"] and time.time() < e.get("hasta", 0):
        print(f"POSPUESTA {m['version']}")
    else:
        print(f"NUEVA {m['version']} · {m.get('novedades', '').strip()} · tarda unos minutos y no se pierde nada tuyo")


def posponer(dias=3):
    e = leer_estado()
    m = e.get("ultima") or {}
    e.update(pospuesta=m.get("version"), hasta=time.time() + dias * 86400)
    guardar_estado(e)
    print(f"✔ Listo: te la vuelvo a ofrecer en {dias} días.")


# ---------------------------------------------------------------- instalar (lo corre la versión que ya está)
def bajar(url, destino, firma):
    """Baja el zip retomando donde quedó si se corta, y lo compara con su firma."""
    if os.path.exists(destino) and suma(destino) == firma:
        return
    parte = destino + ".parte"
    ctxs = [contexto(), ssl.create_default_context()] if os.environ.get("EIA_PRUEBA_SIN_PYTHON_SSL") != "1" else []
    for intento in range(5):
        if not ctxs and _curl() and url.startswith("http"):   # (2.7.2) antivirus: curl usa los certificados del sistema
            r = subprocess.run([_curl(), "-fsSL", "-C", "-", "--max-time", "900", "-o", parte, url], capture_output=True)
            if r.returncode == 0:
                break
        try:
            if not ctxs:
                raise OSError("sin conexión segura desde Python")
            hecho = os.path.getsize(parte) if os.path.exists(parte) else 0
            req = urllib.request.Request(url, headers={"User-Agent": "ekia", **({"Range": f"bytes={hecho}-"} if hecho else {})})
            with urllib.request.urlopen(req, context=ctxs[0] if url.startswith("https") else None, timeout=120) as r:
                if hecho and r.status != 206:
                    hecho = 0
                with open(parte, "ab" if hecho else "wb") as f:
                    shutil.copyfileobj(r, f, 1024 * 1024)
            break
        except urllib.error.HTTPError as x:
            if x.code == 416:
                break
            ultimo = x
        except Exception as x:
            ultimo = x
            if ctxs and (isinstance(x, ssl.SSLError) or isinstance(getattr(x, "reason", None), ssl.SSLError)):
                ctxs.pop(0)   # la conexión segura falló (un antivirus en el medio): se prueba la siguiente forma enseguida
                continue
        escribir("  … se cortó la descarga, reintentando")
        time.sleep(3 * (intento + 1))
    else:
        sys.exit(f"✗ No pude bajar la versión nueva. Revisá internet y probá de nuevo: no cambió nada. ({ultimo})")
    if suma(parte) != firma:
        os.remove(parte)
        sys.exit("✗ La descarga vino incompleta o distinta. Probá de nuevo: no cambió nada.")
    os.replace(parte, destino)


def suma(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for b in iter(lambda: f.read(1024 * 1024), b""):
            h.update(b)
    return h.hexdigest()


def es_carpeta_del_kit(c):
    """La carpeta de trabajo del kit: sus reglas viven en AGENTS.md (CLAUDE.md solo lo importa) y empiezan con «# Editar con IA»."""
    try:
        return bool(c) and open(os.path.join(c, "AGENTS.md"), encoding="utf-8").read(200).startswith("# Editar con IA")
    except OSError:
        return False


def instalar(carpeta=None, forzar=False):
    v0 = instalado().get("version", "?")
    try:
        m = manifiesto()
    except Exception as x:
        sys.exit(f"✗ No pude ver si hay una versión nueva ({x}). Revisá internet y probá de nuevo.")
    if numeros(m["version"]) <= numeros(v0) and not forzar:
        print(f"AL_DIA {v0.split(' ')[0]} Ya tenés la última versión.")
        return
    libre = shutil.disk_usage(ff.EIA).free
    if libre < 3 * int(m.get("tamano") or 15_000_000) + 400 * 1024 * 1024:
        sys.exit("✗ Falta espacio para actualizar: hacen falta unos 0,5 GB libres y hay " + f"{libre / 1024 ** 3:.1f}".replace(".", ",") + " GB.")
    escribir(f"\n═══ Actualizando el kit: {v0} → {m['version']} · {time.strftime('%Y-%m-%d %H:%M')} ═══")
    os.makedirs(CARPETA, exist_ok=True)
    zipf = os.path.join(CARPETA, f"kit-{m['version']}.zip")
    escribir(f"▸ Bajando la versión {m['version']} ({round(int(m.get('tamano') or 0) / 1024 ** 2)} MB)…")
    bajar(m["zip"], zipf, m["sha256"])
    destino = os.path.join(CARPETA, m["version"])
    if os.path.exists(destino):
        shutil.rmtree(destino)
    with zipfile.ZipFile(zipf) as z:
        z.extractall(destino)
    kit = next((os.path.join(destino, d) for d in os.listdir(destino) if os.path.isfile(os.path.join(destino, d, "instalador", "instalar.py"))), None)
    if not kit:
        sys.exit("✗ El zip nuevo no tiene la forma esperada. Avisale a Guido: no cambió nada.")
    escribir("  ✔ bajada y revisada su firma")
    if not es_carpeta_del_kit(carpeta):
        carpeta = instalado().get("kit") or ""
    nuevo = os.path.join(kit, "instalador", "herramientas", "actualizar.py")
    r = subprocess.run([sys.executable, nuevo, "aplicar", "--kit", kit, "--carpeta", carpeta, "--antes", v0, "--zip", zipf])
    if r.returncode == 0:
        e = leer_estado()
        e.pop("pospuesta", None)
        e["revisado"] = 0   # la próxima revisión mira de nuevo
        guardar_estado(e)
    sys.exit(r.returncode)


# ---------------------------------------------------------------- aplicar (lo corre la versión nueva, recién bajada)
def aplicar(kit, carpeta, antes, zipf):
    inst = os.path.join(kit, "instalador")
    env = dict(os.environ)
    if es_carpeta_del_kit(carpeta):
        env["EIA_CARPETA_DE_TRABAJO"] = carpeta   # el instalador actualiza esa carpeta y conserva su «Mi estilo»
    if ff.ES_WINDOWS:
        cmd = ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", os.path.join(inst, "instalar.ps1")]
    else:
        cmd = ["bash", os.path.join(inst, "instalar.sh")]
    escribir("▸ Instalando (lo que ya está no se vuelve a bajar)")
    p = subprocess.Popen(cmd, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8", errors="replace")
    for linea in p.stdout:
        print(linea.rstrip("\n"), flush=True)
    if p.wait():
        escribir("\n✗ La actualización no terminó. Lo tuyo está intacto. Corré de nuevo «actualizar.py instalar»: sigue desde donde quedó.")
        sys.exit(1)
    py = sys.executable
    trabajo = instalado().get("kit") or kit
    verificar = os.path.join(trabajo, "instalador", "verificar.py")
    if not os.path.exists(verificar):
        verificar = os.path.join(inst, "verificar.py")
    escribir("\n▸ Probando que todo ande")
    r = subprocess.run([py, verificar, "--sin-navegador"], text=True, encoding="utf-8", errors="replace", stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    print(r.stdout)
    enlaces = os.path.join(ff.EIA, "enlaces", ".por-actualizar")
    if os.path.exists(enlaces):   # sus enlaces publicados usan la versión anterior: se actualizan si ya hay sesión de Cloudflare
        e = subprocess.run([py, os.path.join(ff.HERRAMIENTAS, "enlaces.py"), "actualizar", "--si-hay-sesion"], text=True, encoding="utf-8",
                           errors="replace", stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        print(e.stdout.strip())
    for x in (zipf, os.path.dirname(kit)):   # lo que se bajó para actualizar (no es nada de la persona)
        try:
            shutil.rmtree(x) if os.path.isdir(x) else os.remove(x)
        except OSError:
            pass
    nueva = instalado().get("version", "?")
    escribir(f"\n═══ {'✔' if r.returncode == 0 else '⚠️'} Kit actualizado: {antes.split(' ')[0]} → {nueva.split(' ')[0]} ═══")
    if r.returncode:
        escribir("Algo de la prueba no anduvo (mirá los ❌ de arriba). Lo demás quedó actualizado.")
    if os.path.exists(enlaces):
        escribir("PARA CLAUDE: sus enlaces publicados siguen andando, pero conviene actualizarlos: ofrecé «Actualizar mis enlaces» con un botón (skill enlaces).")
    escribir("PARA CLAUDE: pedile que abra una sesión nueva y escriba «hola», así se carga lo nuevo (mostrale el GIF, como en el paso 4 de instalador/INSTALAR.md).")
    sys.exit(r.returncode)


if __name__ == "__main__":
    import argparse
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    cmd, rest = sys.argv[1], sys.argv[2:]
    if cmd == "revisar":
        revisar("--ahora" in rest)
    elif cmd == "posponer":
        posponer()
    elif cmd == "instalar":
        ap = argparse.ArgumentParser(prog="actualizar.py instalar")
        ap.add_argument("--carpeta", default=""); ap.add_argument("--forzar", action="store_true")
        a = ap.parse_args(rest)
        instalar(a.carpeta, a.forzar)
    elif cmd == "aplicar":
        ap = argparse.ArgumentParser(prog="actualizar.py aplicar")
        ap.add_argument("--kit", required=True); ap.add_argument("--carpeta", default=""); ap.add_argument("--antes", default="?"); ap.add_argument("--zip", default="")
        a = ap.parse_args(rest)
        aplicar(a.kit, a.carpeta, a.antes, a.zip)
    else:
        sys.exit(__doc__)
