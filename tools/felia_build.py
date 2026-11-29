"""Compile Felia with Vite (felia/web → felia/dist) and update the folder wrangler serves without breaking it.

The sources live in `felia/web` (pages, TypeScript and `web/public`, copied as is). `vite build` writes into a
temporary folder first; only when it succeeds are the changed files copied into the served folder, with the server
last (saving it makes a running wrangler rebuild the server, so everything else has to be in place before). A failed
build leaves the served folder untouched.

Wrangler takes a few seconds to load the new server, and meanwhile the old one keeps answering: a file the old server
still serves (a page that moved to the Solid app) cannot be removed yet. With Felia on, the files that are gone are
removed only when Felia answers `GET /api/server-build` with the id of the new build (`server-build.json`, written by
`vite build`, see `felia/vite-plugins/server-build.ts`).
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

OUT_FOLDER = "dist"   # relative to felia/ (wrangler.toml: pages_build_output_dir)
WORKER_FILE = "_worker.js"
APP_ROUTES_FILE = "app-routes.json"   # web/public/app-routes.json: the routes the server serves with the Solid app
SERVER_BUILD_FILE = "server-build.json"   # {"id": ...}: which server the build has (the server imports it)
SERVER_BUILD_ROUTE = "/api/server-build"   # where the running server answers its server-build.json
VITE_CONFIG = "vite.config.ts"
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
    """True for the server file, in the output (`_worker.js`) or in the sources (`public/_worker.js`)."""
    return path.rsplit("/", 1)[-1] == WORKER_FILE


def is_app_routes(path):
    """True for the list of routes in the Solid app (`app-routes.json`): the server imports it, so it goes with it."""
    return path.rsplit("/", 1)[-1] == APP_ROUTES_FILE


def is_server_build(path):
    """True for `server-build.json`: the server imports it too, and it goes the very last (see `order_for_copy`)."""
    return path.rsplit("/", 1)[-1] == SERVER_BUILD_FILE


def order_for_copy(paths):
    """Everything else first and the server last: saving `_worker.js` (or a file it imports) makes wrangler rebuild
    Felia, so the pages and the app's files have to be in place before. `server-build.json` goes the very last: a
    server that answers the new id was built after every other file was already saved."""
    return sorted(paths, key=lambda path: (is_worker(path) + 2 * is_app_routes(path) + 3 * is_server_build(path), path))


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
    if result.returncode != 0:
        output = (result.stderr + result.stdout).strip()[-OUTPUT_TAIL_CHARS:]
        raise FeliaBuildError(f"felia_build.compile_felia: vite build falló con salida {result.returncode} "
                              f"(fuentes {web_dir}):\n{output}")
    if not os.path.exists(os.path.join(out_dir, WORKER_FILE)):
        raise FeliaBuildError(f"felia_build.compile_felia: la compilación no dejó {WORKER_FILE} en {out_dir}: "
                              f"revisá que esté en {os.path.join(web_dir, 'public')}")
    if build_id(out_dir) is None:
        raise FeliaBuildError(f"felia_build.compile_felia: la compilación no dejó {SERVER_BUILD_FILE} en {out_dir}: "
                              f"el servidor lo importa. Revisá que {os.path.join(felia_dir, VITE_CONFIG)} use el "
                              f"plugin serverBuild (felia/vite-plugins/server-build.ts)")


def build_id(folder):
    """The id in `folder/server-build.json`, or None if the file is not there."""
    try:
        with open(os.path.join(folder, SERVER_BUILD_FILE), encoding="utf-8") as handle:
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
