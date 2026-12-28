"""The actual renderer writes only private versions; inspect every public sidecar."""
import json
import subprocess

import pytest

from diagnostics import diagnostic

import ff
from director.delivery import invoke, publish
from director.project import reserve


@pytest.fixture
def request_job(tmp_path):
    clip = tmp_path / "video.mp4"
    subprocess.run([ff.ffmpeg(), "-v", "error", "-f", "lavfi", "-i", "testsrc2=s=176x96:d=1.1:r=25",
                    "-an", str(clip)], check=True)
    project = reserve(tmp_path, clip)
    attempt = project.work / "candidate"
    attempt.mkdir()
    captions = project.work / "video.words.json"
    captions.write_text(json.dumps([{"word": "Orden", "start": 0.0, "end": 0.9}]))
    candidate = attempt / project.output.name
    job = {"input": str(clip), "words": str(captions), "output": str(candidate),
           "format": "horizontal", "hook": ["En orden"], "editorial": {"zoom": 0.7}}
    return project, candidate, job


def test_release_preserves_all_outputs_and_checks_before_the_video(request_job):
    project, candidate, job = request_job
    issues = invoke(job, "ekia", project.work)
    assert not any(issue["severity"] == "error" for issue in issues) and candidate.is_file() and not project.output.exists(), (
        "ERROR: el render no quedó reservado. POR QUÉ: falta revisar el MP4. "
        "CÓMO: verificá la ruta del motor y la carpeta de intentos en tools/director/delivery.py.")
    report = {"attempts": [{"issues": issues}]}
    cuts = {"sin_cortes_verificables": "Prueba de una toma entera"}
    publish(project, candidate, report, cuts)
    assert project.output.read_bytes() == candidate.read_bytes(), (
        "ERROR: el MP4 final difiere del aprobado. POR QUÉ: se perdió el resultado del control. "
        "CÓMO: publicá solo el intento aprobado en tools/director/delivery.py.")
    for suffix in (".words.json", ".editorial.json"):
        assert project.output.with_suffix(suffix).read_bytes() == candidate.with_suffix(suffix).read_bytes(), (
            f"ERROR: se perdió {suffix}. POR QUÉ: las palabras y medidas deben viajar con el video. "
            "CÓMO: revisá publish en tools/director/delivery.py.")
    assert json.loads(project.output.with_suffix(".cuts.json").read_text(encoding="utf-8")) == cuts, (
        "ERROR: se perdió el manifiesto. POR QUÉ: falta comprobar los cortes. "
        "CÓMO: trasladá las rutas en tools/director/delivery.py.")
    assert json.loads(project.output.with_suffix(".director.json").read_text(encoding="utf-8")) == report, (
        "ERROR: se perdió el informe. POR QUÉ: faltan las causas y los intentos de revisión. "
        "CÓMO: guardá el informe en tools/director/delivery.py.")


def test_rejected_render_keeps_the_cause_without_publishing_it(request_job):
    project, candidate, job = request_job
    issues = invoke({**job, "sub_y": 250, "hook_y": 250}, "ekia", project.work)
    assert ("overlap", "error") in [(item["code"], item["severity"]) for item in issues], (
        "ERROR: el motor ocultó una superposición. POR QUÉ: se necesita el motivo para corregir la edición. "
        "CÓMO: revisá la lectura del informe de reel.py en tools/director/delivery.py.")
    with pytest.raises(RuntimeError, match="superpuestos"):
        publish(project, candidate, {"attempts": [{"issues": issues}]}, {})
    assert not project.output.exists(), (
        "ERROR: se publicó un intento rechazado. POR QUÉ: el destinatario recibe un video ilegible. "
        "CÓMO: verificá la aprobación antes de entregar en tools/director/delivery.py.")


def test_a_file_added_during_review_survives(request_job):
    project, candidate, job = request_job
    project.output.with_suffix(".cuts.json").write_text("Otro")
    candidate.write_text("Sin revisar")
    with pytest.raises(ValueError, match="versión"):
        publish(project, candidate, {"attempts": [{"issues": []}]}, {})
    assert not project.output.exists() and project.output.with_suffix(".cuts.json").read_text() == "Otro", (
        "ERROR: se perdió un archivo ajeno. POR QUÉ: la revisión puede tardar varios minutos. "
        "CÓMO: comprobá la exclusividad de cada salida en tools/director/delivery.py.")


def test_authorized_proofs_only_follow_the_selected_private_render(request_job):
    project, candidate, job = request_job
    job.update(format="vertical", visual_reviews=["autonomy", "independence"], keep_review_hook=True)
    issues = invoke(job, "ekia", project.work)
    review = candidate.parent / "review"
    (review / "otro.txt").write_text("Interno")
    voice = review / "previews" / f"{candidate.stem}.voice-processed.wav"
    sibling = voice.with_name("body_v1.voice-processed.wav")
    voice.write_bytes(b"selected")
    sibling.write_bytes(b"sibling")
    captions = review / candidate.with_suffix(".srt").name
    captions.write_text("1\n00:00:00,000 --> 00:00:00,900\nOrden\n")
    publish(project, candidate, {"attempts": [{"issues": issues}]}, {})
    published = project.output.parent / "review"
    assert (published / "previews" / voice.name).read_bytes() == voice.read_bytes() and not (
        published / "previews" / sibling.name).exists(), diagnostic(
        "Se mezclaron referencias de piezas distintas.",
        "cada montaje requiere su propia pista de voz.",
        "revisá los nombres de los archivos en editorial/review_copies.py.")
    assert (published / captions.name).read_bytes() == captions.read_bytes(), diagnostic(
        "Se perdió el subtítulo elegido.",
        "se rompería la accesibilidad de la entrega.",
        "comprobá la copia del SRT en director/delivery.py.")
    assert not (published / "otro.txt").exists(), diagnostic(
        "Se publicó un archivo de trabajo.",
        "el paquete debe contener solo evidencia prevista.",
        "limitá los adjuntos en director/delivery.py.")
    samples = []
    for name in ("autonomy.mp4", "independence.mp4"):
        path = published / "previews" / name
        assert path.read_bytes() == (review / "previews" / name).read_bytes(), diagnostic(
            "La prueba pertenece a otro intento.",
            "la primera lectura evaluaría otra edición.",
            "revisá link_copies en editorial/review_copies.py.")
        tracks = subprocess.check_output([ff.ffprobe(), "-v", "error", "-show_entries", "stream=codec_type",
                                          "-of", "json", str(path)])
        assert json.loads(tracks)["streams"] == [{"codec_type": "video"}], diagnostic(
            "Hay una pista adicional en la copia muda.",
            "el sonido o los subtítulos pueden revelar el relato.",
            "revisá los mapas con ffprobe y reel.py.")
        samples.append(subprocess.check_output([ff.ffmpeg(), "-v", "error", "-ss", "0.4",
                                               "-i", str(path), "-frames:v", "1", "-pix_fmt", "gray",
                                               "-f", "rawvideo", "-"]))
    # The input and camera match. Only the chosen identifying hook differs.
    assert sum(abs(left - right) > 45 for left, right in zip(*samples)) > 100, diagnostic(
        "Las dos imágenes de revisión son iguales.",
        "se perdieron los identificadores aprobados para la primera prueba.",
        "revisá la selección de capas en editorial/visual.py.")


@pytest.mark.parametrize("name", ["previews/autonomy.mp4", "previews/independence.mp4", "reel_v1.srt",
                                  "previews/reel_v1.voice-processed.wav"])
def test_competing_review_files_are_never_replaced(request_job, name):
    project, candidate, _ = request_job
    destination = project.output.parent / "review" / name
    destination.parent.mkdir(parents=True)
    destination.write_text("Previo")
    candidate.write_text("Nuevo")
    with pytest.raises(ValueError, match="versión"):
        publish(project, candidate, {"attempts": [{"issues": []}]}, {})
    assert not project.output.exists() and destination.read_text() == "Previo", diagnostic(
        "Una salida ocupada dejó una entrega parcial.",
        "las pruebas anteriores deben conservarse.",
        "revisá la reserva de acompañantes en director/delivery.py.")


@pytest.mark.parametrize("folder,first,second", [
    ("../other", "first.mp4", "second.mp4"),
    ("previews", "../other.mp4", "second.mp4"),
    ("previews", "first.mp4", "first.mp4"),
    ("previews", "first.mp4", "source.wav"),
])
def test_an_editor_layout_cannot_redirect_or_alias_an_isolated_review(tmp_path, folder, first, second):
    from editorial.review_copies import companions

    template = tmp_path / "plantillas/edicion.json"
    template.parent.mkdir()
    template.write_text(json.dumps({"revision": {"avances": folder},
                                    "pruebas": {"autonomy": first, "independence": second}}))
    with pytest.raises(ValueError, match="pruebas|prueba|avances|MP4"):
        companions(tmp_path / "version/video.mp4", tmp_path)
    assert not (tmp_path / "version").exists(), diagnostic(
        "Se escribió una prueba en una ruta inválida.",
        "cada versión necesita pruebas separadas.",
        "validá la plantilla antes de crear archivos en editorial/review_copies.py.")
