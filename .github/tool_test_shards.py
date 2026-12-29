"""Reparte los archivos de tests de tools entre los jobs del CI.

Uso: python .github/tool_test_shards.py <índice desde 0> <total>   → los archivos de ese job, relativos a tools/
     python .github/tool_test_shards.py --render <índice> <total>  → lo mismo, con los que dibujan con Chromium

Cada archivo sale en un solo lugar: se reparten del más lento al más corto, siempre al job con menos
trabajo. Un archivo nuevo entra solo. Los segundos solo equilibran: si quedan viejos, no se pierde ningún test.
"""
from pathlib import Path
import sys

TOOLS = Path(__file__).resolve().parents[1] / "tools"
#: They draw with Chromium: they run one at a time, in jobs of their own.
RENDER_FILES = ("tests/test_director_scenes_render.py", "tests/test_hybrid_reel.py", "tests/test_hyperframes.py",
                "tests/test_motion_render.py", "tests/test_reel_render.py")
#: Seconds of the slowest files on four cores (pytest --junitxml).
SECONDS = {
    "tests/test_watcher_integration.py": 236, "tests/test_director_scenes_render.py": 160, "tests/test_reloop_integration.py": 70,
    "tests/test_scene_board_integration.py": 54, "tests/test_reel_render.py": 42,
    "tests/test_motion_render.py": 40, "tests/test_reloop_dev.py": 38, "tests/test_reloop_build.py": 23,
    "tests/test_director_composition.py": 14,
    "tests/test_compare_edits_integration.py": 12, "tests/test_director_inspection.py": 11, "tests/test_hyperframes.py": 10,
    "tests/test_install.py": 10, "tests/test_preproduction_recording_command.py": 10, "tests/test_auto_edit_graphics.py": 10,
    "tests/test_auto_edit_draft.py": 9, "tests/test_auto_edit_assets.py": 9, "tests/test_attentive_video_state.py": 8,
    "tests/test_auto_edit_delivery.py": 7, "tests/test_recording_integration.py": 7, "tests/test_b_roll.py": 6,
}
#: What any other file takes.
DEFAULT_SECONDS = 1


def discovered(tools=TOOLS):
    """Every test file, with the names pytest looks for."""
    files = {path.relative_to(tools).as_posix() for pattern in ("test_*.py", "*_test.py") for path in (tools / "tests").rglob(pattern)}
    return sorted(files)


def shards(files, total):
    """`files` in `total` lists that take about the same."""
    lists, loads = [[] for _ in range(total)], [0] * total
    for file in sorted(files, key=lambda name: (-SECONDS.get(name, DEFAULT_SECONDS), name)):
        lightest = loads.index(min(loads))
        lists[lightest].append(file)
        loads[lightest] += SECONDS.get(file, DEFAULT_SECONDS)
    return lists


def main(arguments):
    files = discovered()
    render, numbers = arguments[:1] == ["--render"], [argument for argument in arguments if argument != "--render"]
    if len(numbers) != 2 or not all(number.isdigit() for number in numbers) or int(numbers[0]) >= int(numbers[1]):
        print(__doc__, file=sys.stderr)
        return 2
    index, total = map(int, numbers)
    chosen = shards([file for file in files if (file in RENDER_FILES) == render], total)[index]
    if not chosen:
        print("ERROR: este job quedó sin tests. POR QUÉ: pasaría en verde sin probar nada. "
              "CÓMO: bajá la cantidad de shards en .github/workflows/ci.yml.", file=sys.stderr)
        return 1
    print("\n".join(chosen))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
