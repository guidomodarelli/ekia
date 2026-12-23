"""Lint de los mensajes de las pruebas de tools, sin importar ni ejecutar los módulos.

Todo assert nativo lleva mensaje. En un archivo que importa `diagnostic`, también cada self.assert* y self.fail.
"""
import ast
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]


def lacks_diagnostic(node):
    """Whether `node` is a unittest check whose message has no ERROR, POR QUÉ and CÓMO."""
    if not (isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute) and isinstance(node.func.value, ast.Name)
            and node.func.value.id == "self" and (node.func.attr.startswith("assert") or node.func.attr == "fail")):
        return False
    message = "".join(part.value if isinstance(part, ast.Constant) and isinstance(part.value, str) else getattr(part, "id", "")
                      for argument in [*node.args, *node.keywords] for part in ast.walk(argument))
    return "diagnostic" not in message and not all(label in message for label in ("ERROR:", "POR QUÉ:", "CÓMO:"))


def main():
    failed = False
    for path in sorted((ROOT / "tools/tests").rglob("*.py")):
        tree = ast.parse(path.read_bytes(), filename=str(path.relative_to(ROOT)))
        diagnosed = any(isinstance(node, ast.ImportFrom) and node.module == "diagnostics" for node in tree.body)
        for node in ast.walk(tree):
            if diagnosed and lacks_diagnostic(node):
                print(f"ERROR: {path.relative_to(ROOT)}:{node.lineno} tiene un self.{node.func.attr} sin diagnóstico. "
                      "POR QUÉ: si falla, falta contexto para corregirlo. "
                      "CÓMO: pasale msg=diagnostic(error, por_qué, cómo) de tools/tests/diagnostics.py.", file=sys.stderr)
                failed = True
            if isinstance(node, ast.Assert) and node.msg is None:
                print(f"ERROR: {path.relative_to(ROOT)}:{node.lineno} tiene un assert sin mensaje. "
                      "POR QUÉ: si falla, falta contexto para corregirlo. "
                      "CÓMO: agregá un diagnóstico con ERROR, POR QUÉ, CÓMO y el archivo o comando concreto.",
                      file=sys.stderr)
                failed = True
    return int(failed)


if __name__ == "__main__":
    sys.exit(main())
