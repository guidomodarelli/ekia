"""`felia.py dev`: runs `bun run dev` (felia/package.json) with the kit's Bun and Node, and opens the browser.

`bun run dev` is Vite's dev server with HMR for Felia's Solid app, in front of the Felia that is running (felia/vite.config.ts
and felia/vite-plugins/felia-dev-server.ts own its rules): it fails when that Felia is off, takes a port of its own (never
8795 or 8796), serves the app's routes and sends the rest to Felia, on 8795 or the one FELIA_PORT says. It starts no
wrangler. This command only adds the kit's runtimes and the browser.

  python felia.py dev [--no-browser]
"""
import argparse
import subprocess
import sys

import console_ui
import felia_build
import felia_sandbox
import ff

VERSION = "3.0.0"
PROGRAM = "felia.py dev"
DESCRIPTION = "La app Solid de Felia con recarga en vivo, usando la Felia que está andando"
DEV_SCRIPT = "dev"   # the script of felia/package.json
OPEN_BROWSER_FLAG = "--open"   # Vite's: opens the browser once the dev server listens
EXIT_OK, EXIT_FAILED, EXIT_USAGE = 0, 1, 2


class DevServerError(Exception):
    """A step that cannot go on: the message says what failed and what to do."""


def dev_command(open_browser):
    """`bun run dev`, with the kit's Bun, plus Vite's `--open` when the browser should open."""
    return [ff.bun(), "run", DEV_SCRIPT, *([OPEN_BROWSER_FLAG] if open_browser else [])]


def run(console, open_browser):
    missing = felia_build.vite_missing_reason()
    if missing:
        raise DevServerError(f"felia_dev.run: no puedo prender Vite: {missing}")
    console.step(1, 1, "Prender el servidor de desarrollo (bun run dev)")
    process = subprocess.Popen(dev_command(open_browser), cwd=ff.FELIA, env=ff.environment())
    try:
        exit_code = process.wait()
    finally:
        if process.poll() is None:
            felia_sandbox.kill_tree(process.pid)
    if exit_code != 0:
        raise DevServerError(f"bun run dev se cerró con salida {exit_code}: mirá su error arriba.")
    return EXIT_OK


def build_parser():
    parser = argparse.ArgumentParser(prog=PROGRAM, description=DESCRIPTION, allow_abbrev=False)
    parser.add_argument("--no-browser", action="store_true", help="no abrir el navegador")
    parser.add_argument("-V", "--version", action="store_true", help="la versión")
    return parser


def main(argv):
    """`felia.py dev`. The running Felia comes from the environment (FELIA_URL or FELIA_PORT), as in felia.py."""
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
        return run(console, open_browser=not options.no_browser)
    except KeyboardInterrupt:
        console.write("")
        console.status("ok", "Servidor de desarrollo apagado")
        return EXIT_OK
    except DevServerError as error:
        console.summary("error", str(error))
        return EXIT_FAILED


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
