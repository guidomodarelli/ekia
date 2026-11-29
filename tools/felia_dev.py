"""`felia.py dev`: Vite's dev server with HMR for Felia's Solid app, in front of the Felia that is running.

It starts no wrangler (a second one in ~/ekia/felia hangs the running Felia). Vite serves the app's routes
(web/public/app-routes.json) and compiles web/src/app on the fly: editing a component shows at once, without reloading.
Everything else (/api, /raw, /cam, /thumb, /v/<id>, the old pages, /comun.js) goes to the running Felia, on 8795 or the
one FELIA_PORT says. The dev server takes a free port of its own, never 8795 or 8796.

  python felia.py dev [--no-browser]
"""
import argparse
import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.request
import webbrowser

import console_ui
import felia_build
import felia_sandbox
import ff

VERSION = "2.0.0"
PROGRAM = "felia.py dev"
DESCRIPTION = "La app Solid de Felia con recarga en vivo, usando la Felia que está andando"
READY_TIMEOUT_SECONDS = 60
POLL_INTERVAL_SECONDS = 0.3
VITE_CLIENT_ROUTE = "/@vite/client"   # Vite answers it as soon as the dev server is ready
FELIA_HEALTH_ROUTE = "/api/me"
APP_ROUTES_FILE = os.path.join(ff.FELIA_WEB, "public", felia_build.APP_ROUTES_FILE)
EXIT_OK, EXIT_FAILED, EXIT_USAGE, EXIT_CANCELLED = 0, 1, 2, 130

_local_http = urllib.request.build_opener(urllib.request.ProxyHandler({}))   # localhost never goes through a proxy


class DevServerError(Exception):
    """A step that cannot go on: the message says what failed and what to do."""


def pick_dev_port():
    """A free localhost port that is never the real Felia's nor the phone door's (8795, 8796)."""
    return felia_sandbox.pick_free_port()


def read_app_routes(routes_file=APP_ROUTES_FILE):
    """The routes already in the Solid app ([{"path", "title"}, ...])."""
    try:
        with open(routes_file, encoding="utf-8") as handle:
            return json.load(handle)["routes"]
    except (OSError, ValueError, KeyError) as error:
        raise DevServerError(f"felia_dev.read_app_routes: no pude leer la lista de rutas de la app {routes_file}: {error}") from error


def start_url(port, routes):
    """Where to open the browser: the first route of the app (the dev server's root is the old library)."""
    first_path = routes[0]["path"] if routes else "/"
    return f"http://127.0.0.1:{port}{first_path}"


def answers(url, timeout=3):
    try:
        _local_http.open(url, timeout=timeout)
        return True
    except (urllib.error.URLError, OSError, ValueError):
        return False


def check_felia(felia_url):
    """Fails with what to do when the running Felia does not answer (the app would have no API)."""
    if not answers(felia_url + FELIA_HEALTH_ROUTE):
        raise DevServerError(f"Felia está apagada ({felia_url}): el servidor de desarrollo le pasa la API a ella. "
                             f"Prendela con: python tools/felia.py open")


def launch_vite(port, felia_url):
    """`vite` (serve) with felia/vite.config.ts, its output to this terminal (there it says each HMR update)."""
    missing = felia_build.vite_missing_reason()
    if missing:
        raise DevServerError(f"felia_dev.launch_vite: no puedo prender Vite: {missing}")
    environment = ff.environment()
    environment["FELIA_DEV_PROXY"] = felia_url
    command = ff.vite("--config", os.path.join(ff.FELIA, felia_build.VITE_CONFIG), "--host", "127.0.0.1",
                      "--port", str(port), "--strictPort")
    return subprocess.Popen(command, cwd=ff.FELIA, env=environment, stdin=subprocess.DEVNULL)


def wait_until_ready(console, process, dev_url):
    with console.spinner(f"Esperando a Vite (hasta {READY_TIMEOUT_SECONDS} s)"):
        deadline = time.monotonic() + READY_TIMEOUT_SECONDS
        while time.monotonic() < deadline:
            if process.poll() is not None:
                raise DevServerError(f"Vite se cerró al prender (salida {process.returncode}): mirá su error arriba.")
            if answers(dev_url + VITE_CLIENT_ROUTE, timeout=2):
                return
            time.sleep(POLL_INTERVAL_SECONDS)
    raise DevServerError(f"Vite no respondió en {READY_TIMEOUT_SECONDS} s en {dev_url}: mirá su salida arriba.")


def run(console, felia_url, open_browser):
    console.step(1, 3, "Revisar que Felia esté prendida")
    check_felia(felia_url)
    console.status("ok", "Felia responde", felia_url)

    console.step(2, 3, "Elegir un puerto libre")
    port = pick_dev_port()
    dev_url = f"http://127.0.0.1:{port}"
    routes = read_app_routes()
    console.status("ok", f"Puerto {port}", "nunca 8795 ni 8796")

    console.step(3, 3, "Prender Vite con recarga en vivo")
    process = launch_vite(port, felia_url)
    try:
        wait_until_ready(console, process, dev_url)
        first_url = start_url(port, routes)
        console.summary("ok", "La app está en modo desarrollo", [
            f"Link: {dev_url}",
            f"Rutas de la app: {', '.join(route['path'] for route in routes) or 'ninguna todavía'}",
            f"El resto (API, videos y páginas viejas) va a la Felia de {felia_url}",
            "Editá web/src/app y se ve al instante, sin recargar. Ctrl+C lo apaga.",
        ])
        if open_browser:
            webbrowser.open(first_url)
        return process.wait()
    finally:
        if process.poll() is None:
            felia_sandbox.kill_tree(process.pid)


def build_parser():
    parser = argparse.ArgumentParser(prog=PROGRAM, description=DESCRIPTION, allow_abbrev=False)
    parser.add_argument("--no-browser", action="store_true", help="no abrir el navegador")
    parser.add_argument("-V", "--version", action="store_true", help="la versión")
    return parser


def main(argv, felia_url):
    """`felia.py dev`. `felia_url` is the running Felia (felia.py's BASE: FELIA_URL, or 127.0.0.1 with FELIA_PORT)."""
    try:
        options = build_parser().parse_args(argv)
    except SystemExit as error:   # argparse already wrote the bad flag on stderr
        return EXIT_USAGE if error.code else EXIT_OK
    if options.version:
        print(VERSION)
        return EXIT_OK
    console = console_ui.Console()
    console.header(PROGRAM, VERSION, DESCRIPTION)
    try:
        return run(console, felia_url.rstrip("/"), open_browser=not options.no_browser)
    except KeyboardInterrupt:
        console.write("")
        console.status("ok", "Servidor de desarrollo apagado")
        return EXIT_OK
    except DevServerError as error:
        console.summary("error", str(error))
        return EXIT_FAILED


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:], os.environ.get("FELIA_URL", "http://127.0.0.1:" + os.environ.get("FELIA_PORT", "8795"))))
