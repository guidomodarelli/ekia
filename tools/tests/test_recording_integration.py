"""The local kit, compiled server and both recording clients on an isolated store."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

from test_reloop_integration import ReloopServer, TOOLS_DIR, wrangler_missing_reason


@unittest.skipIf(wrangler_missing_reason(), wrangler_missing_reason() or "")
class RecordingIntegrationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.workspace = tempfile.TemporaryDirectory(prefix="recording-integration-")
        cls.addClassCleanup(cls.workspace.cleanup)
        cls.server = ReloopServer(cls.workspace.name)
        cls.addClassCleanup(cls.server.stop)
        cls.server.prepare()
        cls.server.start()

    def test_local_vocabulary_signals_and_progress_survive_the_round_trip(self):
        script_id = "20261221-090000"
        script = {
            "estado": "en revisión",
            "titulo": "Clientes", "gancho": "¿Qué hacés con esa consulta?",
            "ganchos_extra": ["Usá una agenda de clientes."],
            "lineas": ["Abrí el <em>fichero</em> y guardá el nombre."],
            "cierre": "Guardalo para la próxima vez.", "pedido": {"tipo": "guardar"},
            "intencion": "educar", "forma": "demo",
            "profile": "secret-profile", "audience": {
                "viewer": "secret-viewer", "jargon": {"fichero": "agenda de clientes", "inédito": "otro secreto"}
            },
        }
        with tempfile.TemporaryDirectory(prefix="recording-kit-") as kit:
            path = Path(kit) / "script.json"
            path.write_text(json.dumps(script), encoding="utf-8")
            saved = subprocess.run(
                [sys.executable, os.path.join(TOOLS_DIR, "preproduction.py"), "save", str(path), "--id", script_id],
                env={**os.environ, "PYTHONIOENCODING": "utf-8", "EKIA_HOME": kit,
                     "RELOOP_URL": f"http://127.0.0.1:{self.server.port}"},
                capture_output=True, text=True, encoding="utf-8", timeout=120,
            )
        self.assertEqual(saved.returncode, 0,
                         "ERROR: falló el guardado. POR QUÉ: el guion debe llegar a Grabación. "
                         f"CÓMO: revisá tools/preproduction.py save. {saved.stderr}")
        _, document = self.server.request("GET", f"/api/preproduction/scripts/{script_id}")
        privacy = ("ERROR: llegaron datos del perfil al servidor. POR QUÉ: el control de vocabulario es local. "
                   "CÓMO: revisá qué campos se mandan en tools/preproduction.py save.")
        self.assertNotIn("secret", json.dumps(document), privacy)
        self.assertNotIn("inédito", json.dumps(document, ensure_ascii=False), privacy)
        self.assertFalse({"audience", "profile"}.intersection(document), privacy)
        self.assertEqual(document["estado"], "en revisión")
        status, approved = self.server.request("POST", f"/api/preproduction/scripts/{script_id}", {
            "estado": "por grabar", "editado_base": document["editado"],
        })
        self.assertEqual((status, approved.get("estado")), (200, "por grabar"), approved)
        path = f"/api/recording/{script_id}"
        status, current = self.server.request("GET", path)
        self.assertEqual(status, 200, f"ERROR: no abre la sesión. POR QUÉ: el guion quedó guardado. "
                                      f"CÓMO: revisá GET {path}.")
        self.assertIn({"blockId": "body-1", "code": "term", "openingIds": ["hook-1"],
                       "message": "Explicá «fichero» antes de nombrarlo."}, current.get("review", []),
                      "ERROR: el aviso de vocabulario no distingue las aperturas. POR QUÉ: solo la segunda "
                      "explica el término. CÓMO: comprobá las posiciones que envía preproduction.py save.")
        command = {"version": current["version"], "action": "complete", "blockId": "hook-1"}
        progress = ("ERROR: dos clientes no comparten el mismo avance. POR QUÉ: se puede duplicar una toma. "
                    f"CÓMO: revisá las versiones de POST {path}.")
        self.assertEqual(self.server.request("POST", path, command)[0], 200, progress)
        self.assertEqual(self.server.request("POST", path, command)[0], 409, progress)
        _, resumed = self.server.request("GET", path)
        self.assertEqual((resumed["currentBlock"], resumed["completedBlocks"]), ("hook-2", ["hook-1"]), progress)
        _, source = self.server.request("GET", f"/api/preproduction/scripts/{script_id}")
        original = ("ERROR: avanzar tocó material del guion. POR QUÉ: solo se confirma el bloque actual. "
                    "CÓMO: revisá complete en recording-session.ts.")
        self.assertEqual(source["partes"][0]["texto"], script["lineas"][0], original)
        self.assertEqual(source["recording"]["videoIds"], [], original)

    def test_local_review_protects_the_script_seen_by_recording_clients(self):
        """A rejected hook must leave the server's exact saved revision untouched."""
        identifier = "20261224-080001"
        path = f"/api/preproduction/scripts/{identifier}"
        reason = ("ERROR: no se respetó la revisión de una apertura. POR QUÉ: las dos pantallas leen esa versión. "
                  "CÓMO: revisá el orden de verificación y escritura en tools/preproduction.py.")
        with tempfile.TemporaryDirectory(prefix="review-kit-") as kit:
            workspace = Path(kit, "workspace")
            verifier = workspace / "verification" / "lint_script.py"
            verifier.parent.mkdir(parents=True)
            Path(kit, ".instalado").write_text(f"kit={workspace}\n", encoding="utf-8")
            verifier.write_text("""
import json, sys
packet = json.load(sys.stdin)
wanted = [item['dice'] for item in packet['openings']]
reasons = [] if packet['review'].get('openings') == wanted else ['Revisá las aperturas']
print(json.dumps({'errors': reasons, 'warnings': [], 'fingerprint': 'local'}))
""", encoding="utf-8")
            document = {"titulo": "Fotos", "gancho": "¿Cómo?", "lineas": ["Buscá la foto en la papelera."],
                        "forma": "demo", "intencion": "educar", "pedido": {"tipo": "ninguno"}}
            Path(kit, "script.json").write_text(json.dumps(document), encoding="utf-8")

            def run(*arguments):
                return subprocess.run(
                    [sys.executable, os.path.join(TOOLS_DIR, "preproduction.py"), *arguments, "--review", "review.json"],
                    cwd=kit, env={**os.environ, "EKIA_HOME": kit, "RELOOP_URL": f"http://127.0.0.1:{self.server.port}"},
                    text=True, capture_output=True, encoding="utf-8", timeout=30)

            evidence = {"openings": ["¿Cómo?"], "note": "texto reservado"}
            review = Path(kit, "review.json")
            review.write_text(json.dumps(evidence), encoding="utf-8")
            saved = run("save", "script.json", "--id", identifier)
            self.assertEqual(saved.returncode, 0, reason + saved.stderr)
            status, before = self.server.request("GET", path)
            self.assertEqual(status, 200, reason)
            extra = ("hook", identifier, "--says", "¿Dónde?")
            refused = run(*extra)
            self.assertNotEqual(refused.returncode, 0, reason)
            self.assertIn("Revisá las aperturas", refused.stderr, reason)
            self.assertEqual(self.server.request("GET", path), (200, before), reason)
            evidence["openings"].append("¿Dónde?")
            review.write_text(json.dumps(evidence), encoding="utf-8")
            accepted = run(*extra)
            self.assertEqual(accepted.returncode, 0, reason + accepted.stderr)
            status, after = self.server.request("GET", path)
            self.assertEqual(status, 200, reason)
            self.assertEqual(after["variantes"][0]["dice"], "¿Dónde?", reason)
            self.assertNotIn("texto reservado", json.dumps(after), reason)
