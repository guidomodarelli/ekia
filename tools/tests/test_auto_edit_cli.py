"""Observe the executable with closed stdin; no weights, workspace data or external network."""
import json
import os
from pathlib import Path
import subprocess
import sys

import pytest

from director.profiles import load_profile

COMMAND = (sys.executable, str(Path(__file__).resolve().parents[1] / 'auto_edit.py'))


def execute(*arguments):
    return subprocess.run([*COMMAND, *arguments], capture_output=True, text=True, encoding="utf-8",
                          env={**os.environ, "NO_COLOR": "1"}, stdin=subprocess.DEVNULL, timeout=10)


@pytest.mark.parametrize("args", [(), ("learn",), ("finish",)])
def test_help_describes_the_command_without_initializing_models(args):
    result = execute(*args, "--help")
    assert result.returncode == 0 and "--workspace" in result.stdout and "auto_edit.py" in result.stdout, (
        "ERROR: no se pudo consultar la ayuda. POR QUÉ: el comando debe ser descubrible incluso sin instalar el modelo. "
        "CÓMO: revisá el parser de tools/auto_edit.py.")
    assert not result.stderr and "\033" not in result.stdout, (
        "ERROR: la ayuda tiene ruido. POR QUÉ: se lee también desde un pipe. CÓMO: revisá tools/auto_edit.py --help.")


@pytest.mark.parametrize("args,field", [
    ([], "VIDEO"),
    (["learn", "--profile", "persona"], "--feedback"),
    (["learn", "--feedback", "menos música"], "--profile"),
    (["finish"], "BORRADOR"),
    (["clip.mp4", "--music", "tema.wav", "--no-music"], "--music"),
    (["clip.mp4", "--format", "cuadrado"], "--format"),
    (["clip.mp4", "--series-day", "9/8"], "--series-day"),
    (["clip.mp4", "--series-day", "ocho"], "--series-day"),
    (["clip.mp4", "--comment", "  "], "--comment"),
    (["clip.mp4", "--comment", "Hola", "--style", "ekia"], "--style kinetic"),
])
def test_usage_errors_do_not_prompt_or_load_weights(args, field):
    result = execute(*args)
    assert result.returncode == 2 and field in result.stderr and not result.stdout, (
        f"ERROR: no se señaló {field}. POR QUÉ: no hay terminal para responder. "
        "CÓMO: validá la invocación antes de abrir el modelo en tools/auto_edit.py.")
    assert "\033" not in result.stderr and "Traceback" not in result.stderr, (
        "ERROR: el fallo de uso volcó información técnica. POR QUÉ: ensucia el pipe. "
        "CÓMO: usá Console en tools/auto_edit.py.")


def test_learn_metrics_changes_the_next_edit_only_for_this_person(tmp_path):
    metrics = tmp_path / "data.json"
    metrics.write_text(json.dumps({"field": "strength", "baseline": {"value": 0.6, "retention": 0.4},
                                   "variant": {"value": 0.5, "retention": 0.6}}))
    result = execute("learn", "--workspace", tmp_path, "--profile", "uno", "--metrics", metrics)
    assert result.returncode == 0 and json.loads(result.stdout)["changes"] == {"strength": 0.5}, (
        f"ERROR: no se aplicó la comparación ({result.stderr}). POR QUÉ: el resultado debe guiar el perfil. "
        "CÓMO: conectá tools/auto_edit.py learn con director.learning.")
    assert load_profile(tmp_path, "uno")["preferences"].get("strength") == 0.5 and not load_profile(tmp_path, "dos")["preferences"], (
        "ERROR: el cambio se aplicó al perfil equivocado. POR QUÉ: las preferencias son privadas. "
        "CÓMO: revisá el perfil pasado a learn en tools/auto_edit.py.")
    assert "Verificando" not in result.stderr and "\033" not in result.stderr, (
        "ERROR: las métricas inicializan el modelo o usan color en el pipe. POR QUÉ: deben procesarse sin pesos. "
        "CÓMO: en tools/auto_edit.py separá métricas de correcciones.")


@pytest.mark.parametrize("args,detail", [
    (["missing.mp4"], "missing.mp4"),
    (["invalid.mp4"], "video"),
    (["invalid.mp4", "--output", "final.txt"], ".mp4"),
])
def test_preflight_before_loading_model_or_touching_the_destination(tmp_path, args, detail):
    (tmp_path / "invalid.mp4").write_bytes(b"sin datos")
    result = execute("--workspace", tmp_path, tmp_path / args[0], *args[1:])
    assert result.returncode == 1 and detail in result.stderr and not result.stdout, (
        f"ERROR: falta el diagnóstico de {detail}. POR QUÉ: la edición no puede arrancar. "
        "CÓMO: validá la entrada antes de la inferencia en tools/auto_edit.py.")
    assert "Cargando el modelo" not in result.stderr and not (tmp_path / "3 Edited").exists(), (
        "ERROR: se preparó un proyecto con un archivo roto. POR QUÉ: deja versiones vacías. "
        "CÓMO: validá el video antes de reservar la carpeta en tools/auto_edit.py.")


def test_resume_checks_the_draft_before_loading_model(tmp_path):
    result = execute("finish", tmp_path / "draft.json", "--workspace", tmp_path)
    assert result.returncode == 1 and "draft.json" in result.stderr and "Cargando" not in result.stderr, (
        "ERROR: se intentó reanudar una carpeta ajena al proyecto. POR QUÉ: el borrador depende de su corte. "
        "CÓMO: validá la ruta del borrador antes de abrir el modelo en tools/auto_edit.py.")


def test_malformed_metric_does_not_leak_input_or_change_preferences(tmp_path):
    metrics = tmp_path / "broken.json"
    metrics.write_text('{"field": "private draft"')
    result = execute("learn", "--workspace", tmp_path, "--profile", "ana", "--metrics", metrics)
    assert result.returncode == 1 and "--metrics" in result.stderr and "JSON" in result.stderr, (
        "ERROR: se perdió el origen del fallo de métricas. POR QUÉ: no se sabe qué información corregir. "
        "CÓMO: informá un JSON malformado en tools/auto_edit.py.")
    assert not (tmp_path / "profiles").exists() and "private draft" not in result.stderr and not result.stdout, (
        "ERROR: se registró una comparación inválida. POR QUÉ: puede cambiar futuras ediciones. "
        "CÓMO: validá los datos antes de aprender en tools/auto_edit.py.")


def test_project_can_request_automatic_graphics_before_opening_a_model(tmp_path):
    result = execute(tmp_path / "missing.mp4", "--workspace", tmp_path, "--graphics", "auto")
    assert result.returncode == 1 and "missing.mp4" in result.stderr, (
        "ERROR: no se aceptó --graphics auto. POR QUÉ: la pieza puede requerir otra selección que la del perfil. "
        "CÓMO: habilitá el modo automático en tools/auto_edit.py.")
