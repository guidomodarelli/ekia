"""Gate local reel uploads on the installed Slate verifier before starting Reloop."""
from pathlib import Path
import subprocess
import sys

from director.profile_data import KINETIC, local_path
from director.project import Project, project_settings


def verify_upload(work_folder, video, skill, transcript):
    """Only the registered workspace supplies executable code, never a path next to an arbitrary upload."""
    workspace = Path(work_folder)
    if not workspace.is_absolute():
        return
    workspace = workspace.resolve()
    source = Path(video).resolve()
    if not source.is_relative_to(workspace):
        return
    if skill != "reel" and not source.with_suffix(".layout.json").is_file():
        _, style = project_settings(Project(source), None, None)
        if style != KINETIC:
            return

    verify_reel(workspace, source, transcript)


def verify_reel(workspace, source, transcript=None):
    """Verify an output with code from the registered workspace."""
    verifier = local_path(workspace, "verification", "verify_reel.py")
    if not verifier.is_file():
        raise ValueError(f"Falta {verifier}. Restaurá el verificador de Slate y volvé a intentar.")
    command = [sys.executable, "-I", str(verifier), str(source)]
    if transcript:
        command.extend(["--transcripcion", str(Path(transcript).resolve())])
    # Reserve stdout for the upload's JSON, including when scale.py consumes it.
    result = subprocess.run(command, cwd=workspace, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                            encoding="utf-8", errors="replace")
    if result.returncode:
        raise ValueError(f"Falló la verificación de {source.name} (código {result.returncode}).\n{result.stdout}")
    print(result.stdout, end="", file=sys.stderr)
