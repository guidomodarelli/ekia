"""Console helpers for the kit's commands: palette, symbols, header card, steps, spinner and a small arrow-key menu.

Everything visual lives here so command logic never builds escape codes. Output degrades to plain text when stderr is
not a terminal, when NO_COLOR or TERM=dumb is set, under CI, or when an agent (Claude Code, Codex) runs the command.
"""
import argparse
import os
import re
import shutil
import sys
import threading
import time

# ---- character of the kit: Reloop's ink and warm paper, with one indigo accent (the same blue as the library) ----
ACCENT = "38;2;42;63;216"
OK = "38;2;34;160;94"
WARN = "38;2;214;142;24"
ERROR = "38;2;229;72;77"
BASIC_COLORS = {ACCENT: "34", OK: "32", WARN: "33", ERROR: "31"}
DIM = "2"
BOLD = "1"

SYMBOLS = {"ok": "✓", "skip": "·", "changed": "↻", "warn": "!", "error": "✗", "arrow": "›", "pointer": "❯"}
PLAIN_SYMBOLS = {"ok": "+", "skip": ".", "changed": "~", "warn": "!", "error": "x", "arrow": ">", "pointer": ">"}
SPINNER_FRAMES = "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏"
SPINNER_INTERVAL_SECONDS = 0.08
MAX_WIDTH = 80
AGENT_ENV_SIGNALS = ("CLAUDECODE", "CLAUDE_CODE_ENTRYPOINT", "CODEX_SANDBOX", "CODEX_HOME")


def _truthy(value):
    return str(value or "").strip().lower() not in ("", "0", "false", "no")


def is_agent(tool_env_prefix="Reloop"):
    """True under a coding agent. <PREFIX>_AGENT=1 forces it and <PREFIX>_AGENT=0 turns it off."""
    forced = os.environ.get(f"{tool_env_prefix}_AGENT")
    if forced is not None:
        return _truthy(forced)
    return any(os.environ.get(name) for name in AGENT_ENV_SIGNALS)


def is_ci():
    return _truthy(os.environ.get("CI"))


def stream_is_tty(stream):
    try:
        return stream.isatty()
    except (AttributeError, ValueError):
        return False


def supports_color(stream=None):
    """Color and animation only for a person looking at a real terminal."""
    stream = stream or sys.stderr
    if "NO_COLOR" in os.environ or os.environ.get("FORCE_COLOR") == "0":
        return False
    if os.environ.get("TERM") == "dumb" or is_ci() or is_agent():
        return False
    if not stream_is_tty(stream):
        return False
    if os.name == "nt":   # turn on VT processing in the Windows console (no-op elsewhere)
        try:
            import ctypes
            kernel32 = ctypes.windll.kernel32
            handle = kernel32.GetStdHandle(-12)
            mode = ctypes.c_uint32()
            if kernel32.GetConsoleMode(handle, ctypes.byref(mode)):
                kernel32.SetConsoleMode(handle, mode.value | 0x0004)
        except Exception:
            pass
    return True


def can_prompt(no_input=False):
    """A person can answer: stdin and stderr are terminals, no --no-input, no CI, no agent, TERM is not dumb."""
    return (not no_input and stream_is_tty(sys.stdin) and stream_is_tty(sys.stderr) and not is_ci() and not is_agent()
            and os.environ.get("TERM") != "dumb")


class CommandHelp(argparse.HelpFormatter):
    """Let argparse wrap before highlighting headings and options on interactive terminals."""

    def __init__(self, prog):
        self.console = Console(sys.stdout)
        super().__init__(prog, width=max(20, self.console.width() - 2))

    def format_help(self):
        text = super().format_help()
        return re.sub(r"^\S[^\n]*?:|(?<!\w)--?[a-z][\w-]*", lambda match: self.console.paint(
            match.group(), ACCENT, BOLD), text, flags=re.MULTILINE)


class Console:
    """Human-facing output on stderr. Data (if any) goes to stdout from the caller, never through here."""

    def __init__(self, stream=None):
        self.stream = stream or sys.stderr
        self.color = supports_color(self.stream)
        self.symbols = SYMBOLS if self.color or self._unicode_ok() else PLAIN_SYMBOLS

    def _unicode_ok(self):
        encoding = (getattr(self.stream, "encoding", "") or "").lower()
        return "utf" in encoding

    def paint(self, text, *codes):
        if not self.color or not codes:
            return text
        if os.environ.get("COLORTERM", "").lower() not in ("truecolor", "24bit"):
            codes = [BASIC_COLORS.get(code, code) for code in codes]
        return f"\033[{';'.join(codes)}m{text}\033[0m"

    def width(self):
        return min(MAX_WIDTH, shutil.get_terminal_size((MAX_WIDTH, 24)).columns)

    def write(self, text=""):
        self.stream.write(text + "\n")
        self.stream.flush()

    def header(self, name, version, description):
        """The run's opening card: name, version on the right, a divider and one line of what it does."""
        if not self.color:
            self.write(f"{name} {version} · {description}")
            return
        inner = max(len(name) + len(version) + 4, len(description) + 2, 40)
        inner = min(inner, self.width() - 2)
        title = f" {self.paint(name, ACCENT, BOLD)}{' ' * (inner - len(name) - len(version) - 2)}{self.paint(version, DIM)} "
        self.write(self.paint("╭" + "─" * inner + "╮", DIM))
        self.write(self.paint("│", DIM) + title + self.paint("│", DIM))
        self.write(self.paint("├" + "─" * inner + "┤", DIM))
        self.write(self.paint("│", DIM) + f" {description}".ljust(inner) + self.paint("│", DIM))
        self.write(self.paint("╰" + "─" * inner + "╯", DIM))

    def step(self, number, total, title):
        self.write(f"{self.paint(f'[{number}/{total}]', ACCENT, BOLD)} {self.paint(title, ACCENT)}")

    def status(self, kind, text, detail=""):
        """One state line: symbol + word always; color only reinforces it."""
        code = {"ok": OK, "changed": ACCENT, "warn": WARN, "error": ERROR, "skip": DIM}[kind]
        tail = f"  {self.paint(detail, DIM)}" if detail else ""
        self.write(f"  {self.paint(self.symbols[kind], code, BOLD)} {text}{tail}")

    def note(self, text):
        self.write(f"  {self.paint(text, DIM)}")

    def summary(self, kind, title, lines=()):
        code = {"ok": OK, "warn": WARN, "error": ERROR}[kind]
        self.write("")
        self.write(f"{self.paint(self.symbols[kind], code, BOLD)} {self.paint(title, code, BOLD)}")
        for line in lines:
            self.write(f"  {line}")

    def spinner(self, text):
        return Spinner(self, text)

    def choose(self, question, options, default_index=0):
        """Arrow-key menu (↑/↓ and Enter). Returns the chosen index, or raises KeyboardInterrupt on Ctrl+C.

        `options` is a list of (label, description). Without a capable terminal it falls back to a numbered prompt.
        """
        if not self.color:
            return self._choose_numbered(question, options, default_index)
        index = default_index
        self.write(f"{self.paint('?', ACCENT, BOLD)} {question}")
        self.stream.write("\033[?25l")
        try:
            while True:
                for position, (label, description) in enumerate(options):
                    pointer = self.paint(self.symbols["pointer"], ACCENT, BOLD) if position == index else " "
                    shown = self.paint(label, ACCENT, BOLD) if position == index else label
                    self.stream.write(f"\033[2K  {pointer} {shown}  {self.paint(description, DIM)}\n")
                self.stream.flush()
                key = _read_key()
                if key == "up":
                    index = (index - 1) % len(options)
                elif key == "down":
                    index = (index + 1) % len(options)
                elif key == "enter":
                    break
                self.stream.write(f"\033[{len(options)}A")
            self.stream.write(f"\033[{len(options) + 1}A\033[J")
            self.write(f"{self.paint(self.symbols['ok'], OK, BOLD)} {question} {self.symbols['arrow']} {options[index][0]}")
            return index
        finally:
            self.stream.write("\033[?25h")
            self.stream.flush()

    def _choose_numbered(self, question, options, default_index):
        self.write(f"? {question}")
        for position, (label, description) in enumerate(options, 1):
            self.write(f"  {position}) {label}  {description}")
        while True:
            self.stream.write(f"Elegí 1-{len(options)} [{default_index + 1}]: ")
            self.stream.flush()
            answer = sys.stdin.readline()
            if not answer:
                raise KeyboardInterrupt
            answer = answer.strip()
            if not answer:
                return default_index
            if answer.isdigit() and 1 <= int(answer) <= len(options):
                return int(answer) - 1

    def confirm(self, question, default=False):
        """Yes/no question; the safe answer is the default (shown in uppercase)."""
        hint = "[S/n]" if default else "[s/N]"
        while True:
            self.stream.write(f"{self.paint('?', ACCENT, BOLD)} {question} {self.paint(hint, DIM)} ")
            self.stream.flush()
            answer = sys.stdin.readline()
            if not answer:
                raise KeyboardInterrupt
            answer = answer.strip().lower()
            if not answer:
                return default
            if answer in ("s", "si", "sí", "y", "yes"):
                return True
            if answer in ("n", "no"):
                return False


class Spinner:
    """Braille spinner with elapsed time while a real wait happens; one plain line when there is no terminal."""

    def __init__(self, console, text):
        self.console, self.text = console, text
        self._stop = threading.Event()
        self._thread = None
        self.started = 0.0

    def update(self, text):
        self.text = text
        if not self.console.color:
            self.console.note(text)

    def __enter__(self):
        self.started = time.monotonic()
        if not self.console.color:
            self.console.note(self.text + "…")
            return self
        self.console.stream.write("\033[?25l")
        self._thread = threading.Thread(target=self._run, daemon=True)
        self._thread.start()
        return self

    def _run(self):
        frame = 0
        while not self._stop.is_set():
            elapsed = time.monotonic() - self.started
            glyph = self.console.paint(SPINNER_FRAMES[frame % len(SPINNER_FRAMES)], ACCENT)
            self.console.stream.write(f"\r\033[2K  {glyph} {self.text} {self.console.paint(f'{elapsed:.0f} s', DIM)}")
            self.console.stream.flush()
            frame += 1
            self._stop.wait(SPINNER_INTERVAL_SECONDS)

    def __exit__(self, *exc):
        self._stop.set()
        if self._thread:
            self._thread.join(timeout=1)
            self.console.stream.write("\r\033[2K\033[?25h")
            self.console.stream.flush()
        return False


def _read_key():
    """One key press as 'up', 'down', 'enter' or the character. Ctrl+C raises KeyboardInterrupt."""
    if os.name == "nt":
        import msvcrt
        key = msvcrt.getwch()
        if key in ("\x00", "\xe0"):
            return {"H": "up", "P": "down"}.get(msvcrt.getwch(), "")
        if key == "\x03":
            raise KeyboardInterrupt
        return "enter" if key == "\r" else key
    import termios
    import tty
    descriptor = sys.stdin.fileno()
    previous = termios.tcgetattr(descriptor)
    try:
        tty.setraw(descriptor)
        key = sys.stdin.read(1)
        if key == "\x1b":
            sequence = sys.stdin.read(2)
            return {"[A": "up", "[B": "down"}.get(sequence, "")
        if key == "\x03":
            raise KeyboardInterrupt
        return "enter" if key in ("\r", "\n") else key
    finally:
        termios.tcsetattr(descriptor, termios.TCSADRAIN, previous)
