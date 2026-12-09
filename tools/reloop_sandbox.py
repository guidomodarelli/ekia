"""Try a Reloop change in an isolated copy, then deploy it to the real Reloop without breaking it.

A second `wrangler dev` started inside ~/ekia/reloop shares its `.wrangler/` folder and hangs the Reloop
that is running (it happened on 28/11/2026). This command keeps the copy in its own temporary folder and port.

The copy holds the sources (`web/`) and its own compiled output (`dist/`, what its wrangler serves). After editing
`web/`, `build` compiles the copy again. `deploy` copies the changed sources into the real `reloop/web`, compiles the
real Reloop and updates `reloop/dist` file by file with the compiled server (`reloop/index.js`) last, checking that Reloop still answers and rolling
back (sources and output) if it does not.

  python reloop.py sandbox start [--with-my-data]
  python reloop.py sandbox build
  python reloop.py sandbox deploy [--dry-run] [--yes]
  python reloop.py sandbox stop
  python reloop.py sandbox status
"""
import argparse
import http.client
import json
import os
import shutil
import signal
import random
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request

import console_ui
import reloop_build
import ff

VERSION = "2.0.0"
PROGRAM = "reloop.py sandbox"
DESCRIPTION = "Probá cambios de Reloop en una copia aparte y pasalos sin romperlo"

PROTECTED_PORTS = frozenset({8795, 8796})   # the real Reloop and the phone door (phone.py)
SANDBOX_ROOT = os.path.join(tempfile.gettempdir(), "reloop-sandbox")
STATE_FILE = os.path.join(SANDBOX_ROOT, "state.json")
SANDBOX_DATA_FOLDER = "data"
SOURCES_FOLDER = "web"                      # reloop/web: what gets edited and deployed
OUTPUT_FOLDER = reloop_build.OUT_FOLDER     # reloop/dist: what wrangler serves
WORKER_PATH = reloop_build.WORKER_PATH
READY_TIMEOUT_SECONDS = 90
DEPLOY_TIMEOUT_SECONDS = 45
POLL_INTERVAL_SECONDS = 0.5
HEALTH_ROUTE = "/api/me"
BUILD_OK_MARKERS = ("Local server updated and ready",)
BUILD_FAILED_MARKERS = ("Build failed", "[ERROR]")

EXIT_OK, EXIT_FAILED, EXIT_USAGE, EXIT_CANCELLED = 0, 1, 2, 130
ACTIONS = (
    ("start", "Prender la copia de prueba"),
    ("build", "Compilar la copia después de editarla"),
    ("deploy", "Pasar lo que cambiaste a Reloop real"),
    ("stop", "Apagar la copia y borrar su carpeta"),
    ("status", "Ver si la copia está prendida y su link"),
)

_local_http = urllib.request.build_opener(urllib.request.ProxyHandler({}))   # localhost never goes through a proxy


class SandboxError(Exception):
    """A step that cannot go on: the message says what failed and what to do."""


def target_reloop_dir():
    """The Reloop that receives the deploy. Tests point it to a fake one with RELOOP_SANDBOX_TARGET_DIR."""
    return os.environ.get("RELOOP_SANDBOX_TARGET_DIR", ff.RELOOP)


def target_port():
    return int(os.environ.get("RELOOP_PORT", "8795"))


# ---------------------------------------------------------------- pure helpers (unit-tested)
XDIST_WORKER_ENV = "PYTEST_XDIST_WORKER"              # «gw0», «gw1»…: set by pytest-xdist in each of its workers
XDIST_WORKER_COUNT_ENV = "PYTEST_XDIST_WORKER_COUNT"  # how many workers there are
WORKER_PORTS_START = 20000                  # above the services of a computer, below every kernel ephemeral range
WORKER_PORTS_END = 32768                    # (Linux 32768+, Mac and Windows 49152+)
WORKER_PORTS_MAX_EACH = 500
WORKER_PORTS_MIN_EACH = 8                   # a server takes two (its own and its inspector's); the range is reused when it runs out
_handed_out_ports = set()                   # what this process already handed out: a port is bound seconds after it is picked


def _worker_port_range():
    """The ports a pytest-xdist worker may use, or None outside one (any free port then).

    wrangler takes seconds to bind the port it was given. Meanwhile the kernel gives its ephemeral ports to any process that
    binds port 0 (the other workers' wrangler and workerd included), and a parallel worker could pick the same one. So the
    space below the ephemeral ports is split between the workers that exist (`PYTEST_XDIST_WORKER_COUNT`), each with a range
    of its own: no other worker nor the kernel can take a port from it.

    @raises SandboxError when there are so many workers that the ranges would be too small to be valid.
    """
    worker = os.environ.get(XDIST_WORKER_ENV, "")
    if not worker.startswith("gw") or not worker[2:].isdigit():
        return None
    index = int(worker[2:])
    count_text = os.environ.get(XDIST_WORKER_COUNT_ENV, "")
    count = max(int(count_text) if count_text.isdigit() else 0, index + 1)
    each = min(WORKER_PORTS_MAX_EACH, (WORKER_PORTS_END - WORKER_PORTS_START) // count)
    if each < WORKER_PORTS_MIN_EACH:
        raise SandboxError(
            f"ERROR: pick_free_port: no hay puertos para {count} workers de pytest-xdist (cada uno tendría {each}). "
            f"POR QUÉ: cada worker necesita un rango propio entre {WORKER_PORTS_START} y {WORKER_PORTS_END - 1}, debajo de los "
            f"puertos efímeros del kernel, y con tantos el rango no entra. "
            f"CÓMO: corré pytest con menos workers (-n {(WORKER_PORTS_END - WORKER_PORTS_START) // WORKER_PORTS_MIN_EACH} o menos).")
    first = WORKER_PORTS_START + index * each
    return range(first, first + each)


def pick_free_port(protected=PROTECTED_PORTS):
    """A free localhost port that is never the real Reloop's nor the phone door's, nor one this process already handed out."""
    worker_range = _worker_port_range()
    for _ in range(20 if worker_range is None else len(worker_range)):
        if worker_range is None:
            with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
                probe.bind(("127.0.0.1", 0))
                port = probe.getsockname()[1]
        else:
            # from a random start: a tool this worker launches (reloop.py dev) is another process and picks on its own
            start = random.randrange(len(worker_range))
            rotated = [worker_range[(start + offset) % len(worker_range)] for offset in range(len(worker_range))]
            port = next((candidate for candidate in rotated if candidate not in _handed_out_ports), None)
            if port is None:
                _handed_out_ports.clear()   # every one was used once and their servers are long gone
                port = rotated[0]
            with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
                try:
                    probe.bind(("127.0.0.1", port))
                except OSError:
                    _handed_out_ports.add(port)   # busy now: not for this pick
                    continue
        if port not in protected and port not in _handed_out_ports:
            _handed_out_ports.add(port)
            return port
    raise SandboxError("pick_free_port: no encontré un puerto libre después de varios intentos")


file_hashes = reloop_build.file_hashes


def plan_deploy(sandbox_hashes, baseline_hashes, live_hashes):
    """What to deploy and what would be overwritten.

    changed: files edited or added in the sandbox since it started.
    conflicts: changed files that someone also edited in the real Reloop after the sandbox started.
    removed: files deleted in the sandbox (never deleted in the real Reloop; only reported).
    """
    changed = sorted(path for path, digest in sandbox_hashes.items() if baseline_hashes.get(path) != digest)
    conflicts = [path for path in changed if live_hashes.get(path) != baseline_hashes.get(path)]
    removed = sorted(path for path in baseline_hashes if path not in sandbox_hashes)
    return {"changed": order_for_deploy(changed), "conflicts": conflicts, "removed": removed}


def order_for_deploy(paths):
    """Pages first and the server last (`src/server/...` in the sources): it goes last in the compiled output too."""
    return reloop_build.order_for_copy(paths)


def unbuilt_changes(source_hashes, built_hashes):
    """Sources edited in the copy after its last build (they were never tried compiled)."""
    return sorted(path for path in set(source_hashes) | set(built_hashes) if source_hashes.get(path) != built_hashes.get(path))


def build_outcome(log_text):
    """'ok', 'failed' or None (still building) from what wrangler wrote after the deploy."""
    if any(marker in log_text for marker in BUILD_FAILED_MARKERS):
        return "failed"
    if any(marker in log_text for marker in BUILD_OK_MARKERS):
        return "ok"
    return None


# ---------------------------------------------------------------- state and processes
def read_state():
    try:
        with open(STATE_FILE, encoding="utf-8") as handle:
            return json.load(handle)
    except (OSError, ValueError):
        return None


def write_state(state):
    os.makedirs(SANDBOX_ROOT, exist_ok=True)
    temporary = STATE_FILE + ".tmp"
    with open(temporary, "w", encoding="utf-8") as handle:
        json.dump(state, handle, indent=1)
    os.replace(temporary, STATE_FILE)


def answers(port, timeout=3):
    try:
        _local_http.open(f"http://127.0.0.1:{port}{HEALTH_ROUTE}", timeout=timeout)
        return True
    except (urllib.error.URLError, OSError, ValueError, http.client.HTTPException):   # an answer that is not HTTP is not Reloop
        return False


def process_alive(pid):
    if not pid:
        return False
    if os.name == "nt":
        result = subprocess.run(["tasklist", "/FI", f"PID eq {int(pid)}", "/NH"], capture_output=True, text=True, errors="replace")
        return str(int(pid)) in result.stdout
    try:
        os.kill(int(pid), 0)
        return True
    except OSError:
        return False


def process_tree(pid):
    """`pid`, everything below it and the processes of the group it leads, even those that lost their parent (Mac and Linux).

    The group only counts when `pid` leads it: otherwise it is also the group of whoever started it."""
    # one -o per column: in «pid=,ppid=», POSIX (and the Mac's ps) takes everything after the first = as the title
    listing = subprocess.run(["ps", "-e", "-o", "pid=", "-o", "ppid=", "-o", "pgid="], capture_output=True, text=True, check=True).stdout
    processes = [tuple(map(int, line.split())) for line in listing.splitlines()]
    tree = [pid, *(member for member, _, group in processes if group == pid and member != pid)]
    for parent in tree:   # it grows while it is walked: children, grandchildren…
        tree += [child for child, its_parent, _ in processes if its_parent == parent and child not in tree]
    return tree


def kill_tree(pid):
    """Ends `pid` and everything it started, whether or not it leads its process group."""
    if os.name == "nt":
        subprocess.run(["taskkill", "/PID", str(int(pid)), "/T", "/F"], capture_output=True)
        return
    for member in process_tree(int(pid)):   # listed before the first signal: a child whose parent died is no longer below it
        try:
            os.kill(member, signal.SIGTERM)
        except ProcessLookupError:   # it finished on its own, or when its parent did
            pass


def launch_wrangler(sandbox_dir, port, log_path):
    """`wrangler dev` serving the compiled `dist/`, with its working folder inside the sandbox (its own `.wrangler/`)."""
    command = reloop_build.server_command(port, SANDBOX_DATA_FOLDER, inspector_port=pick_free_port())
    with open(log_path, "ab") as log:   # the child keeps its own handle: this one closes once it started
        options = dict(cwd=sandbox_dir, env=ff.environment(), stdin=subprocess.DEVNULL, stdout=log, stderr=log)
        if os.name == "nt":
            flags = subprocess.CREATE_NO_WINDOW | subprocess.CREATE_NEW_PROCESS_GROUP
            try:
                return subprocess.Popen(command, creationflags=flags | subprocess.CREATE_BREAKAWAY_FROM_JOB, **options)
            except OSError:
                return subprocess.Popen(command, creationflags=flags, **options)
        return subprocess.Popen(command, start_new_session=True, **options)


def copy_sources(reloop_dir, copy_dir):
    """Copies Reloop's sources (`web/`) and its `wrangler.toml` into `copy_dir`. Returns the hashes of the copied sources."""
    # without .wrangler/: what @cloudflare/vite-plugin leaves in web/ after a build is not a source
    shutil.copytree(os.path.join(reloop_dir, SOURCES_FOLDER), os.path.join(copy_dir, SOURCES_FOLDER),
                    ignore=shutil.ignore_patterns(reloop_build.DEPLOY_REDIRECT_FOLDER))
    shutil.copy2(os.path.join(reloop_dir, "wrangler.toml"), os.path.join(copy_dir, "wrangler.toml"))
    return file_hashes(os.path.join(copy_dir, SOURCES_FOLDER))


def local_url(port):
    return f"http://127.0.0.1:{port}"


def build_copy(copy_dir, port=None, progress=None):
    """Compiles `copy_dir/web` into `copy_dir/dist` (only what changed, the server last). Returns what changed.

    `port` is the copy's wrangler, if it is on: what is gone is removed once it serves the new server.
    """
    try:
        return reloop_build.build_and_sync(os.path.join(copy_dir, SOURCES_FOLDER), os.path.join(copy_dir, OUTPUT_FOLDER),
                                          server_url=local_url(port) if port else None, progress=progress)
    except reloop_build.ReloopBuildError as error:
        raise SandboxError(f"No se pudo compilar {os.path.join(copy_dir, SOURCES_FOLDER)}: lo que se sirve quedó como estaba.\n{error}") from error


def latest_backup(reloop_dir=None):
    """The newest daily backup folder (tools/backup.py) of the real Reloop, or None."""
    import backup
    folder = os.path.join(reloop_dir or ff.RELOOP, backup.BACKUPS_FOLDER)
    copies = [os.path.join(folder, name) for name in os.listdir(folder)
              if os.path.isfile(os.path.join(folder, name, backup.MANIFEST_FILE))] if os.path.isdir(folder) else []
    dated = [path for path in copies if _is_backup_name(os.path.basename(path))]
    return max(dated, key=os.path.basename) if dated else None


def _is_backup_name(name):
    import datetime
    import backup
    try:
        datetime.datetime.strptime(name, backup.NAME_FORMAT)
        return True
    except ValueError:
        return False


# ---------------------------------------------------------------- actions
def start(console, with_my_data):
    state = read_state()
    if state and process_alive(state.get("pid")) and answers(state["port"]):
        console.summary("ok", "La copia ya estaba prendida", [f"http://127.0.0.1:{state['port']}"])
        return EXIT_OK
    if state:   # a copy that died: clean it before starting again
        stop(console, quiet=True)
    missing = ff.wrangler_missing_reason()
    if missing:
        raise SandboxError(f"reloop_sandbox.start: no puedo prender la copia: {missing}")
    total = 5 if with_my_data else 4
    sandbox_dir = os.path.join(SANDBOX_ROOT, time.strftime("%Y%m%d-%H%M%S"))
    port = pick_free_port()

    console.step(1, total, "Copiar las fuentes de Reloop a una carpeta aparte")
    baseline = copy_sources(target_reloop_dir(), sandbox_dir)
    console.status("ok", f"{len(baseline)} archivos copiados", sandbox_dir)

    console.step(2, total, "Compilar la copia")
    with console.spinner("vite build"):
        built = build_copy(sandbox_dir)
    console.status("ok", f"{len(built['changed'])} archivos en {OUTPUT_FOLDER}/")

    step = 3
    if with_my_data:
        console.step(step, total, "Cargar una copia de tus datos (sin los videos)")
        load_my_data(console, sandbox_dir)
        step += 1

    console.step(step, total, f"Prender la copia en el puerto {port}")
    process = launch_wrangler(sandbox_dir, port, os.path.join(sandbox_dir, "sandbox.log"))
    write_state({"dir": sandbox_dir, "port": port, "pid": process.pid, "started": time.time(), "baseline": baseline,
                 "built": baseline, "target": target_reloop_dir(), "with_my_data": with_my_data})
    with console.spinner(f"Esperando que responda (hasta {READY_TIMEOUT_SECONDS} s)"):
        deadline = time.monotonic() + READY_TIMEOUT_SECONDS
        while time.monotonic() < deadline and not answers(port, timeout=2):
            if process.poll() is not None:
                break
            time.sleep(POLL_INTERVAL_SECONDS)
    if not answers(port):
        raise SandboxError(f"La copia no respondió en {READY_TIMEOUT_SECONDS} s (puerto {port}). Mirá {os.path.join(sandbox_dir, 'sandbox.log')} "
                           f"y apagala con: python reloop.py sandbox stop")
    console.status("ok", "Responde", f"pid {process.pid}")

    console.step(step + 1, total, "Listo para probar")
    console.summary("ok", "La copia de prueba está prendida", [
        f"Link: http://127.0.0.1:{port}",
        f"Editá las fuentes en: {os.path.join(sandbox_dir, SOURCES_FOLDER)}",
        "Después de editar, compilá la copia: python reloop.py sandbox build",
        "Cuando ande: python reloop.py sandbox deploy",
    ])
    if with_my_data:
        console.note("Tus comentarios y guiones están, pero los videos no se ven (no se copian): para probar uno, subilo con RELOOP_PORT.")
    return EXIT_OK


def load_my_data(console, sandbox_dir):
    """Writes the newest backup into the sandbox's own storage, before wrangler starts (never into the real one).

    The backup is copied into the sandbox first: the real backup is never changed."""
    import backup
    source_dir = latest_backup()
    if not source_dir:
        console.status("warn", "Todavía no hay copias de seguridad: la copia arranca vacía", "python reloop.py backup create")
        return
    backup_dir = os.path.join(sandbox_dir, "my-data", os.path.basename(source_dir))
    shutil.copytree(source_dir, backup_dir)
    with open(os.path.join(backup_dir, backup.MANIFEST_FILE), encoding="utf-8") as handle:
        keys = [item["key"] for item in json.load(handle)["objects"]]
    data_dir = os.path.join(sandbox_dir, SANDBOX_DATA_FOLDER)
    with console.spinner(f"Cargando 0/{len(keys)}") as spinner:
        for number, key in enumerate(keys, 1):
            spinner.update(f"Cargando {number}/{len(keys)} · {key}")
            backup.restore(backup_dir, [key], reloop_dir=sandbox_dir, data_dir=data_dir)
    console.status("ok", f"{len(keys)} objetos de la copia {os.path.basename(source_dir)}")


def deploy(console, dry_run, assume_yes, no_input):
    state = read_state()
    if not state:
        raise SandboxError("No hay ninguna copia de prueba: prendela con python reloop.py sandbox start")
    target = state.get("target") or target_reloop_dir()
    sandbox_sources = sources_of_copy(state)
    live_sources = os.path.join(target, SOURCES_FOLDER)
    sandbox_hashes = file_hashes(sandbox_sources)
    plan = plan_deploy(sandbox_hashes, state["baseline"], file_hashes(live_sources))

    console.step(1, 4, "Ver qué cambió en la copia")
    if not plan["changed"]:
        console.summary("ok", "No hay nada para pasar: la copia está igual que cuando la prendiste")
        return EXIT_OK
    for path in plan["changed"]:
        console.status("changed", path, "el servidor va al final" if reloop_build.is_worker(path) else "")
    for path in plan["removed"]:
        console.status("skip", f"{path} se borró en la copia", "en Reloop real no se borra")
    if plan["conflicts"]:
        raise SandboxError("Estos archivos también cambiaron en Reloop real después de prender la copia, y se pisarían: "
                           + ", ".join(plan["conflicts"]) + ". Pasá esos cambios a la copia (o apagala y prendela de nuevo) y volvé a probar.")
    unbuilt = unbuilt_changes(sandbox_hashes, state.get("built", state["baseline"]))
    if unbuilt:
        raise SandboxError("Estos cambios de la copia todavía no se compilaron, así que no los probaste: " + ", ".join(unbuilt)
                           + ". Compilala con python reloop.py sandbox build, probala y volvé a pasar los cambios.")
    if dry_run:
        console.summary("ok", f"Se pasarían {len(plan['changed'])} archivos (--dry-run: no se cambió nada)")
        return EXIT_OK
    if not assume_yes:
        if not console_ui.can_prompt(no_input):
            console.write(f"✗ Para pasar los cambios sin preguntar, agregá --yes. Para ver el plan sin cambiar nada: --dry-run.")
            return EXIT_USAGE
        if not console.confirm(f"¿Paso {len(plan['changed'])} archivo(s) a Reloop real?", default=False):
            console.summary("warn", "No se pasó nada")
            return EXIT_OK

    console.step(2, 4, f"Pasar las fuentes a {live_sources}")
    backup_dir = os.path.join(state["dir"], "deploy-backup-" + time.strftime("%Y%m%d-%H%M%S"))
    for path in plan["changed"]:
        live_file = os.path.join(live_sources, *path.split("/"))
        if os.path.exists(live_file):
            saved = os.path.join(backup_dir, *path.split("/"))
            os.makedirs(os.path.dirname(saved), exist_ok=True)
            shutil.copy2(live_file, saved)
    for path in plan["changed"]:
        live_file = os.path.join(live_sources, *path.split("/"))
        os.makedirs(os.path.dirname(live_file), exist_ok=True)
        shutil.copy2(os.path.join(sandbox_sources, *path.split("/")), live_file)
        console.status("ok", path)

    console.step(3, 4, f"Compilar Reloop real y poner al día {OUTPUT_FOLDER}/ (el servidor al final)")
    log_path = os.path.join(target, "server.log")
    log_size_before = os.path.getsize(log_path) if os.path.exists(log_path) else 0
    try:
        with console.spinner("vite build") as spinner:
            served = reloop_build.build_and_sync(live_sources, os.path.join(target, OUTPUT_FOLDER),
                                                server_url=local_url(target_port()), progress=spinner.update)
    except reloop_build.ReloopBuildError as error:
        restore_sources(console, plan["changed"], backup_dir, live_sources)
        raise SandboxError("Reloop real no compiló con los cambios: volví a dejar sus fuentes como estaban y lo que sirve no se tocó.\n"
                           f"{error}") from error
    for path in served["changed"]:
        console.status("ok", f"{OUTPUT_FOLDER}/{path}")

    console.step(4, 4, "Comprobar que Reloop sigue andando")
    healthy, reason = wait_for_live_reloop(console, WORKER_PATH in served["changed"], log_path, log_size_before)
    if healthy:
        state["baseline"] = sandbox_hashes   # the next deploy only brings what changes from now on
        write_state(state)
        console.summary("ok", f"Listo: {len(plan['changed'])} fuente(s) en Reloop real, compilado, y Reloop responde",
                        [f"Copia de lo que había antes: {backup_dir}"])
        return EXIT_OK
    rollback(console, plan["changed"], backup_dir, live_sources, target)
    raise SandboxError(f"Reloop dejó de andar después de pasar los cambios ({reason}): volví a dejar los archivos como estaban. "
                       f"Revisá el error en la copia ({os.path.join(state['dir'], 'sandbox.log')}).")


def sources_of_copy(state):
    """The copy's `web/` folder. A copy started by the previous version (with `public/`) cannot be deployed."""
    sources = os.path.join(state["dir"], SOURCES_FOLDER)
    if not os.path.isdir(sources):
        raise SandboxError(f"La copia de prueba ({state['dir']}) es de antes de que Reloop se compilara con Vite: "
                           "apagala con python reloop.py sandbox stop y prendela de nuevo con sandbox start.")
    return sources


def build_action(console):
    """Compiles the copy's sources again, so what it serves is what you edited."""
    state = read_state()
    if not state:
        raise SandboxError("No hay ninguna copia de prueba: prendela con python reloop.py sandbox start")
    sources = sources_of_copy(state)
    console.step(1, 1, "Compilar la copia")
    source_hashes = file_hashes(sources)
    with console.spinner("vite build") as spinner:
        served = build_copy(state["dir"], state["port"], spinner.update)
    state["built"] = source_hashes
    write_state(state)
    for path in served["changed"]:
        console.status("changed", f"{OUTPUT_FOLDER}/{path}", "el servidor va al final" if path == WORKER_PATH else "")
    console.summary("ok", f"Copia compilada: {len(served['changed'])} archivo(s) nuevos o cambiados",
                    [f"Probala en: http://127.0.0.1:{state['port']}"])
    return EXIT_OK


def wait_for_live_reloop(console, worker_changed, log_path, log_size_before):
    """(healthy, reason). With a new compiled server, waits for wrangler's rebuild message and then for Reloop to answer."""
    port = target_port()
    with console.spinner(f"Esperando a Reloop (hasta {DEPLOY_TIMEOUT_SECONDS} s)"):
        deadline = time.monotonic() + DEPLOY_TIMEOUT_SECONDS
        outcome = None if worker_changed else "ok"
        while time.monotonic() < deadline:
            if outcome is None and os.path.exists(log_path):
                with open(log_path, "rb") as handle:
                    handle.seek(log_size_before)
                    outcome = build_outcome(handle.read().decode("utf-8", errors="replace"))
            if outcome == "failed":
                return False, "el servidor no se pudo rearmar"
            if outcome == "ok" and answers(port, timeout=3):
                return True, ""
            time.sleep(POLL_INTERVAL_SECONDS)
    return False, f"no respondió en {DEPLOY_TIMEOUT_SECONDS} s"


def restore_sources(console, changed, backup_dir, live_sources):
    """Puts back the sources that were there before; files that were new are removed."""
    for path in order_for_deploy(changed):
        live_file = os.path.join(live_sources, *path.split("/"))
        saved = os.path.join(backup_dir, *path.split("/"))
        if os.path.exists(saved):
            shutil.copy2(saved, live_file)
        elif os.path.exists(live_file):
            os.remove(live_file)
        console.status("changed", f"{path} vuelto atrás")


def rollback(console, changed, backup_dir, live_sources, target):
    """Restores the sources, compiles them again into `dist/` and restarts the real Reloop if it still does not answer."""
    restore_sources(console, changed, backup_dir, live_sources)
    try:
        with console.spinner("Compilando lo de antes") as spinner:
            reloop_build.build_and_sync(live_sources, os.path.join(target, OUTPUT_FOLDER),
                                       server_url=local_url(target_port()), progress=spinner.update)
        console.status("ok", f"{OUTPUT_FOLDER}/ como estaba")
    except reloop_build.ReloopBuildError as error:
        console.status("error", f"No pude volver a compilar lo de antes: {error}")
    if os.path.normcase(os.path.abspath(target)) == os.path.normcase(os.path.abspath(ff.RELOOP)) and not answers(target_port(), timeout=5):
        import reloop
        with console.spinner("Reiniciando Reloop"):
            reloop.stop()
            reloop.ensure_running()
        console.status("ok" if answers(target_port()) else "error", "Reloop reiniciado" if answers(target_port()) else "Reloop sigue sin responder")


def stop(console, quiet=False):
    state = read_state()
    if not state:
        if not quiet:
            console.summary("ok", "No había ninguna copia prendida")
        return EXIT_OK
    if process_alive(state.get("pid")):
        kill_tree(state["pid"])
    sandbox_dir = os.path.abspath(state.get("dir", ""))
    if sandbox_dir.startswith(os.path.abspath(SANDBOX_ROOT) + os.sep):   # only ever removes its own folder inside the temp root
        for _ in range(10):   # Windows keeps files locked for a moment after the process dies
            shutil.rmtree(sandbox_dir, ignore_errors=True)
            if not os.path.exists(sandbox_dir):
                break
            time.sleep(0.5)
    os.remove(STATE_FILE)
    if not quiet:
        console.summary("ok", "Copia apagada y borrada", [sandbox_dir])
    return EXIT_OK


def status(console):
    state = read_state()
    if not state:
        console.summary("ok", "No hay ninguna copia prendida", ["Prendela con: python reloop.py sandbox start"])
        return EXIT_OK
    alive = process_alive(state.get("pid")) and answers(state["port"])
    sources = os.path.join(state["dir"], SOURCES_FOLDER)
    source_hashes = file_hashes(sources) if os.path.isdir(sources) else {}
    changed = plan_deploy(source_hashes, state["baseline"], {})["changed"] if source_hashes else []
    unbuilt = unbuilt_changes(source_hashes, state.get("built", state["baseline"])) if source_hashes else []
    console.summary("ok" if alive else "warn", "Prendida" if alive else "Apagada (se cortó): python reloop.py sandbox stop", [
        f"Link: http://127.0.0.1:{state['port']}",
        f"Fuentes: {sources}",
        f"Archivos cambiados: {len(changed)}" + (f" ({', '.join(changed)})" if changed else ""),
        f"Sin compilar: {len(unbuilt)}" + (f" ({', '.join(unbuilt)}): python reloop.py sandbox build" if unbuilt else ""),
    ])
    return EXIT_OK


# ---------------------------------------------------------------- CLI
def build_parser():
    parser = argparse.ArgumentParser(prog=PROGRAM, description=DESCRIPTION, allow_abbrev=False, add_help=False,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("action", nargs="?", choices=[name for name, _ in ACTIONS])
    parser.add_argument("--with-my-data", action="store_true")
    parser.add_argument("-n", "--dry-run", action="store_true")
    parser.add_argument("-y", "--yes", action="store_true")
    parser.add_argument("--no-input", action="store_true")
    parser.add_argument("-h", "--help", action="store_true")
    parser.add_argument("-V", "--version", action="store_true")
    return parser


def help_text(console):
    """Two-column help, aligned, same layout with or without color."""
    def table(rows):
        left = max(len(name) for name, _ in rows)
        return "\n".join(f"  {console.paint(name.ljust(left), console_ui.ACCENT)}  {text}" for name, text in rows)

    def title(text):
        return console.paint(text, console_ui.ACCENT, console_ui.BOLD)

    return "\n".join([
        f"{DESCRIPTION}.",
        "",
        title("Uso"),
        f"  python {PROGRAM} <acción> [opciones]",
        "",
        title("Acciones"),
        table([(name, text) for name, text in ACTIONS]),
        "",
        title("Opciones"),
        table([
            ("--with-my-data", "start: carga la última copia de seguridad (comentarios y guiones, sin videos)"),
            ("-n, --dry-run", "deploy: muestra qué se pasaría, sin cambiar nada"),
            ("-y, --yes", "deploy: pasa los cambios sin preguntar"),
            ("--no-input", "nunca pregunta (falla con exit 2 si falta algo)"),
            ("-h, --help", "esta ayuda"),
            ("-V, --version", "la versión"),
        ]),
        "",
        title("Ejemplos"),
        f"  python {PROGRAM} start --with-my-data",
        f"  python {PROGRAM} build             # después de editar web/ en la copia",
        f"  python {PROGRAM} deploy --dry-run",
        "",
        title("Sin acción"),
        "  Con terminal, un menú para elegirla; sin terminal, esta ayuda y exit 2.",
        "",
        title("Salida"),
        table([("0", "bien"), ("1", "falló (dice qué y qué hacer)"), ("2", "uso incorrecto o falta --yes sin terminal"), ("130", "cancelado")]),
        "",
        title("Agentes y scripts"),
        "  Bajo Claude Code o Codex (o con RELOOP_AGENT=1) no pregunta ni anima: deploy necesita --yes.",
    ])


def main(argv=None):
    console = console_ui.Console()
    parser = build_parser()
    try:
        options = parser.parse_args(argv)
    except SystemExit as error:   # argparse already wrote the bad flag and the valid values on stderr
        return EXIT_USAGE if error.code else EXIT_OK
    if options.version:
        print(VERSION)
        return EXIT_OK
    if options.help:
        console_out = console_ui.Console(sys.stdout)
        console_out.header(PROGRAM, VERSION, DESCRIPTION)
        print(help_text(console_out))
        return EXIT_OK
    try:
        action = options.action
        if not action:
            if not console_ui.can_prompt(options.no_input):
                console.write(help_text(console_ui.Console(sys.stderr)))
                return EXIT_USAGE
            console.header(PROGRAM, VERSION, DESCRIPTION)
            action = ACTIONS[console.choose("¿Qué hacemos?", list(ACTIONS))][0]
        else:
            console.header(PROGRAM, VERSION, DESCRIPTION)
        if action == "start":
            return start(console, options.with_my_data)
        if action == "build":
            return build_action(console)
        if action == "deploy":
            return deploy(console, options.dry_run, options.yes, options.no_input)
        if action == "stop":
            return stop(console)
        return status(console)
    except KeyboardInterrupt:
        console.write("")
        console.status("warn", "Cancelado")
        return EXIT_CANCELLED
    except SandboxError as error:
        console.summary("error", str(error))
        return EXIT_FAILED


if __name__ == "__main__":
    sys.exit(main())
