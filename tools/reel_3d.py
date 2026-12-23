"""3D reels in React Three Fiber: creates the project, draws stills and exports the finished MP4."""
import argparse
from pathlib import Path
import sys
import time

import console_ui
from motion import project as projects
from motion import rendering
from motion.soundtrack import SoundtrackError

PROGRAM, VERSION = "reel_3d", "1.0.0"
DESCRIPTION = "Reels 3D hechos con código, cuadro por cuadro"
EXIT_FAILED, EXIT_USAGE, EXIT_CANCELLED = 1, 2, 130
#: Without a terminal, how many progress lines a whole render writes.
PLAIN_PROGRESS_LINES = 10


def seconds_list(text):
    try:
        return [float(part) for part in text.split(",")]
    except ValueError:
        raise argparse.ArgumentTypeError(f"«{text}» no es una lista de segundos, por ejemplo 1,2.5,4") from None


def sample_count(text):
    if not text.isdigit() or int(text) < 1:
        raise argparse.ArgumentTypeError(f"«{text}» no es un entero mayor que cero")
    return int(text)


def build_parser():
    parser = argparse.ArgumentParser(prog="reel_3d.py", description=DESCRIPTION, allow_abbrev=False,
                                     epilog="Códigos de salida: 0 bien, 1 falló, 2 uso incorrecto, 130 cancelado.")
    parser.add_argument("--version", action="version", version=f"{PROGRAM} {VERSION}")
    commands = parser.add_subparsers(dest="command", required=True)
    new = commands.add_parser("new", help="crea un proyecto con una película de ejemplo", allow_abbrev=False)
    new.add_argument("folder", help="carpeta nueva del proyecto")
    stills = commands.add_parser("stills", help="dibuja cuadros sueltos en PNG para revisar", allow_abbrev=False)
    stills.add_argument("folder", help="carpeta del proyecto")
    stills.add_argument("--at", type=seconds_list, required=True, metavar="SEGUNDOS", help="instantes separados por comas, por ejemplo 1,2.5,4")
    stills.add_argument("-o", "--output", help="carpeta de los PNG (por defecto, stills/ en el proyecto)")
    render = commands.add_parser("render", help="exporta el MP4 con su sonido", allow_abbrev=False)
    render.add_argument("folder", help="carpeta del proyecto")
    render.add_argument("-o", "--output", required=True, help="ruta del MP4")
    render.add_argument("-f", "--force", action="store_true", help="reemplaza el MP4 si ya existe")
    for command in (stills, render):
        command.add_argument("--samples", type=sample_count, default=rendering.SAMPLES,
                             help=f"muestras por cuadro: más da un desenfoque más limpio (por defecto {rendering.SAMPLES}; 8 para una prueba rápida)")
    return parser


def progress_reporter(console, spinner):
    """Follows the frames in the spinner; without a terminal, only a few lines."""
    started, told = time.monotonic(), 0

    def report(done, total):
        nonlocal told
        if console.color:
            left = (time.monotonic() - started) / done * (total - done)
            spinner.update(f"Cuadro {done} de {total} · faltan {left:.0f} s")
        elif total > PLAIN_PROGRESS_LINES and done * PLAIN_PROGRESS_LINES // total > told:
            told = done * PLAIN_PROGRESS_LINES // total
            spinner.update(f"Cuadro {done} de {total}")
    return report


def draw(console, action, *arguments):
    started = time.monotonic()
    with console.spinner("Dibujando") as spinner:
        result = action(*arguments, on_progress=progress_reporter(console, spinner))
    return result, time.monotonic() - started


def warn_about_software(console, renderer):
    if renderer.software:
        console.status("warn", "Se dibujó por software, sin la placa de video", "la imagen es la misma, pero tarda mucho más")


def run(console, options, parser):
    if options.command == "new":
        folder = projects.create(options.folder)
        console.summary("ok", "Proyecto creado", [f"Editá {folder / projects.MOVIE} y {folder / projects.SETTINGS}"])
        print(folder)
        return 0
    project = projects.load(options.folder)
    if options.command == "stills":
        (paths, renderer), elapsed = draw(console, rendering.stills, project, options.at, options.output or project.folder / "stills", options.samples)
        warn_about_software(console, renderer)
        console.summary("ok", f"{len(paths)} cuadros en {elapsed:.0f} s", [f"Placa: {renderer.gpu}"])
        print(*paths, sep="\n")
        return 0
    output = Path(options.output).expanduser().resolve()
    if output.suffix.lower() != ".mp4":
        parser.error(f"--output tiene que terminar en .mp4 y es {output.name}")
    if output.exists() and not options.force:
        parser.error(f"{output} ya existe: elegí otro nombre o pasá --force para reemplazarlo")
    renderer, elapsed = draw(console, rendering.video, project, output, options.samples)
    warn_about_software(console, renderer)
    frames = round(project.duration * rendering.FPS)
    console.summary("ok", f"Video listo en {elapsed:.0f} s", [f"{frames} cuadros, {elapsed / frames * 1000:.0f} ms cada uno", f"Placa: {renderer.gpu}"])
    print(output)
    return 0


def main(argv):
    parser = build_parser()
    options = parser.parse_args(argv)
    console = console_ui.Console()
    console.header(PROGRAM, VERSION, DESCRIPTION)
    try:
        return run(console, options, parser)
    except (projects.ProjectError, rendering.RenderError, SoundtrackError) as error:
        console.summary("error", str(error))
        return EXIT_FAILED
    except KeyboardInterrupt:
        console.summary("warn", "Cancelado", ["No quedó ningún video a medias."])
        return EXIT_CANCELLED


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
