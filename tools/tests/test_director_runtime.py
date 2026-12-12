"""Exercise the local inference protocol in a separate process without the real model or Internet."""
import io
import socket
import sys

import pytest
from PIL import Image

from director.runtime import running_server
from director.schema import object_schema

# The HTTP peer validates the real JPEG transport and key without logging it.
PEER = r'''
import base64
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
import os

class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        system, user = body["messages"]
        blocks = user["content"]
        command = blocks[-1]["text"]
        status = 200
        if self.path != "/v1/chat/completions" or self.headers.get("Authorization") != "Bearer " + os.environ["LLAMA_API_KEY"]:
            status = 401
        if command == "status":
            status = 503
        finish = "length" if command == "truncated" else "stop"
        schema = body["response_format"]["json_schema"]
        if command == "text":
            content = json.dumps({"answer": "cámara"})
        elif command == "image":
            url = blocks[0]["image_url"]["url"]
            image = base64.b64decode(url.split(",")[1])
            content = json.dumps({
                "jpeg": url.startswith("data:image/jpeg;base64,") and image.startswith(b"\xff\xd8"),
                "contract": schema["strict"] and body["response_format"]["type"] == "json_schema"
                            and body["max_tokens"] == 80 and system["content"] == "Dirección" and
                            list(schema["schema"]["properties"]) == ["jpeg", "contract"],
            })
        else:
            content = "contenido privado" if command == "invalid" else '{"answer":"cámara"}'
        self.send_response(status)
        self.end_headers()
        data = {"choices":[{"finish_reason":finish,"message":{"content":content}}]} if status == 200 else {"error":"privado"}
        self.wfile.write(json.dumps(data).encode())

server = HTTPServer(("127.0.0.1", 0), Handler)
print(f"listening on http://127.0.0.1:{server.server_port}", flush=True)
server.serve_forever()
'''


def peer():
    return running_server([sys.executable, "-u", "-c", PEER])


def test_one_server_handles_text_and_frames_and_shuts_down_after_use():
    frame = io.BytesIO()
    Image.new("RGB", (32, 64), "blue").save(frame, "JPEG")
    with peer() as model:
        result = model.ask("Dirección", "text", object_schema(answer={"type": "string"}))
        assert result == {"answer": "cámara"}, (
            "ERROR: la respuesta no corresponde al pedido. POR QUÉ: la edición dependería de texto ajeno. "
            "CÓMO: comprobá el protocolo local en tools/director/runtime.py.")
        answers = model.ask("Dirección", "image", object_schema(jpeg={"type": "boolean"}, contract={"type": "boolean"}),
                            images=[frame.getvalue()], max_tokens=80)
        assert answers == {"jpeg": True, "contract": True}, (
            "ERROR: cambió el cuadro JPEG o el contrato. POR QUÉ: la decisión pierde contexto visual. "
            "CÓMO: conservá imágenes, roles, esquema y límite en tools/director/runtime.py.")
    with pytest.raises(OSError):
        socket.create_connection(("127.0.0.1", model.port), timeout=1)


@pytest.mark.parametrize("task,message", [("status", "503"), ("invalid", "JSON"), ("truncated", "tokens")])
def test_failure_stops_the_job_without_printing_the_video_or_leaving_a_listener(task, message):
    with pytest.raises(RuntimeError, match=message) as failure:
        with peer() as model:
            model.ask("Trabajo privado", task, object_schema(answer={"type": "string"}))
    assert "privado" not in str(failure.value), (
        "ERROR: se filtró contenido. POR QUÉ: el guion y los cuadros son privados. "
        "CÓMO: evitá incluir prompts y respuestas en los errores de tools/director/runtime.py.")
    with pytest.raises(OSError):
        socket.create_connection(("127.0.0.1", model.port), timeout=1)


def test_server_must_be_ready_before_giving_the_model_to_the_editor():
    with pytest.raises(RuntimeError, match="17"):
        with running_server([sys.executable, "-c", "raise SystemExit(17)"]):
            pytest.fail("ERROR: se entregó un modelo sin arrancar. POR QUÉ: el montaje quedaría sin dirección. "
                        "CÓMO: comprobá el proceso en tools/director/runtime.py antes de usarlo.")


@pytest.mark.skipif(sys.platform == "win32", reason="SIGTERM de POSIX se entrega al proceso de Python.")
def test_stopping_the_editor_also_stops_the_inference_process(tmp_path):
    import os
    from pathlib import Path
    import signal
    import subprocess

    script = """
from director.runtime import running_server
from pathlib import Path
import sys
import time

with running_server([sys.executable, "-u", "-c", sys.argv[1]]) as model:
    print(model.port, flush=True)
    time.sleep(30)
"""
    pid_path = tmp_path / "server.pid"
    stand_in = f"import os; open({str(pid_path)!r}, 'w').write(str(os.getpid()))\n" + PEER
    process = subprocess.Popen([sys.executable, "-c", script, stand_in],
                               cwd=Path(__file__).resolve().parents[1], stdout=subprocess.PIPE, text=True)
    try:
        port = int(process.stdout.readline())
        process.terminate()
        process.wait(timeout=10)
        with socket.socket() as probe:
            if probe.connect_ex(("127.0.0.1", port)) == 0:
                os.kill(int(pid_path.read_text()), signal.SIGTERM)
                pytest.fail("ERROR: el modelo siguió escuchando al interrumpir la edición. POR QUÉ: consume memoria "
                            "sin un cliente activo. CÓMO: cerrá llama-server en tools/director/runtime.py con SIGTERM.")
    finally:
        process.stdout.close()
        if process.poll() is None:
            process.kill()
            process.wait()
