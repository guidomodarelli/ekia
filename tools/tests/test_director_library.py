"""The project folder is the complete authorization boundary for automatic indexing."""
import io
import json
from pathlib import Path
import shutil
import subprocess

from PIL import Image
import pytest

import ff
from director.library import index_assets, load_assets, validate_folder
from director.runtime import IMAGE_MAX_TOKENS
from director.scenes import materialize
from director.schema import parse_answer
from editorial.b_roll import validate


def diagnostic(problem, impact, instruction):
    return f"ERROR: {problem}. POR QUÉ: {impact}. CÓMO: {instruction} en tools/director/library.py."


class Vision:
    """Exercise the kit schema with responses at the external inference boundary."""

    def __init__(self):
        self.requests = []

    def ask(self, system, prompt, schema, *, images, max_tokens):
        self.requests.append((system, prompt, schema, images))
        answer = {}
        keys = schema["required"]
        columns = 1 if len(keys) == 1 else 2
        rows = 1 if len(keys) <= 2 else 2
        with Image.open(io.BytesIO(images[0])) as picture:
            colors = picture.convert("RGB").resize((columns, rows), Image.Resampling.BOX)
            for index, key in enumerate(keys):
                row, column = divmod(index, columns)
                red, _, blue = colors.getpixel((column, row))
                answer[key] = {"description": "Hoja roja" if red > blue else "Hoja azul", "family": "Papél"}
        return parse_answer(json.dumps(answer), schema)


@pytest.fixture()
def source(tmp_path):
    folder = tmp_path / "private-folder"
    folder.mkdir()
    return folder


def test_image_and_clip_survive_the_original_without_reindexing(tmp_path, source):
    model = Vision()
    work = tmp_path / "draft"
    secret = "private-label"
    photo = source / f"{secret}.PNG"
    Image.new("RGBA", (72, 80), "red").save(photo)
    clip = source / "video.mp4"
    subprocess.run([ff.ffmpeg(), "-v", "error", "-f", "lavfi", "-i", "color=blue:s=48x32:d=1.2",
                    "-c:v", "libx264", str(clip)], check=True)
    (source / "other").mkdir()
    Image.new("RGB", (20, 20), "yellow").save(source / "other" / "unapproved.jpg")
    progress = []
    catalog, files = index_assets(model, source, work, progress=progress.append)
    assert len(catalog) == len(files) == 2, diagnostic(
        "se perdieron medios o entraron subcarpetas", "la selección cambia", "indexá solo archivos directos")
    still, motion = catalog
    assert still == {"id": still["id"], "family": "project_papel", "description": "Hoja roja", "kind": "image"}, (
        diagnostic("descripción o familia incorrecta", "afecta la continuidad", "analizá los píxeles de la imagen"))
    assert motion == dict(still, id=motion["id"], description="Hoja azul", kind="video", duration=1.2), diagnostic(
        "no se identificó el clip", "el plano puede exceder su duración", "medí su pista visual y enviá muestras")
    assert all(item["id"].startswith("project_") and Path(files[item["id"]]).parent == work / "assets"
               for item in catalog), diagnostic(
        "id o archivo ajeno al proyecto", "se pueden mezclar bibliotecas", "aislá la copia privada de cada versión")
    assert [Path(files[item["id"]]).read_bytes() for item in catalog] == [photo.read_bytes(), clip.read_bytes()], (
        diagnostic("se alteraron los recursos", "el render pierde calidad", "copiá los archivos completos"))
    assert progress and len(model.requests) == 1, diagnostic(
        "falta el avance por lote", "indexar una carpeta puede tardar", "agrupá recursos e informá el progreso")
    persisted = (work / "assets/index.json").read_text(encoding="utf-8")
    for private in [str(source), secret, "video.mp4"]:
        assert private not in repr(model.requests) + repr(progress) + persisted, diagnostic(
            "se filtró un nombre de archivo", "expone datos al modelo", "separá rutas y descripciones")
    shutil.rmtree(source)
    assert load_assets(work) == (catalog, files), diagnostic(
        "el borrador depende de los originales", "impide reanudar", "leé solo copias privadas de la versión")
    timeline = [{"id": still["id"], "start": 0, "end": 1}, {"id": motion["id"], "start": 1, "end": 2.2}]
    inserts = materialize(timeline, files, work / "render")
    validate(inserts, duration=2.2, fps=25)
    assert [shot["path"] for shot in inserts] == [files[item["id"]] for item in catalog], diagnostic(
        "el montaje usó otro archivo", "cambia el contenido del plano", "conservá los ids hasta materializar")


@pytest.mark.parametrize("issue", ["missing", "empty", "too-many", "unknown", "corrupt", "link",
                                   "hardlink", "directory-link", "root-link"])
def test_bad_source_is_reported_before_inference(tmp_path, source, issue):
    model = Vision()
    work = tmp_path / "draft"
    other = tmp_path / "elsewhere.png"
    Image.new("RGB", (12, 12), "red").save(other)
    if issue != "empty":
        shutil.copyfile(other, source / "first.png")
    if issue == "missing":
        source = tmp_path / "absent"
    elif issue == "too-many":
        for index in range(64):
            shutil.copyfile(other, source / f"extra{index}.png")
    elif issue == "unknown":
        (source / "other.txt").write_text("texto")
    elif issue == "corrupt":
        (source / "unreadable.png").write_bytes(b"broken")
    elif issue == "link":
        (source / "copy.png").symlink_to(other)
    elif issue == "hardlink":
        (source / "copy.png").hardlink_to(other)
    elif issue == "directory-link":
        (source / "folder").symlink_to(tmp_path, target_is_directory=True)
    elif issue == "root-link":
        link = tmp_path / "alias"
        link.symlink_to(source, target_is_directory=True)
        source = link
    with pytest.raises(ValueError, match="--assets"):
        index_assets(model, source, work)
    assert not model.requests and not (work / "assets").exists(), diagnostic(
        "se procesó material inválido", "riesgo de mezclar proyectos o dejar un borrador incompleto",
        "validá la carpeta completa antes de inferir")


def test_each_request_fits_a_small_multimodal_context(tmp_path, source):
    for index in range(64):
        Image.new("RGB", (22, 22), "blue" if index % 3 else "red").save(source / f"{index:02d}.jpg")
    model = Vision()
    catalog, files = index_assets(model, source, tmp_path / "draft")
    assert len(files) == len(catalog) == 64 and all(
        item["description"] == ("Hoja azul" if index % 3 else "Hoja roja") for index, item in enumerate(catalog)
    ), diagnostic("se alteró el catálogo", "se puede elegir la toma equivocada", "conservá cada asociación")
    assert all(1 <= len(images) <= 6 for _, _, _, images in model.requests), diagnostic(
        "lote demasiado grande", "se excede el contexto de llama-server", "procesá a lo sumo seis vistas por vez")
    visual_budget = sum(len(images) * IMAGE_MAX_TOKENS for _, _, _, images in model.requests)
    assert visual_budget <= 16 * IMAGE_MAX_TOKENS, diagnostic(
        "el análisis de 64 apoyos supera el costo de 16 vistas", "demora innecesariamente el trabajo en CPU",
        "agrupá hasta cuatro apoyos por vista conservando el orden")


def test_failure_leaves_no_partial_index_and_retry_preserves_previous_version(tmp_path, source):
    class NoResponse:
        def ask(self, *args, **kwargs):
            raise RuntimeError("Sin respuesta del modelo local")

    Image.new("RGB", (24, 24), "blue").save(source / "photo.png")
    work = tmp_path / "draft"
    with pytest.raises(RuntimeError, match="modelo local"):
        index_assets(NoResponse(), source, work)
    assert not list(work.iterdir()), diagnostic(
        "quedó material de un intento incompleto", "bloquea la reanudación", "publicá solo un catálogo entero")
    saved = index_assets(Vision(), source, work)
    with pytest.raises(ValueError, match="versión"):
        index_assets(Vision(), source, work)
    assert load_assets(work) == saved, diagnostic(
        "se sobrescribió el borrador", "la selección original se perdió", "guardá cada versión por separado")


@pytest.mark.parametrize("problem", ["missing", "empty", "duplicate", "id", "family", "index-link", "file-link",
                                     "hardlink", "replaced", "wrong-path", "outside", "absolute"])
def test_resume_is_confined_to_identical_private_copies(tmp_path, source, problem):
    original = source / "original.png"
    Image.new("RGB", (24, 24), "blue").save(original)
    work = tmp_path / "draft"
    _, files = index_assets(Vision(), source, work)
    index = work / "assets" / "index.json"
    manifest = json.loads(index.read_text(encoding="utf-8"))
    entry = manifest["catalog"][0]
    media = Path(files[entry["id"]])
    if problem == "missing":
        index.unlink()
    elif problem == "index-link":
        outside = index.rename(tmp_path / "other.json")
        index.symlink_to(outside)
    elif problem == "file-link":
        media.unlink()
        media.symlink_to(original)
    elif problem == "hardlink":
        media.unlink()
        media.hardlink_to(original)
    elif problem == "replaced":
        Image.new("RGB", (24, 24), "red").save(media)
    else:
        if problem == "empty":
            manifest["catalog"] = []
        elif problem == "duplicate":
            manifest["catalog"].append(entry)
        elif problem == "id":
            entry["id"] = "camera"
        elif problem == "family":
            entry["family"] = "template"
        elif problem == "wrong-path":
            entry["path"] = media.rename(media.with_name("other.png")).name
        elif problem == "outside":
            entry["path"] = "../../private-folder/original.png"
        elif problem == "absolute":
            entry["path"] = str(original)
        index.write_text(json.dumps(manifest), encoding="utf-8")
    with pytest.raises(ValueError):
        load_assets(work)


def test_video_preview_starts_where_the_real_insert_starts(tmp_path, source):
    clip = source / "start.mp4"
    subprocess.run([ff.ffmpeg(), "-v", "error", "-f", "lavfi", "-i",
                    "color=blue:s=64x48:d=1,drawbox=color=red:t=fill:enable='eq(n,0)'",
                    "-c:v", "libx264", str(clip)], check=True)
    model = Vision()
    index_assets(model, source, tmp_path / "draft")
    with Image.open(io.BytesIO(model.requests[0][3][0])) as sheet:
        first = sheet.getpixel((sheet.width // 6, sheet.height // 2))
        last = sheet.getpixel((sheet.width * 5 // 6, sheet.height // 2))
    assert first[0] > first[2] and last[0] < last[2], diagnostic(
        "el mosaico perdió el inicio o el cambio del plano", "b_roll reproduce desde el primer cuadro",
        "incluí el instante cero y las muestras posteriores en orden")


def test_invisible_rgb_and_private_exif_are_not_sent_to_the_model(tmp_path, source):
    picture = Image.new("RGBA", (60, 30), (255, 0, 0, 0))
    metadata = Image.Exif()
    metadata[274] = 6
    metadata[270] = "private-caption"
    picture.save(source / "alpha.png", exif=metadata)
    model = Vision()
    index_assets(model, source, tmp_path / "draft")
    with Image.open(io.BytesIO(model.requests[0][3][0])) as preview:
        color = preview.getpixel((0, 0))
        assert not preview.getexif() and preview.height > preview.width and max(color) == min(color), diagnostic(
            "orientación, transparencia o datos EXIF incorrectos", "el modelo percibiría una imagen distinta",
            "aplicá la orientación y el canal alfa al crear la vista previa")


class SubjectModel:
    """Send controlled subject labels through the same schema used by local inference."""

    def __init__(self, family, description="Silueta de fondo gris"):
        self.label = {"family": family, "description": description}

    def ask(self, system, prompt, schema, *, images, max_tokens):
        labels = {key: self.label for key in schema["required"]}
        return parse_answer(json.dumps(labels), schema)


@pytest.mark.parametrize("family", ["desconocido", "Desconocida", "Vídeo", "imagen", "clip", "fotografía",
                                    "Ilustración", "ícono", "objeto", "sin identificar"])
def test_unidentifiable_objects_do_not_become_the_same_family(tmp_path, source, family):
    for name in ["first", "second"]:
        Image.new("RGB", (24, 24), "gray").save(source / f"{name}.png")
    catalog, _ = index_assets(SubjectModel(family), source, tmp_path / "draft")
    assert all(entry["family"] == entry["id"] for entry in catalog), diagnostic(
        "se agruparon objetos sin identificar", "se puede sugerir una falsa continuidad", "asigná familias individuales")


@pytest.mark.parametrize(("family", "description", "field"), [
    ("", "Silueta de fondo gris", "family"),
    ("x" * 21, "Silueta de fondo gris", "family"),
    ("papel", "x" * 129, "description"),
])
def test_inference_requires_a_subject_and_a_short_caption(tmp_path, source, family, description, field):
    Image.new("RGB", (24, 24), "gray").save(source / "photo.png")
    with pytest.raises(RuntimeError, match=rf"centro\.{field}"):
        index_assets(SubjectModel(family, description), source, tmp_path / "draft")
    assert not (tmp_path / "draft" / "assets").exists(), diagnostic(
        "se publicó una respuesta incompleta", "impide corregir el índice", "validá la respuesta antes de guardar")


@pytest.mark.parametrize("count", [1, 2, 3, 4])
def test_each_region_is_classified_before_its_visual_details(tmp_path, source, count):
    for index in range(count):
        Image.new("RGB", (24, 24), "red").save(source / f"{index}.png")
    model = Vision()
    catalog, _ = index_assets(model, source, tmp_path / "draft")
    _, _, schema, images = model.requests[0]
    regions = schema["properties"]
    assert len(images) == 1 and len(catalog) == len(regions) == count and all(
        list(region["properties"]) == region["required"] == ["family", "description"]
        for region in regions.values()
    ), diagnostic("el modelo genera los detalles antes de identificar cada sujeto",
                  "se pierden las familias al describir el mosaico", "solicitá primero la familia de cada región")


def test_preflight_allows_real_parent_relative_paths_without_opening_media(tmp_path, source):
    (tmp_path / "takes").mkdir()
    clip = source / "clip.mp4"
    clip.touch()
    selected = tmp_path / "takes" / ".." / source.name
    assert validate_folder(str(selected)) == [clip], diagnostic(
        "se confundió una ruta relativa con un enlace", "impide elegir una carpeta hermana desde la consola",
        "normalizá la ruta indicada antes de comprobar los enlaces")


def test_mixed_sheet_preserves_icon_details_and_separates_media_types(tmp_path, source):
    labels = {
        "arriba_izquierda": {"family": "reloj", "description": "Reloj con campanas amarillas"},
        "arriba_derecha": {"family": "receta", "description": "Hoja con ícono de olla"},
        "abajo_izquierda": {"family": "video", "description": "Una persona usa una tableta"},
        "abajo_derecha": {"family": "lista", "description": "Lista con marcas verdes"},
    }

    class MixedSheet:
        def ask(self, system, prompt, schema, *, images, max_tokens):
            return parse_answer(json.dumps(labels), schema)

    for name in ["01", "02", "04"]:
        Image.new("RGB", (24, 24), "white").save(source / f"{name}.png")
    subprocess.run([ff.ffmpeg(), "-v", "error", "-f", "lavfi", "-i", "color=blue:s=48x32:d=1",
                    "-c:v", "libx264", str(source / "03.mp4")], check=True)
    work = tmp_path / "draft"
    catalog, files = index_assets(MixedSheet(), source, work)
    assert [entry["family"] for entry in catalog] == [
        "project_reloj", "project_receta", catalog[2]["id"], "project_lista",
    ], diagnostic("se mezclaron familias de imágenes y video", "el formato no identifica un sujeto",
                  "separá familias genéricas sin cambiar las concretas")
    assert catalog[2]["kind"] == "video" and catalog[2]["duration"] == 1 and [
        entry["description"] for entry in catalog
    ] == [label["description"] for label in labels.values()], diagnostic(
        "se perdieron los símbolos o se cruzaron las descripciones", "se puede ilustrar otra frase",
        "vinculá cada etiqueta con su propia región")
    assert load_assets(work) == (catalog, files), diagnostic(
        "la continuidad cambió al reabrir", "altera el borrador", "conservá las familias privadas al reanudar")
