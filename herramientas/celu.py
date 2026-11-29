"""Felia en tu celu: la puerta que deja entrar a tu celu (en la misma wifi) con un código.

Felia sigue escuchando solo en tu compu (127.0.0.1). La puerta escucha en tu wifi, pide el código que ves en la compu
y recién ahí le pasa los pedidos a Felia, con una clave que solo conocen los dos. Desde internet no se llega: solo
deja entrar aparatos de tu red de casa.

No se usa a mano: la maneja felia.py.
  python felia.py celu prender [--sin-navegador] [--codigo-nuevo]   prende la puerta y muestra el QR para el celu
  python felia.py celu apagar                                       la apaga (el celu deja de entrar)
  python felia.py celu estado
"""
import hmac, http.client, http.server, ipaddress, json, os, pathlib, secrets, signal, socket, subprocess, sys, time, urllib.parse, webbrowser

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ff

PUERTO = int(os.environ.get("FELIA_CELU_PORT", "8796"))
PUERTO_FELIA = int(os.environ.get("FELIA_PORT", "8795"))
CONF = os.path.join(ff.FELIA, "celu.json")
PID = os.path.join(ff.FELIA, "celu.pid")
LOG = os.path.join(ff.FELIA, "celu.log")
PAGINA = os.path.join(ff.FELIA, "celu.html")
VARS = os.path.join(ff.FELIA, ".dev.vars")
LETRAS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"   # sin 0/O ni 1/I: no se confunden al escribirlas
GALLETA = "doom_celu"
LIBRES = {"/lite-180.png", "/lite-192.png", "/lite-512.png", "/icon.svg"}   # el ícono para la pantalla de inicio, sin código
SALTO = {"connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "te", "trailers", "transfer-encoding", "upgrade"}


# ---------------------------------------------------------------- configuración
def leer():
    try:
        with open(CONF, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


def guardar(c):
    tmp = CONF + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(c, f, indent=1)
    os.replace(tmp, CONF)


def con_claves(c, nuevas=False):
    if nuevas or not c.get("codigo"):
        c["codigo"] = "".join(secrets.choice(LETRAS) for _ in range(8))
        c["galleta"] = secrets.token_hex(24)   # lo que guarda el celu después de poner el código
    c.setdefault("puerta", secrets.token_hex(24))   # la clave entre la puerta y Felia
    return c


def codigo_lindo(c):
    return c["codigo"][:4] + "-" + c["codigo"][4:]


def poner_var(nombre, valor):
    """Escribe NOMBRE="valor" en .dev.vars sin tocar las demás líneas. Devuelve True si cambió algo."""
    lineas = open(VARS, encoding="utf-8").read().splitlines() if os.path.exists(VARS) else []
    nueva = f'{nombre}="{valor}"'
    if nueva in lineas:
        return False
    lineas = [l for l in lineas if not l.startswith(nombre + "=")] + [nueva]
    with open(VARS, "w", encoding="utf-8", newline="\n") as f:
        f.write("\n".join(lineas) + "\n")
    return True


def ip_de_la_wifi():
    """La dirección de esta compu en la red de casa (no manda nada a internet: solo pregunta por dónde saldría)."""
    for destino in ("192.168.0.1", "10.0.0.1", "8.8.8.8"):
        try:
            with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
                s.connect((destino, 80))
                ip = s.getsockname()[0]
            if ip and not ip.startswith("127.") and ipaddress.ip_address(ip).is_private:
                return ip
        except OSError:
            pass
    return None


def de_casa(ip):
    """Solo aparatos de la red de casa: nunca desde internet."""
    try:
        a = ipaddress.ip_address(ip)
        if a.version == 6 and a.ipv4_mapped:
            a = a.ipv4_mapped
        return a.is_private or a.is_loopback or a.is_link_local
    except ValueError:
        return False


# ---------------------------------------------------------------- la puerta
FALLOS = {}   # ip → [momentos de códigos mal puestos]

PAGINA_CODIGO = """<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Felia en tu celu</title><meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="Felia">
<link rel="apple-touch-icon" href="/lite-180.png"><link rel="icon" href="/icon.svg">
<style>
:root{color-scheme:light}body{margin:0;min-height:100dvh;display:flex;align-items:center;justify-content:center;background:#f7f5f0;color:#16140f;
font:16px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
main{width:100%;max-width:380px;padding:28px 22px}h1{font:600 34px/1.05 Georgia,"Times New Roman",serif;margin:0 0 10px}p{color:#5d594f;margin:0 0 18px}
input{width:100%;box-sizing:border-box;font:600 26px ui-monospace,Menlo,monospace;letter-spacing:.12em;text-align:center;text-transform:uppercase;
padding:14px;border:1.5px solid #d9d4c7;border-radius:12px;background:#fff;color:#16140f}input:focus{outline:none;border-color:#2a3fd8}
button{margin-top:12px;width:100%;padding:15px;border:0;border-radius:12px;background:#16140f;color:#fff;font:600 17px -apple-system,sans-serif}
.err{color:#b42318;min-height:22px;margin-top:12px;font-size:15px}
</style></head><body><main>
<h1>Felia en tu celu</h1>
<p>Escribí el código que ves en tu compu, en la página «Felia en tu celu».</p>
<input id="c" maxlength="9" autocomplete="one-time-code" autocapitalize="characters" autocorrect="off" spellcheck="false" placeholder="Código">
<button id="b">Entrar</button><p class="err" id="e"></p>
</main><script>
const c = document.getElementById("c"), e = document.getElementById("e"), b = document.getElementById("b");
async function entrar() {
  const codigo = c.value.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (codigo.length < 8) { e.textContent = "Son 8 letras y números."; return; }
  b.disabled = true; e.textContent = "";
  try {
    const r = await fetch("/celu", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ codigo }) });
    const j = await r.json().catch(() => ({}));
    if (r.ok) { location.replace("/lite"); return; }
    e.textContent = j.error || "No entró. Probá de nuevo.";
  } catch (x) { e.textContent = "No llego a tu compu: fijate que el celu esté en la misma wifi."; }
  b.disabled = false;
}
b.onclick = entrar; c.addEventListener("keydown", x => { if (x.key === "Enter") entrar(); });
const m = location.hash.match(/c=([A-Za-z0-9-]+)/); if (m) { c.value = m[1]; history.replaceState(null, "", "/celu"); entrar(); }
</script></body></html>"""


class Puerta(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "Felia-celu"
    sys_version = ""

    def log_message(self, formato, *args):   # sin direcciones con códigos en el registro
        ruta = urllib.parse.urlsplit(self.path).path
        sys.stderr.write(f"{time.strftime('%H:%M:%S')} {self.client_address[0]} {self.command} {ruta}\n")

    def responder(self, status, cuerpo, tipo="application/json", extra=()):
        datos = cuerpo.encode() if isinstance(cuerpo, str) else cuerpo
        self.send_response(status)
        self.send_header("content-type", tipo)
        self.send_header("content-length", str(len(datos)))
        self.send_header("cache-control", "no-store")
        for k, v in extra:
            self.send_header(k, v)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(datos)

    def con_galleta(self):
        c = self.server.conf
        for parte in (self.headers.get("cookie") or "").split(";"):
            k, _, v = parte.strip().partition("=")
            if k == GALLETA and hmac.compare_digest(v.encode(), c["galleta"].encode()):
                return True
        return False

    def entrar(self):
        ip = self.client_address[0]
        ahora = time.time()
        FALLOS[ip] = [t for t in FALLOS.get(ip, []) if ahora - t < 600]
        if len(FALLOS[ip]) >= 8:
            return self.responder(429, json.dumps({"error": "Muchos intentos: esperá 10 minutos."}))
        try:
            largo = min(int(self.headers.get("content-length") or 0), 4096)
            codigo = str(json.loads(self.rfile.read(largo) or b"{}").get("codigo", ""))
        except (ValueError, AttributeError):
            codigo = ""
        codigo = "".join(ch for ch in codigo.upper() if ch.isalnum())
        if not hmac.compare_digest(codigo.encode(), self.server.conf["codigo"].encode()):
            FALLOS[ip].append(ahora)
            return self.responder(403, json.dumps({"error": "Ese código no es. Fijate en tu compu y escribilo de nuevo."}))
        FALLOS.pop(ip, None)
        self.responder(200, json.dumps({"ok": True}),
                       extra=[("set-cookie", f"{GALLETA}={self.server.conf['galleta']}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax")])

    def manifiesto(self):
        """El de Felia Lite. Si el celu ya entró, el ícono de la pantalla de inicio arranca con el código (la app de inicio no comparte la entrada con Safari)."""
        c = self.server.conf
        inicio = f"/lite#c={c['codigo']}" if self.con_galleta() else "/lite"
        m = {"name": "Felia Lite", "short_name": "Felia", "description": "Revisar tus videos y leer tus guiones desde el celu", "start_url": inicio, "scope": "/",
             "display": "standalone", "background_color": "#f7f5f0", "theme_color": "#f7f5f0",
             "icons": [{"src": "/lite-192.png", "sizes": "192x192", "type": "image/png"}, {"src": "/lite-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any maskable"}]}
        self.responder(200, json.dumps(m), "application/manifest+json")

    def manejar(self):
        if not de_casa(self.client_address[0]):
            return self.responder(403, "Solo desde tu wifi.", "text/plain; charset=utf-8")
        ruta = urllib.parse.urlsplit(self.path).path
        if ruta == "/celu":
            if self.command == "POST":
                return self.entrar()
            if self.con_galleta():
                return self.responder(302, "", extra=[("location", "/lite")])
            return self.responder(200, PAGINA_CODIGO, "text/html; charset=utf-8")
        if ruta == "/lite.webmanifest":
            return self.manifiesto()
        if ruta not in LIBRES and not self.con_galleta():
            if self.command in ("GET", "HEAD") and not ruta.startswith(("/api/", "/raw/", "/thumb/", "/cam/")):
                return self.responder(302, "", extra=[("location", "/celu")])
            return self.responder(401, json.dumps({"error": "Entrá de nuevo con el código de tu compu."}))
        if ruta == "/" and self.command == "GET":
            return self.responder(302, "", extra=[("location", "/lite")])
        if self.command not in ("GET", "HEAD", "OPTIONS"):
            origen = self.headers.get("origin")
            if origen and origen != "http://" + (self.headers.get("host") or ""):
                return self.responder(403, json.dumps({"error": "origen no permitido"}))
        self.reenviar()

    def reenviar(self):
        largo = int(self.headers.get("content-length") or 0)
        if largo > 64 * 1024 * 1024:
            return self.responder(413, json.dumps({"error": "Muy pesado para mandarlo desde el celu."}))
        cuerpo = self.rfile.read(largo) if largo else None
        h = {k: v for k, v in self.headers.items() if k.lower() not in SALTO | {"cookie", "x-felia-puerta", "content-length"}}
        h["x-felia-puerta"] = self.server.conf["puerta"]
        try:
            c = http.client.HTTPConnection("127.0.0.1", PUERTO_FELIA, timeout=600)
            c.request(self.command, self.path, body=cuerpo, headers=h)
            r = c.getresponse()
        except OSError:
            return self.responder(502, "Felia está apagada en tu compu. Prendela y probá de nuevo.", "text/plain; charset=utf-8")
        try:
            largo_r = r.getheader("content-length")
            datos = None
            if largo_r is None:   # sin largo (pasa con algunas páginas): se lee entero y se manda con su largo
                datos = r.read()
            self.send_response(r.status, r.reason)
            for k, v in r.getheaders():
                if k.lower() not in SALTO and not (datos is not None and k.lower() == "content-length"):
                    self.send_header(k, v)
            if datos is not None:
                self.send_header("content-length", str(len(datos)))
            self.end_headers()
            if self.command == "HEAD":
                return
            if datos is not None:
                self.wfile.write(datos)
                return
            while True:
                trozo = r.read(256 * 1024)
                if not trozo:
                    break
                self.wfile.write(trozo)
        except (BrokenPipeError, ConnectionResetError):   # el celu cerró el video a mitad: normal
            self.close_connection = True
        finally:
            c.close()

    do_GET = do_HEAD = do_POST = do_PUT = do_PATCH = do_DELETE = do_OPTIONS = manejar


class Servidor(http.server.ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def servir():
    conf = leer()
    if not conf.get("codigo") or not conf.get("puerta"):
        sys.exit("Falta prender la puerta con: felia.py celu prender")
    s = Servidor(("0.0.0.0", PUERTO), Puerta)
    s.conf = conf
    print(f"Puerta del celu escuchando en el puerto {PUERTO}", flush=True)
    s.serve_forever()


# ---------------------------------------------------------------- prender y apagar (lo usa felia.py)
def anda():
    try:
        socket.create_connection(("127.0.0.1", PUERTO), timeout=1).close()
        return True
    except OSError:
        return False


def lanzar():
    log = open(LOG, "ab")
    cmd = [sys.executable, os.path.abspath(__file__), "servir"]
    kw = dict(cwd=ff.FELIA, stdin=subprocess.DEVNULL, stdout=log, stderr=log)
    if ff.IS_WINDOWS:
        sin_ventana = subprocess.CREATE_NO_WINDOW | subprocess.CREATE_NEW_PROCESS_GROUP
        try:
            p = subprocess.Popen(cmd, creationflags=sin_ventana | subprocess.CREATE_BREAKAWAY_FROM_JOB, **kw)
        except OSError:
            p = subprocess.Popen(cmd, creationflags=sin_ventana, **kw)
    else:
        p = subprocess.Popen(cmd, start_new_session=True, **kw)
    with open(PID, "w") as f:
        f.write(str(p.pid))
    for _ in range(40):
        if anda():
            return True
        if p.poll() is not None:
            return False
        time.sleep(0.25)
    return False


def stop_gate():
    pid = None
    try:
        pid = int(open(PID).read().strip())
    except (OSError, ValueError):
        pass
    if pid:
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
    if os.path.exists(PID):
        os.remove(PID)
    for _ in range(20):
        if not anda():
            break
        time.sleep(0.2)


def start_if_enabled():
    """Si dejaste el celu prendido, la puerta se prende junto con Felia."""
    if leer().get("activo") and not anda():
        lanzar()


def pagina_qr(url, codigo):
    try:
        import segno
        qr = segno.make(url, error="m").svg_inline(scale=9, border=2, dark="#16140f", light="#ffffff")
    except Exception:
        qr = '<p style="font:600 18px monospace;word-break:break-all">' + url + "</p>"
    html = f"""<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Felia en tu celu</title><style>
body{{margin:0;background:#f7f5f0;color:#16140f;font:17px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}}
main{{max-width:880px;margin:0 auto;padding:44px 28px;display:flex;gap:48px;flex-wrap:wrap;align-items:center}}
.qr{{background:#fff;border:1px solid #e4e0d6;border-radius:18px;padding:18px;line-height:0}}.qr svg{{width:300px;height:auto}}
h1{{font:600 44px/1.05 Georgia,"Times New Roman",serif;margin:0 0 18px}}ol{{padding-left:22px;margin:0}}li{{margin:0 0 12px}}
.cod{{display:inline-block;margin-top:6px;font:700 28px ui-monospace,Menlo,monospace;letter-spacing:.12em;background:#fff;border:1px solid #e4e0d6;border-radius:10px;padding:6px 14px}}
.nota{{color:#6b675f;font-size:15px;margin-top:22px}}
</style></head><body><main>
<div class="qr">{qr}</div>
<div style="flex:1;min-width:300px"><h1>Felia en tu celu</h1><ol>
<li>Conectá el celu a <b>la misma wifi</b> que esta compu.</li>
<li>Abrí la cámara del celu y apuntá al código. Tocá el aviso que aparece.</li>
<li>Para tenerlo como app: en Safari, <b>Compartir → Agregar a inicio</b> (en Android, menú ⋮ → Agregar a la pantalla principal).</li>
</ol>
<p class="nota">Si te pide un código, es este:<br><span class="cod">{codigo}</span></p>
<p class="nota">Funciona mientras esta compu esté prendida, con Felia abierta y en tu wifi. Desde internet no se puede entrar. Para apagarlo, pedile a Claude: «apagá Felia en el celu».</p>
</div></main></body></html>"""
    with open(PAGINA, "w", encoding="utf-8") as f:
        f.write(html)
    return PAGINA


def start(open_browser=True, new_code=False):
    import felia
    c = con_claves(leer(), new_code)
    c["activo"] = True
    guardar(c)
    ip = ip_de_la_wifi()
    if not ip:
        sys.exit("No encuentro tu wifi: conectá esta compu a la red de tu casa y probá de nuevo.")
    if poner_var("CELU_PUERTA", c["puerta"]) and felia.is_running():   # Felia lee la clave al prender: se reinicia una sola vez
        felia.stop()
        time.sleep(1)
    felia.ensure_running()
    if new_code or not anda():
        stop_gate()
        if not lanzar():
            ultimas = open(LOG, encoding="utf-8", errors="replace").read()[-800:] if os.path.exists(LOG) else ""
            sys.exit(f"La puerta del celu no arrancó. Mirá {LOG}\n{ultimas}")
    url = f"http://{ip}:{PUERTO}/celu#c={c['codigo']}"
    pagina = pagina_qr(url, codigo_lindo(c))
    print(f"✔ Felia en el celu: prendido en tu wifi ({ip}).")
    print(f"PAGINA {pagina}")
    print(f"CODIGO {codigo_lindo(c)}")
    print(f"DIRECCION http://{ip}:{PUERTO}/celu")
    if ff.IS_WINDOWS:
        print("Si Windows pregunta si Python puede usar la red, que la persona toque «Permitir» (redes privadas).")
    if open_browser:
        webbrowser.open(pathlib.Path(pagina).as_uri())


def stop():
    c = leer()
    if c:
        c["activo"] = False
        guardar(c)
    stop_gate()
    print("✔ Felia en el celu: apagado. En la compu sigue igual.")


def status():
    c = leer()
    if not c.get("activo"):
        print("APAGADO Felia en el celu está apagado. Para prenderlo: felia.py celu prender")
        return
    ip = ip_de_la_wifi()
    print(f"{'PRENDIDO' if anda() else 'CAIDO'} http://{ip}:{PUERTO}/celu · código {codigo_lindo(c)} · página con el QR: {PAGINA}")


if __name__ == "__main__":
    if sys.argv[1:2] == ["servir"]:
        servir()
    else:
        sys.exit(__doc__)
