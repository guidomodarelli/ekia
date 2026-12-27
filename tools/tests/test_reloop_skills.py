"""Exercise real project, installation and personal skills in separate directories."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

from diagnostics import diagnostic

TOOLS = Path(__file__).resolve().parents[1]


class SkillLocationTests(unittest.TestCase):
    def setUp(self):
        self.home = Path(self.enterContext(tempfile.TemporaryDirectory())).resolve()
        self.project = self.home / "edición con espacios"
        self.other = self.home / "otro"
        self.project.mkdir()
        self.other.mkdir()

    def skill(self, directory, name="editar-reels", runtime=".claude"):
        file = directory / runtime / "skills" / name / "SKILL.md"
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(f"# {name}", encoding="utf-8")
        return str(file)

    def lookup(self, name, *, assigned=True, target=False):
        environment = {**os.environ, "HOME": str(self.home), "USERPROFILE": str(self.home),
                       "PYTHONPATH": str(TOOLS), "EKIA_HOME": str(self.home),
                       "RELOOP_FARO_TASK": "1" if assigned else "0", "RELOOP_FARO_WORKSPACE": str(self.project)}
        operation = ("reloop.learning_target(sys.argv[1])" if target else
                     "[reloop.skill_md(sys.argv[1]), reloop.created_skills()]")
        result = subprocess.run(
            [sys.executable, "-c", f"import reloop,json,sys; print(json.dumps({operation}))", name],
            env=environment, cwd=self.other, text=True, encoding="utf-8", capture_output=True, timeout=30)
        self.assertEqual(result.returncode, 0, msg=diagnostic(
            f"No se pudo consultar la skill de prueba {name}.", "Falta comprobar la ubicación desde otra carpeta.",
            f"Revisá la carga de tools/reloop.py en el Python del kit. {result.stderr}"))
        return json.loads(result.stdout)

    def test_local_claude_skill_takes_precedence_over_personal_installation(self):
        self.skill(self.home)
        selected = self.skill(self.project)
        self.assertEqual(self.lookup("editar-reels")[0], selected, msg=diagnostic(
            "Se ignoró la skill que trae el proyecto.", "Se usaría una copia personal desactualizada.",
            "Revisá la prioridad de .claude en _skill_roots."))

    def test_codex_skills_are_found_without_a_global_installation(self):
        selected = self.skill(self.project, runtime=".agents")
        self.skill(self.project, "spot", ".agents")
        self.skill(self.project, "spot")
        self.skill(self.project, "serie", ".agents")
        self.assertEqual(self.lookup("editar-reels"), [selected, ["serie", "spot"]], msg=diagnostic(
            "Falta la entrada de Codex o se duplicó otra.", "Una misma skill se registra varias veces o no se ofrece.",
            "Compará .agents y .claude en created_skills."))

    def test_a_registered_project_does_not_learn_from_the_current_directory(self):
        self.skill(self.other)
        self.assertIsNone(self.lookup("editar-reels")[0], msg=diagnostic(
            "Apareció una skill de otra carpeta.", "El director podría aprender en el proyecto equivocado.",
            "Comprobá work_folder antes de consultar el directorio actual."))

    def test_personal_skill_remains_available_outside_the_project_catalog(self):
        selected = self.skill(self.home, "taller")
        self.assertEqual(self.lookup("taller"), [selected, ["taller"]], msg=diagnostic(
            "Se perdió la skill personal.", "La carpeta no incluía esa entrada.",
            "Revisá la búsqueda final en SKILLS_DIR."))

    def test_only_unassigned_commands_can_use_the_current_project(self):
        selected = self.skill(self.other, runtime=".agents")
        self.assertEqual(self.lookup("editar-reels", assigned=False)[0], selected, msg=diagnostic(
            "Se ignoró la carpeta actual sin proyecto registrado.", "Reloop queda sin guía al probar una carpeta nueva.",
            "Comprobá el caso sin registro en _skill_roots."))

    def test_identifiers_cannot_resolve_a_skill_outside_the_root(self):
        self.skill(self.project, "externa")
        self.assertIsNone(self.lookup("../skills/externa")[0], msg=diagnostic(
            "Se aceptó una ruta con directorios superiores.", "Permitiría elegir otra entrada fuera del catálogo.",
            "Verificá la validación del nombre en skill_md."))
        self.assertIsNone(self.lookup(str(self.project / ".claude/skills/externa"))[0], msg=diagnostic(
            "Se aceptó una ruta absoluta.", "El nombre de una skill no puede apuntar a otro proyecto.",
            "Revisá SKILL_VALUE_PATTERN antes de resolver rutas."))

    def test_workspace_link_does_not_expose_another_projects_skill(self):
        external = Path(self.skill(self.other, "privada")).parent
        alias = self.project / ".claude/skills/privada"
        alias.parent.mkdir(parents=True)
        alias.symlink_to(external, target_is_directory=True)
        self.assertEqual(self.lookup("privada"), [None, []], msg=diagnostic(
            "La lista incluyó un enlace externo.", "Reloop podría mezclar instrucciones entre proyectos.",
            "Revisá el destino real del archivo en _skill_file."))

    def test_feedback_cannot_follow_a_guide_into_another_project(self):
        external = self.other / "editable.md"
        external.write_text("Otra persona", encoding="utf-8")
        alias = self.project / "skill-rules" / "taller.md"
        alias.parent.mkdir()
        alias.symlink_to(external)
        self.assertIn("Falta taller/SKILL.md", self.lookup("taller", target=True), msg=diagnostic(
            "El informe ocultó la falta de una guía local.", "Usar una guía enlazada puede mezclar clientes.",
            "Revisá el destino real en project_rules."))
        personal = self.skill(self.home, "taller")
        self.assertIn(personal, self.lookup("taller", target=True), msg=diagnostic(
            "Reloop dejó de ofrecer el destino personal.", "La guía enlazada pertenece a otro proyecto.",
            "Verificá la búsqueda de learning_target cuando falta una guía propia."))

    def test_a_local_guide_is_available_even_before_the_skill_is_installed(self):
        guide = self.project / "skill-rules" / "editar-reels.md"
        guide.parent.mkdir()
        guide.write_text("Pedir una segunda mirada", encoding="utf-8")
        self.assertIn(str(guide), self.lookup("editar-reels", target=True), msg=diagnostic(
            "Falta la guía incluida por el equipo.", "El informe exigiría una instalación personal innecesaria.",
            "Consultá project_rules al inicio de learning_target."))
