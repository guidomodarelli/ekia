"""Enlaces: links cortos que sacan a la persona de Instagram y abren la app de YouTube o el navegador del teléfono.

Para abrirse desde el celular tienen que estar en internet: se publican en la cuenta gratis de Cloudflare de cada alumno,
sin tarjeta, y se administran desde la página Enlaces de Felia. Tus videos no se publican: esto es solo para los links.

  python enlaces.py publicar [--nombre mis-enlaces] [--cuenta ID]
      Abre Cloudflare en el navegador si hace falta (crear cuenta o entrar, y apretar «Allow»), crea todo y lo publica.
      Se puede correr de nuevo: lo que ya existe no se pisa, y los links quedan como están.
  python enlaces.py actualizar
      Vuelve a publicar con la versión del kit que tengas instalada.
  python enlaces.py estado
      Dice si están publicados y en qué dirección.
  python enlaces.py quitar --confirmar
      Borra el sitio y la base de datos de tu cuenta de Cloudflare, con todos tus links y sus clics. No se puede deshacer.

Si responde con código 3 es que tu Cloudflare tiene varias cuentas: hay que elegir una y correrlo con --cuenta.
"""
import argparse, json, os, re, secrets, ssl, subprocess, sys, time, unicodedata, urllib.error, urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ff, felia
import certifi

D = os.path.join(ff.EIA, "enlaces")
CONFIG = os.path.join(D, "config.json")
POR_ACTUALIZAR = os.path.join(D, ".por-actualizar")   # lo deja el instalador cuando la versión nueva del kit trae cambios para tus enlaces
BASE_DATOS = "enlaces-editar-con-ia"
VARS = os.path.join(ff.FELIA, ".dev.vars")
_ctx = ssl.create_default_context(cafile=certifi.where())


def wr(*args, cuenta=None, entrada=None, frenar=None):
    """Corre wrangler. Si falla y hay texto en `frenar`, corta acá con las últimas líneas para que Claude pueda explicarlas."""
    env = ff.entorno()
    env["WRANGLER_LOG_PATH"] = os.path.join(D, "registros")
    if cuenta:
        env["CLOUDFLARE_ACCOUNT_ID"] = cuenta
    r = subprocess.run(ff.wrangler(*args), cwd=D, env=env, input=entrada, stdin=None if entrada is not None else subprocess.DEVNULL,
                       capture_output=True, text=True, encoding="utf-8", errors="replace")
    if r.returncode and frenar:
        sys.exit(f"✗ {frenar}\n{(r.stdout + r.stderr)[-1500:]}")
    return r


def leer_config():
    if os.path.exists(CONFIG):
        with open(CONFIG, encoding="utf-8") as f:
            return json.load(f)
    return {}


def guardar_config(c):
    with open(CONFIG, "w", encoding="utf-8") as f:
        json.dump(c, f, indent=1)
    if not ff.ES_WINDOWS:
        os.chmod(CONFIG, 0o600)


def json_de(texto):
    """wrangler a veces escribe avisos antes del JSON: se toma desde el primer { o [."""
    i = min((x for x in (texto.find("{"), texto.find("[")) if x >= 0), default=-1)
    return json.loads(texto[i:]) if i >= 0 else None


def sesion():
    r = wr("whoami", "--json")
    try:
        return json_de(r.stdout) or {"loggedIn": False}
    except ValueError:
        return {"loggedIn": False}


def entrar():
    """Si no hay sesión, abre Cloudflare en el navegador y espera a que la persona apriete «Allow»."""
    info = sesion()
    if info.get("loggedIn"):
        return info
    print("→ Se abre Cloudflare en tu navegador. Creá la cuenta gratis (o entrá) y apretá «Allow». Te espero.", flush=True)
    # la salida va directo: si el navegador no se abre solo, ahí aparece el link para pasárselo a la persona
    subprocess.run(ff.wrangler("login"), cwd=D, env=ff.entorno(), stdin=subprocess.DEVNULL)
    info = sesion()
    if not info.get("loggedIn"):
        sys.exit("✗ No se completó la entrada a Cloudflare. Probá de nuevo.")
    return info


def elegir_cuenta(info, pedida):
    cuentas = info.get("accounts") or []
    if pedida:
        return pedida
    if len(cuentas) == 1:
        return cuentas[0]["id"]
    if not cuentas:
        sys.exit("✗ Tu sesión de Cloudflare no tiene ninguna cuenta. Entrá a dash.cloudflare.com una vez y probá de nuevo.")
    print("VARIAS CUENTAS: elegí una con --cuenta")
    for c in cuentas:
        print(f"  {c['id']}  {c.get('name')}")
    sys.exit(3)


def nombre_valido(texto):
    t = unicodedata.normalize("NFD", texto.lower())
    t = re.sub(r"[^a-z0-9-]+", "-", "".join(c for c in t if not unicodedata.combining(c))).strip("-")
    return t[:58].strip("-")


def nombre_por_defecto():
    persona = "vos"
    if os.path.exists(VARS):
        m = re.search(r'OWNER_NAME="([^"]*)"', open(VARS, encoding="utf-8").read())
        if m:
            persona = m.group(1)
    return nombre_valido("enlaces-" + persona) or "mis-enlaces"


def base_de_datos(cuenta):
    r = wr("d1", "list", "--json", cuenta=cuenta, frenar="No pude ver tus bases de datos en Cloudflare.")
    for x in json_de(r.stdout) or []:
        if x.get("name") == BASE_DATOS:
            return x["uuid"]
    wr("d1", "create", BASE_DATOS, cuenta=cuenta, frenar="No pude crear la base de datos en Cloudflare.")
    r = wr("d1", "list", "--json", cuenta=cuenta, frenar="No pude ver la base de datos recién creada.")
    for x in json_de(r.stdout) or []:
        if x.get("name") == BASE_DATOS:
            return x["uuid"]
    sys.exit("✗ Creé la base de datos pero Cloudflare no la muestra todavía. Probá de nuevo en un minuto.")


def escribir_configuracion(nombre, id_datos):
    with open(os.path.join(D, "wrangler.toml"), "w", encoding="utf-8", newline="\n") as f:
        f.write(f'# Lo escribe enlaces.py. Tus enlaces en tu cuenta de Cloudflare.\nname = "{nombre}"\npages_build_output_dir = "./public"\ncompatibility_date = "2026-10-01"\n\n'
                f'[[d1_databases]]\nbinding = "DB"\ndatabase_name = "{BASE_DATOS}"\ndatabase_id = "{id_datos}"\n')


def sitio_de(nombre, cuenta):
    """La dirección pública del proyecto, o None si todavía no existe."""
    r = wr("pages", "project", "list", "--json", cuenta=cuenta, frenar="No pude ver tus proyectos en Cloudflare.")
    for x in json_de(r.stdout) or []:
        if x.get("Project Name") == nombre:
            dominios = x.get("Project Domains") or ""
            dominio = dominios[0] if isinstance(dominios, list) else str(dominios).split(",")[0].strip()
            return "https://" + dominio
    return None


def desplegar(nombre, cuenta):
    r = wr("pages", "deploy", "public", "--project-name", nombre, "--branch", "main", "--commit-dirty=true", cuenta=cuenta, frenar="No se pudo publicar.")
    return r.stdout


def pedir_publico(url, ua="Mozilla/5.0 (Macintosh) ekia", seguir=True):
    class SinSeguir(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *a, **k):
            return None
    handlers = [urllib.request.HTTPSHandler(context=_ctx)] + ([] if seguir else [SinSeguir()])
    op = urllib.request.build_opener(*handlers)
    try:
        with op.open(urllib.request.Request(url, headers={"user-agent": ua}), timeout=20) as r:
            return r.status, r.headers, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.headers, e.read()


def esperar_sitio(url):
    """Un sitio nuevo tarda un par de minutos en estar disponible."""
    print(f"… esperando a que {url} esté en línea (puede tardar un par de minutos)", flush=True)
    for _ in range(40):
        try:
            if pedir_publico(url + "/salud")[0] == 200:
                return True
        except Exception:
            pass
        time.sleep(10)
    return False


def conectar_felia(url, clave):
    """Le dice a tu Felia dónde están tus enlaces, y lo reinicia para que lo tome."""
    lineas = []
    if os.path.exists(VARS):
        lineas = [l for l in open(VARS, encoding="utf-8").read().splitlines() if not l.startswith(("ENLACES_URL=", "ENLACES_TOKEN="))]
    lineas += [f'ENLACES_URL="{url}"', f'ENLACES_TOKEN="{clave}"']
    with open(VARS, "w", encoding="utf-8", newline="\n") as f:
        f.write("\n".join(lineas) + "\n")
    if felia.anda():
        felia.cerrar()
        time.sleep(1)
    felia.asegurar()


def probar(url):
    """Prueba de punta a punta: crea un link desde Felia, lo abre como lo haría un teléfono desde Instagram y lo borra."""
    felia.pedir("POST", "/api/links", {"url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ", "slug": "prueba-del-kit", "title": "Prueba del kit"})
    try:
        estado, h, _ = pedir_publico(url + "/l/prueba-del-kit", seguir=False)
        if estado != 302 or "youtube.com" not in (h.get("location") or ""):
            sys.exit(f"✗ El link de prueba respondió {estado}.")
        estado, _, cuerpo = pedir_publico(url + "/l/prueba-del-kit", ua="Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Instagram 300.0", seguir=False)
        if estado != 200 or b"youtube://" not in cuerpo:
            sys.exit("✗ El link de prueba no saltó a la app desde Instagram.")
        print("✔ Probado: el link abre el navegador, y desde Instagram salta a la app de YouTube.")
    finally:
        felia.pedir("DELETE", "/api/links/prueba-del-kit")


def publicar(nombre, cuenta_pedida):
    os.makedirs(D, exist_ok=True)
    info = entrar()
    cuenta = elegir_cuenta(info, cuenta_pedida)
    c = leer_config()
    nombre = nombre_valido(nombre or c.get("proyecto") or nombre_por_defecto())
    if not nombre:
        sys.exit("✗ Ese nombre no sirve: usá letras, números o guiones.")
    print(f"→ Cuenta de Cloudflare lista. Proyecto: {nombre}", flush=True)
    id_datos = base_de_datos(cuenta)
    escribir_configuracion(nombre, id_datos)
    wr("d1", "execute", BASE_DATOS, "--remote", "--file", os.path.join(D, "esquema.sql"), "--yes", cuenta=cuenta, frenar="No pude preparar la base de datos.")
    url = sitio_de(nombre, cuenta)
    if not url:
        # --force solo al crearlo: si wrangler detecta que lo corre una IA, intenta derivar el proyecto a Workers y falla con este tipo de sitio
        r = wr("pages", "project", "create", nombre, "--production-branch", "main", "--force", cuenta=cuenta, frenar="No pude crear el proyecto en Cloudflare.")
        url = sitio_de(nombre, cuenta)
        if not url:
            m = re.search(r"https://[a-z0-9.-]+\.pages\.dev", r.stdout)
            url = m.group(0) if m else f"https://{nombre}.pages.dev"
    clave = c.get("clave") or secrets.token_urlsafe(32)
    wr("pages", "secret", "put", "ENLACES_TOKEN", "--project-name", nombre, cuenta=cuenta, entrada=clave, frenar="No pude guardar la clave de tus enlaces.")
    print("→ Publicando…", flush=True)
    desplegar(nombre, cuenta)
    guardar_config({"proyecto": nombre, "cuenta": cuenta, "url": url, "clave": clave, "base": id_datos})
    if not esperar_sitio(url):
        sys.exit(f"✗ Publiqué, pero {url} todavía no responde. Probá de nuevo en unos minutos: corré este mismo comando.")
    conectar_felia(url, clave)
    probar(url)
    if os.path.exists(POR_ACTUALIZAR):   # recién publicados con la versión del kit que está instalada
        os.remove(POR_ACTUALIZAR)
    print(f"✔ Tus enlaces están publicados en {url}")
    print(f"  Los administrás desde {felia.BASE}/enlaces")



def actualizar(si_hay_sesion=False):
    c = leer_config()
    if not c:
        sys.exit("Todavía no están publicados. Corré: enlaces.py publicar")
    if si_hay_sesion and not sesion().get("loggedIn"):   # durante una actualización del kit no se abre el navegador
        print("SIN_SESION Tus enlaces siguen andando. Para pasarlos a la versión nueva hay que entrar a Cloudflare: más tarde, enlaces.py actualizar")
        return
    entrar()
    escribir_configuracion(c["proyecto"], c["base"])
    desplegar(c["proyecto"], c["cuenta"])
    if os.path.exists(POR_ACTUALIZAR):
        os.remove(POR_ACTUALIZAR)
    print(f"✔ Actualizados en {c['url']}")


def estado():
    c = leer_config()
    if not c:
        print("Sin publicar. Cuando quieras: enlaces.py publicar")
        return
    try:
        vivo = pedir_publico(c["url"] + "/salud")[0] == 200
    except Exception:
        vivo = False
    print(f"{'✔ En línea' if vivo else '⚠️  No responde'}: {c['url']} (proyecto {c['proyecto']})")


def quitar():
    c = leer_config()
    if not c:
        sys.exit("No hay enlaces publicados desde esta compu.")
    entrar()
    wr("pages", "project", "delete", c["proyecto"], "--yes", cuenta=c["cuenta"], frenar="No pude borrar el sitio.")
    wr("d1", "delete", BASE_DATOS, "--skip-confirmation", cuenta=c["cuenta"], frenar="Borré el sitio, pero no la base de datos.")
    os.remove(CONFIG)
    if os.path.exists(VARS):
        lineas = [l for l in open(VARS, encoding="utf-8").read().splitlines() if not l.startswith(("ENLACES_URL=", "ENLACES_TOKEN="))]
        with open(VARS, "w", encoding="utf-8", newline="\n") as f:
            f.write("\n".join(lineas) + "\n")
    if felia.anda():
        felia.cerrar()
    print("✔ Borrados de tu cuenta de Cloudflare.")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sp = ap.add_subparsers(dest="cmd", required=True)
    a1 = sp.add_parser("publicar")
    a1.add_argument("--nombre", default="")
    a1.add_argument("--cuenta", default="")
    a2 = sp.add_parser("actualizar")
    a2.add_argument("--si-hay-sesion", action="store_true")
    sp.add_parser("estado")
    a4 = sp.add_parser("quitar")
    a4.add_argument("--confirmar", action="store_true")
    a = ap.parse_args()
    if a.cmd == "publicar":
        publicar(a.nombre, a.cuenta)
    elif a.cmd == "actualizar":
        actualizar(a.si_hay_sesion)
    elif a.cmd == "estado":
        estado()
    elif a.confirmar:
        quitar()
    else:
        sys.exit("Esto borra todos tus links. Para hacerlo: enlaces.py quitar --confirmar")
