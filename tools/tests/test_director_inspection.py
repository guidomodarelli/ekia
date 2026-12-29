"""Inspect real media and layout evidence using recorded responses only at the model boundary."""
import json
import subprocess

import pytest

import ff
from director.inspection import inspect_render, repair_job
from director.schema import parse_answer


def check(condition, detail):
    assert condition, (f"ERROR: {detail} POR QUÉ: una entrega autónoma puede perder parte del mensaje. "
                       "CÓMO: revisá tools/director/inspection.py y corré pytest tests/test_director_inspection.py.")


class Viewer:
    def __init__(self, **findings):
        self.findings = findings
        self.calls = []

    def ask(self, system, prompt, schema, *, images=(), max_tokens=512):
        self.calls.append((system, prompt, images))
        reply = {key: self.findings.get(key, "clear") for key in schema["properties"]}
        return parse_answer(json.dumps(reply), schema)


@pytest.fixture(scope="module")
def video(tmp_path_factory):
    path = tmp_path_factory.mktemp("edit") / "sample.mp4"
    subprocess.run([ff.ffmpeg(), "-v", "error", "-f", "lavfi", "-i", "testsrc2=size=180x320:rate=25:d=2",
                    "-f", "lavfi", "-i", "sine=frequency=390:sample_rate=16000:duration=2",
                    "-c:v", "libx264", "-c:a", "aac", str(path)], check=True)
    return path


WORDS = [{"word": "Primero", "start": 0, "end": 0.45},
         {"word": "te", "start": 0.45, "end": 0.53},
         {"word": "fijás.", "start": 0.53, "end": 1.2}]


def drawn(identifier, label, start, stop):
    return {"kind": "text", "label": label, "id": f"text-{identifier}",
            "boxes": [[frame, 25, 126, 110, 153] for frame in range(start, stop)]}


def make_layout(video, tmp_path, elements):
    import shutil
    copy = tmp_path / "render.mp4"
    shutil.copyfile(video, copy)
    layout = {"elements": elements, "fps": 25, "frame_count": 50}
    copy.with_suffix(".layout.json").write_text(json.dumps(layout), encoding="utf-8")
    return copy


def test_omitted_short_word_cannot_hide_behind_a_title_with_the_same_text(video, tmp_path):
    trial = make_layout(video, tmp_path, [drawn("0001-01", "TE", 0, 30), drawn("0002-01", "primero", 0, 21),
                                           drawn("0003-01", "fijás", 12, 39)])
    issues = inspect_render(Viewer(), trial, WORDS, {"hook": ["TE"]}, {"source": video})
    check(any(issue["code"] == "caption_missing" and issue["severity"] == "error" and "0.45" in issue["message"]
              for issue in issues), "Se aprobó un subtítulo omitido que solo aparecía en el título.")


def test_ink_before_a_word_starts_is_not_readable_during_speech(video, tmp_path):
    trial = make_layout(video, tmp_path, [drawn("0001-01", "Inicio", 0, 20), drawn("0002-01", "Primero", 0, 18),
                                           drawn("0002-02", "te", 7, 11), drawn("0003-01", "fijás", 12, 39)])
    issues = inspect_render(Viewer(), trial, WORDS, {"hook": ["Inicio"]}, {"source": video})
    check(any(issue["code"] == "caption_missing" for issue in issues), "El texto desapareció antes de la voz.")


def test_repeated_word_needs_an_independent_ink_event(video, tmp_path):
    words = [dict(word="sí", start=0.1, end=0.4), dict(word="sí", start=0.4, end=0.9)]
    trial = make_layout(video, tmp_path, [drawn("0002-01", "Sí.", 0, 30)])
    issues = inspect_render(Viewer(), trial, words, {}, {"source": video})
    check(len([item for item in issues if item["code"] == "caption_missing"]) == 1,
          "Una sola caja de tinta figuró como dos subtítulos.")


def test_reading_warning_for_brief_ink_does_not_block_present_words(video, tmp_path):
    trial = make_layout(video, tmp_path, [drawn("0002-01", "PRIMERO", 0, 18), drawn("0002-02", "Te", 11, 14),
                                           drawn("0003-01", "fijás", 12, 39)])
    issues = inspect_render(Viewer(), trial, WORDS, {}, {"source": video})
    check(not any(issue["severity"] == "error" for issue in issues), "La revisión confundió un título y una palabra.")
    check(any(issue["code"] == "brief_caption" and issue["severity"] == "warning" for issue in issues),
          "No se avisó que el subtítulo pasó demasiado rápido.")


def test_bad_layout_stops_inspection_with_actionable_error(video, tmp_path):
    trial = make_layout(video, tmp_path, [drawn("0002-01", "Primero", 0, 17)])
    trial.with_suffix(".layout.json").write_text("{}", encoding="utf-8")
    with pytest.raises(RuntimeError, match="layout.json"):
        inspect_render(Viewer(), trial, WORDS, {}, {"source": video})


@pytest.mark.parametrize("category", ["contrast", "crowding", "continuity"])
def test_visual_inspection_uses_actual_frames_and_only_warns_on_uncorroborated_observations(video, category):
    viewer = Viewer(problem=category)
    messages = []
    original = {"source": video, "visual": {"summary": "Private description"}, "voice": {"pitch_hz": [90.0]}}
    issues = inspect_render(viewer, video, WORDS, {"summary": "Hidden plan", "inserts": []}, original,
                            progress=messages.append)
    check(any(item["code"] == "visual_" + category and item["severity"] == "warning" for item in issues),
          f"Se ignoró o se trató como hecho la sugerencia del modelo sobre {category}.")
    check(len(viewer.calls) == 1 and messages, "Se omitió la pasada visual o su avance.")
    role, prompt, images = viewer.calls[0]
    check("contraprueba" in role, "La pasada visual no pide comprobar el defecto por cuenta propia.")
    check(len(images) == 1 and images[0].startswith(b"\xff\xd8"), "El revisor no recibió el JPEG del MP4.")
    for private in (str(video), "Private description", "Hidden plan", WORDS[0]["word"]):
        check(private not in role + prompt, "El modelo leyó datos del proyecto antes de mirar el resultado.")


def test_model_can_clear_a_no_dialogue_video(video):
    viewer = Viewer()
    findings = inspect_render(viewer, video, [], {}, {"source": video})
    check(not findings and len(viewer.calls) == 1, "Se salteó la revisión o se inventó una falla de diálogo.")


def test_an_invalid_video_never_passes_review(tmp_path):
    bad = tmp_path / "bad.mp4"
    bad.write_bytes(b"not a video")
    with pytest.raises(RuntimeError, match="MP4"):
        inspect_render(Viewer(), bad, [], {}, {})


@pytest.mark.parametrize("code", ["music_level", "voice_masked"])
def test_repair_lowers_only_competing_background_audio(code):
    job = {"input": "source.mp4", "words": "current.words.json", "music": "score.wav", "music_level_db": -22,
           "editorial": {"zoom": 0.4}, "b_roll": []}
    result = repair_job(job, [{"code": code, "severity": "error"}])
    check(result == {**job, "music_level_db": -28}, "No se redujo la música en una copia del mismo montaje.")
    check(job["music_level_db"] == -22, "La corrección modificó los datos del intento anterior.")
    check(repair_job({**job, "music_level_db": -40}, [{"code": code, "severity": "error"}]) is None,
          "Se pidió otro render sin margen para bajar el volumen.")


@pytest.mark.parametrize("code", ["overlap", "safe_area"])
def test_repair_clears_colliding_location_without_changing_style(code):
    job = {"format": "horizontal", "hook_y": 500, "sub_y": 500, "hook_color": "red", "hook": ["Se lee"]}
    result = repair_job(job, [{"code": code, "severity": "error"}])
    check(result == {"format": "horizontal", "hook_color": "red", "hook": ["Se lee"]},
          "No se recuperó el espacio del formato seleccionado.")
    check(repair_job(result, [{"code": code, "severity": "error"}]) is None,
          "Se reintentó una superposición sin cambio de posición disponible.")


def test_repair_uses_contrast_and_size_only_for_proven_faults():
    job = {"sub_size": 38, "hook_size": 140, "hook": ["Una"], "music": "bed.wav"}
    result = repair_job(job, [{"code": "contrast", "severity": "error"},
                              {"code": "text_size", "severity": "error"}])
    check(result and result["boxed"] and result["sub_boxed"] and result["sub_size"] > job["sub_size"]
          and result["hook_size"] == job["hook_size"], "La corrección no protege el contraste y tamaño del texto.")


def test_do_not_retry_unrelated_or_unverified_issues():
    findings = [{"code": "visual_contrast", "severity": "warning"}, {"code": "ending", "severity": "error"},
                {"code": "caption_missing", "severity": "error"}, {"code": "format", "severity": "error"},
                {"code": "overlap", "check": "Encimados", "severity": "error"}]
    check(repair_job({"hook_y": 13, "music": "partitura.wav"}, findings) is None,
          "Se cambió un parámetro sin evidencia de que corrija el problema.")


def alternate_mix(source, folder, filter_graph):
    result = folder / "mixed.mp4"
    subprocess.run([ff.ffmpeg(), "-v", "error", "-i", str(source), "-filter_complex", filter_graph,
                    "-map", "0:v:0", "-map", "[audio]", "-c:v", "copy", "-c:a", "aac", str(result)], check=True)
    return result


@pytest.mark.parametrize("gain", [0.05, 4])
def test_reviewer_compares_speech_to_the_owner_track_in_the_final_mix(video, tmp_path, gain):
    mixed = alternate_mix(video, tmp_path, "sine=frequency=812:duration=2,volume=" + str(gain)
                           + "[bed];[0:a][bed]amix=inputs=2:normalize=0[audio]")
    issues = inspect_render(Viewer(), mixed, WORDS, {}, {"source": video})
    check(any(item["code"] == "voice_masked" for item in issues) == (gain == 4),
          "La revisión no distinguió la base bajita de la que tapa la voz.")


def test_a_disappearing_word_blocks_publication_even_with_good_integrated_volume(video, tmp_path):
    mixed = alternate_mix(video, tmp_path, "[0:a]volume=0:enable='between(t,0.50,1.30)'[audio]")
    issues = inspect_render(Viewer(), mixed, WORDS, {}, {"source": video})
    check(any(item["code"] == "voice_missing" and item["severity"] == "error" for item in issues),
          "Se perdió una palabra del corte sin aviso de audio.")


def test_an_incomplete_voice_comparison_cannot_pass(video, tmp_path):
    with pytest.raises(RuntimeError, match="audio"):
        inspect_render(Viewer(), video, WORDS, {}, {"source": tmp_path / "absent.mp4"})


@pytest.mark.parametrize("engine", ["kinetic", "public"])
def test_scattered_text_is_not_a_collision_when_boxes_are_known(video, tmp_path, engine):
    import shutil
    if engine == "kinetic":
        trial = make_layout(video, tmp_path, [drawn("0001-01", "Texto", 0, 15),
                                               {**drawn("0002-01", "Otro", 0, 20), "boxes": [[2, 5, 270, 143, 288]]}])
        report = trial.with_suffix(".layout.json")
    else:
        trial = tmp_path / "public.mp4"
        shutil.copyfile(video, trial)
        report = trial.with_suffix(".editorial.json")
        report.write_text(json.dumps({"boxes": [
            {"start": 0, "end": 1, "layer": "hook", "x": 15, "y": 35, "width": 134, "height": 40},
            {"start": 0, "end": 1, "layer": "text", "x": 15, "y": 190, "width": 134, "height": 45}]}))
    viewer = Viewer(problem="crowding", frame="1")
    clear = inspect_render(viewer, trial, [], {}, {})
    check(not clear, "La hoja de cuadros pareció una superposición entre textos bien separados.")
    corrupted = json.loads(report.read_text())
    if engine == "kinetic":
        corrupted["elements"][1]["boxes"] = [[2, 5, 125, 140, 150]]
    else:
        corrupted["boxes"][1]["y"] = 50
    report.write_text(json.dumps(corrupted))
    issues = inspect_render(viewer, trial, [], {}, {})
    check(any(item["code"] == "visual_crowding" for item in issues), "Se ignoró una superposición comprobable.")


def test_continuity_detects_and_repairs_a_camera_flash_in_all_timelines(video):
    inserts = [{"id": "first", "start": 0.1, "end": 0.7}, {"id": "second", "start": 0.82, "end": 1.7}]
    job = {"inserts": inserts, "b_roll": [{"start": shot["start"], "end": shot["end"], "path": shot["id"]+".png"}
                                         for shot in inserts]}
    issues = inspect_render(Viewer(), video, WORDS, job, {"source": video})
    check(any(item["code"] == "camera_flash" for item in issues), "Se perdió el retorno de tres cuadros sin control.")
    fixed = repair_job(job, issues)
    check(fixed and fixed["b_roll"][0]["end"] == 0.82 and fixed["inserts"][0]["end"] == 0.82,
          "El material y los tiempos corregidos no coinciden.")
    check(job["b_roll"][0]["end"] == 0.7 and job["inserts"][0]["end"] == 0.7,
          "Se perdió la evidencia del primer intento al reparar.")
    check(not inspect_render(Viewer(), video, WORDS, fixed, {"source": video}),
          "Persistió el destello de cámara en la segunda revisión.")


def test_short_spoken_word_cannot_disappear_while_other_words_remain(video, tmp_path):
    mixed = alternate_mix(video, tmp_path, "[0:a]volume=0:enable='between(t,0.3,0.72)'[audio]")
    words = [{"word": "te", "start": 0.45, "end": 0.53}, {"word": "espero", "start": 0.85, "end": 1.35}]
    issues = inspect_render(Viewer(), mixed, words, {}, {"source": video})
    check(any(issue["code"] == "voice_missing" and "0.45" in issue["message"] for issue in issues),
          "La mezcla perdió un término de 80 milisegundos sin advertirlo.")


@pytest.fixture(scope="module")
def longer_cut(tmp_path_factory):
    path = tmp_path_factory.mktemp("sequence") / "lecture.mp4"
    subprocess.run([ff.ffmpeg(), "-v", "error", "-f", "lavfi", "-i", "testsrc2=size=320x180:rate=25:d=9.16",
                    "-c:v", "libx264", str(path)], check=True)
    return path


@pytest.mark.parametrize("engine", ["public", "kinetic"])
def test_repeated_insert_uses_a_sliding_window_and_preserves_the_draft(longer_cut, tmp_path, engine):
    from copy import deepcopy
    trial = make_layout(longer_cut, tmp_path, []) if engine == "kinetic" else longer_cut
    inserts = [{"id": "diagram", "start": start, "end": end}
               for start, end in [(0.17, 3.68), (4.0, 4.45), (5.74, 6.28), (7.58, 8.33)]]
    job = {"inserts": inserts, "b_roll": [{"path": f"clip-{i}.mp4", "start": item["start"], "end": item["end"]}
                                          for i, item in enumerate(inserts)]}
    original = deepcopy(job)
    issues = inspect_render(Viewer(), trial, [], job, {})
    warnings = [issue for issue in issues if issue["code"] == "insert_repetition"]
    check(len(warnings) == 1 and warnings[0]["severity"] == "warning",
          "Se pasó por alto la triple repetición del mismo apoyo en el tramo final.")
    check("diagram" in warnings[0]["message"] and "4.00" in warnings[0]["message"],
          "El aviso no identifica el recurso y el arranque del tramo repetido.")
    check(repair_job(job, issues) is None and job == original,
          "La revisión reescribió una secuencia decidida por la persona.")


@pytest.mark.parametrize("states, starts", [
    (["loaded", "loaded", "empty", "loaded"], [0.2, 1.2, 2.2, 3.2]),
    (["loaded", "loaded", "loaded"], [0.2, 1.2, 5.21]),
])
def test_a_changed_state_or_a_distant_callback_is_not_a_repeated_insert(longer_cut, states, starts):
    inserts = [{"family": "shelf", "id": state, "start": start, "end": start + 0.5}
               for state, start in zip(states, starts)]
    issues = inspect_render(Viewer(), longer_cut, [], {"inserts": inserts}, {})
    check(not issues, "Se confundió un cambio de estado o una reaparición distante con una repetición.")
