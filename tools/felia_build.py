"""Compile Felia with Vite (felia/web → felia/dist) and update the folder wrangler serves without breaking it.

The sources live in `felia/web` (the pages, the React app, the server in `web/src/server` and `web/public`, copied as
is). `vite build` (with `@cloudflare/vite-plugin`) writes into a temporary folder first: the pages in `client/` and the
compiled server in `felia/` (`index.js`, its config for wrangler `wrangler.json`, and `server-build.json`). Only when it
succeeds are the changed files copied into the served folder, with the compiled server last (saving it makes a running
`wrangler dev` reload Felia, so everything else has to be in place before). A failed build leaves the served folder
untouched.

Wrangler takes a moment to load the new server, and meanwhile the old one keeps answering: a file the old server still
serves (a page that moved to the React app) cannot be removed yet. With Felia on, the files that are gone are removed
only when Felia answers `GET /api/server-build` with the id of the new build (written into the compiled server and into
`felia/server-build.json` by `vite build`, see `felia/vite-plugins/server-build.ts`).
"""
import hashlib
import http.client
import json
import os
import shutil
import subprocess
import tempfile
import time
import urllib.error
import urllib.request

import ff

OUT_FOLDER = "dist"   # relative to felia/
CLIENT_FOLDER = "client"   # dist/client: the pages and static files the server serves (env.ASSETS)
SERVER_FOLDER = "felia"   # dist/felia: the compiled server (the Worker's name in wrangler.toml)
WORKER_PATH = f"{SERVER_FOLDER}/index.js"   # what wrangler runs: saving it reloads Felia
SERVER_CONFIG_PATH = f"{SERVER_FOLDER}/wrangler.json"   # what felia.py start gives `wrangler dev -c`
SERVER_SOURCES = "src/server/"   # web/src/server: the server's sources (in a deploy of sources they go last too)
APP_ROUTES_FILE = "app-routes.json"   # web/public/app-routes.json: the routes the server serves with the React app
SERVER_BUILD_FILE = f"{SERVER_FOLDER}/server-build.json"   # {"id": ...}: which server the build has
SERVER_BUILD_ROUTE = "/api/server-build"   # where the running server answers its id
VITE_CONFIG = "vite.config.ts"
SERVER_CHECK_SCRIPT = "vite-plugins/check-server.mjs"   # relative to felia/: tries the compiled server in workerd
SERVER_CHECK_TIMEOUT_SECONDS = 90
DEPLOY_REDIRECT_FOLDER = ".wrangler"   # what @cloudflare/vite-plugin writes in Vite's root (web/) on each build
BUILD_TIMEOUT_SECONDS = 180
OUTPUT_TAIL_CHARS = 1500
SERVER_RELOAD_TIMEOUT_SECONDS = 60   # wrangler usually needs a few seconds; past this, something is wrong
SERVER_PROBE_TIMEOUT_SECONDS = 2
SERVER_POLL_SECONDS = 0.2
_local = urllib.request.build_opener(urllib.request.ProxyHandler({}))   # Felia runs on this computer: never through a proxy


class FeliaBuildError(Exception):
    """The build could not run or failed: the message says what happened and what to do."""


def file_hashes(directory):
    """{relative path with '/': sha256} of every file under `directory` ({} if it does not exist)."""
    hashes = {}
    for root, _, files in os.walk(directory):
        for name in files:
            path = os.path.join(root, name)
            relative = os.path.relpath(path, directory).replace(os.sep, "/")
            with open(path, "rb") as handle:
                hashes[relative] = hashlib.sha256(handle.read()).hexdigest()
    return hashes


def is_worker(path):
    """True for the server: the compiled one (`felia/index.js`) or its sources (`src/server/...`, in `web/`)."""
    return path == WORKER_PATH or path.startswith(SERVER_SOURCES)


def _copy_rank(path):
    """0 the pages and the rest, 1 the server's folder, 2 its config, 3 the server itself (and its sources)."""
    if is_worker(path):
        return 3
    if path == SERVER_CONFIG_PATH:
        return 2
    return 1 if path.startswith(f"{SERVER_FOLDER}/") else 0


def order_for_copy(paths):
    """Everything else first and the server last: saving `felia/index.js` makes wrangler reload Felia, so the pages
    (`client/`) and the rest of the server's folder have to be in place before; its config (`felia/wrangler.json`) goes
    right before it. In a deploy of sources, the server's sources go last too."""
    return sorted(paths, key=lambda path: (_copy_rank(path), path))


def served_config_path():
    """The compiled server's config, relative to the folder wrangler runs in: `dist/felia/wrangler.json`."""
    return f"{OUT_FOLDER}/{SERVER_CONFIG_PATH}"


def server_command(port, data_folder):
    """`wrangler dev` serving the compiled Felia (`dist/felia` and `dist/client`) on `port`, only on 127.0.0.1, with its
    local R2 in `data_folder` (relative to the folder it runs in: felia/ or a copy). It reloads Felia when
    `felia/index.js` or a file of `client/` changes, and keeps answering with the old server meanwhile."""
    return ff.wrangler("dev", "-c", served_config_path(), "--ip", "127.0.0.1", "--port", str(port),
                       "--persist-to", data_folder)


def vite_missing_reason(felia_dir=None):
    """Why Vite cannot run here, or None when it can."""
    return ff.node_package_missing_reason(ff.vite(), "Vite", felia_dir or ff.FELIA)


def compile_felia(web_dir, out_dir, felia_dir=None):
    """Runs `vite build` from `web_dir` into `out_dir` (emptied first) with felia/vite.config.ts."""
    felia_dir = felia_dir or ff.FELIA
    missing = vite_missing_reason(felia_dir)
    if missing:
        raise FeliaBuildError(f"felia_build.compile_felia: {missing}")
    environment = ff.environment()
    environment.update({"FELIA_WEB_DIR": web_dir, "FELIA_OUT_DIR": out_dir, "NO_COLOR": "1"})
    command = ff.vite("build", "--config", os.path.join(felia_dir, VITE_CONFIG))
    try:
        result = subprocess.run(command, cwd=felia_dir, env=environment, stdin=subprocess.DEVNULL, capture_output=True,
                                text=True, encoding="utf-8", errors="replace", timeout=BUILD_TIMEOUT_SECONDS)
    except subprocess.TimeoutExpired as timeout_error:
        raise FeliaBuildError(f"felia_build.compile_felia: vite build no terminó en {BUILD_TIMEOUT_SECONDS} s "
                              f"(fuentes {web_dir})") from timeout_error
    # @cloudflare/vite-plugin leaves in the sources a redirect for `wrangler deploy` (.wrangler/deploy/config.json) that
    # points to this temporary output: it is never used (felia.py start gives wrangler the config) and would go stale
    shutil.rmtree(os.path.join(web_dir, DEPLOY_REDIRECT_FOLDER), ignore_errors=True)
    if result.returncode != 0:
        output = (result.stderr + result.stdout).strip()[-OUTPUT_TAIL_CHARS:]
        raise FeliaBuildError(f"felia_build.compile_felia: vite build falló con salida {result.returncode} "
                              f"(fuentes {web_dir}):\n{output}")
    if not os.path.exists(os.path.join(out_dir, *WORKER_PATH.split("/"))):
        raise FeliaBuildError(f"felia_build.compile_felia: la compilación no dejó {WORKER_PATH} en {out_dir}: revisá "
                              f"que {os.path.join(felia_dir, VITE_CONFIG)} use @cloudflare/vite-plugin con "
                              f"{os.path.join(os.path.dirname(web_dir), 'wrangler.toml')}")
    if build_id(out_dir) is None:
        raise FeliaBuildError(f"felia_build.compile_felia: la compilación no dejó {SERVER_BUILD_FILE} en {out_dir}: "
                              f"felia.py build lo espera. Revisá que {os.path.join(felia_dir, VITE_CONFIG)} use el "
                              f"plugin serverBuild (felia/vite-plugins/server-build.ts)")
    check_server_loads(out_dir, felia_dir)


def check_server_loads(out_dir, felia_dir=None):
    """Runs the compiled server of `out_dir` in workerd (an R2 in memory, no port of Felia's) and checks it answers its
    build id. `wrangler dev` stops serving when the new server breaks while it loads, so a server that compiles but
    throws never reaches the served folder. Raises FeliaBuildError with workerd's reason when it does not load."""
    felia_dir = felia_dir or ff.FELIA
    command = [ff.node(), os.path.join(felia_dir, *SERVER_CHECK_SCRIPT.split("/")), out_dir]
    try:
        result = subprocess.run(command, cwd=felia_dir, env=ff.environment(), stdin=subprocess.DEVNULL, capture_output=True,
                                text=True, encoding="utf-8", errors="replace", timeout=SERVER_CHECK_TIMEOUT_SECONDS)
    except subprocess.TimeoutExpired as timeout_error:
        raise FeliaBuildError(f"felia_build.check_server_loads: el servidor compilado en {out_dir} no respondió en "
                              f"{SERVER_CHECK_TIMEOUT_SECONDS} s") from timeout_error
    if result.returncode != 0:
        raise FeliaBuildError(f"felia_build.check_server_loads: el servidor nuevo compila pero no arranca, así que no lo "
                              f"pasé a Felia:\n{(result.stderr + result.stdout).strip()[-OUTPUT_TAIL_CHARS:]}")
    try:
        answered = json.loads(result.stdout)["id"]
    except (ValueError, KeyError, TypeError) as parse_error:
        raise FeliaBuildError(f"felia_build.check_server_loads: el servidor nuevo respondió algo raro en "
                              f"{SERVER_BUILD_ROUTE}: {result.stdout[:300]!r}") from parse_error
    if answered != build_id(out_dir):
        raise FeliaBuildError(f"felia_build.check_server_loads: el servidor nuevo responde el id {answered[:12]} y "
                              f"{SERVER_BUILD_FILE} dice {str(build_id(out_dir))[:12]}: revisá felia/vite-plugins/server-build.ts")


def build_id(folder):
    """The id in `folder/server-build.json`, or None if the file is not there."""
    try:
        with open(os.path.join(folder, *SERVER_BUILD_FILE.split("/")), encoding="utf-8") as handle:
            return json.load(handle)["id"]
    except FileNotFoundError:
        return None


def served_build_id(server_url):
    """(answers, id): whether a server answers at `server_url`, and the build id it reports (None if it has none,
    like a server from before /api/server-build)."""
    try:
        with _local.open(server_url.rstrip("/") + SERVER_BUILD_ROUTE, timeout=SERVER_PROBE_TIMEOUT_SECONDS) as response:
            body = response.read()
    except urllib.error.HTTPError:
        return True, None
    except (urllib.error.URLError, OSError, http.client.HTTPException):   # an answer that is not HTTP is not Felia
        return False, None
    try:
        return True, json.loads(body).get("id")
    except (ValueError, AttributeError):
        return True, None


def wait_for_server(server_url, expected_id, timeout_seconds, progress=None):
    """Waits until the server at `server_url` reports `expected_id`. Returns the seconds it took.

    Raises FeliaBuildError if it does not happen in `timeout_seconds` (wrangler could not rebuild, or Felia went off).
    """
    if progress:
        progress(f"Esperando que Felia cargue el servidor nuevo (hasta {timeout_seconds} s)")
    started = time.monotonic()
    last_seen = None
    while time.monotonic() - started < timeout_seconds:
        answers, current_id = served_build_id(server_url)
        if answers and current_id == expected_id:
            return time.monotonic() - started
        last_seen = current_id if answers else "no responde"
        time.sleep(SERVER_POLL_SECONDS)
    raise FeliaBuildError(
        f"felia_build.wait_for_server: Felia ({server_url}{SERVER_BUILD_ROUTE}) no cargó el servidor nuevo en "
        f"{timeout_seconds} s (esperaba {expected_id[:12]}, responde {str(last_seen)[:12]}). Los archivos nuevos ya "
        f"están; no borré los que ya no van, para que el servidor que sigue andando no dé 404. Mirá el error de "
        f"wrangler en felia/server.log, corregilo y compilá de nuevo con: python tools/felia.py build")


def sync_output(staging_dir, out_dir, server_url=None, progress=None, reload_timeout_seconds=SERVER_RELOAD_TIMEOUT_SECONDS):
    """Makes `out_dir` equal to `staging_dir`, copying only what changed (the server last) and removing what is gone.

    `server_url` is the Felia serving `out_dir`, if any. When it is on and its server changes, the files that are gone
    are removed only once it answers with the new server (a file the old one serves must not go before). `progress`
    gets a line for each wait. Returns {"changed": [...], "removed": [...]} with paths relative to `out_dir`.
    """
    staged, served = file_hashes(staging_dir), file_hashes(out_dir)
    changed = order_for_copy(path for path, digest in staged.items() if served.get(path) != digest)
    removed = sorted(path for path in served if path not in staged)
    expected_id = build_id(staging_dir)
    must_wait = False
    if removed and server_url:
        answers, current_id = served_build_id(server_url)
        must_wait = answers and current_id != expected_id
    for path in changed:
        target = os.path.join(out_dir, *path.split("/"))
        os.makedirs(os.path.dirname(target), exist_ok=True)
        shutil.copy2(os.path.join(staging_dir, *path.split("/")), target)
    if must_wait:
        seconds = wait_for_server(server_url, expected_id, reload_timeout_seconds, progress)
        if progress:
            progress(f"Servidor nuevo andando en {seconds:.1f} s: ya se pueden borrar los archivos que no van")
    for path in removed:
        os.remove(os.path.join(out_dir, *path.split("/")))
    for root, folders, _ in os.walk(out_dir, topdown=False):   # folders left empty by removed files
        for folder in folders:
            folder_path = os.path.join(root, folder)
            if not os.listdir(folder_path):
                os.rmdir(folder_path)
    return {"changed": changed, "removed": removed}


def build_and_sync(web_dir=None, out_dir=None, felia_dir=None, server_url=None, progress=None):
    """Compiles `web_dir` and, only if it works, brings `out_dir` up to date. Returns what `sync_output` changed.

    `server_url` is the Felia serving `out_dir` (see `sync_output`); without it, what is gone is removed right away.
    """
    web_dir = web_dir or ff.FELIA_WEB
    out_dir = out_dir or ff.FELIA_DIST
    staging_dir = tempfile.mkdtemp(prefix="felia-build-")
    try:
        compile_felia(web_dir, staging_dir, felia_dir)
        os.makedirs(out_dir, exist_ok=True)
        return sync_output(staging_dir, out_dir, server_url=server_url, progress=progress)
    finally:
        shutil.rmtree(staging_dir, ignore_errors=True)
