"""Adaptador de Faro para Codex CLI con la sesión local de ChatGPT."""

import json
import os
import re
import shutil
import subprocess

MODEL = "gpt-6.3-astra"
EFFORT = "medium"
MODEL_ENV = "RELOOP_CODEX_MODEL"
EFFORT_ENV = "RELOOP_CODEX_EFFORT"
TOOL_ENV = {MODEL_ENV: MODEL, EFFORT_ENV: EFFORT}
TURN_ERROR = (f"Codex no pudo completar el pedido con {MODEL}. Revisá la versión de Codex CLI "
              "y que tu cuenta de ChatGPT tenga acceso al modelo.")


def executable(env=None):
    """Usar las mismas rutas para detectar el CLI y para trabajar (también en launchd)."""
    env = os.environ if env is None else env
    override = env.get("RELOOP_WATCHER_CODEX")
    if override:
        return override if os.path.isfile(override) else None
    return shutil.which("codex", path=env.get("PATH"))


def environment(base, workspace=None):
    """Usar la sesión de ChatGPT y guardar la caché de cada trabajo fuera del kit de solo lectura."""
    env = {key: value for key, value in base.items() if key not in ("OPENAI_API_KEY", "CODEX_API_KEY", "RELOOP_FARO_WORKSPACE")}
    env["RELOOP_FARO_TASK"] = "1"
    if workspace:
        env.update(TOOL_ENV)
        env["RELOOP_FARO_WORKSPACE"] = os.path.realpath(workspace)
    return env


def status(binary, env, log, flags=0):
    """Comprobar el método de ingreso sin consultar archivos de credenciales ni empezar un turno."""
    if not binary:
        return "not_installed"
    try:
        result = subprocess.run([binary, "login", "status"], capture_output=True, timeout=15, env=env,
                                text=True, errors="replace", creationflags=flags)
    except (OSError, subprocess.SubprocessError) as error:
        log(f"watcher_codex.status no pude comprobar la sesión de ChatGPT ({type(error).__name__})")
        return "needs_authorization"
    if result.returncode == 0 and re.search(r"^Logged in using ChatGPT\b", result.stderr + "\n" + result.stdout, re.M | re.I):
        return "ready"
    return "needs_authorization"


def command(binary, kit, workspace, folders):
    """Limitar las escrituras al trabajo y la red de las herramientas al Reloop local."""
    files = {":minimal": "read", ":workspace_roots": "write", ":tmpdir": "write"}
    writable = {os.path.realpath(directory) for directory in [workspace, *folders]}
    # Linux instala el kit con un enlace y el intérprete de su entorno virtual vive fuera de él.
    readable = [kit, os.path.expanduser("~/.claude/skills")]
    python = os.path.join(kit, "python", "bin", "python")
    if os.path.islink(python):
        prefix = os.path.dirname(os.path.dirname(os.path.realpath(python)))
        if prefix not in ("/", "/usr", "/usr/local") and os.path.isdir(os.path.join(prefix, "lib")):
            readable.append(prefix)
    for directory in readable:
        if os.path.isdir(directory) and os.path.realpath(directory) not in writable:
            files[os.path.abspath(directory)] = "read"
            files[os.path.realpath(directory)] = "read"
    filesystem = ",".join(f'{json.dumps(key, ensure_ascii=False)}="{value}"' for key, value in files.items())
    args = [binary, "-a", "never", "exec", "--json", "--ephemeral", "--skip-git-repo-check",
            "--ignore-user-config", "--model", MODEL, "--effort", EFFORT,
            "--no-subagents", "--web-search", "disabled", "--disable", "apps", "--disable", "plugins",
            "-c", 'forced_login_method="chatgpt"', "--enable", "network_proxy", "-c", 'default_permissions="faro"',
            "-c", "permissions.faro.filesystem={" + filesystem + "}",
            "-c", 'permissions.faro.network={enabled=true,allow_upstream_proxy=false,domains={"127.0.0.1"="allow","localhost"="allow"}}']
    for folder in folders:
        args.extend(["--add-dir", folder])
    return [*args, "-"]


class Turn:
    """La salida de una herramienta nunca confirma una entrega. Solo cuentan los mensajes de un turno completo."""

    def __init__(self):
        self.text = ""
        self.failure = ""
        self.model_mismatch = False

    def read(self, event):
        if not isinstance(event, dict):
            return None
        # El CLI puede omitir el modelo. Solo sus metadatos permiten detectar un cambio.
        kind = event.get("type")
        item = event.get("item")
        reports = [event.get("model")]
        if isinstance(item, dict) and item.get("type") == "agent_message":
            reports.append(item.get("model"))
        if self.model_mismatch or any(isinstance(model, str) and model and model != MODEL for model in reports):
            self.model_mismatch = True
            return {"type": "result", "is_error": True,
                    "result": f"Codex informó otro modelo. Frené el pedido. Revisá el acceso a {MODEL} en ChatGPT."}
        if kind == "item.completed" and isinstance(item, dict) and item.get("type") == "agent_message":
            text = item.get("text")
            if isinstance(text, str) and text.strip():
                self.text = text
                return {"type": "assistant", "message": {"content": [{"type": "text", "text": text}]}}
        if kind == "item.started" and isinstance(item, dict) and item.get("type") == "command_execution":
            step = {"type": "tool_use", "name": "Bash", "input": {"description": "Trabajando con las herramientas de Reloop"}}
            return {"type": "assistant", "message": {"content": [step]}}
        if kind == "turn.failed":
            failure = event.get("error")
            self.failure = str(failure.get("message", "")) if isinstance(failure, dict) else ""
        if kind in ("turn.failed", "turn.completed"):
            ok = kind == "turn.completed" and bool(self.text)
            return {"type": "result", "is_error": not ok,
                    "result": self.text if ok else TURN_ERROR}
        return None
