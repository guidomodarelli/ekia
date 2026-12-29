"""The kit's commands and flags are in English and the old Spanish names no longer exist (no aliases).

The skills, Slate's hooks and Reloop's texts call these commands by name: if one is renamed, they have to change with it.
Run with the kit's Python, from tools/: ../python/Scripts/python.exe -m pytest
"""
import os
import subprocess
import sys
import unittest

TOOLS_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# script → (subcommands its help lists, an old command line that must fail)
COMMANDS = {
    "reloop.py": (["open", "start", "build", "stop", "upload", "forecast", "evaluate", "list", "feedback", "reply", "resolve", "wait", "skills", "phone",
                  "trash", "restore", "backup", "sandbox", "pauses"], ["abrir"]),
    "scale.py": (["upload", "assemble", "delete", "sheet", "helper", "show", "request", "render", "queue", "job", "cut", "make",
                  "claim", "join", "projects", "trimmed", "download"], ["hacer", "tablero", "1"]),
    "studio.py": (["new", "version", "show", "start", "list", "download", "backgrounds"], ["nueva", "config.json"]),
    "preproduction.py": (["pace", "save", "list", "show", "hook", "style", "save-style", "show-style", "recorded", "open", "delete",
                          "pending-chats", "reply", "protected", "batch"],
                         ["guardar", "guion.json"]),
    "ideas.py": (["add", "list", "show", "status", "edit", "organize", "pending-chats", "reply", "merge", "delete",
                  "open"],
                 ["agregar"]),
    "slides.py": (["frames", "build"], ["armar", "config.json"]),
    "watcher.py": (["install", "uninstall", "status", "authorize", "is-authorized", "check", "run"], ["estado"]),
    "update.py": (["check", "postpone", "install", "apply"], ["revisar"]),
    "backup.py": (["create", "list"], ["hacer"]),
    "reel_3d.py": (["new", "stills", "render"], ["nuevo"]),
}


def run_tool(script, *args):
    """Runs a kit script with the kit's Python, without touching Reloop; returns (exit code, stdout + stderr)."""
    result = subprocess.run([sys.executable, os.path.join(TOOLS_DIR, script), *args], capture_output=True, text=True,
                            encoding="utf-8", errors="replace", cwd=TOOLS_DIR, timeout=60)
    return result.returncode, result.stdout + result.stderr


class CommandNamesTests(unittest.TestCase):
    @unittest.skipUnless(hasattr(os, "openpty"), "La prueba usa una pseudoterminal.")
    def test_learning_help_uses_only_the_terminal_colors_and_width(self):
        for forced, palette, expected in (("0", "truecolor", ""), ("1", "", "34"), ("1", "truecolor", "38;2;")):
            with self.subTest(forced=forced, palette=palette):
                environment = dict(os.environ, COLUMNS="160", TERM="xterm", COLORTERM=palette, FORCE_COLOR=forced,
                                   Reloop_AGENT="0", CI="false", PYTHONIOENCODING="utf-8")
                environment.pop("NO_COLOR", None)
                reader, writer = os.openpty()
                with os.fdopen(reader, "rb") as terminal, os.fdopen(writer, "wb") as output:
                    os.set_blocking(reader, False)
                    result = subprocess.run([sys.executable, "preproduction.py", "learnings", "--help"], cwd=TOOLS_DIR,
                                            env=environment, stdout=output, stderr=subprocess.PIPE, timeout=10)
                    self.assertEqual(result.returncode, 0, result.stderr)
                    help_text = terminal.read1(8192).decode()
                self.assertIn("--profile", help_text)
                if expected:
                    self.assertIn(f"\033[{expected}", help_text)
                else:
                    self.assertNotIn("\033", help_text)
                    self.assertLessEqual(max(map(len, help_text.splitlines())), 80)

    def test_each_help_lists_the_english_subcommands(self):
        for script, (subcommands, _) in COMMANDS.items():
            with self.subTest(script=script):
                code, output = run_tool(script, "--help")
                self.assertEqual(code, 0, output)
                for subcommand in subcommands:
                    self.assertIn(subcommand, output, f"ERROR: {script} --help no nombra «{subcommand}». POR QUÉ: las skills "
                                                      f"y Slate lo llaman por ese nombre. CÓMO: sumalo al parser de {script}.")

    def test_the_old_spanish_commands_fail_with_a_clear_error(self):
        for script, (_, old_command) in COMMANDS.items():
            with self.subTest(script=script):
                code, output = run_tool(script, *old_command)
                self.assertEqual(code, 2, output)
                self.assertIn("invalid choice", output)

    def test_the_chat_listener_is_gone(self):
        """«Claude atento» is the kit's watcher.py (launched with Reloop): the chat listener «scale.py watch» no longer exists."""
        code, output = run_tool("scale.py", "watch")
        self.assertEqual(code, 2, f"ERROR: «scale.py watch» todavía existe. POR QUÉ: Claude atento lo lanza reloop.py "
                                  f"(watcher.py), sin un chat abierto. CÓMO: borrá el subcomando watch de tools/scale.py. {output}")
        self.assertIn("invalid choice", output)

    def test_the_migrate_command_is_gone(self):
        """The saved data has no schema migration: a rename moves the live data once, with the change that renames it."""
        code, output = run_tool("reloop.py", "migrate", "--help")
        self.assertEqual(code, 2, f"ERROR: el subcomando migrate de reloop.py todavía existe. POR QUÉ: el kit ya no migra "
                                  f"datos entre esquemas ni guarda compatibilidad hacia atrás. CÓMO: borralo del parser de "
                                  f"tools/reloop.py. {output}")
        self.assertIn("invalid choice", output)

    def test_the_old_spanish_flags_fail(self):
        for script, args in (("transcribe.py", ["--salida", "x", "video.mp4"]),
                             ("reloop.py", ["upload", "video.mp4", "--titulo", "Reel"]),
                             ("reloop.py", ["feedback", "abc1234567", "--todos"])):
            with self.subTest(script=script, args=args):
                code, output = run_tool(script, *args)
                self.assertEqual(code, 2, output)

    def test_upload_reads_the_english_flags(self):
        sys.path.insert(0, TOOLS_DIR)
        import reloop
        options = reloop.build_parser().parse_args(["upload", "video.mp4", "--title", "Reel 1", "--folder", "Reels", "--status", "review",
                                                   "--skill", "reel", "--transcript", "video.words.json", "--code", "tienda_v1"])
        self.assertEqual((options.video, options.title, options.folder, options.status, options.skill, options.transcript, options.code),
                         ("video.mp4", "Reel 1", "Reels", "review", "reel", "video.words.json", "tienda_v1"))

    def test_upload_takes_the_pauses_and_pauses_has_list_mark_and_sync(self):
        """`upload --pauses` and `pauses list|mark|sync` (03/12/2026): Slate's skills call them by these names."""
        sys.path.insert(0, TOOLS_DIR)
        import reloop
        parser = reloop.build_parser()
        options = parser.parse_args(["upload", "reel.mp4", "--title", "Reel", "--pauses", "3 Edited/skill", "x.pauses.json"])
        self.assertEqual(options.pauses, ["3 Edited/skill", "x.pauses.json"])
        marked = parser.parse_args(["pauses", "mark", "abc1234567", "p8e9", "shorten", "--author", "claude", "--needs-review",
                                    "--note", "¿piensa?"])
        self.assertEqual((marked.action, marked.video, marked.pause_id, marked.decision, marked.author, marked.needs_review,
                          marked.note), ("mark", "abc1234567", "p8e9", "shorten", "claude", True, "¿piensa?"))
        self.assertEqual(parser.parse_args(["pauses", "list", "abc1234567", "--json"]).json, True)
        self.assertEqual(parser.parse_args(["pauses", "sync"]).videos, [])
        code, output = run_tool("reloop.py", "pauses", "mark", "abc1234567", "p8e9", "borrar", "--author", "claude")
        self.assertEqual(code, 2, output)


if __name__ == "__main__":
    unittest.main()
