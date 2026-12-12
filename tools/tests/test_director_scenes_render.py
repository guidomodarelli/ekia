"""Measure real WebGL renders when the kit's browser is installed."""
import json
from pathlib import Path
import subprocess

import numpy as np
import pytest

import ff
from director.scenes import materialize
from editorial.b_roll import MATTE, validate

REPAIR = "CÓMO: revisá la escena en tools/director/scenes.py y repetí pytest tests/test_director_scenes_render.py."


@pytest.fixture(scope="module", autouse=True)
def browser():
    package = Path(__file__).resolve().parents[2] / "reloop"
    command = [ff.node(), "-p", "require('playwright-core').chromium.executablePath()"]
    installed = Path(subprocess.check_output(command, cwd=package, text=True).strip())
    if not installed.exists():
        pytest.skip("La prueba completa requiere Chromium. Desde reloop, corré bunx playwright-core install chromium.")


def _frames(path):
    pixels = subprocess.check_output([
        ff.ffmpeg(), "-nostdin", "-v", "error", "-i", path, "-vf", "scale=192:144",
        "-pix_fmt", "rgb24", "-f", "rawvideo", "-",
    ])
    return np.frombuffer(pixels, dtype=np.uint8).reshape(-1, 144, 192, 3).astype(float)


def _assert_matte(frames, name):
    """Check every side after resizing, including the far edge of the cast shadow."""
    sides = (frames[:, 0], frames[:, -1], frames[:, :, 0], frames[:, :, -1])
    for side, pixels in zip(("arriba", "abajo", "izquierda", "derecha"), sides, strict=True):
        delta = np.abs(pixels - MATTE)
        assert np.median(delta, axis=1).max() <= 1, (
            f"ERROR: el fondo de {name} se aparta de {MATTE} ({side}). POR QUÉ: se ve un rectángulo. {REPAIR}")
        assert delta.max() <= 4, (
            f"ERROR: salto de {delta.max()} en {name} ({side}). POR QUÉ: se corta una sombra en el margen. {REPAIR}")


def test_independent_3d_shot_fits_exactly_without_an_audio_track(tmp_path):
    entries = [{"id": "suitcase_full", "start": 0.28, "end": 0.64}]
    progress = []
    result = materialize(entries, {}, tmp_path / "versión nueva", progress=progress.append)
    assert len(result) == 1 and progress, (
        f"ERROR: no se generó el apoyo. POR QUÉ: una escena puede pedirse sin las demás. {REPAIR}")
    validate(result, 2, 25)
    path = result[0]["path"]
    info = json.loads(subprocess.check_output([
        ff.ffprobe(), "-v", "error", "-show_streams", "-of", "json", path,
    ]))["streams"]
    assert len(info) == 1 and info[0]["codec_name"] == "h264" and info[0]["avg_frame_rate"] == "25/1", (
        f"ERROR: pistas inesperadas en el apoyo. POR QUÉ: el audio y el ritmo pertenecen al corte. {REPAIR}")
    tags = [info[0].get(key) for key in ("pix_fmt", "color_range", "color_space", "color_primaries", "color_transfer")]
    assert tags == ["yuv420p", "tv", "bt709", "bt709", "bt709"], (
        f"ERROR: color del apoyo incompleto {tags}. POR QUÉ: los motores pueden interpretar distinto la señal. {REPAIR}")
    frames = _frames(path)
    _assert_matte(frames, "suitcase_full")
    assert len(frames) == 9, (
        f"ERROR: el apoyo dura {len(frames)} cuadros. POR QUÉ: 0,28 a 0,64 s son nueve cuadros. {REPAIR}")
    assert np.mean(np.abs(frames[0] - frames[-1])) > 0.5, (
        f"ERROR: la valija quedó quieta. POR QUÉ: el plano necesita movimiento visible. {REPAIR}")
    assert ((frames[0, :, :, 0] > 180) & (frames[0, :, :, 2] < 110)).sum() > 300, (
        f"ERROR: el primer cuadro no muestra las carpetas. POR QUÉ: el pedido fue valija llena. {REPAIR}")


def _yellow(frames):
    return np.count_nonzero((frames[..., 0] > 180) & (frames[..., 1] > 70) & (frames[..., 2] < 110), axis=(-2, -1))


def _green(frames):
    return np.count_nonzero((frames[..., 1] > 120) & (frames[..., 0] < 100) & (frames[..., 2] < 145), axis=(-2, -1))


@pytest.fixture(scope="module")
def sequence(tmp_path_factory):
    states = [
        ("empty", .10, .30), ("full", .30, .74), ("squeezed", .74, 1.22),
        ("room", 1.52, 1.91), ("new_client", 1.91, 2.27), ("closed", 2.27, 2.71),
        ("full", 3.0, 3.04),
    ]
    requested = [{"id": f"suitcase_{state}", "start": start, "end": end} for state, start, end in states]
    output = materialize(requested, {}, tmp_path_factory.mktemp("timeline"))
    validate(output, 4, 25)
    assert [(clip["start"], clip["end"]) for clip in output] == [(start, end) for _, start, end in states], (
        f"ERROR: se desplazó la secuencia. POR QUÉ: una aparición se desligó de la frase que ilustra. {REPAIR}")
    return [_frames(clip["path"]) for clip in output]


def test_contents_follow_action_from_empty_to_full(sequence):
    empty, full = sequence[:2]
    assert _yellow(empty).max() < 40 and _yellow(full)[0] < 40 and _yellow(full)[-1] > 300, (
        f"ERROR: faltó el llenado. POR QUÉ: cambió la historia del objeto entre dos frases contiguas. {REPAIR}")


def test_binders_leave_and_return_without_crossing_the_edges(tmp_path):
    states = [("full", 0, .04), ("empty", .04, 1.08), ("full", 1.08, 2.12), ("squeezed", 2.12, 2.52)]
    inserts = [{"id": f"suitcase_{name}", "start": start, "end": end} for name, start, end in states]
    clips = materialize(inserts, {}, tmp_path)
    initial, leaving, returning, bouncing = [_frames(clip["path"]) for clip in clips]
    assert _yellow(initial)[0] > 300 and _yellow(leaving)[-1] < 40 and _yellow(returning)[0] < 40, (
        f"ERROR: no se vació la valija. POR QUÉ: la segunda acción necesita partir del interior vacío. {REPAIR}")
    assert _yellow(returning)[-1] > 300 and _yellow(bouncing).min() > 300, (
        f"ERROR: se perdieron carpetas. POR QUÉ: la valija debe volver a llenarse antes del rebote. {REPAIR}")
    for action in (leaving, returning):
        assert np.count_nonzero(_yellow(action[:, :36]) > 20) >= 3, (
            f"ERROR: faltó el recorrido de las carpetas. POR QUÉ: deben elevarse por encima del contenido. {REPAIR}")
    frames = np.concatenate((leaving, returning, bouncing))
    blue = (frames[..., 2] > 145) & (frames[..., 0] < 100)
    assert blue.sum(axis=(1, 2)).min() > 900, (
        f"ERROR: desapareció la valija. POR QUÉ: el cuerpo debe seguir visible durante todo el gesto. {REPAIR}")
    # A four-pixel band here corresponds to a 16-pixel margin in the encoded insert.
    for side, band in (("superior", frames[:, :4]), ("inferior", frames[:, -4:]),
                       ("izquierdo", frames[:, :, :4]), ("derecho", frames[:, :, -4:])):
        clipped = np.flatnonzero(band.max(axis=(1, 2, 3)) > 100)
        assert not clipped.size, (
            f"ERROR: borde {side} invadido en los cuadros {clipped.tolist()}. "
            f"POR QUÉ: se corta el objeto antes de salir del plano. {REPAIR}")


def test_lid_press_changes_then_returns_without_hiding_contents(sequence):
    squeezed = sequence[2]
    top = squeezed[:, :44, :, :]
    distances = np.mean(np.abs(top - top[0]), axis=(1, 2, 3))
    assert distances.max() > 2 * distances[-1] and _yellow(squeezed).min() > 300, (
        f"ERROR: la tapa no rebotó. POR QUÉ: la valija debe seguir llena luego del intento de cerrar. {REPAIR}")


def test_room_is_visible_from_first_frame_after_a_cutaway(sequence):
    full = _yellow(sequence[1])[-1]
    room = _yellow(sequence[3])
    assert 100 < room[0] < full * .84 and room[-1] > 100, (
        f"ERROR: no queda lugar libre. POR QUÉ: al volver de cámara la valija ya debe tener espacio. {REPAIR}")


def test_new_client_is_visually_distinct(sequence):
    green = _green(sequence[4])
    assert green[0] < 20 and green[-1] > 70, (
        f"ERROR: falta la carpeta verde. POR QUÉ: se pierde la diferencia entre espacio libre y un ingreso. {REPAIR}")


def test_closed_case_covers_the_files_and_return_restores_them(sequence):
    closed, last = sequence[-2:]
    assert _yellow(closed)[0] > 100 and _yellow(closed)[-1] < 40, (
        f"ERROR: siguen viéndose documentos con la tapa cerrada. POR QUÉ: las formas se atraviesan. {REPAIR}")
    assert len(last) == 1 and _yellow(last)[0] > 300, (
        f"ERROR: al volver no se mostró la valija llena. POR QUÉ: la entrada dura un solo cuadro. {REPAIR}")


def test_document_thickness_and_new_client_without_a_suitcase(tmp_path):
    result = materialize([{"id": "folder_fat", "start": 0, "end": .32},
                          {"id": "folder_thin", "start": .32, "end": .72},
                          {"id": "folder_client", "start": .72, "end": 1.16}], {}, tmp_path)
    thick, thin, client = [_frames(shot["path"]) for shot in result]
    assert _yellow(thick)[-1] > 1.5 * _yellow(thin)[-1] > 300, (
        f"ERROR: no se distingue el grosor de las carpetas. POR QUÉ: se pierde la comparación. {REPAIR}")
    assert _green(client)[-1] > 900 and _yellow(client)[-1] < 100, (
        f"ERROR: falta la carpeta verde en solitario. POR QUÉ: el nuevo ingreso pasa desapercibido. {REPAIR}")
    blue = (thick[:, :, :, 2] > 150) & (thick[:, :, :, 0] < 100)
    assert blue.sum() < 100, (
        f"ERROR: la valija sigue en un plano de documentos. POR QUÉ: la nueva escena arrastra objetos ajenos. {REPAIR}")


def test_closing_the_case_never_discards_the_new_client(sequence):
    upper_quarter = sequence[-2][:, :36]
    assert _green(upper_quarter).max() < 20, (
        f"ERROR: la carpeta nueva sale al cerrar. POR QUÉ: la acción inversa contradice el relato. {REPAIR}")


def test_installed_3d_runtime_can_render_offline():
    from director.scenes import available

    assert available() is True, (
        f"ERROR: el equipo con WebGL no queda habilitado. POR QUÉ: no se pueden ofrecer escenas. {REPAIR}")


@pytest.fixture(scope="module")
def everyday(tmp_path_factory):
    names = ["clock", "clock_ringing", "tasks_pending", "tasks_done",
             "computer", "computer_web", "computer_lesson"]
    entries = [{"id": name, "start": index * 9 / 25, "end": (index + 1) * 9 / 25}
               for index, name in enumerate(names)]
    output = materialize(entries, {}, tmp_path_factory.mktemp("everyday"))
    validate(output, 3, 25)
    result = {}
    for name, clip in zip(names, output, strict=True):
        streams = json.loads(subprocess.check_output([
            ff.ffprobe(), "-v", "error", "-show_streams", "-of", "json", clip["path"],
        ]))["streams"]
        frames = _frames(clip["path"])
        assert len(streams) == 1 and streams[0]["codec_name"] == "h264" and len(frames) == 9, (
            f"ERROR: {name} tiene duración o pistas incorrectas. POR QUÉ: se altera la voz o el ritmo. {REPAIR}")
        _assert_matte(frames, name)
        result[name] = frames
    return result


def _changes(frames):
    return float(np.max(np.mean(np.abs(frames - frames[0]), axis=(1, 2, 3))))


def test_alarm_moves_the_bells_without_an_unrelated_insert(everyday):
    clock = everyday["clock"]
    alarm = everyday["clock_ringing"]
    assert _yellow(clock)[0] > 450 and _changes(clock) > .3, (
        f"ERROR: el reloj no tiene campanas o está quieto. POR QUÉ: se pierde la referencia de tiempo. {REPAIR}")
    assert _changes(alarm[:, :55]) > 1.6 * _changes(clock[:, :55]), (
        f"ERROR: el despertador no se activa. POR QUÉ: la imagen no distingue la alarma del reloj. {REPAIR}")


def test_task_list_cannot_claim_completion_early(everyday):
    pending = _green(everyday["tasks_pending"])
    done = _green(everyday["tasks_done"])
    assert pending.max() < 15 and done[0] < 15 and done[-1] > 95, (
        f"ERROR: las tildes no se corresponden con el estado. POR QUÉ: se anticipa o se oculta la finalización. {REPAIR}")
    assert _changes(everyday["tasks_pending"]) > .3 and _changes(everyday["tasks_done"]) > 1, (
        f"ERROR: se detuvo la lista de tareas. POR QUÉ: una pausa se confunde con un cuadro congelado. {REPAIR}")


def test_computer_can_display_a_web_page_then_a_video(everyday):
    computer = everyday["computer"]
    web = everyday["computer_web"]
    lesson = everyday["computer_lesson"]
    assert all(_changes(frames) > .3 for frames in (computer, web, lesson)), (
        f"ERROR: no hay movimiento en la computadora. POR QUÉ: se pierde el cambio de actividad. {REPAIR}")
    assert np.mean(np.abs(web[-1] - computer[-1])) > 15 and np.mean(np.abs(lesson[-1] - web[-1])) > 8, (
        f"ERROR: no cambió la pantalla. POR QUÉ: navegar y reproducir un video tienen que distinguirse. {REPAIR}")
    assert _yellow(lesson)[-1] > 90, (
        f"ERROR: falta el avance del video. POR QUÉ: el reproductor no se reconoce en el celular. {REPAIR}")


def test_open_lesson_directly_without_inserting_a_website(tmp_path):
    clips = materialize([{"id": "computer", "start": 0, "end": .04},
                         {"id": "computer_lesson", "start": .04, "end": .48}], {}, tmp_path)
    frames = _frames(clips[1]["path"])
    # Bright paper content may not flash into the dark player as its window opens.
    white = (frames[:, 43:97, 60:140].min(axis=3) > 200).sum(axis=(1, 2))
    assert white.max() < 270, (
        f"ERROR: aparece una pantalla ajena a la clase. POR QUÉ: el plano cambia sin que lo pida el relato. {REPAIR}")
