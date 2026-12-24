"""Run the real writing commands against a local HTTP boundary and a separate workspace."""
import json
import os
from pathlib import Path
import subprocess
import sys

import pytest

from diagnostics import diagnostic
from test_preproduction_recording_command import FakeReloop

TOOL = Path(__file__).resolve().parents[1] / "preproduction.py"
SCRIPT_ID = "20261221-180001"
COMMANDS = [
    ("save", "script.json"),
    ("save", "script.json", "--id", SCRIPT_ID),
    ("hook", SCRIPT_ID, "--says", "¿Cómo la recuperás?", "--angle", "Resultado"),
]
BLOCK = diagnostic("Se escribió un guion sin una revisión vigente.", "La nueva apertura cambia la promesa.",
                   "Revisá save y add_hook en tools/preproduction.py antes de cualquier escritura.")


@pytest.fixture
def service(tmp_path):
    source = {"titulo": "Las fotos", "intencion": "educar", "forma": "demo", "pedido": {"tipo": "ninguno"}}
    stored = {**source, "id": SCRIPT_ID, "editado": 13, "ganchos": [{"dice": "¿Dónde quedó?"}],
              "partes": [{"texto": "Buscá en la papelera."}], "variantes": [], "cierre": ""}
    boundary = FakeReloop(stored, pace={"valor": 2.5})
    (tmp_path / "script.json").write_text(json.dumps({
        **source, "gancho": "Mirá esta foto.", "lineas": ["Buscá en la papelera."],
        "recursos": {"archivos": ["guia.pdf"]}}), encoding="utf-8")
    (tmp_path / "guia.pdf").write_bytes(b"%PDF-1.4\n%%EOF")
    workspace = tmp_path / "Carpeta de trabajo"
    (workspace / "verification" / "script_lint").mkdir(parents=True)
    (tmp_path / ".instalado").write_text(f"kit={workspace}\n", encoding="utf-8")
    try:
        yield boundary
    finally:
        boundary.stop()


def run_tool(tmp_path, service, *args):
    return subprocess.run([sys.executable, str(TOOL), *args], cwd=tmp_path, capture_output=True, timeout=15,
                          text=True, encoding="utf-8", env={**os.environ, "RELOOP_URL": service.url,
                                                           "EKIA_HOME": str(tmp_path)})


def writes(service):
    return [(method, path, body) for method, path, body in service.requests if method != "GET"]


def install_verifier(tmp_path, source):
    """The external process implements the workspace's protocol, not an internal kit dependency."""
    path = tmp_path / "Carpeta de trabajo" / "verification" / "lint_script.py"
    path.write_text(source, encoding="utf-8")


@pytest.mark.parametrize("command", COMMANDS)
def test_unreviewed_copy_never_writes_files_or_scripts(tmp_path, service, command):
    install_verifier(tmp_path, """
import json, sys
request = json.load(sys.stdin)
print(json.dumps({"errors": ["G1 sin respuesta"], "warnings": [], "fingerprint": "abc"}))
""")
    result = run_tool(tmp_path, service, *command)
    assert writes(service) == [], BLOCK
    assert result.returncode == 1 and "G1 sin respuesta" in result.stderr and not result.stdout, BLOCK


LOCAL_CHECK = """
import json, sys
from pathlib import Path
request = json.load(sys.stdin)
Path("packet.json").write_text(json.dumps(request), encoding="utf-8")
approved = request.get("review") == {"proof": "Nota privada"}
print(json.dumps({"fingerprint": "abc", "errors": [] if approved else ["Falta revisar"],
                  "warnings": ["Comprobá la toma"]}))
"""
PRIVACY = diagnostic("La evidencia salió del proceso local.", "La revisión puede incluir datos privados.",
                     "Separá --review del JSON enviado por tools/preproduction.py.")
CHECK = diagnostic("No se pudo comprobar el guion sin guardarlo.", "Examinar un borrador no debe cambiar la biblioteca.",
                   "Revisá la respuesta de --check antes de adjuntar archivos o usar POST y PUT.")


@pytest.mark.parametrize("command", COMMANDS)
def test_preview_and_write_check_the_very_same_candidate(tmp_path, service, command):
    install_verifier(tmp_path, LOCAL_CHECK)
    path = tmp_path / "Carpeta de trabajo" / "packet.json"
    initial = run_tool(tmp_path, service, *command, "--check")
    assert initial.returncode == 1 and writes(service) == [], CHECK
    assert json.loads(initial.stdout)["fingerprint"] == "abc", CHECK
    (tmp_path / "review.json").write_text(json.dumps({"proof": "Nota privada"}), encoding="utf-8")
    checked = (*command, "--review", "review.json")
    preview = run_tool(tmp_path, service, *checked, "--check")
    assert preview.returncode == 0 and writes(service) == [], CHECK
    assert json.loads(preview.stdout)["warnings"] == ["Comprobá la toma"], CHECK
    packet = json.loads(path.read_text(encoding="utf-8"))
    expected = ["¿Dónde quedó?", "¿Cómo la recuperás?"] if command[0] == "hook" else ["Mirá esta foto."]
    assert [hook["dice"] for hook in packet["openings"]] == expected and packet["pace"] == 2.5, CHECK
    result = run_tool(tmp_path, service, *checked)
    assert result.returncode == 0 and writes(service) and "Comprobá la toma" in result.stderr, CHECK
    assert json.loads(path.read_text(encoding="utf-8")) == packet, CHECK
    assert "Nota privada" not in str(writes(service)) + result.stdout + result.stderr, PRIVACY


@pytest.mark.parametrize("source", [
    "print('{}')", "print('no es JSON')", "print('null')",
    "print('{\"errors\": false, \"warnings\": [], \"fingerprint\": \"ok\"}')",
    "print('{\"errors\": [], \"warnings\": null, \"fingerprint\": \"ok\"}')",
    "print('{\"errors\": [], \"warnings\": []}')", "raise SystemExit('dato reservado')",
])
def test_a_broken_verifier_is_not_approval(tmp_path, service, source):
    install_verifier(tmp_path, source)
    result = run_tool(tmp_path, service, *COMMANDS[0])
    assert not writes(service) and result.returncode == 1 and "lint_script" in result.stderr, BLOCK
    assert "Traceback" not in result.stderr and "dato reservado" not in result.stderr, PRIVACY


def test_missing_registered_verifier_or_unreadable_input_never_authorizes_a_write(tmp_path, service):
    absent = run_tool(tmp_path, service, *COMMANDS[0])
    assert not writes(service) and absent.returncode == 1 and "lint_script.py" in absent.stderr, BLOCK
    install_verifier(tmp_path, LOCAL_CHECK)
    failed = run_tool(tmp_path, service, *COMMANDS[0], "--review", "no-existe.json")
    assert not writes(service) and failed.returncode == 1 and "no-existe.json" in failed.stderr, BLOCK


def test_never_runs_a_verifier_supplied_by_the_script_or_current_directory(tmp_path, service):
    (tmp_path / ".instalado").write_text("", encoding="utf-8")
    (tmp_path / "verification").mkdir()
    (tmp_path / "verification" / "lint_script.py").write_text("raise SystemExit('No ejecutar')", encoding="utf-8")
    result = run_tool(tmp_path, service, *COMMANDS[0], "--check")
    assert result.returncode == 1 and not writes(service), BLOCK
    assert "registrada" in result.stderr and "No ejecutar" not in result.stderr, PRIVACY


def test_an_incomplete_installation_fails_closed_even_without_flags(tmp_path, service):
    for location in ("carpeta-relativa", str(tmp_path / "sin-acceso")):
        (tmp_path / ".instalado").write_text(f"kit={location}\n", encoding="utf-8")
        result = run_tool(tmp_path, service, *COMMANDS[0])
        assert result.returncode == 1 and not writes(service) and "registrada" in result.stderr, BLOCK


def test_cannot_treat_the_script_as_the_review_or_send_nested_sources(tmp_path, service):
    install_verifier(tmp_path, LOCAL_CHECK)
    source = tmp_path / "script.json"
    script = json.loads(source.read_text(encoding="utf-8"))
    script["review"] = {"source": "reservado"}
    source.write_text(json.dumps(script), encoding="utf-8")
    (tmp_path / "review.json").write_text(json.dumps({"proof": "Nota privada"}), encoding="utf-8")
    refused = run_tool(tmp_path, service, *COMMANDS[0], "--review", "review.json")
    assert refused.returncode == 1 and "--review" in refused.stderr and not writes(service), PRIVACY


def test_the_registered_program_cannot_point_outside_the_workspace(tmp_path, service):
    target = tmp_path / "check.py"
    target.write_text("raise SystemExit('ajeno')", encoding="utf-8")
    (tmp_path / "Carpeta de trabajo/verification/lint_script.py").symlink_to(target)
    refused = run_tool(tmp_path, service, *COMMANDS[0])
    assert refused.returncode == 1 and not writes(service) and "enlaces" in refused.stderr, BLOCK


@pytest.mark.parametrize("command", COMMANDS)
@pytest.mark.parametrize("options", [("--check",), ()])
def test_pace_read_failure_cannot_approve_a_different_version(tmp_path, service, command, options):
    install_verifier(tmp_path, LOCAL_CHECK)
    service.pace_failure = 503
    (tmp_path / "review.json").write_text(json.dumps({"proof": "Nota privada"}), encoding="utf-8")
    result = run_tool(tmp_path, service, *command, "--review", "review.json", *options)
    assert not writes(service) and result.returncode != 0 and not result.stdout, BLOCK
    assert "503" in result.stderr and "/api/preproduction" in result.stderr, CHECK


@pytest.mark.parametrize("duration", [{}, {"segundos": None}, {"segundos": ""}])
def test_alternatives_and_a_replacement_use_the_chosen_legacy_opening_and_preserved_values(tmp_path, service, duration):
    install_verifier(tmp_path, LOCAL_CHECK)
    service.script.update(descripcion="Información original.", segundos=30)
    (tmp_path / "script.json").write_text(json.dumps({
        **duration, "titulo": "Archivo de fotos", "ganchos": [{"dice": "Otra."}, {"dice": "La elegida."}],
        "elegido": 1, "variantes": ["Otra posibilidad."], "partes": [{"texto": "Mirá la foto."}]}), encoding="utf-8")
    result = run_tool(tmp_path, service, *COMMANDS[1], "--check")
    packet = json.loads((tmp_path / "Carpeta de trabajo/packet.json").read_text(encoding="utf-8"))
    assert result.returncode == 1 and not writes(service), CHECK
    assert [item["dice"] for item in packet["openings"]] == ["La elegida.", "Otra posibilidad."], CHECK
    for key in ("intencion", "pedido", "forma", "descripcion", "segundos"):
        assert service.script[key] == packet["script"][key], CHECK


def test_installations_without_a_workspace_remain_usable_for_ordinary_saves(tmp_path, service):
    (tmp_path / ".instalado").write_text("", encoding="utf-8")
    result = run_tool(tmp_path, service, *COMMANDS[0])
    assert result.returncode == 0 and writes(service)[-1][0] == "PUT", diagnostic(
        "No se pudo guardar sin reglas locales.", "Un kit independiente no usa la revisión del proyecto.",
        "En script_review.py conservá el funcionamiento sin una carpeta registrada.")
