"""Lint de los assert nativos de las pruebas de tools, sin importar ni ejecutar los módulos."""
import ast
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]


def main():
    failed = False
    for path in sorted((ROOT / "tools/tests").rglob("*.py")):
        tree = ast.parse(path.read_bytes(), filename=str(path.relative_to(ROOT)))
        for node in ast.walk(tree):
            if isinstance(node, ast.Assert) and node.msg is None:
                print(f"ERROR: {path.relative_to(ROOT)}:{node.lineno} tiene un assert sin mensaje. "
                      "POR QUÉ: si falla, falta contexto para corregirlo. "
                      "CÓMO: agregá un diagnóstico con ERROR, POR QUÉ, CÓMO y el archivo o comando concreto.",
                      file=sys.stderr)
                failed = True
    return int(failed)


if __name__ == "__main__":
    sys.exit(main())
