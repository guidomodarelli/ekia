"""Series: varios reels conectados por un tema, uno por día (una objeción de tus clientes por episodio, una pregunta, un
error, un paso de un proceso). Cada episodio se entiende solo. Claude las guarda en Reloop; la persona las ve y las
corrige en la página Series (/series) y de ahí pasa a escribir el guion de cada episodio.

  python series.py save serie.json [--id <id>] [--open]
      Revisa la serie, la guarda en Reloop y dice cuántos episodios tiene. Sin --id crea una serie nueva (sus
      episodios reciben ids propios, aunque el JSON traiga los de otra); con --id reemplaza esa (la serie entera: los
      episodios que no mandes se borran, y los que mandan su «id» lo conservan).
  python series.py list
      Tus series, con cuántos episodios ya tienen guion.
  python series.py show <id> [--json]
      La serie completa, episodio por episodio, con su guion si ya lo tiene. Con --json, solo el JSON (con los id de los
      episodios): para cambiar algo, editalo y guardalo de nuevo con save --id.

serie.json (lo escribe Claude):
{
  "title": "Objeciones de mis clientes",
  "description": "una frase de qué es la serie (opcional)",
  "goal": "qué se busca con la serie: Conseguir 10 clientes (opcional)",
  "deadline": "2027-01-31",
  "startDate": "2026-12-10",
  "episodes": [
    {"topic": "de qué trata el episodio, en una frase", "date": "2026-12-10", "intent": "vender", "shape": "objecion"},
    …
  ]
}
  title: obligatorio, hasta 160 caracteres. description: opcional, hasta 2000.
  goal (opcional, hasta 200) y deadline (opcional, AAAA-MM-DD): la meta real de la persona y hasta cuándo. Se cuenta tal
    cual: si no la dijo, preguntale. El número de cada episodio («Día 8 de 22») sale de su lugar en la lista.
  episodes: de 1 a 100, en el orden en que se publican. Cada episodio se entiende solo, aunque sea parte de la serie.
    topic: obligatorio (hasta 300 caracteres). date: AAAA-MM-DD, opcional.
    intent: para qué es (educar | inspirar | entretener | vender), opcional. shape: el formato, opcional (los mismos
    valores que «forma» de un guion; mirá la lista en preproduction.py). Cualquier formato va con cualquier intención.
  startDate (opcional, no se guarda): los episodios sin «date» reciben uno por día desde esa fecha, según su lugar. Después
    cada fecha se cambia suelta en la página.
  Un texto que pasa su límite no se corta: no se guarda nada y dice cuál es, cuánto tiene y cuánto se admite.
  Un valor fuera de lista frena el guardado y dice cuál va. No inventes datos de la persona: los formatos que piden hechos
  reales (diario, error_propio, dia_en_mi_vida, aprendizajes, haria_diferente, que_hago) se dejan para cuando los cuente.
  Para cambiar una serie que ya existe: «show <id> --json», editá el JSON y «save serie.json --id <id>». Mantené el
  «id» de cada episodio que siga (el guion de un episodio lo recuerda por ese id); un episodio sin «id» es uno nuevo.
  Si el JSON trae «updatedAt» (viene de show --json), Reloop se fija que nadie haya cambiado la serie desde entonces: si la
  persona la corrigió en la página, no la pisa y te dice que la leas de nuevo.
"""
import argparse, datetime, json, os, re, sys, webbrowser

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import reloop
from text_limits import has_text, one_line, paragraphs, too_long
from preproduction import INTENTS, SHAPES   # the lists a script takes: an episode takes the same ones

SERIES_PATH = "/api/series"
# The limits the server applies (reloop/web/src/server/storage/series.ts; a test compares them)
MAX_TITLE_LENGTH = 160
MAX_DESCRIPTION_LENGTH = 2000
MAX_GOAL_LENGTH = 200
MAX_TOPIC_LENGTH = 300
MAX_EPISODES = 100
ID_PATTERN = re.compile(r"[a-f0-9]{12}")
DAY_PATTERN = re.compile(r"\d{4}-\d{2}-\d{2}")
# What the page and Claude's JSON do not share: those fields are the server's, not the series' content
SERVER_FIELDS = ("id", "createdAt", "updatedAt", "deletedAt")


def link():
    return f"{reloop.BASE}/series"


def is_day(value):
    """True for a real day written AAAA-MM-DD."""
    if not isinstance(value, str) or not DAY_PATTERN.fullmatch(value):
        return False
    try:
        datetime.date.fromisoformat(value)
    except ValueError:
        return False
    return True


def shown(value):
    """A value as the error shows it: text as is, anything else as JSON (the server says it the same way), cut at 40."""
    return (value if isinstance(value, str) else json.dumps(value, ensure_ascii=False))[:40]


def wrong_day(field, value):
    return f"{field} dice «{shown(value)}», que no es una fecha válida; usá AAAA-MM-DD"


def wrong_choice(where, field, value, allowed):
    return f"{where}: «{field}» dice «{shown(value)}», que no es un valor válido; usá uno de estos: {', '.join(allowed)}"


def is_missing(value):
    return value is None or value == ""


def check_episode(position, episode, seen_ids):
    """The errors of one episode (the same words as the server's)."""
    where = f"El episodio {position}"
    if not isinstance(episode, dict):
        return [f"{where} tiene que ser un objeto con «topic» (y, si querés, date, intent y shape)"]
    errors = []
    topic = episode.get("topic")
    if not has_text(topic):
        errors.append(f"{where}: «topic» es obligatorio (de qué trata el episodio, en una frase)")
    else:
        topic_error = too_long(one_line(topic), MAX_TOPIC_LENGTH, f"{where}: el tema")
        if topic_error:
            errors.append(topic_error)
    episode_id = episode.get("id")
    if not is_missing(episode_id):
        if not isinstance(episode_id, str) or not ID_PATTERN.fullmatch(episode_id):
            errors.append(f"{where}: «id» dice «{shown(episode_id)}», que no es un id de episodio (usá el que devuelve "
                          "«series.py show --json» o no lo mandes)")
        elif episode_id in seen_ids:
            errors.append(f"Los episodios {seen_ids[episode_id]} y {position} tienen el mismo id")
        else:
            seen_ids[episode_id] = position
    if not is_missing(episode.get("date")) and not is_day(episode.get("date")):
        errors.append(f"{where}: {wrong_day('«date»', episode.get('date'))}")
    for field, allowed in (("intent", INTENTS), ("shape", SHAPES)):
        value = episode.get(field)
        if not is_missing(value) and not (isinstance(value, str) and value in allowed):
            errors.append(wrong_choice(where, field, value, allowed))
    return errors


def check_series(data):
    """What must be fixed before saving: a list of errors (empty when it is fine). Takes any JSON value."""
    if not isinstance(data, dict):
        return ['Mandá la serie como un objeto JSON: {"title": "…", "episodes": [{"topic": "…"}]}.']
    errors = []
    description = data.get("description")
    if not has_text(data.get("title")):
        errors.append("«title» es obligatorio (el nombre de la serie, en pocas palabras)")
    else:
        title_error = too_long(one_line(data["title"]), MAX_TITLE_LENGTH, "El título")
        if title_error:
            errors.append(title_error)
    if not is_missing(description) and not isinstance(description, str):
        errors.append("«description» tiene que ser un texto")
    elif description:
        description_error = too_long(paragraphs(description), MAX_DESCRIPTION_LENGTH, "La descripción")
        if description_error:
            errors.append(description_error)
    goal = data.get("goal")
    if goal is not None and not isinstance(goal, str):
        errors.append("«goal» tiene que ser un texto")
    elif goal:
        goal_error = too_long(one_line(goal), MAX_GOAL_LENGTH, "La meta")
        if goal_error:
            errors.append(goal_error)
    if not is_missing(data.get("deadline")) and not is_day(data.get("deadline")):
        errors.append(wrong_day("«deadline»", data.get("deadline")))
    if not is_missing(data.get("startDate")) and not is_day(data.get("startDate")):
        errors.append(wrong_day("«startDate»", data.get("startDate")))
    episodes = data.get("episodes")
    if not isinstance(episodes, list):
        errors.append("«episodes» tiene que ser una lista de episodios")
    elif not episodes:
        errors.append("La serie necesita al menos un episodio")
    elif len(episodes) > MAX_EPISODES:
        errors.append(f"La serie tiene {len(episodes)} episodios: se admiten hasta {MAX_EPISODES} episodios, partila en dos series")
    else:
        seen_ids = {}
        for position, episode in enumerate(episodes, 1):
            errors.extend(check_episode(position, episode, seen_ids))
    return errors


def body_to_send(data, replacing):
    """What goes to Reloop: the series without the fields it keeps itself. Replacing one, the `updatedAt` it was read
    with goes as the version it starts from (Reloop refuses with 409 if the series changed since)."""
    sent = {field: value for field, value in data.items() if field not in SERVER_FIELDS}
    if replacing and "baseUpdatedAt" not in sent and isinstance(data.get("updatedAt"), str):
        sent["baseUpdatedAt"] = data["updatedAt"]
    return sent


def read_json(path):
    try:
        with open(path, encoding="utf-8") as file:
            return json.load(file)
    except FileNotFoundError:
        sys.exit(f"No encuentro «{path}»")
    except json.JSONDecodeError as json_error:
        sys.exit(f"«{path}» no es un JSON válido: {json_error}")


def intent_and_shape(episode):
    intent, shape = INTENTS.get(episode.get("intent")), SHAPES.get(episode.get("shape"))
    return " · ".join(part for part in (intent, shape) if part) or "sin intención ni formato"


def script_note(scripts):
    return ", ".join(f"guion {script['id']} ({script.get('estado')})"
                     for script in scripts) or "sin guion"


def episode_line(position, episode, scripts):
    """One episode on one line: its place, day, decisions, topic and script."""
    return (f"{position:2d}. {episode.get('date') or 'sin fecha'}  [{intent_and_shape(episode)}]  {episode['topic']}  "
            f"({script_note(scripts)})  id {episode['id']}")


def goal_line(series):
    """The goal of the series and until when, or "" when it has none."""
    if not series.get("goal"):
        return ""
    return f"Meta: {series['goal']}" + (f" (hasta el {series['deadline']})" if series.get("deadline") else "")


def scripts_by_episode(scripts):
    grouped = {}
    for script in scripts:
        if script.get("episodio_id"):
            grouped.setdefault(script["episodio_id"], []).append(script)
    return grouped


def all_scripts():
    return reloop.request("GET", "/api/preproduction").get("guiones") or []


def series_line(series, scripts):
    with_script = len({script["episodio_id"] for script in scripts if script.get("episodio_id")}
                      & {episode["id"] for episode in series["episodes"]})
    return f"  {series['id']}  {len(series['episodes'])} episodios · {with_script} de {len(series['episodes'])} episodios con guion  ·  {series['title']}"


def find(series_id):
    """The series with that id, or exits saying it is not there (the same words as Reloop's 404)."""
    if not ID_PATTERN.fullmatch(series_id):
        sys.exit(f"✗ El id de la serie tiene que ser como aaaaaaaaaaaa (12 letras y números): {shown(series_id)}. "
                 "Mirá las que hay con: python series.py list")
    return reloop.request("GET", f"{SERIES_PATH}/{series_id}")


def save(path, series_id=None, open_browser=False):
    data = read_json(path)
    errors = check_series(data)
    if series_id is not None and not ID_PATTERN.fullmatch(series_id):
        errors.append(f"el id de la serie tiene que ser como aaaaaaaaaaaa (12 letras y números), no «{shown(series_id)}»")
    if errors:
        sys.exit("✗ No lo guardé: " + "; ".join(errors) + ".")
    reloop.ensure_running()
    sent = body_to_send(data, replacing=series_id is not None)
    saved = (reloop.request("PUT", f"{SERIES_PATH}/{series_id}", sent) if series_id
             else reloop.request("POST", SERIES_PATH, sent))
    dated = [episode["date"] for episode in saved["episodes"] if episode["date"]]
    days = f" · del {min(dated)} al {max(dated)}" if dated else ""
    print(f"✔ Serie guardada: «{saved['title']}» · {len(saved['episodes'])} episodios{days}")
    print(f"ID {saved['id']}")
    print(f"LINK {link()}")
    if open_browser:
        webbrowser.open(link())


def list_all():
    reloop.ensure_running()
    listed = reloop.request("GET", SERIES_PATH)["series"]
    scripts = all_scripts()
    print(f"Series ({len(listed)}):")
    for series in listed:
        print(series_line(series, scripts))
    print(f"\nLas ves y las corregís en {link()}")


def show(series_id, only_json=False):
    reloop.ensure_running()
    series = find(series_id)
    if only_json:
        print(json.dumps(series, ensure_ascii=False, indent=1))
        return
    by_episode = scripts_by_episode(all_scripts())
    print(f"# {series['title']}  ({len(series['episodes'])} episodios)")
    if series["description"]:
        print(series["description"])
    if goal_line(series):
        print(goal_line(series))
    print()
    for position, episode in enumerate(series["episodes"], 1):
        print(episode_line(position, episode, by_episode.get(episode["id"], [])))
    print("\n" + json.dumps(series, ensure_ascii=False, indent=1))


def build_parser():
    parser = argparse.ArgumentParser(prog="series.py", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = parser.add_subparsers(dest="command", required=True, metavar="COMANDO")
    command = commands.add_parser("save", help="guarda una serie")
    command.add_argument("path", help="el serie.json")
    command.add_argument("--id", help="reemplaza esa serie (sin --id se crea una nueva)")
    command.add_argument("--open", action="store_true", help="abre la página Series")
    commands.add_parser("list", help="tus series")
    command = commands.add_parser("show", help="una serie completa")
    command.add_argument("id")
    command.add_argument("--json", action="store_true", help="solo el JSON, para editarlo y guardarlo de nuevo")
    return parser


def main(argv=None):
    args = build_parser().parse_args(argv)
    if args.command == "save":
        save(args.path, args.id, args.open)
    elif args.command == "list":
        list_all()
    elif args.command == "show":
        show(args.id, args.json)


if __name__ == "__main__":
    main()
