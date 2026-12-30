"""Run the real writing commands against a local HTTP boundary and a separate workspace."""
from datetime import datetime
import json
import os
from pathlib import Path
import subprocess
import sys

import pytest

from diagnostics import diagnostic
from script_review import ScriptReviewError, reading_basis, reading_verdict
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


def test_offline_review_can_read_the_registered_profile_from_outside_the_workspace(tmp_path, service):
    folder = tmp_path / "Carpeta de trabajo" / "profiles"
    folder.mkdir()
    (folder / "demo.director.json").write_text('{"preferences":{"audience":{"jargon":{"CRM":"agenda de clientes"}}}}')
    document = dict(titulo="Agenda", profile="demo", gancho="Abrí tu CRM.", lineas=["Mirá el turno de hoy."])
    result = subprocess.run(
        [sys.executable, "-c", "import json, sys, preproduction; print(json.dumps(preproduction.check_script(json.load(sys.stdin))))"],
        cwd=tmp_path, input=json.dumps(document), text=True, capture_output=True, timeout=15,
        env={**os.environ, "EKIA_HOME": str(tmp_path), "PYTHONPATH": str(TOOL.parent), "RELOOP_URL": service.url})
    assert result.returncode == 0, result.stderr
    errors, notices = json.loads(result.stdout)
    assert not errors and "agenda de clientes" in str(notices), diagnostic(
        "Faltó el vocabulario del perfil registrado.", "La revisión local puede ejecutarse desde otra carpeta.",
        "Revisá la selección de carpeta en script_audience.")
    assert not service.requests, PRIVACY


def test_a_same_named_profile_in_the_callers_folder_cannot_replace_the_registered_brand(tmp_path, service):
    install_verifier(tmp_path, LOCAL_CHECK)
    workspace = tmp_path / "Carpeta de trabajo"
    for folder, definition in ((tmp_path, "glosario de otra marca"), (workspace, "agenda de clientes")):
        (folder / "profiles").mkdir()
        profile = folder / "profiles" / "demo.director.json"
        profile.write_text(json.dumps({"preferences": {"audience": {"jargon": {"CRM": definition}}}}))
    (tmp_path / "script.json").write_text(json.dumps(
        dict(titulo="Agenda", profile="demo", gancho="Abrí tu CRM.", lineas=["Mirá el turno de hoy."])))
    result = run_tool(tmp_path, service, "save", "script.json", "--check")
    assert result.returncode == 1 and not writes(service), CHECK
    packet = json.loads((workspace / "packet.json").read_text())
    assert "agenda de clientes" in str(packet["notices"]) and "otra marca" not in str(packet["notices"]), PRIVACY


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
def test_alternatives_and_a_replacement_use_the_main_opening_and_preserved_values(tmp_path, service, duration):
    install_verifier(tmp_path, LOCAL_CHECK)
    service.script.update(descripcion="Información original.", segundos=30)
    (tmp_path / "script.json").write_text(json.dumps({
        **duration, "titulo": "Archivo de fotos", "gancho": "La elegida.",
        "ganchos_extra": ["Otra posibilidad."], "lineas": ["Mirá la foto."]}), encoding="utf-8")
    result = run_tool(tmp_path, service, *COMMANDS[1], "--check")
    packet = json.loads((tmp_path / "Carpeta de trabajo/packet.json").read_text(encoding="utf-8"))
    assert result.returncode == 1 and not writes(service), CHECK
    assert [item["dice"] for item in packet["openings"]] == ["La elegida.", "Otra posibilidad."], CHECK
    for key in ("intencion", "pedido", "forma", "descripcion", "segundos"):
        assert service.script[key] == packet["script"][key], CHECK


def test_verified_openings_are_preserved_even_without_a_profile_or_audience(tmp_path, service):
    install_verifier(tmp_path, 'print(\'{"errors":[],"warnings":[],"fingerprint":"ok"}\')')
    review = dict(scope="reach", topic="Fotos", need="Recuperar un archivo", proof="Nota privada",
                  openings=[dict(emotion="curiosidad", pattern={"motive": "accion"})])
    (tmp_path / "review.json").write_text(json.dumps(review), encoding="utf-8")
    result = run_tool(tmp_path, service, "save", "script.json", "--review", "review.json")
    assert result.returncode == 0, result.stderr
    workspace = tmp_path / "Carpeta de trabajo"
    files = list((workspace / ".kit" / "reel-context").glob("*/script-*.json"))
    assert len(files) == 1, diagnostic(
        "Se descartó la revisión sin marca.", "El corte posterior pierde el motivo y la emoción de la apertura.",
        "Revisá remember_script en tools/preproduction.py.")
    record = json.loads(files[0].read_text(encoding="utf-8"))
    assert "profile" not in record and "audience" not in record, PRIVACY
    assert "Nota privada" not in str(record) and "Nota privada" not in str(writes(service)), PRIVACY
    assert record["publication"]["scope"] == "reach", CHECK
    assert record["publication"]["openings"] == [
        {"text": "Mirá esta foto.", "emotion": "curiosidad", "motive": "accion"}], CHECK


def test_installations_without_a_workspace_remain_usable_for_ordinary_saves(tmp_path, service):
    (tmp_path / ".instalado").write_text("", encoding="utf-8")
    result = run_tool(tmp_path, service, *COMMANDS[0])
    assert result.returncode == 0 and writes(service)[-1][0] == "PUT", diagnostic(
        "No se pudo guardar sin reglas locales.", "Un kit independiente no usa la revisión del proyecto.",
        "En script_review.py conservá el funcionamiento sin una carpeta registrada.")


def assert_private_audience(sent, private_text):
    """Only the separate preference owner request can carry the profile identifier."""
    script_paths = [path for method, path, _ in sent if method == "PUT" and path.startswith("/api/preproduction/scripts/")]
    assert len(script_paths) == 1, PRIVACY
    script_id = script_paths[0].rsplit("/", 1)[1]
    owner = ("PUT", f"/api/preferences/scripts/{script_id}/owner", {"owner": "tienda"})
    assert [request for request in sent if "tienda" in str(request)] == [owner], PRIVACY
    assert private_text not in str(sent), PRIVACY


@pytest.mark.parametrize("edit", [
    ("hook", SCRIPT_ID, "--says", "Abrí tu CRM."),
    ("save", "revised.json", "--id", SCRIPT_ID),
])
def test_verified_edits_reuse_the_private_audience_only_on_the_original_server(tmp_path, service, edit):
    install_verifier(tmp_path, LOCAL_CHECK)
    workspace = tmp_path / "Carpeta de trabajo"
    script = dict(titulo="Las fotos", gancho="Buscá la foto.", lineas=["Revisá tus archivos."],
                  intencion="educar", forma="demo", pedido={"tipo": "ninguno"})
    audience = {"jargon": {"CRM": "agenda de clientes"}}
    (tmp_path / "original.json").write_text(json.dumps(dict(script, profile="tienda", audience=audience)))
    (tmp_path / "revised.json").write_text(json.dumps(dict(script, gancho="Abrí tu CRM.")))
    (tmp_path / "review.json").write_text(json.dumps({"proof": "Nota privada"}))
    saved = run_tool(tmp_path, service, "save", "original.json", "--id", SCRIPT_ID, "--review", "review.json")
    assert saved.returncode == 0, saved.stderr
    service.script.update(writes(service)[0][2])
    before_check = writes(service)
    assert_private_audience(before_check, "agenda de clientes")
    assert len(before_check) == 2, CHECK
    checked = run_tool(tmp_path, service, *edit, "--check", "--review", "review.json")
    assert checked.returncode == 0, checked.stderr
    packet = json.loads((workspace / "packet.json").read_text())
    preserved = diagnostic("La edición perdió la audiencia del guion.", "Se omiten tecnicismos al revisar otro gancho.",
                           "Recuperá el perfil privado antes de story_warnings en tools/preproduction.py.")
    assert "story.jargon" in str(packet["notices"]) and packet["script"].get("profile") == "tienda", preserved
    assert writes(service) == before_check, CHECK
    other = FakeReloop(dict(service.script), pace={"valor": 2.5})
    try:
        result = run_tool(tmp_path, other, *edit, "--check", "--review", "review.json")
        assert result.returncode == 0, result.stderr
        assert "tienda" not in (workspace / "packet.json").read_text(), PRIVACY
    finally:
        other.stop()


VERDICT = diagnostic("El dictamen no quedó con la versión que se leyó.",
                     "Al reabrir, un borrador podría verse como aprobado.",
                     "Revisá remember_verdict en tools/preproduction.py y reading_verdict en tools/script_review.py.")
READ_CHECK = """
import json, sys
request = json.load(sys.stdin)
review = request.get("review") or {}
print(json.dumps({"fingerprint": "huella", "errors": [], "warnings": [],
                  "reading": {"decision": "rewrite", "score": 7.4, "rubric": "reglas-1", "approved": False,
                              "critique": review.get("critique"), "pendingScores": [], "blind": True,
                              "source": "Fuente privada", "observations": [
                                  {"at": "G1", "field": "text", "quote": "Mirá esta foto.", "kind": "error",
                                   "reason": "La foto no se ve.", "fix": "Mostrala.", "fact": "Dato privado",
                                   "severity": "blocking", "intervals": {"G1": {"source": "estimated",
                                     "start": 0, "end": 1.5, "sourceName": "Archivo privado"}}},
                                  {"at": "B1", "field": "card", "quote": "Papelera", "kind": "estimate",
                                   "reason": "Puede cortar el interés.", "fix": "Acortala."}],
                              "firstImpressions": {"G1": {"understood": "Hay una foto.", "expects": "Encontrarla.",
                                                          "leave": "Si tarda.", "reader": "Nombre privado"}}}}))
"""
NOTES = {"observations": [
    {"at": "G", "opening": 1, "field": "text", "quote": "Mirá esta foto.", "kind": "error",
     "reason": "La foto no se ve.", "fix": "Mostrala.", "severity": "blocking",
     "intervals": {"1": {"source": "estimated", "start": 0, "end": 1.5}}},
    {"at": "B1", "field": "card", "quote": "Papelera", "kind": "estimate", "reason": "Puede cortar el interés.",
     "fix": "Acortala."}],
    "impressions": {"1": {"understood": "Hay una foto.", "expects": "Encontrarla.", "leave": "Si tarda."}},
    "blind": True, "missing": []}


@pytest.mark.parametrize("review", [{}, {"openings": None}, {"openings": "x"}])
def test_reading_basis_does_not_create_openings_without_data(review):
    assert reading_basis({}, review)["references"] == [], VERDICT


def test_the_verified_summary_separates_the_promise_from_the_readers_expectation():
    review = {"openings": [{"promise": "Identificar la foto por su hora."}],
              "critique": {"best": {"at": "G1", "why": "Motivo privado"},
                           "proposal": "Mostrá la hora escrita antes de comparar las dos fotos.",
                           "readers": ["Nombre privado"]}}
    report = {"fingerprint": "huella", "reading": {"critique": review["critique"], "decision": "rewrite",
              "score": 7.4, "observations": [], "blind": True, "pendingScores": [],
              "firstImpressions": {"G1": {"understood": "Hay dos fotos.", "expects": "Elegir la más nueva.",
                                          "leave": "Si no aparece la hora."}}}}

    sent = reading_verdict(report, review)

    assert sent["guidance"] == {"promises": {"1": "Identificar la foto por su hora."},
                                "priority": "Mostrá la hora escrita antes de comparar las dos fotos."}, VERDICT
    assert sent["impressions"]["1"]["expects"] == "Elegir la más nueva.", VERDICT
    assert "privado" not in str(sent), PRIVACY
    long_priority = {**review["critique"], "proposal": "💡" * 1001}
    with pytest.raises(ScriptReviewError, match="Acortá las promesas o el cambio prioritario"):
        reading_verdict(report, {**review, "critique": long_priority})


class ReadingReloop(FakeReloop):
    """Also answers which versions the script has, as the real server does."""

    def __init__(self, script, saved_at):
        super().__init__(script, pace={"valor": 2.5})
        versions = self.known = {"editado": saved_at, "versions": [{"opening": 1, "id": "v-uno"}, {"opening": 2, "id": "v-dos"}]}
        handler = self.server.RequestHandlerClass
        plain_get, plain_put = handler.do_GET, handler.do_PUT

        def do_get(request):
            if "/verdicts" in request.path:
                return request.answer(200, versions)
            plain_get(request)

        def do_put(request):
            answer = request.answer
            request.answer = lambda status, body: answer(status, {**body, "editado": 13, "draft": {"id": "borrador-leido"}})
            plain_put(request)

        handler.do_GET, handler.do_PUT = do_get, do_put


@pytest.mark.parametrize("command", COMMANDS)
def test_a_finished_reading_is_kept_with_the_saved_version_without_its_notes(tmp_path, service, command):
    install_verifier(tmp_path, READ_CHECK)
    review = {"proof": "Nota privada", "critique": {"best": {"at": "G1", "why": "Motivo privado"}}}
    (tmp_path / "review.json").write_text(json.dumps(review), encoding="utf-8")
    boundary = ReadingReloop(dict(service.script), 13)
    try:
        preview = run_tool(tmp_path, boundary, *command, "--review", "review.json", "--check")
        assert preview.returncode == 0 and writes(boundary) == [], CHECK
        result = run_tool(tmp_path, boundary, *command, "--review", "review.json")
        assert result.returncode == 0, result.stderr
        method, path, body = writes(boundary)[-1]
        assert method == "POST" and path.endswith("/verdicts"), VERDICT
        assert len(body.pop("evidence")) == 64, VERDICT
        written = (tmp_path / "review.json").stat().st_mtime
        assert abs(datetime.fromisoformat(body.pop("readAt")).timestamp() - written) < 1, VERDICT
        basis = body.pop("basis")
        assert len(basis["audience"]) == 64 and basis["references"] == [], VERDICT
        assert writes(boundary)[-2][2]["readingBasis"] == basis, VERDICT
        assert body == {"fingerprint": "huella", "decision": "rewrite", "score": 7.4, "rubric": "reglas-1", "best": 1, "pace": 2.5,
                        **NOTES,
                        "versions": [{"opening": 1, "id": "v-uno"}, {"opening": 2, "id": "v-dos"}]}, VERDICT
        assert "privad" not in str(writes(boundary)), PRIVACY
    finally:
        boundary.stop()


def test_a_batch_does_not_call_approved_a_script_that_changed_while_it_was_saved(tmp_path, service):
    install_verifier(tmp_path, READ_CHECK.replace('"rewrite"', '"candidate"'))
    (tmp_path / "review.json").write_text(json.dumps({"critique": {"best": {"at": "G1"}}}), encoding="utf-8")
    for late, title in ((False, "Aprobados para grabar (1)"), (True, "Guardados como borrador")):
        (tmp_path / "lote.json").write_text(json.dumps([{"script": "script.json", "review": "review.json"}]), encoding="utf-8")
        boundary = ReadingReloop(dict(service.script), 13)
        handler = boundary.server.RequestHandlerClass
        plain_post = handler.do_POST

        def do_post(request, late=late, plain_post=plain_post):
            answer = request.answer
            if request.path.endswith("/verdicts"):
                request.answer = lambda status, body: answer(200, {"late": late, "revision": 1})
            plain_post(request)

        handler.do_POST = do_post
        plain_put, noted = handler.do_PUT, []

        def do_put(request, plain_put=plain_put, noted=noted):
            noted += [(json.loads((tmp_path / "lote.json").read_text(encoding="utf-8"))[0].get("id"), request.path)]
            plain_put(request)

        handler.do_PUT = do_put
        try:
            result = run_tool(tmp_path, boundary, "batch", "lote.json")
            assert result.returncode == 0 and title in result.stdout, VERDICT + result.stdout + result.stderr
            assert all(script_id and path.endswith(script_id) for script_id, path in noted) and noted, diagnostic(
                f"Al enviar el guion el lote decía {noted}.", "Un corte en ese momento dejaría un duplicado.",
                "Avisá el id con on_id antes de escribir, en save de tools/preproduction.py.")
            assert late == ("Aprobados" not in result.stdout), VERDICT
        finally:
            boundary.stop()


def test_a_reading_that_knew_the_script_is_kept_as_such_for_its_own_opening(tmp_path, service):
    second = READ_CHECK.replace('"blind": True', '"blind": False').replace('"G1"', '"G2"')
    install_verifier(tmp_path, second.replace('"score": 7.4', '"score": None').replace('"pendingScores": []', '"pendingScores": ["credibility"]'))
    (tmp_path / "review.json").write_text(json.dumps({"critique": {"best": {"at": "G2"}}}), encoding="utf-8")
    boundary = ReadingReloop(dict(service.script), 13)
    try:
        result = run_tool(tmp_path, boundary, *COMMANDS[1], "--review", "review.json")
        assert result.returncode == 0, result.stderr
        body = writes(boundary)[-1][2]
        assert (body["blind"], body["score"], body["missing"]) == (False, None, ["credibility"]), VERDICT
        assert body["observations"][0]["opening"] == 2 and list(body["impressions"]) == ["2"], VERDICT
    finally:
        boundary.stop()


def test_a_reading_without_its_passages_is_refused_before_writing(tmp_path, service):
    install_verifier(tmp_path, READ_CHECK.replace('"pendingScores": [], ', ""))
    (tmp_path / "review.json").write_text(json.dumps({"critique": {"best": {"at": "G1"}}}), encoding="utf-8")
    result = run_tool(tmp_path, service, *COMMANDS[0], "--review", "review.json")
    assert result.returncode == 1 and "incompleta" in result.stderr and writes(service) == [], VERDICT + result.stderr


def test_a_verdict_that_cannot_be_attached_leaves_the_script_saved_and_says_it(tmp_path, service):
    install_verifier(tmp_path, READ_CHECK)
    (tmp_path / "review.json").write_text(json.dumps({"critique": {"best": {"at": "G1"}}}), encoding="utf-8")
    boundary = ReadingReloop(dict(service.script), 14)
    boundary.known.pop("versions")
    try:
        result = run_tool(tmp_path, boundary, *COMMANDS[1], "--review", "review.json")
        assert result.returncode == 0 and "guardado sin su dictamen" in result.stderr, VERDICT
    finally:
        boundary.stop()


def test_a_save_without_a_reading_says_which_openings_lost_theirs(tmp_path, service):
    install_verifier(tmp_path, READ_CHECK)
    boundary = ReadingReloop(dict(service.script), 13)
    boundary.known["versions"][0]["stale"] = {"revision": 3, "changed": ["opening", "pace"]}
    try:
        result = run_tool(tmp_path, boundary, *COMMANDS[1])
        assert result.returncode == 0, result.stderr
        assert "G1 vuelve a ser un borrador" in result.stderr and "V3 cambió la apertura, el ritmo" in result.stderr, VERDICT
        assert "G2" not in result.stderr and "dictamen" not in result.stderr, VERDICT
        assert not any(path.endswith("/verdicts") for _, path, _ in writes(boundary)), VERDICT
    finally:
        boundary.stop()


def test_the_basis_of_a_reading_changes_with_its_audience_or_its_sources():
    from script_review import reading_basis
    review = {"viewer": "Quien compara", "claims": [{"source": "a"}], "openings": [{"proofs": {"x": 1}}, {"proofs": {"x": 2}}]}
    audience = {"knows": ["tienda"]}
    basis = reading_basis(audience, review)
    assert basis == reading_basis(audience, {**review, "critique": {"author": "otra"}}), VERDICT
    assert reading_basis({"knows": ["bar"]}, review)["audience"] != basis["audience"], VERDICT
    assert reading_basis(audience, {**review, "viewer": "Otra"})["audience"] != basis["audience"], VERDICT
    other = reading_basis(audience, {**review, "openings": [review["openings"][0], {"proofs": {"x": 3}}]})
    assert other["references"][0] == basis["references"][0] and other["references"][1] != basis["references"][1], VERDICT
    assert reading_basis(audience, None) is None, VERDICT
    assert "tienda" not in str(basis), PRIVACY


@pytest.mark.parametrize("links", [{"answer": "foto"}, {"answer": "foto", "next": [{"answer": "foto"}]}])
def test_the_basis_changes_when_another_known_proof_answers_the_opening(links):
    from script_review import reading_basis
    proofs = {"foto": {"at": "B1"}, "nota": {"at": "B2"}}
    another = {**links, **({"next": [{"answer": "nota"}]} if "next" in links else {"answer": "nota"})}
    before, after = [reading_basis({}, {"proofs": proofs, "openings": [opening, {"answer": "foto"}]})["references"]
                     for opening in (links, another)]
    assert before[0] != after[0] and before[1] == after[1], VERDICT


def test_the_basis_changes_when_the_profile_describes_another_audience(tmp_path, service):
    install_verifier(tmp_path, READ_CHECK)
    (tmp_path / "review.json").write_text(json.dumps({"critique": {"best": {"at": "G1"}}}), encoding="utf-8")
    script = json.loads((tmp_path / "script.json").read_text(encoding="utf-8"))
    script.pop("audience", None)
    (tmp_path / "script.json").write_text(json.dumps({**script, "profile": "tienda"}), encoding="utf-8")
    profile, sent = tmp_path / "Carpeta de trabajo/profiles/tienda.director.json", []
    profile.parent.mkdir(exist_ok=True)
    for known in ("factura", "planilla"):
        profile.write_text(json.dumps({"preferences": {"audience": {"jargon": {"CRM": known}}}}), encoding="utf-8")
        boundary = ReadingReloop(dict(service.script), 13)
        try:
            result = run_tool(tmp_path, boundary, *COMMANDS[0], "--review", "review.json")
            assert result.returncode == 0, result.stderr
            sent.append(writes(boundary)[-1][2]["basis"]["audience"])
            assert_private_audience(writes(boundary), known)
        finally:
            boundary.stop()
    assert sent[0] != sent[1], VERDICT


@pytest.mark.parametrize("command", [COMMANDS[0], COMMANDS[2]])
def test_a_reviewed_save_says_when_the_marked_proposal_appears(tmp_path, service, command):
    install_verifier(tmp_path, """import json, sys
json.load(sys.stdin)
print(json.dumps({"fingerprint": "una", "errors": [], "warnings": []}))
""")
    (tmp_path / "review.json").write_text(json.dumps({"openings": [
        {"trigger": "esta foto" if command[0] == "save" else "quedó"}, {"trigger": "la recuperás"}]}), encoding="utf-8")
    saved = run_tool(tmp_path, service, *command, "--review", "review.json")
    assert saved.returncode == 0, saved.stderr
    assert "propuesta a los 0,4 s, estimado con tu ritmo" in saved.stdout, diagnostic(
        "Se guardó un guion sin decir cuándo aparece su propuesta.", "La revisión ya marca esa frase.",
        "Revisá marked_values y print_script_times en tools/preproduction.py.") + saved.stdout


SIGNALS = diagnostic("El relleno no llegó a quien puede corregirlo.", "Se graba una demora que ya se había detectado.",
                     "Revisá spare_passages, print_signals y remember_signals en tools/preproduction.py.")
STALL = "Antes de seguir con la explicación vale la pena que prestemos atención a este tema."


def test_spare_passages_reach_the_preview_the_terminal_and_the_page_without_blocking(tmp_path, service):
    install_verifier(tmp_path, READ_CHECK)
    document = json.loads((tmp_path / "script.json").read_text(encoding="utf-8"))
    document["lineas"] = [f"Buscá en la papelera. {STALL}"]
    (tmp_path / "script.json").write_text(json.dumps(document), encoding="utf-8")
    boundary = ReadingReloop(dict(service.script), 13)
    try:
        (tmp_path / "review.json").write_text("{}", encoding="utf-8")
        preview = run_tool(tmp_path, boundary, *COMMANDS[1], "--review", "review.json", "--check")
        assert preview.returncode == 0, preview.stderr
        report = json.loads(preview.stdout)
        assert report["signals"][0]["signals"][0]["quote"] == STALL and report["errors"] == [], SIGNALS
        assert writes(boundary) == [], CHECK
        saved = run_tool(tmp_path, boundary, *COMMANDS[1])
        assert saved.returncode == 0 and f"[B1 filler.delay] «{STALL}»" in saved.stdout, SIGNALS + saved.stdout
        _, path, body = writes(boundary)[-1]
        assert path.endswith("/signals") and body["editado_base"] == 13, SIGNALS
        version = body["versions"][0]
        assert (version["opening"], version["id"]) == (1, "v-uno"), SIGNALS
        assert version["signals"][0]["at"] == "B1" and version["signals"][0]["quote"] == STALL, SIGNALS
    finally:
        boundary.stop()


def test_signals_of_words_that_changed_right_after_the_save_are_not_sent(tmp_path, service):
    document = json.loads((tmp_path / "script.json").read_text(encoding="utf-8"))
    document["lineas"] = [STALL]
    (tmp_path / "script.json").write_text(json.dumps(document), encoding="utf-8")
    install_verifier(tmp_path, READ_CHECK)
    boundary = ReadingReloop(dict(service.script), 14)
    try:
        saved = run_tool(tmp_path, boundary, *COMMANDS[1])
        assert saved.returncode == 0 and "se podría recortar" in saved.stderr, SIGNALS + saved.stderr
        assert not any(path.endswith("/signals") for _, path, _ in writes(boundary)), SIGNALS
    finally:
        boundary.stop()


def test_two_openings_alike_name_the_version_they_were_compared_with(tmp_path, service):
    install_verifier(tmp_path, READ_CHECK)
    document = json.loads((tmp_path / "script.json").read_text(encoding="utf-8"))
    document["gancho"] = "¿Qué horario muestra esta foto del estacionamiento?"
    document["ganchos_extra"] = [{"dice": "¿Qué horario muestra la foto del estacionamiento?"}]
    (tmp_path / "script.json").write_text(json.dumps(document), encoding="utf-8")
    boundary = ReadingReloop(dict(service.script), 13)
    try:
        saved = run_tool(tmp_path, boundary, *COMMANDS[1])
        assert saved.returncode == 0 and "filler.variant" in saved.stdout, SIGNALS + saved.stdout + saved.stderr
        _, path, body = writes(boundary)[-1]
        assert path.endswith("/signals") and body["versions"][1]["signals"][0]["against"] == "v-uno", SIGNALS
    finally:
        boundary.stop()


def test_a_passage_explained_later_is_cleared_from_the_page(tmp_path, service):
    install_verifier(tmp_path, READ_CHECK)
    document = json.loads((tmp_path / "script.json").read_text(encoding="utf-8"))
    document["lineas"] = [STALL]
    (tmp_path / "script.json").write_text(json.dumps(document), encoding="utf-8")
    (tmp_path / "review.json").write_text(json.dumps({"decisions": {
        "B1 filler.delay": "Imita al conductor que da vueltas y ahí está el chiste."}}), encoding="utf-8")
    boundary = ReadingReloop(dict(service.script), 13)
    boundary.known["versions"][0]["signals"] = [{"at": "B1", "quote": STALL}]
    try:
        saved = run_tool(tmp_path, boundary, *COMMANDS[1], "--review", "review.json")
        assert saved.returncode == 0 and "filler" not in saved.stdout, SIGNALS + saved.stderr
        _, path, body = writes(boundary)[-1]
        assert path.endswith("/signals") and body["versions"][0]["signals"] == [], SIGNALS
    finally:
        boundary.stop()


@pytest.mark.parametrize("decision", ["candidate", "priority"])
def test_prior_exposure_cannot_be_published_as_a_positive_verdict(tmp_path, service, decision):
    source = READ_CHECK.replace('"blind": True', '"blind": False').replace('"rewrite"', json.dumps(decision))
    install_verifier(tmp_path, source.replace('"approved": False', '"approved": True'))
    (tmp_path / "review.json").write_text(json.dumps({"critique": {"best": {"at": "G1"}}}), encoding="utf-8")
    result = run_tool(tmp_path, service, *COMMANDS[0], "--review", "review.json")
    assert result.returncode == 1 and "a ciegas" in result.stderr and not writes(service), VERDICT


def test_retry_after_a_failed_put_preserves_each_script_destination(tmp_path, service, monkeypatch):
    """A rejected write is invisible to the next GET, but its id is already in the batch."""
    # Fix only the subprocess wall clock used for identifiers, preserving timestamps and timeouts.
    (tmp_path / "sitecustomize.py").write_text("""
import time
original = time.strftime
def fixed_second(pattern, *args):
    if pattern == "%Y%m%d-%H%M%S" and not args:
        return "20261229-125158"
    return original(pattern, *args)
time.strftime = fixed_second
""", encoding="utf-8")
    monkeypatch.setenv("PYTHONPATH", str(tmp_path))
    install_verifier(tmp_path, LOCAL_CHECK)
    source = json.loads((tmp_path / "script.json").read_text(encoding="utf-8"))
    source.pop("recursos")
    pieces = []
    for title in ("Primero", "Segundo"):
        piece = {"script": f"{title}.json", "review": f"{title}.review.json"}
        (tmp_path / piece["script"]).write_text(json.dumps({**source, "titulo": title}), encoding="utf-8")
        (tmp_path / piece["review"]).write_text(json.dumps({"proof": "Nota privada"}), encoding="utf-8")
        pieces.append(piece)
    batch = tmp_path / "lote.json"
    batch.write_text(json.dumps(pieces), encoding="utf-8")
    attempts, stored = [], {}
    handler = service.server.RequestHandlerClass
    original_get = handler.do_GET

    def read(request):
        if request.path in stored:
            return request.answer(200, stored[request.path])
        return original_get(request)

    def write(request):
        body = json.loads(request.rfile.read(int(request.headers["content-length"])))
        attempts.append((request.path, body["titulo"]))
        if len(attempts) == 1:
            return request.answer(503, {"error": "Escritura interrumpida"})
        stored[request.path] = {**body, "id": request.path.split("/")[-1], "editado": 1}
        request.answer(200, stored[request.path])

    handler.do_GET, handler.do_PUT = read, write
    first = run_tool(tmp_path, service, "batch", batch.name)
    reason = diagnostic("Se mezclaron los destinos del lote.", "El reintento puede pisar otro guion.",
                        "Revisá las reservas de save_batch y free_id.")
    assert first.returncode == 1 and len(attempts) == 2, reason + first.stdout + first.stderr
    pending = batch.read_bytes()
    first_path, second_path = (path for path, title in attempts)
    assert first_path == "/api/preproduction/scripts/20261229-125158", reason
    assert second_path == first_path + "-2" and list(stored) == [second_path], reason
    retry = run_tool(tmp_path, service, "batch", batch.name)
    assert retry.returncode == 0 and batch.read_bytes() == pending, reason + retry.stdout + retry.stderr
    assert attempts[:2] == attempts[2:], reason
    assert {path: item["titulo"] for path, item in stored.items()} == {
        first_path: "Primero", second_path: "Segundo"}, reason


def test_shared_interest_is_bound_to_reading_without_private_answers(tmp_path, service):
    install_verifier(tmp_path, READ_CHECK.replace('review.get("critique")', '"lectura"'))
    critique = {"best": {"at": "G1"}, "map": [
        {"at": "B1", "quote": "Papelera", "question": "¿Dónde queda?", "change": "reading",
         "lost": "Se pierde tiempo para leer.", "by": "Privado"}],
        "risk": {"none": "Hay tiempo para comparar."}}
    (tmp_path / "demo.review.json").write_text(json.dumps({"critique": critique}))
    case = {"opening": "G1", "fingerprint": "huella", "cut": None, "account": "Privado", "synthetic": True}
    participant = {"case": case, "source": "participant", "authorized": True, "mode": "free", "group": "target",
                   "code": "Privado", "stop": "Privado", "share": {"at": "B1", "quote": "Papelera",
                   "reason": "Me sirvió la pausa."}}
    data = {"case": case, "critique": "lectura", "participants": [
        participant,
        {**participant, "case": {**case, "synthetic": 1}},
        {**participant, "case": {**case, "account": "Otra cuenta"}},
        {**participant, "share": {**participant["share"], "answer": "Privado"}},
    ]}
    boundary = ReadingReloop(dict(service.script), 13)
    try:
        for permitted, fingerprint, opening, quote, count in [
                (True, "huella", "G1", "Papelera", 1), (False, "huella", "G1", "Papelera", 0),
                (True, "otra", "G1", "Papelera", 0), (True, "huella", "G2", "Papelera", 0),
                (True, "huella", "G1", "Privado", 0)]:
            case["opening"] = opening
            participant["share"]["quote"] = quote
            participant["authorized"] = permitted
            case["fingerprint"] = fingerprint
            (tmp_path / "demo.calibration.json").write_text(json.dumps(data))
            result = run_tool(tmp_path, boundary, "save", "script.json", "--review", "demo.review.json")
            assert result.returncode == 0, result.stderr
            body = writes(boundary)[-1][2]
            reason = ("ERROR: se alteró el mapa de interés. POR QUÉ: solo se comparte la síntesis autorizada de esa apertura. "
                      "CÓMO: revisá tools/script_interest.py y repetí tools/tests/test_script_review.py.")
            assert "Privado" not in str(body), reason
            assert body["interest"][0]["change"] == "reading", reason
            assert body["noRisk"] == "Hay tiempo para comparar.", reason
            assert len([p for p in body["interest"] if p["source"] == "participant"]) == count, reason
    finally:
        boundary.stop()


@pytest.mark.parametrize("command", COMMANDS[1:])
def test_voice_exception_reads_the_current_document_permissions_before_writing(tmp_path, service, command):
    install_verifier(tmp_path, """
import json, sys
packet = json.load(sys.stdin)
allowed = packet.get("preferences", {}).get("preferences", [])
valid = (packet.get("documentId") == "20261221-180001" and "preferences" not in packet["script"]
         and "suggestions" not in packet["preferences"] and [item["id"] for item in allowed] == ["p1"])
print(json.dumps({"errors": [] if valid else ["Sin permiso vigente."], "warnings": [], "fingerprint": "abc"}))
""")
    service.preferences = {"owner": "ana", "preferences": [{"id": "p1"}], "everywhere": [], "suggestions": ["Privado"]}
    (tmp_path / "voice.json").write_text(json.dumps({"voice": {"B1": {"preferenceId": "p1"}}}))
    args = (*command, "--review", "voice.json")
    preview = run_tool(tmp_path, service, *args, "--check")
    assert preview.returncode == 0 and "Sin permiso vigente" not in preview.stdout, BLOCK
    service.preferences["preferences"] = []
    result = run_tool(tmp_path, service, *args)
    assert result.returncode == 1 and "Sin permiso vigente" in result.stderr, BLOCK
    assert writes(service) == [], BLOCK


def test_caption_check_precedes_upload_and_uses_the_stored_owner(tmp_path, service):
    install_verifier(tmp_path, """
import json, sys
packet = json.load(sys.stdin)
valid = packet == {"caption": "Experiencia propia", "profile": "ana", "documentId": "20261221-180001"}
print(json.dumps({"errors": ["Revisá la experiencia"] if valid else [], "warnings": [], "fingerprint": "abc"}))
""")
    service.preferences = {"owner": "ana", "preferences": [], "everywhere": []}
    (tmp_path / "edit.json").write_text(json.dumps({"descripcion": "Experiencia propia",
                                                    "recursos": {"archivos": ["guia.pdf"]}}))
    result = run_tool(tmp_path, service, "recording", SCRIPT_ID, "edit.json")
    assert writes(service) == [], BLOCK
    assert result.returncode == 1 and "Revisá la experiencia" in result.stderr, BLOCK
