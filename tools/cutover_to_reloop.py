"""Cambio en vivo de Felia a Reloop (30/11/2026): lo que git no mueve, una sola vez, en la compu de Guido.

Se corre en el checkout principal DESPUÉS de mergear la rama del renombre, con Felia apagada:

  python tools/cutover_to_reloop.py --dry-run    muestra qué haría en cada paso, sin tocar nada
  python tools/cutover_to_reloop.py              lo hace

  [1/5] Felia apagada   frena si quedó prendido algo de Felia (el servidor, la puerta del celu, Claude atento) y da el
                        comando exacto para apagarlo.
  [2/5] El kit          pasa lo que git no mueve de felia/ a reloop/ (datos, respaldos, almacén de desarrollo, claves,
                        node_modules, logs) y Claude atento de ~/.config/felia-atento a ~/.config/reloop-atento, con el
                        mismo paso que corre reloop.py start en otra compu (tools/folder_migration.py). felia/dist se
                        borra: reloop.py lo vuelve a compilar al prender.
  [3/5] Skills          pone las preparadas (--prepared, con su MANIFEST.json) en ~/.claude/skills, con feedback-felia
                        convertida en feedback-reloop, y en instalador/skills de la carpeta de trabajo.
  [4/5] Afuera del kit  los «Abrir Felia en …» de la carpeta de trabajo (y lo demás del MANIFEST), y
                        ~/.claude/settings.json y ~/.claude/CLAUDE.md si nombran a Felia.
  [5/5] Resumen         qué quedó, dónde está el respaldo y el comando para prender Reloop.

Lo que reemplaza queda antes en <kit>/backups/reloop-cutover-<fecha>/. Correrlo de nuevo no hace nada que ya esté hecho.
La propuesta para ~/system-config (la skill de Hermes) solo se muestra: ese repo se cambia a mano.

Salida: 0 listo (o --dry-run sin problemas), 1 algo lo frenó (Felia prendida, un archivo en las dos carpetas, falta la
carpeta preparada o falló una copia), 2 opciones mal escritas.
"""
import argparse
import datetime
import filecmp
import json
import os
import re
import shutil
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import console_ui  # noqa: E402
import ff  # noqa: E402
import folder_migration  # noqa: E402

STEPS = 5
DEFAULT_PREPARED = os.path.join(os.path.expanduser("~"), "reloop-cutover")
MANIFEST_FILE = "MANIFEST.json"
START_COMMAND = "python tools/reloop.py open"
OLD_STOP_COMMAND = "python tools/felia.py stop"   # only while the rename is not merged yet: after it, felia.py is gone
BACKUP_PREFIX = "reloop-cutover-"
CLAUDE_FILES = ("settings.json", "CLAUDE.md")     # in ~/.claude: replaced only if they name Felia
BRAND_PATTERN = re.compile("felia", re.IGNORECASE)
BRAND_CASES = {"FELIA": "RELOOP", "Felia": "Reloop", "felia": "reloop"}


class CutoverError(Exception):
    """Something stops the switch. The message says what and how to go on."""


class Cutover:
    """The switch on one computer: `kit`, `home` (where ~/.claude and ~/.config are), the work folder and the prepared
    folder. With `dry_run` every step only says what it would do."""

    def __init__(self, options, console):
        self.kit, self.home = os.path.abspath(options.kit), os.path.abspath(options.home)
        self.prepared, self.work_folder = os.path.abspath(options.prepared), options.work_folder
        self.ports, self.dry_run, self.console = (options.server_port, options.phone_port), options.dry_run, console
        self.backup_dir = os.path.join(self.kit, "backups", BACKUP_PREFIX + datetime.datetime.now().strftime("%Y%m%d-%H%M%S"))
        self.problems, self.changes, self.pending = [], 0, []
        self.manifest = None

    # ---------------------------------------------------------------- helpers
    def shown(self, path):
        """A path as the person reads it: relative to the kit, ~/… for the home folder, «<work folder>/…» for the work
        folder, else as is."""
        roots = [(self.kit, ""), (self.home, "~/")]
        if self.work_folder:
            roots.insert(0, (self.work_folder, os.path.basename(os.path.normpath(self.work_folder)) + "/"))
        for root, prefix in roots:
            try:
                relative = os.path.relpath(path, root)
            except ValueError:   # another drive on Windows
                continue
            if not relative.startswith(".."):
                return prefix + relative.replace(os.sep, "/")
        return path

    def locations(self):
        config = os.path.join(self.home, ".config")
        return folder_migration.Locations(self.kit, watcher_dir=os.path.join(config, "reloop-atento"),
                                          legacy_watcher_dir=os.path.join(config, "felia-atento"), ports=self.ports)

    def back_up(self, path, group, move):
        """Keeps `path` in the backup folder (moved or copied) before it is replaced."""
        target = os.path.join(self.backup_dir, group, os.path.basename(path))
        os.makedirs(os.path.dirname(target), exist_ok=True)
        if move:
            shutil.move(path, target)
        elif os.path.isdir(path):
            shutil.copytree(path, target)
        else:
            shutil.copy2(path, target)

    def changed(self, text, detail=""):
        self.changes += 1
        self.console.status("changed", ("Haría: " if self.dry_run else "") + text, detail)

    def load_manifest(self):
        path = os.path.join(self.prepared, MANIFEST_FILE)
        try:
            with open(path, encoding="utf-8") as handle:
                manifest = json.load(handle)
        except (OSError, ValueError) as error:
            raise CutoverError(f"No puedo leer {path} ({error}). Es la carpeta que preparó el renombre, con las skills nuevas: "
                               f"pasala con --prepared <carpeta> (por defecto {DEFAULT_PREPARED}).") from error
        for key in ("skills", "renamed_skills", "instalador_skills", "work_folder_files"):
            if key not in manifest:
                raise CutoverError(f"{path} no tiene «{key}»: la carpeta preparada está incompleta.")
        self.manifest = manifest

    # ---------------------------------------------------------------- [1/5]
    def check_felia_is_off(self):
        self.console.step(1, STEPS, "Felia apagada")
        running = folder_migration.still_running(self.locations())
        if not running:
            self.console.status("ok", "No queda nada de Felia prendido")
            return
        for item in running:
            self.console.status("error", item)
        message = ("Quedó prendido algo de Felia: si se mudan sus archivos con eso andando, se rompe. "
                   f"Si todavía no mergeaste la rama, apagala con: {OLD_STOP_COMMAND}. Con la rama ya mergeada, usá los "
                   "comandos de arriba. Después volvé a correr este script.")
        if not self.dry_run:
            raise CutoverError(message)
        self.problems.append(message)

    # ---------------------------------------------------------------- [2/5]
    def move_the_kit(self):
        self.console.step(2, STEPS, "El kit: felia/ → reloop/ y Claude atento")
        locations = self.locations()
        plans, conflicts = folder_migration.plan(locations)
        if conflicts:
            for conflict in conflicts:
                self.console.status("error", f"En las dos carpetas: {conflict}")
            message = "Hay archivos en la carpeta vieja y en la nueva a la vez: decidí cuál conservás y volvé a correrlo."
            if not self.dry_run:
                raise CutoverError(message)
            self.problems.append(message)
            return
        if not plans:
            self.console.status("skip", "Nada que mover: felia/ ya no está en el kit")
            return
        if not self.dry_run:
            try:
                result = folder_migration.migrate(locations)
            except folder_migration.FolderMigrationError as error:
                raise CutoverError(str(error)) from error
            moves, deletions, converted = result.moved, result.deleted, result.converted_sources
        else:
            moves = [move for _, _, plan_moves, _ in plans for move in plan_moves]
            deletions = [path for _, _, _, plan_deletions in plans for path in plan_deletions]
            config = os.path.join(locations.legacy_watcher_dir if os.path.isdir(locations.legacy_watcher_dir) else locations.watcher_dir,
                                  folder_migration.WATCHER_CONFIG_FILE)
            converted = len(folder_migration.legacy_sources(folder_migration.read_json(config)))
        for old, new in moves:
            self.changed(f"{self.shown(old)} → {self.shown(new)}")
        for path in deletions:
            self.console.status("changed", ("Borraría: " if self.dry_run else "Borré: ") + self.shown(path), "se vuelve a armar solo")
            self.changes += 1
        if converted:
            self.changed(f"Claude atento: {converted} fuente(s) con la dirección en «url» (era «felia»)")

    # ---------------------------------------------------------------- [3/5]
    def apply_skills(self):
        self.console.step(3, STEPS, "Skills")
        renamed = self.manifest["renamed_skills"]
        self.apply_skill_folders(os.path.join(self.home, ".claude", "skills"), os.path.join(self.prepared, "skills"),
                                 self.manifest["skills"], renamed, "skills")
        installer = os.path.join(self.work_folder, "instalador", "skills") if self.work_folder else None
        if installer and os.path.isdir(installer):
            self.apply_skill_folders(installer, os.path.join(self.prepared, "instalador-skills"),
                                     self.manifest["instalador_skills"], renamed, "instalador-skills")
        else:
            self.console.status("skip", "No hay instalador/skills en la carpeta de trabajo")

    def apply_skill_folders(self, skills_dir, prepared_dir, names, renamed, group):
        for name in names:
            source, target = os.path.join(prepared_dir, name), os.path.join(skills_dir, name)
            if not os.path.isdir(source):
                raise CutoverError(f"Falta {source}: el MANIFEST.json la nombra pero no está en la carpeta preparada.")
            for old_name in (old for old, new in renamed.items() if new == name):
                old_path = os.path.join(skills_dir, old_name)
                if os.path.isdir(old_path):
                    if not self.dry_run:
                        self.back_up(old_path, group, move=True)
                    self.changed(f"{self.shown(old_path)} → {name}", "la vieja queda en el respaldo")
            if os.path.isdir(target) and same_tree(source, target):
                self.console.status("skip", f"{self.shown(target)} ya está al día")
                continue
            if os.path.islink(target) or folder_migration.is_junction(target):
                self.console.status("warn", f"{self.shown(target)} es un link (lo maneja otro repo): no la toqué")
                self.pending.append(f"{self.shown(target)}: es un link, actualizala donde vive")
                continue
            if not self.dry_run:
                if os.path.isdir(target):
                    self.back_up(target, group, move=True)
                shutil.copytree(source, target)
            self.changed(f"{self.shown(target)}", "versión con Reloop")

    # ---------------------------------------------------------------- [4/5]
    def apply_outside_files(self):
        self.console.step(4, STEPS, "Afuera del kit")
        if self.work_folder and os.path.isdir(self.work_folder):
            for old_name, new_name in self.manifest["work_folder_files"].items():
                self.apply_work_folder_file(old_name, new_name)
        else:
            self.console.status("skip", "No encontré la carpeta de trabajo (--work-folder)")
        for name in CLAUDE_FILES:
            self.apply_claude_file(os.path.join(self.home, ".claude", name))
        for relative in self.manifest.get("system_config_proposal", []):
            proposal = os.path.join(self.prepared, "system-config", *relative.split("/"))
            self.console.status("warn", f"~/system-config/{relative}: propuesta en {proposal}", "no la apliqué: se cambia a mano")
            self.pending.append(f"~/system-config/{relative} (propuesta en {proposal})")

    def apply_work_folder_file(self, old_name, new_name):
        source = os.path.join(self.prepared, "work-folder", new_name)
        old_path, new_path = os.path.join(self.work_folder, old_name), os.path.join(self.work_folder, new_name)
        if not os.path.isfile(source):
            raise CutoverError(f"Falta {source}: el MANIFEST.json lo nombra pero no está en la carpeta preparada.")
        current = old_path if os.path.isfile(old_path) else new_path if os.path.isfile(new_path) else None
        if current is None:
            self.console.status("skip", f"{old_name}: no está en la carpeta de trabajo")
            return
        same_name = os.path.normcase(old_path) == os.path.normcase(new_path)
        if (os.path.isfile(new_path) and filecmp.cmp(source, new_path, shallow=False)
                and (same_name or not os.path.exists(old_path))):
            self.console.status("skip", f"{new_name} ya está al día")
            return
        if not self.dry_run:
            self.back_up(current, "work-folder", move=False)
            shutil.copy2(source, new_path)
            if os.path.exists(old_path) and os.path.normcase(old_path) != os.path.normcase(new_path):
                os.remove(old_path)
        self.changed(f"{old_name} → {new_name}" if old_name != new_name else new_name, "en la carpeta de trabajo")

    def apply_claude_file(self, path):
        try:
            with open(path, encoding="utf-8", newline="") as handle:
                text = handle.read()
        except FileNotFoundError:
            self.console.status("skip", f"{self.shown(path)} no existe")
            return
        if not BRAND_PATTERN.search(text):
            self.console.status("skip", f"{self.shown(path)} no nombra a Felia")
            return
        if not self.dry_run:
            self.back_up(path, "claude", move=False)
            with open(path, "w", encoding="utf-8", newline="") as handle:
                handle.write(BRAND_PATTERN.sub(lambda match: BRAND_CASES.get(match.group(0), "Reloop"), text))
        self.changed(f"{self.shown(path)}", "Felia → Reloop")

    # ---------------------------------------------------------------- [5/5]
    def summarize(self):
        self.console.step(5, STEPS, "Resumen")
        lines = []
        if self.dry_run:
            lines.append(f"Es lo que haría ({self.changes} cambio(s)). Para hacerlo: python tools/cutover_to_reloop.py")
        else:
            lines.append(f"{self.changes} cambio(s).")
            if os.path.isdir(self.backup_dir):
                lines.append(f"Lo que reemplacé quedó en {self.backup_dir}")
        lines += [f"Pendiente: {item}" for item in self.pending]
        lines.append(f"Para prender Reloop: {START_COMMAND}")
        if self.problems:
            self.console.summary("error", "Esto lo frenaría:", self.problems + lines)
            return 1
        self.console.summary("ok", "Felia ya es Reloop" if not self.dry_run else "Así quedaría", lines)
        return 0

    def run(self):
        self.load_manifest()
        self.check_felia_is_off()
        self.move_the_kit()
        self.apply_skills()
        self.apply_outside_files()
        return self.summarize()


def same_tree(first, second):
    """The two folders have the same files with the same bytes."""
    comparison = filecmp.dircmp(first, second)
    if comparison.left_only or comparison.right_only or comparison.funny_files:
        return False
    _, mismatch, errors = filecmp.cmpfiles(first, second, comparison.common_files, shallow=False)
    if mismatch or errors:
        return False
    return all(same_tree(os.path.join(first, name), os.path.join(second, name)) for name in comparison.common_dirs)


def default_work_folder(kit):
    """The work folder the kit was installed for (the `kit=` line of <kit>/.instalado), or None."""
    try:
        with open(os.path.join(kit, ".instalado"), encoding="utf-8") as handle:
            for line in handle:
                if line.startswith("kit="):
                    return line.strip()[len("kit="):] or None
    except OSError:
        return None
    return None


def build_parser():
    parser = argparse.ArgumentParser(prog="cutover_to_reloop.py", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--dry-run", action="store_true", help="muestra qué haría en cada paso, sin tocar nada")
    parser.add_argument("--kit", default=ff.KIT_DIR, help=f"la carpeta del kit (por defecto {ff.KIT_DIR})")
    parser.add_argument("--home", default=os.path.expanduser("~"), help="dónde están .claude y .config (por defecto tu carpeta personal)")
    parser.add_argument("--prepared", default=DEFAULT_PREPARED, help=f"la carpeta preparada, con su {MANIFEST_FILE} (por defecto {DEFAULT_PREPARED})")
    parser.add_argument("--work-folder", help="la carpeta de trabajo (por defecto la de <kit>/.instalado)")
    parser.add_argument("--server-port", type=int, default=folder_migration.SERVER_PORT, help=argparse.SUPPRESS)
    parser.add_argument("--phone-port", type=int, default=folder_migration.PHONE_PORT, help=argparse.SUPPRESS)
    return parser


def main(argv):
    options = build_parser().parse_args(argv)
    options.work_folder = options.work_folder or default_work_folder(options.kit)
    console = console_ui.Console()
    console.header("Felia → Reloop", "30/11/2026", "Cambio en vivo" + (" · solo mirar (--dry-run)" if options.dry_run else ""))
    cutover = Cutover(options, console)
    try:
        return cutover.run()
    except CutoverError as error:
        console.summary("error", "No seguí", [str(error)] + ([f"Lo que ya reemplacé quedó en {cutover.backup_dir}"]
                                                              if os.path.isdir(cutover.backup_dir) else []))
        return 1
    except OSError as error:
        console.summary("error", f"cutover_to_reloop: falló una copia o un movimiento ({error})",
                        [f"Lo que ya reemplacé quedó en {cutover.backup_dir}" if os.path.isdir(cutover.backup_dir) else "No había reemplazado nada.",
                         "Corregilo y volvé a correrlo: lo hecho no se repite."])
        return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
