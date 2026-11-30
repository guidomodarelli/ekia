"""Reloop en tu celu: la puerta que deja entrar a tu celu (en la misma wifi) con un código.

Reloop sigue escuchando solo en tu compu (127.0.0.1). La puerta escucha en tu wifi, pide el código que ves en la compu
y recién ahí le pasa los pedidos a Reloop, con una clave que solo conocen los dos. Desde internet no se llega: solo
deja entrar aparatos de tu red de casa.

No se usa a mano: la maneja reloop.py.
  python reloop.py phone start [--no-browser] [--new-code]   prende la puerta y muestra el QR para el celu
  python reloop.py phone stop                                la apaga (el celu deja de entrar)
  python reloop.py phone status
"""
import hmac, http.client, http.server, ipaddress, json, os, pathlib, secrets, signal, socket, subprocess, sys, time, urllib.parse, webbrowser

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ff

PORT = int(os.environ.get("RELOOP_PHONE_PORT", "8796"))
RELOOP_PORT = int(os.environ.get("RELOOP_PORT", "8795"))
CONF = os.path.join(ff.RELOOP, "phone.json")
PID = os.path.join(ff.RELOOP, "phone.pid")
LOG = os.path.join(ff.RELOOP, "phone.log")
QR_PAGE_FILE = os.path.join(ff.RELOOP, "phone.html")
VARS = os.path.join(ff.RELOOP, ".dev.vars")
CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"   # no 0/O or 1/I: they are not mixed up when typed
COOKIE_NAME = "phone_session"
LEGACY_COOKIE_NAME = "doom_celu"   # the cookie phones got before schema 2: worth one entry, then it is replaced by COOKIE_NAME
DOOR_HEADER = "x-phone-door"       # what the door adds so Reloop knows the request came through it (PHONE_DOOR_KEY in .dev.vars)
DOOR_KEY_VAR = "PHONE_DOOR_KEY"
CODE_PATH = "/phone"
PUBLIC_PATHS = {"/lite-180.png", "/lite-192.png", "/lite-512.png", "/icon.svg"}   # the home screen icon, no code needed
HOP_BY_HOP_HEADERS = {"connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "te", "trailers", "transfer-encoding", "upgrade"}


# ---------------------------------------------------------------- configuration
def read_config():
    try:
        with open(CONF, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


def save_config(c):
    tmp = CONF + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(c, f, indent=1)
    os.replace(tmp, CONF)


def with_keys(c, regenerate=False):
    if regenerate or not c.get("code"):
        c["code"] = "".join(secrets.choice(CODE_ALPHABET) for _ in range(8))
        c["session_token"] = secrets.token_hex(24)   # what the phone keeps after entering the code
    c.setdefault("door_key", secrets.token_hex(24))   # the shared key between the gate and Reloop
    return c


def pretty_code(c):
    return c["code"][:4] + "-" + c["code"][4:]


def set_dev_var(name, value):
    """Writes NAME="value" to .dev.vars without touching the other lines. Returns True if something changed."""
    lines = open(VARS, encoding="utf-8").read().splitlines() if os.path.exists(VARS) else []
    new_line = f'{name}="{value}"'
    if new_line in lines:
        return False
    lines = [l for l in lines if not l.startswith(name + "=")] + [new_line]
    with open(VARS, "w", encoding="utf-8", newline="\n") as f:
        f.write("\n".join(lines) + "\n")
    return True


def wifi_ip():
    """This computer's address on the home network (sends nothing to the internet: it only asks which route it would take)."""
    for probe_host in ("192.168.0.1", "10.0.0.1", "8.8.8.8"):
        try:
            with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
                s.connect((probe_host, 80))
                ip = s.getsockname()[0]
            if ip and not ip.startswith("127.") and ipaddress.ip_address(ip).is_private:
                return ip
        except OSError:
            pass
    return None


def is_home_network(ip):
    """Only devices on the home network: never from the internet."""
    try:
        a = ipaddress.ip_address(ip)
        if a.version == 6 and a.ipv4_mapped:
            a = a.ipv4_mapped
        return a.is_private or a.is_loopback or a.is_link_local
    except ValueError:
        return False


# ---------------------------------------------------------------- the gate
FAILED_ATTEMPTS = {}   # ip → [times of wrong codes]

CODE_PAGE_HTML = """<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Reloop en tu celu</title><meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="Reloop">
<link rel="apple-touch-icon" href="/lite-180.png"><link rel="icon" href="/icon.svg">
<style>
:root{color-scheme:light}body{margin:0;min-height:100dvh;display:flex;align-items:center;justify-content:center;background:#ffffff;color:#0a0a0a;
font:16px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
main{width:100%;max-width:380px;padding:28px 22px}h1{font:600 34px/1.05 Georgia,"Times New Roman",serif;margin:0 0 10px}p{color:#5d594f;margin:0 0 18px}
input{width:100%;box-sizing:border-box;font:600 26px ui-monospace,Menlo,monospace;letter-spacing:.12em;text-align:center;text-transform:uppercase;
padding:14px;border:1.5px solid #d9d4c7;border-radius:12px;background:#fff;color:#0a0a0a}input:focus{outline:none;border-color:#2a3fd8}
button{margin-top:12px;width:100%;padding:15px;border:0;border-radius:12px;background:#0a0a0a;color:#fff;font:600 17px -apple-system,sans-serif}
.err{color:#b42318;min-height:22px;margin-top:12px;font-size:15px}
</style></head><body><main>
<h1>Reloop en tu celu</h1>
<p>Escribí el código que ves en tu compu, en la página «Reloop en tu celu».</p>
<input id="c" maxlength="9" autocomplete="one-time-code" autocapitalize="characters" autocorrect="off" spellcheck="false" placeholder="Código">
<button id="b">Entrar</button><p class="err" id="e"></p>
</main><script>
const c = document.getElementById("c"), e = document.getElementById("e"), b = document.getElementById("b");
async function entrar() {
  const code = c.value.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (code.length < 8) { e.textContent = "Son 8 letras y números."; return; }
  b.disabled = true; e.textContent = "";
  try {
    const r = await fetch("/phone", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code }) });
    const j = await r.json().catch(() => ({}));
    if (r.ok) { location.replace("/lite"); return; }
    e.textContent = j.error || "No entró. Probá de nuevo.";
  } catch (x) { e.textContent = "No llego a tu compu: fijate que el celu esté en la misma wifi."; }
  b.disabled = false;
}
b.onclick = entrar; c.addEventListener("keydown", x => { if (x.key === "Enter") entrar(); });
const m = location.hash.match(/c=([A-Za-z0-9-]+)/); if (m) { c.value = m[1]; history.replaceState(null, "", "/phone"); entrar(); }
</script></body></html>"""


class GateHandler(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "phone-door"
    sys_version = ""

    def log_message(self, message_format, *args):   # no URLs with codes in the log
        path = urllib.parse.urlsplit(self.path).path
        sys.stderr.write(f"{time.strftime('%H:%M:%S')} {self.client_address[0]} {self.command} {path}\n")

    def respond(self, status, body, content_type="application/json", extra=()):
        payload = body.encode() if isinstance(body, str) else body
        self.send_response(status)
        self.send_header("content-type", content_type)
        self.send_header("content-length", str(len(payload)))
        self.send_header("cache-control", "no-store")
        for k, v in extra:
            self.send_header(k, v)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(payload)

    def session_cookie(self):
        """Which valid session cookie the phone brought: COOKIE_NAME, LEGACY_COOKIE_NAME (it gets the new one) or None."""
        c = self.server.conf
        for part in (self.headers.get("cookie") or "").split(";"):
            k, _, v = part.strip().partition("=")
            if k in (COOKIE_NAME, LEGACY_COOKIE_NAME) and hmac.compare_digest(v.encode(), c["session_token"].encode()):
                return k
        return None

    def has_cookie(self):
        return self.session_cookie() is not None

    def session_headers(self):
        """The cookie that keeps the phone in for a year (and, if it came with the old one, the order to forget it)."""
        headers = [("set-cookie", f"{LEGACY_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax")] if self.session_cookie() == LEGACY_COOKIE_NAME else []
        return headers + [("set-cookie", f"{COOKIE_NAME}={self.server.conf['session_token']}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax")]

    def log_in(self):
        ip = self.client_address[0]
        now = time.time()
        FAILED_ATTEMPTS[ip] = [t for t in FAILED_ATTEMPTS.get(ip, []) if now - t < 600]
        if len(FAILED_ATTEMPTS[ip]) >= 8:
            return self.respond(429, json.dumps({"error": "Muchos intentos: esperá 10 minutos."}))
        try:
            length = min(int(self.headers.get("content-length") or 0), 4096)
            code = str(json.loads(self.rfile.read(length) or b"{}").get("code", ""))
        except (ValueError, AttributeError):
            code = ""
        code = "".join(ch for ch in code.upper() if ch.isalnum())
        if not hmac.compare_digest(code.encode(), self.server.conf["code"].encode()):
            FAILED_ATTEMPTS[ip].append(now)
            return self.respond(403, json.dumps({"error": "Ese código no es. Fijate en tu compu y escribilo de nuevo."}))
        FAILED_ATTEMPTS.pop(ip, None)
        self.respond(200, json.dumps({"ok": True}), extra=self.session_headers())

    def manifest(self):
        """Reloop Lite's manifest. If the phone already logged in, the home screen icon starts with the code (the home screen app does not share the login with Safari)."""
        c = self.server.conf
        start_url = f"/lite#c={c['code']}" if self.has_cookie() else "/lite"
        m = {"name": "Reloop Lite", "short_name": "Reloop", "description": "Revisar tus videos y leer tus guiones desde el celu", "start_url": start_url, "scope": "/",
             "display": "standalone", "background_color": "#ffffff", "theme_color": "#ffffff",
             "icons": [{"src": "/lite-192.png", "sizes": "192x192", "type": "image/png"}, {"src": "/lite-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any maskable"}]}
        self.respond(200, json.dumps(m), "application/manifest+json")

    def handle_request(self):
        if not is_home_network(self.client_address[0]):
            return self.respond(403, "Solo desde tu wifi.", "text/plain; charset=utf-8")
        path = urllib.parse.urlsplit(self.path).path
        if path == CODE_PATH:
            if self.command == "POST":
                return self.log_in()
            if self.has_cookie():
                return self.respond(302, "", extra=[("location", "/lite")])
            return self.respond(200, CODE_PAGE_HTML, "text/html; charset=utf-8")
        if path == "/lite.webmanifest":
            return self.manifest()
        if path not in PUBLIC_PATHS and not self.has_cookie():
            if self.command in ("GET", "HEAD") and not path.startswith(("/api/", "/raw/", "/thumb/", "/cam/")):
                return self.respond(302, "", extra=[("location", CODE_PATH)])
            return self.respond(401, json.dumps({"error": "Entrá de nuevo con el código de tu compu."}))
        if self.session_cookie() == LEGACY_COOKIE_NAME and self.command in ("GET", "HEAD") and not path.startswith(("/api/", "/raw/", "/thumb/", "/cam/")):
            return self.respond(302, "", extra=[("location", self.path)] + self.session_headers())   # 29/11/2026: the old cookie becomes the new one
        if path == "/" and self.command == "GET":
            return self.respond(302, "", extra=[("location", "/lite")])
        if self.command not in ("GET", "HEAD", "OPTIONS"):
            origin = self.headers.get("origin")
            if origin and origin != "http://" + (self.headers.get("host") or ""):
                return self.respond(403, json.dumps({"error": "origen no permitido"}))
        self.forward()

    def forward(self):
        length = int(self.headers.get("content-length") or 0)
        if length > 64 * 1024 * 1024:
            return self.respond(413, json.dumps({"error": "Muy pesado para mandarlo desde el celu."}))
        body = self.rfile.read(length) if length else None
        h = {k: v for k, v in self.headers.items() if k.lower() not in HOP_BY_HOP_HEADERS | {"cookie", DOOR_HEADER, "content-length"}}
        h[DOOR_HEADER] = self.server.conf["door_key"]
        try:
            c = http.client.HTTPConnection("127.0.0.1", RELOOP_PORT, timeout=600)
            c.request(self.command, self.path, body=body, headers=h)
            r = c.getresponse()
        except OSError:
            return self.respond(502, "Reloop está apagado en tu compu. Prendelo y probá de nuevo.", "text/plain; charset=utf-8")
        try:
            response_length = r.getheader("content-length")
            payload = None
            if response_length is None:   # no length (happens with some pages): read it whole and send it with its length
                payload = r.read()
            self.send_response(r.status, r.reason)
            for k, v in r.getheaders():
                if k.lower() not in HOP_BY_HOP_HEADERS and not (payload is not None and k.lower() == "content-length"):
                    self.send_header(k, v)
            if payload is not None:
                self.send_header("content-length", str(len(payload)))
            self.end_headers()
            if self.command == "HEAD":
                return
            if payload is not None:
                self.wfile.write(payload)
                return
            while True:
                chunk = r.read(256 * 1024)
                if not chunk:
                    break
                self.wfile.write(chunk)
        except (BrokenPipeError, ConnectionResetError):   # the phone closed the video halfway: normal
            self.close_connection = True
        finally:
            c.close()

    do_GET = do_HEAD = do_POST = do_PUT = do_PATCH = do_DELETE = do_OPTIONS = handle_request


class GateServer(http.server.ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def serve():
    conf = read_config()
    if not conf.get("code") or not conf.get("door_key"):
        sys.exit("Falta prender la puerta con: reloop.py phone start")
    s = GateServer(("0.0.0.0", PORT), GateHandler)
    s.conf = conf
    print(f"Puerta del celu escuchando en el puerto {PORT}", flush=True)
    s.serve_forever()


# ---------------------------------------------------------------- start and stop (used by reloop.py)
def is_running():
    try:
        socket.create_connection(("127.0.0.1", PORT), timeout=1).close()
        return True
    except OSError:
        return False


def launch():
    log = open(LOG, "ab")
    cmd = [sys.executable, os.path.abspath(__file__), "serve"]
    kw = dict(cwd=ff.RELOOP, stdin=subprocess.DEVNULL, stdout=log, stderr=log)
    if ff.IS_WINDOWS:
        no_window_flags = subprocess.CREATE_NO_WINDOW | subprocess.CREATE_NEW_PROCESS_GROUP
        try:
            p = subprocess.Popen(cmd, creationflags=no_window_flags | subprocess.CREATE_BREAKAWAY_FROM_JOB, **kw)
        except OSError:
            p = subprocess.Popen(cmd, creationflags=no_window_flags, **kw)
    else:
        p = subprocess.Popen(cmd, start_new_session=True, **kw)
    with open(PID, "w") as f:
        f.write(str(p.pid))
    for _ in range(40):
        if is_running():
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
        if not is_running():
            break
        time.sleep(0.2)


def start_if_enabled():
    """If the phone access was left on, the gate starts along with Reloop."""
    if read_config().get("enabled") and not is_running():
        launch()


def write_qr_page(url, code):
    try:
        import segno
        qr = segno.make(url, error="m").svg_inline(scale=9, border=2, dark="#0a0a0a", light="#ffffff")
    except Exception:
        qr = '<p style="font:600 18px monospace;word-break:break-all">' + url + "</p>"
    html = f"""<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Reloop en tu celu</title><style>
body{{margin:0;background:#ffffff;color:#0a0a0a;font:17px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}}
main{{max-width:880px;margin:0 auto;padding:44px 28px;display:flex;gap:48px;flex-wrap:wrap;align-items:center}}
.qr{{background:#fff;border:1px solid #e4e0d6;border-radius:18px;padding:18px;line-height:0}}.qr svg{{width:300px;height:auto}}
h1{{font:600 44px/1.05 Georgia,"Times New Roman",serif;margin:0 0 18px}}ol{{padding-left:22px;margin:0}}li{{margin:0 0 12px}}
.cod{{display:inline-block;margin-top:6px;font:700 28px ui-monospace,Menlo,monospace;letter-spacing:.12em;background:#fff;border:1px solid #e4e0d6;border-radius:10px;padding:6px 14px}}
.nota{{color:#6b675f;font-size:15px;margin-top:22px}}
</style></head><body><main>
<div class="qr">{qr}</div>
<div style="flex:1;min-width:300px"><h1>Reloop en tu celu</h1><ol>
<li>Conectá el celu a <b>la misma wifi</b> que esta compu.</li>
<li>Abrí la cámara del celu y apuntá al código. Tocá el aviso que aparece.</li>
<li>Para tenerlo como app: en Safari, <b>Compartir → Agregar a inicio</b> (en Android, menú ⋮ → Agregar a la pantalla principal).</li>
</ol>
<p class="nota">Si te pide un código, es este:<br><span class="cod">{code}</span></p>
<p class="nota">Funciona mientras esta compu esté prendida, con Reloop abierto y en tu wifi. Desde internet no se puede entrar. Para apagarlo, pedile a Claude: «apagá Reloop en el celu».</p>
</div></main></body></html>"""
    with open(QR_PAGE_FILE, "w", encoding="utf-8") as f:
        f.write(html)
    return QR_PAGE_FILE


def start(open_browser=True, new_code=False):
    import reloop
    c = with_keys(read_config(), new_code)
    c["enabled"] = True
    save_config(c)
    ip = wifi_ip()
    if not ip:
        sys.exit("No encuentro tu wifi: conectá esta compu a la red de tu casa y probá de nuevo.")
    if set_dev_var(DOOR_KEY_VAR, c["door_key"]) and reloop.is_running():   # Reloop reads the key when it starts: restart it once
        reloop.stop()
        time.sleep(1)
    reloop.ensure_running()
    if new_code or not is_running():
        stop_gate()
        if not launch():
            log_tail = open(LOG, encoding="utf-8", errors="replace").read()[-800:] if os.path.exists(LOG) else ""
            sys.exit(f"La puerta del celu no arrancó. Mirá {LOG}\n{log_tail}")
    url = f"http://{ip}:{PORT}{CODE_PATH}#c={c['code']}"
    page_path = write_qr_page(url, pretty_code(c))
    print(f"✔ Reloop en el celu: prendido en tu wifi ({ip}).")
    print(f"PAGINA {page_path}")
    print(f"CODIGO {pretty_code(c)}")
    print(f"DIRECCION http://{ip}:{PORT}{CODE_PATH}")
    if ff.IS_WINDOWS:
        print("Si Windows pregunta si Python puede usar la red, que la persona toque «Permitir» (redes privadas).")
    if open_browser:
        webbrowser.open(pathlib.Path(page_path).as_uri())


def stop():
    c = read_config()
    if c:
        c["enabled"] = False
        save_config(c)
    stop_gate()
    print("✔ Reloop en el celu: apagado. En la compu sigue igual.")


def status():
    c = read_config()
    if not c.get("enabled"):
        print("APAGADO Reloop en el celu está apagado. Para prenderlo: reloop.py phone start")
        return
    ip = wifi_ip()
    print(f"{'PRENDIDO' if is_running() else 'CAIDO'} http://{ip}:{PORT}{CODE_PATH} · código {pretty_code(c)} · página con el QR: {QR_PAGE_FILE}")


if __name__ == "__main__":
    if sys.argv[1:2] == ["serve"]:
        serve()
    else:
        sys.exit(__doc__)
