"""One local multimodal model per edit. No remote service or user keys required."""
import base64
from contextlib import contextmanager
from http.client import HTTPConnection, HTTPException
import json
import os
from pathlib import Path
import re
import secrets
import signal
import subprocess
import tempfile
import threading
import time

from .model_files import model_files
from .resources import cpu_threads
from .schema import parse_answer

LOCAL_HOST = "127.0.0.1"
MODEL_ALIAS = "local"
CONTEXT_TOKENS = 12_288
IMAGE_MIN_TOKENS = 1_024
IMAGE_MAX_TOKENS = 1_280
START_TIMEOUT = 120
POLL_SECONDS = 0.1
REQUEST_TIMEOUT = 600
STOP_TIMEOUT = 5
LISTENING = re.compile(rb"listening on http://127\.0\.0\.1:(\d+)\b")
SERVER_ENVIRONMENT = {"PATH", "HOME", "LANG", "LC_ALL", "TMP", "TMPDIR", "TEMP", "SYSTEMROOT", "WINDIR",
                      "LOCALAPPDATA", "USERPROFILE"}


def _post(port, key, data):
    """HTTPConnection bypasses system proxy settings and never follows redirects."""
    connection = HTTPConnection(LOCAL_HOST, port, timeout=REQUEST_TIMEOUT)
    try:
        connection.request("POST", "/v1/chat/completions", json.dumps(data, allow_nan=False),
                           {"Authorization": f"Bearer {key}", "Content-Type": "application/json"})
        response = connection.getresponse()
        if response.status != 200:
            raise RuntimeError(f"llama-server devolvió HTTP {response.status} en /v1/chat/completions. "
                               "Revisá la cantidad de cuadros y el tamaño del pedido.")
        return json.loads(response.read())
    except (OSError, HTTPException, ValueError) as error:
        raise RuntimeError("No se pudo leer la respuesta de llama-server en /v1/chat/completions. "
                           "Comprobá si la inferencia terminó y si hay memoria disponible.") from error
    finally:
        connection.close()


class LocalModel:
    """Client for the private process started by local_model."""

    def __init__(self, port, key):
        self.port = port
        self._key = key

    def ask(self, system, prompt, schema, *, images=(), max_tokens=512):
        """Accept JPEG bytes and return a validated object. A truncated answer must never guide a render."""
        blocks = []
        for image in images:
            encoded = base64.b64encode(image).decode("ascii")
            blocks.append({"type": "image_url", "image_url": {"url": "data:image/jpeg;base64," + encoded}})
        blocks.append({"type": "text", "text": prompt})
        response = _post(self.port, self._key, {
            "model": MODEL_ALIAS, "temperature": 0, "seed": 314, "max_tokens": max_tokens,
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": blocks}],
            "response_format": {"type": "json_schema",
                                "json_schema": {"name": "selection", "strict": True, "schema": schema}},
        })
        try:
            choice = response["choices"][0]
            if choice["finish_reason"] != "stop":
                raise RuntimeError(f"El modelo no completó su respuesta con {max_tokens} tokens. "
                                   "Reducí las instrucciones o revisá el límite del pedido.")
            return parse_answer(choice["message"]["content"], schema)
        except (KeyError, IndexError, TypeError) as error:
            raise RuntimeError("llama-server no devolvió un mensaje JSON completo. "
                               "Verificá la versión de tools/director/model_files.py.") from error


def _ready_port(process, log):
    """Wait for the port the OS assigned to this process without reserving a port in advance."""
    limit = time.monotonic() + START_TIMEOUT
    with log.open("rb") as stream:
        while time.monotonic() < limit:
            status = process.poll()
            if status is not None:
                raise RuntimeError(f"llama-server terminó durante el arranque (código {status}). "
                                   "Comprobá la memoria libre y la compatibilidad del equipo.")
            match = LISTENING.search(stream.read())
            if match:
                return int(match[1])
            time.sleep(POLL_SECONDS)
    raise RuntimeError(f"llama-server no abrió su puerto local en {START_TIMEOUT} s. Revisá la memoria disponible.")


@contextmanager
def _handle_termination():
    """Allow a normal POSIX cancellation to unwind the context and reap the private server."""
    if (os.name != "posix" or threading.current_thread() is not threading.main_thread()
            or signal.getsignal(signal.SIGTERM) != signal.SIG_DFL):
        yield
        return

    def cancel(signum, frame):
        raise SystemExit(128 + signum)

    previous = signal.signal(signal.SIGTERM, cancel)
    try:
        yield
    finally:
        signal.signal(signal.SIGTERM, previous)


@contextmanager
def running_server(command):
    """Isolate the server environment and reap the process even when editing fails."""
    environment = {name: value for name, value in os.environ.items() if name.upper() in SERVER_ENVIRONMENT}
    key = secrets.token_urlsafe()
    environment["LLAMA_API_KEY"] = key
    with _handle_termination(), tempfile.TemporaryDirectory() as folder:
        log = Path(folder) / "server.log"
        try:
            with log.open("wb") as output:
                process = subprocess.Popen(command, env=environment, stdin=subprocess.DEVNULL,
                                           stdout=output, stderr=subprocess.STDOUT, close_fds=True,
                                           creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        except OSError as error:
            raise RuntimeError("No se pudo iniciar llama-server. Comprobá los permisos de ejecución de la caché.") from error
        try:
            yield LocalModel(_ready_port(process, log), key)
        finally:
            if process.poll() is None:
                process.terminate()
                try:
                    process.wait(timeout=STOP_TIMEOUT)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait()


@contextmanager
def local_model(progress=None):
    """Prepare Qwen locally and reuse a single process throughout an edit."""
    with model_files(progress) as (executable, model, projector):
        if progress:
            progress("Cargando el modelo local de imagen y texto")
        cores = cpu_threads()
        command = [executable, "-m", model, "--mmproj", projector, "--offline", "-ngl", "0", "--no-mmproj-offload",
                   "--host", LOCAL_HOST, "--port", "0", "--no-ui", "--reasoning", "off", "--alias", MODEL_ALIAS,
                   "-c", str(CONTEXT_TOKENS), "-np", "1", "-t", str(min(6, cores)), "-tb", str(min(8, cores)),
                   "--image-min-tokens", str(IMAGE_MIN_TOKENS), "--image-max-tokens", str(IMAGE_MAX_TOKENS), "--jinja"]
        with running_server(command) as model_client:
            yield model_client
