"""Local audiovisual direction from the raw recordings to the checked MP4."""
import argparse
from contextlib import nullcontext
import json
from pathlib import Path
import signal
import subprocess
import sys

from console_ui import Console
from director.pipeline import edit
from director.learning import learn
from director.profile_data import GRAPHICS, KINETIC
from director.runtime import local_model
from editorial.geometry import FRAME_SIZES
from reloop import work_folder

EDIT = "edit"
FINISH = "finish"
LEARN = "learn"


class SpanishParser(argparse.ArgumentParser):
    """Keep usage errors on stderr, with no model startup or interactive input."""

    def error(self, message):
        for source, translated in (
            ("the following arguments are required:", "faltan"),
            ("one of the arguments", "elegí una de las opciones"),
            ("is required", "obligatorias"),
            ("not allowed with argument", "no se combina con"),
            ("unrecognized arguments:", "opciones desconocidas"),
            ("expected one argument", "falta el valor"),
            ("invalid choice:", "valor inválido"),
            ("choose from", "elegí entre"),
            ("argument ", "opción "),
        ):
            message = message.replace(source, translated)
        self.exit(2, f"No se pudo iniciar la edición · {message}. Consultá {self.prog} --help.\n")

    def format_help(self):
        return super().format_help().replace("usage:", "Uso:").replace("positional arguments:", "Entradas:").replace(
            "options:", "Opciones:")


def screen_comment(text):
    """The comment of a follower, in the words it was written."""
    if not text.strip():
        raise argparse.ArgumentTypeError("escribí el comentario que se responde")
    return text.strip()


def series_day(text):
    """«8/22» or «8»: the day of the series and, when it is known, how many there are."""
    parts = text.split("/")
    if len(parts) > 2 or not all(part.isascii() and part.isdigit() and int(part) >= 1 for part in parts):
        raise argparse.ArgumentTypeError("usá DÍA o DÍA/TOTAL, por ejemplo 8/22")
    numbers = tuple(int(part) for part in parts)
    if len(numbers) == 2 and numbers[0] > numbers[1]:
        raise argparse.ArgumentTypeError(f"el día {numbers[0]} pasa el total de {numbers[1]}")
    return numbers


def parse(arguments):
    command = arguments.pop(0) if arguments and arguments[0] in (LEARN, FINISH) else EDIT
    parser = SpanishParser(
        prog="auto_edit.py" + ("" if command == EDIT else f" {command}"),
        description={
            EDIT: "Editá una o varias tomas en orden sin pedir aprobaciones intermedias.",
            LEARN: "Aplicá una corrección o una comparación de retención en el perfil elegido.",
            FINISH: "Terminá una edición con las decisiones del borrador, sin volver a elegir las tomas.",
        }[command],
        epilog="Sin preguntas. stdout devuelve JSON y stderr muestra avances. "
               "Códigos de salida · 0 listo, 1 fallo, 2 uso incorrecto, 130 cancelación.",
        add_help=False, allow_abbrev=False)
    parser.add_argument("-h", "--help", action="help", help="mostrá esta ayuda")
    parser.add_argument("--workspace", type=Path, metavar="CARPETA", help="carpeta de trabajo de confianza registrada en el kit")
    if command != FINISH:
        parser.add_argument("--profile", metavar="PERSONA", required=command == LEARN, help="identificador del perfil")
        parser.add_argument("--style", metavar="ESTILO", help="estilo de edición")
    if command == LEARN:
        mode = parser.add_mutually_exclusive_group(required=True)
        mode.add_argument("--feedback", metavar="TEXTO", help="corrección personal para las próximas versiones")
        mode.add_argument("--metrics", type=Path, metavar="JSON", help="archivo de retención de dos variantes comparables")
    elif command == FINISH:
        parser.add_argument("draft_file", metavar="BORRADOR", type=Path, help="ruta al draft.json editado")
        parser.add_argument("--check", action="store_true", help="mostrá qué se ve en cada frase, sin exportar")
    else:
        parser.add_argument("sources", type=Path, metavar="VIDEO", nargs="+", help="grabaciones locales en el orden deseado")
        parser.add_argument("--draft", action="store_true", help="guardá el plan sin exportar. Continuá con auto_edit.py finish")
        parser.add_argument("--output", type=Path, metavar="MP4", help="archivo nuevo. Se elige una versión libre por defecto")
        parser.add_argument("--brief", metavar="TEXTO", help="intención de esta pieza")
        parser.add_argument("--format", choices=FRAME_SIZES, help="orientación de salida. Se usa la primera toma por defecto")
        parser.add_argument("--graphics", choices=GRAPHICS, help="cómo elegir gráficos si querés cambiar la preferencia de esta edición")
        parser.add_argument("--assets", type=Path, metavar="CARPETA", help="fotos y videos locales autorizados para esta edición")
        parser.add_argument("--comment", type=screen_comment, metavar="TEXTO", help="comentario que responde el video, en pantalla al empezar (kinetic)")
        parser.add_argument("--series-day", type=series_day, metavar="DÍA/TOTAL", help="día de la serie, fijo en pantalla, por ejemplo 8/22 (kinetic)")
        parser.epilog += " Para guardar preferencias, usá auto_edit.py learn --help."
    if command != LEARN:
        mode = parser.add_mutually_exclusive_group()
        mode.add_argument("--music", type=Path, metavar="PISTA", help="música local que tengas autorización para usar")
        mode.add_argument("--no-music", action="store_true", help="conservá la voz y los efectos sin agregar música")
    options = parser.parse_args(arguments)
    options.command = command
    if command == EDIT and (options.comment or options.series_day) and options.style not in (None, KINETIC):
        parser.error("--comment y --series-day necesitan --style kinetic")
    root = options.workspace or work_folder()
    if not root or not Path(root).expanduser().is_dir():
        parser.error("falta la carpeta de trabajo. Indicá --workspace CARPETA")
    options.workspace = Path(root).expanduser().resolve()
    return options


def _learn(options, console):
    try:
        metrics = json.loads(options.metrics.expanduser().read_text(encoding="utf-8")) if options.metrics else None
    except (OSError, ValueError) as error:
        raise ValueError("No pude leer --metrics. Revisá la ruta de la comparación y su formato JSON.") from error
    console.step(1, 1, "Ajustar las próximas ediciones")
    with console.spinner("Comparando métricas" if options.metrics else "Interpretando la corrección") as spinner:
        with (nullcontext() if options.metrics else local_model(progress=spinner.update)) as model:
            result = learn(model, options.workspace, options.profile, options.style, feedback=options.feedback, metrics=metrics)
    console.summary("ok", result["reason"], [f"{result['profile']} · {result['style']}"])
    return result


def _terminate(signum, frame):
    raise SystemExit(128 + signum)


def main(arguments):
    options = parse(list(arguments))
    console = Console()
    try:
        console.header("EKIA", "", "Dirección audiovisual")
        if options.command == LEARN:
            result = _learn(options, console)
        else:
            result = edit(options, console)
        print(json.dumps(result, ensure_ascii=False, allow_nan=False))
        return 0
    except KeyboardInterrupt:
        console.summary("warn", "Se canceló la edición. Los originales se conservan.")
        return 130
    except SystemExit as error:
        if error.code != 128 + signal.SIGTERM:
            raise
        console.summary("warn", "Se interrumpió la edición. La carpeta privada conserva el avance.")
        return error.code
    except subprocess.CalledProcessError as error:
        console.summary("error", f"Falló {Path(error.cmd[0]).name} (código {error.returncode}). "
                         "Comprobá las pistas de los archivos y la carpeta de trabajo.")
        return 1
    except (ValueError, OSError, RuntimeError) as error:
        console.summary("error", " ".join(str(error).split()))
        return 1


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, _terminate)
    sys.exit(main(sys.argv[1:]))
