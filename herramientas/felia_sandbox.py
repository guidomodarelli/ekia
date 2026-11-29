"""Try a Felia change in an isolated copy, then deploy it to the real Felia without breaking it.

A second `wrangler pages dev` started inside ~/ekia/felia shares its `.wrangler/` folder and hangs the Felia
that is running (it happened on 28/11/2026). This command keeps the copy in its own temporary folder and port, and
deploys file by file with `_worker.js` last, checking that Felia still answers and rolling back if it does not.

  python felia.py sandbox start [--with-my-data]
  python felia.py sandbox deploy [--dry-run] [--yes]
  python felia.py sandbox stop
  python felia.py sandbox status
"""
import argparse
import hashlib
import json
import os
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request

import console_ui
import ff

VERSION = "1.0.0"
PROGRAM = "felia.py sandbox"
DESCRIPTION = "Probá cambios de Felia en una copia aparte y pasalos sin romperlo"

PROTECTED_PORTS = frozenset({8795, 8796})   # the real Felia and the phone door (celu.py)
SANDBOX_ROOT = os.path.join(tempfile.gettempdir(), "felia-sandbox")
STATE_FILE = os.path.join(SANDBOX_ROOT, "state.json")
SANDBOX_DATA_FOLDER = "data"
WORKER_FILE = "_worker.js"
READY_TIMEOUT_SECONDS = 90
DEPLOY_TIMEOUT_SECONDS = 45
POLL_INTERVAL_SECONDS = 0.5
HEALTH_ROUTE = "/api/me"
BUILD_OK_MARKERS = ("Compiled Worker successfully", "Local server updated and ready")
BUILD_FAILED_MARKERS = ("Build failed", "[ERROR]")

EXIT_OK, EXIT_FAILED, EXIT_USAGE, EXIT_CANCELLED = 0, 1, 2, 130
ACTIONS = (
    ("start", "Prender la copia de prueba"),
    ("deploy", "Pasar lo que cambiaste a Felia real"),
    ("stop", "Apagar la copia y borrar su carpeta"),
    ("status", "Ver si la copia está prendida y su link"),
)

_local_http = urllib.request.build_opener(urllib.request.ProxyHandler({}))   # localhost never goes through a proxy


class SandboxError(Exception):
    """A step that cannot go on: the message says what failed and what to do."""


def target_felia_dir():
    """The Felia that receives the deploy. Tests point it to a fake one with FELIA_SANDBOX_TARGET_DIR."""
    return os.environ.get("FELIA_SANDBOX_TARGET_DIR", ff.FELIA)


def target_port():
    return int(os.environ.get("FELIA_PORT", "8795"))


# ---------------------------------------------------------------- pure helpers (unit-tested)
def pick_free_port(protected=PROTECTED_PORTS):
    """A free localhost port that is never the real Felia's nor the phone door's."""
    for _ in range(20):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
            probe.bind(("127.0.0.1", 0))
            port = probe.getsockname()[1]
        if port not in protected:
            return port
    raise SandboxError("pick_free_port: no encontré un puerto libre después de 20 intentos")


def file_hashes(directory):
    """{relative path with '/': sha256} of every file under `directory`."""
    hashes = {}
    for root, _, files in os.walk(directory):
        for name in files:
            path = os.path.join(root, name)
            relative = os.path.relpath(path, directory).replace(os.sep, "/")
            with open(path, "rb") as handle:
                hashes[relative] = hashlib.sha256(handle.read()).hexdigest()
    return hashes


def plan_deploy(sandbox_hashes, baseline_hashes, live_hashes):
    """What to deploy and what would be overwritten.

    changed: files edited or added in the sandbox since it started.
    conflicts: changed files that someone also edited in the real Felia after the sandbox started.
    removed: files deleted in the sandbox (never deleted in the real Felia; only reported).
    """
    changed = sorted(path for path, digest in sandbox_hashes.items() if baseline_hashes.get(path) != digest)
    conflicts = [path for path in changed if live_hashes.get(path) != baseline_hashes.get(path)]
    removed = sorted(path for path in baseline_hashes if path not in sandbox_hashes)
    return {"changed": order_for_deploy(changed), "conflicts": conflicts, "removed": removed}


def order_for_deploy(paths):
    """Pages first and the server last: saving `_worker.js` makes Felia rebuild, so it goes when everything else is in place."""
    return sorted(paths, key=lambda path: (path == WORKER_FILE, path))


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
    except (urllib.error.URLError, OSError, ValueError):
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


def kill_tree(pid):
    if os.name == "nt":
        subprocess.run(["taskkill", "/PID", str(int(pid)), "/T", "/F"], capture_output=True)
        return
    try:
        os.killpg(int(pid), signal.SIGTERM)
    except (OSError, ProcessLookupError):
        pass


def launch_wrangler(sandbox_dir, port, log_path):
    """`wrangler pages dev` with its working folder inside the sandbox, so its `.wrangler/` is the sandbox's own."""
    command = ff.wrangler("pages", "dev", "public", "--ip", "127.0.0.1", "--port", str(port), "--persist-to", SANDBOX_DATA_FOLDER)
    with open(log_path, "ab") as log:   # the child keeps its own handle: this one closes once it started
        options = dict(cwd=sandbox_dir, env=ff.entorno(), stdin=subprocess.DEVNULL, stdout=log, stderr=log)
        if os.name == "nt":
            flags = subprocess.CREATE_NO_WINDOW | subprocess.CREATE_NEW_PROCESS_GROUP
            try:
                return subprocess.Popen(command, creationflags=flags | subprocess.CREATE_BREAKAWAY_FROM_JOB, **options)
            except OSError:
                return subprocess.Popen(command, creationflags=flags, **options)
        return subprocess.Popen(command, start_new_session=True, **options)


def latest_backup():
    """The newest daily backup folder (herramientas/respaldo.py), or None."""
    import respaldo
    copies = respaldo._copias(respaldo.CARPETA_RESPALDOS)
    return copies[0] if copies else None


# ---------------------------------------------------------------- actions
def start(console, with_my_data):
    state = read_state()
    if state and process_alive(state.get("pid")) and answers(state["port"]):
        console.summary("ok", "La copia ya estaba prendida", [f"http://127.0.0.1:{state['port']}"])
        return EXIT_OK
    if state:   # a copy that died: clean it before starting again
        stop(console, quiet=True)
    total = 4 if with_my_data else 3
    sandbox_dir = os.path.join(SANDBOX_ROOT, time.strftime("%Y%m%d-%H%M%S"))
    port = pick_free_port()

    console.step(1, total, "Copiar Felia a una carpeta aparte")
    source = os.path.join(target_felia_dir(), "public")
    shutil.copytree(source, os.path.join(sandbox_dir, "public"))
    shutil.copy2(os.path.join(target_felia_dir(), "wrangler.toml"), os.path.join(sandbox_dir, "wrangler.toml"))
    baseline = file_hashes(os.path.join(sandbox_dir, "public"))
    console.status("ok", f"{len(baseline)} archivos copiados", sandbox_dir)

    step = 2
    if with_my_data:
        console.step(step, total, "Cargar una copia de tus datos (sin los videos)")
        load_my_data(console, sandbox_dir)
        step += 1

    console.step(step, total, f"Prender la copia en el puerto {port}")
    process = launch_wrangler(sandbox_dir, port, os.path.join(sandbox_dir, "sandbox.log"))
    write_state({"dir": sandbox_dir, "port": port, "pid": process.pid, "started": time.time(), "baseline": baseline,
                 "target": target_felia_dir(), "with_my_data": with_my_data})
    with console.spinner(f"Esperando que responda (hasta {READY_TIMEOUT_SECONDS} s)"):
        deadline = time.monotonic() + READY_TIMEOUT_SECONDS
        while time.monotonic() < deadline and not answers(port, timeout=2):
            if process.poll() is not None:
                break
            time.sleep(POLL_INTERVAL_SECONDS)
    if not answers(port):
        raise SandboxError(f"La copia no respondió en {READY_TIMEOUT_SECONDS} s (puerto {port}). Mirá {os.path.join(sandbox_dir, 'sandbox.log')} "
                           f"y apagala con: python felia.py sandbox stop")
    console.status("ok", "Responde", f"pid {process.pid}")

    console.step(step + 1, total, "Listo para probar")
    console.summary("ok", "La copia de prueba está prendida", [
        f"Link: http://127.0.0.1:{port}",
        f"Editá los archivos en: {os.path.join(sandbox_dir, 'public')}",
        "Cuando ande: python felia.py sandbox deploy",
    ])
    if with_my_data:
        console.note("Tus comentarios y guiones están, pero los videos no se ven (no se copian): para probar uno, subilo con FELIA_PORT.")
    return EXIT_OK


def load_my_data(console, sandbox_dir):
    """Writes the newest backup into the sandbox's own storage, before wrangler starts (never into the real one)."""
    import respaldo
    backup = latest_backup()
    if not backup:
        console.status("warn", "Todavía no hay copias de seguridad: la copia arranca vacía", "python felia.py respaldo hacer")
        return
    with open(os.path.join(backup, respaldo.MANIFIESTO), encoding="utf-8") as handle:
        keys = [item["clave"] for item in json.load(handle)["objetos"]]
    data_dir = os.path.join(sandbox_dir, SANDBOX_DATA_FOLDER)
    with console.spinner(f"Cargando 0/{len(keys)}") as spinner:
        for number, key in enumerate(keys, 1):
            spinner.update(f"Cargando {number}/{len(keys)} · {key}")
            respaldo.reponer(backup, [key], carpeta_felia=sandbox_dir, carpeta_datos=data_dir)
    console.status("ok", f"{len(keys)} objetos de la copia {os.path.basename(backup)}")


def deploy(console, dry_run, assume_yes, no_input):
    state = read_state()
    if not state:
        raise SandboxError("No hay ninguna copia de prueba: prendela con python felia.py sandbox start")
    target = state.get("target") or target_felia_dir()
    sandbox_public, live_public = os.path.join(state["dir"], "public"), os.path.join(target, "public")
    plan = plan_deploy(file_hashes(sandbox_public), state["baseline"], file_hashes(live_public))

    console.step(1, 3, "Ver qué cambió en la copia")
    if not plan["changed"]:
        console.summary("ok", "No hay nada para pasar: la copia está igual que cuando la prendiste")
        return EXIT_OK
    for path in plan["changed"]:
        console.status("changed", path, "el servidor va al final" if path == WORKER_FILE else "")
    for path in plan["removed"]:
        console.status("skip", f"{path} se borró en la copia", "en Felia real no se borra")
    if plan["conflicts"]:
        raise SandboxError("Estos archivos también cambiaron en Felia real después de prender la copia, y se pisarían: "
                           + ", ".join(plan["conflicts"]) + ". Pasá esos cambios a la copia (o apagala y prendela de nuevo) y volvé a probar.")
    if dry_run:
        console.summary("ok", f"Se pasarían {len(plan['changed'])} archivos (--dry-run: no se cambió nada)")
        return EXIT_OK
    if not assume_yes:
        if not console_ui.can_prompt(no_input):
            console.write(f"✗ Para pasar los cambios sin preguntar, agregá --yes. Para ver el plan sin cambiar nada: --dry-run.")
            return EXIT_USAGE
        if not console.confirm(f"¿Paso {len(plan['changed'])} archivo(s) a Felia real?", default=False):
            console.summary("warn", "No se pasó nada")
            return EXIT_OK

    console.step(2, 3, "Pasar los archivos (el servidor al final)")
    backup_dir = os.path.join(state["dir"], "deploy-backup-" + time.strftime("%Y%m%d-%H%M%S"))
    for path in plan["changed"]:
        live_file = os.path.join(live_public, *path.split("/"))
        if os.path.exists(live_file):
            saved = os.path.join(backup_dir, *path.split("/"))
            os.makedirs(os.path.dirname(saved), exist_ok=True)
            shutil.copy2(live_file, saved)
    log_path = os.path.join(target, "felia.log")
    log_size_before = os.path.getsize(log_path) if os.path.exists(log_path) else 0
    for path in plan["changed"]:
        live_file = os.path.join(live_public, *path.split("/"))
        os.makedirs(os.path.dirname(live_file), exist_ok=True)
        shutil.copy2(os.path.join(sandbox_public, *path.split("/")), live_file)
        console.status("ok", path)

    console.step(3, 3, "Comprobar que Felia sigue andando")
    healthy, reason = wait_for_live_felia(console, WORKER_FILE in plan["changed"], log_path, log_size_before)
    if healthy:
        state["baseline"] = file_hashes(sandbox_public)   # the next deploy only brings what changes from now on
        write_state(state)
        console.summary("ok", f"Listo: {len(plan['changed'])} archivo(s) en Felia real y Felia responde",
                        [f"Copia de lo que había antes: {backup_dir}"])
        return EXIT_OK
    rollback(console, plan["changed"], backup_dir, live_public, target)
    raise SandboxError(f"Felia dejó de andar después de pasar los cambios ({reason}): volví a dejar los archivos como estaban. "
                       f"Revisá el error en la copia ({os.path.join(state['dir'], 'sandbox.log')}).")


def wait_for_live_felia(console, worker_changed, log_path, log_size_before):
    """(healthy, reason). With a new `_worker.js`, waits for wrangler's rebuild message and then for Felia to answer."""
    port = target_port()
    with console.spinner(f"Esperando a Felia (hasta {DEPLOY_TIMEOUT_SECONDS} s)"):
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


def rollback(console, changed, backup_dir, live_public, target):
    """Puts back the files that were there before; files that were new are removed. Restarts the real Felia if needed."""
    for path in order_for_deploy(changed):
        live_file = os.path.join(live_public, *path.split("/"))
        saved = os.path.join(backup_dir, *path.split("/"))
        if os.path.exists(saved):
            shutil.copy2(saved, live_file)
        elif os.path.exists(live_file):
            os.remove(live_file)
        console.status("changed", f"{path} vuelto atrás")
    if os.path.normcase(os.path.abspath(target)) == os.path.normcase(os.path.abspath(ff.FELIA)) and not answers(target_port(), timeout=5):
        import felia
        with console.spinner("Reiniciando Felia"):
            felia.cerrar()
            felia.asegurar()
        console.status("ok" if answers(target_port()) else "error", "Felia reiniciada" if answers(target_port()) else "Felia sigue sin responder")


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
        console.summary("ok", "No hay ninguna copia prendida", ["Prendela con: python felia.py sandbox start"])
        return EXIT_OK
    alive = process_alive(state.get("pid")) and answers(state["port"])
    changed = plan_deploy(file_hashes(os.path.join(state["dir"], "public")), state["baseline"], {})["changed"] if os.path.isdir(state["dir"]) else []
    console.summary("ok" if alive else "warn", "Prendida" if alive else "Apagada (se cortó): python felia.py sandbox stop", [
        f"Link: http://127.0.0.1:{state['port']}",
        f"Carpeta: {os.path.join(state['dir'], 'public')}",
        f"Archivos cambiados: {len(changed)}" + (f" ({', '.join(changed)})" if changed else ""),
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
        f"  python {PROGRAM} deploy --dry-run",
        "",
        title("Sin acción"),
        "  Con terminal, un menú para elegirla; sin terminal, esta ayuda y exit 2.",
        "",
        title("Salida"),
        table([("0", "bien"), ("1", "falló (dice qué y qué hacer)"), ("2", "uso incorrecto o falta --yes sin terminal"), ("130", "cancelado")]),
        "",
        title("Agentes y scripts"),
        "  Bajo Claude Code o Codex (o con FELIA_AGENT=1) no pregunta ni anima: deploy necesita --yes.",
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
