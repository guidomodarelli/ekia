"""Compile Felia with Vite (felia/web → felia/dist) and update the folder wrangler serves without breaking it.

The sources live in `felia/web` (pages, TypeScript and `web/public`, copied as is). `vite build` writes into a
temporary folder first; only when it succeeds are the changed files copied into the served folder, with `_worker.js`
last (saving it makes a running wrangler rebuild the server, so everything else has to be in place before). A failed
build leaves the served folder untouched.
"""
import hashlib
import os
import shutil
import subprocess
import tempfile

import ff

OUT_FOLDER = "dist"   # relative to felia/ (wrangler.toml: pages_build_output_dir)
WORKER_FILE = "_worker.js"
APP_ROUTES_FILE = "app-routes.json"   # web/public/app-routes.json: the routes the server serves with the Solid app
VITE_CONFIG = "vite.config.ts"
BUILD_TIMEOUT_SECONDS = 180
OUTPUT_TAIL_CHARS = 1500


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


def order_for_copy(paths):
    """Everything else first and the server last: saving `_worker.js` (or the `app-routes.json` it imports) makes
    wrangler rebuild Felia, so the pages and the app's files have to be in place before."""
    return sorted(paths, key=lambda path: (is_worker(path) + 2 * is_app_routes(path), path))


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


def sync_output(staging_dir, out_dir):
    """Makes `out_dir` equal to `staging_dir`, copying only what changed (the server last) and removing what is gone.

    Returns {"changed": [...], "removed": [...]} with paths relative to `out_dir`.
    """
    staged, served = file_hashes(staging_dir), file_hashes(out_dir)
    changed = order_for_copy(path for path, digest in staged.items() if served.get(path) != digest)
    removed = sorted(path for path in served if path not in staged)
    for path in changed:
        target = os.path.join(out_dir, *path.split("/"))
        os.makedirs(os.path.dirname(target), exist_ok=True)
        shutil.copy2(os.path.join(staging_dir, *path.split("/")), target)
    for path in removed:
        os.remove(os.path.join(out_dir, *path.split("/")))
    for root, folders, _ in os.walk(out_dir, topdown=False):   # folders left empty by removed files
        for folder in folders:
            folder_path = os.path.join(root, folder)
            if not os.listdir(folder_path):
                os.rmdir(folder_path)
    return {"changed": changed, "removed": removed}


def build_and_sync(web_dir=None, out_dir=None, felia_dir=None):
    """Compiles `web_dir` and, only if it works, brings `out_dir` up to date. Returns what `sync_output` changed."""
    web_dir = web_dir or ff.FELIA_WEB
    out_dir = out_dir or ff.FELIA_DIST
    staging_dir = tempfile.mkdtemp(prefix="felia-build-")
    try:
        compile_felia(web_dir, staging_dir, felia_dir)
        os.makedirs(out_dir, exist_ok=True)
        return sync_output(staging_dir, out_dir)
    finally:
        shutil.rmtree(staging_dir, ignore_errors=True)
