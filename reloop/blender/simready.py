"""Objetos realistas para el visor de cámara de Reloop, sacados de los assets SimReady de NVIDIA (CC BY 4.0).

Un asset SimReady es un USD con la malla en alta (decenas de miles de polígonos) y texturas PBR de 4K a 8K (decenas de
MB cada una): demasiado para el celu. Este script lo convierte en un GLB liviano que el visor dibuja igual que los
muebles (`diorama.py`): la luz de la habitación (sol por la ventana, cielo, lámpara y rebote) horneada con Cycles en
una sola textura WebP, un solo material `baked` y la malla bajada a unos pocos miles de triángulos.

Cómo lo hace, para cada objeto de `PROPS`:
1. importa el USD con Blender y se queda con sus mallas visibles (el vidrio se omite: sin reflejos, un vidrio
   horneado es una niebla gris que tapa lo que hay detrás, por ejemplo la esfera del reloj);
2. lo para con su frente hacia el celu (+Z de Three.js), apoyado sobre el escritorio del estudio, a 1 mm (lo que se
   apoya no se atraviesa: la luz sale negra donde se cruzan);
3. hornea la luz sobre la malla ORIGINAL, con su mapa de normales y sus propias coordenadas de textura: el detalle fino
   (relieves, rayones, números) queda en la textura aunque la malla se baje después. El metal se hornea con sus
   reflejos, pero áspero (`MIN_BAKED_ROUGHNESS`): sin reflejos un metal sale negro y, pulido, deja vetas blancas;
4. baja la malla (decimate «collapse», que conserva las coordenadas de textura) a `triangles`;
5. exporta un nodo por pose, con la misma malla: `<nodo>-standing` (parado, como viene) y `<nodo>-lying` (acostado
   boca arriba, con su parte de arriba hacia +Z: así se lee derecho desde arriba, en una toma cenital). El origen de
   cada pose está en la mesa: bajo el centro de la base parado, y bajo el centro de su frente acostado. Cada pose trae
   un nodo vacío `<nodo>-<pose>-face` en el centro de su frente (la esfera del reloj), que el motor encuadra.

El contrato con el código: `web/src/app/routes/preproduction/camera/room/room-places.ts` (`PROP_MODELS`) y el motor de
tomas (`shot-plan.ts`, `ALARM_CLOCK`); `tests/app/camera-props-model.test.ts` los compara con el GLB.

De dónde salen los assets: el dataset público `nvidia/simready-assets` de Hugging Face
(https://huggingface.co/datasets/nvidia/simready-assets), una carpeta por asset (por ejemplo
https://huggingface.co/datasets/nvidia/simready-assets/tree/main/measurement_clock_alarm_a01). Lo que hace falta de
cada uno: `simready_usd/<nombre>.usd`, `simready_usd/payloads/` (la geometría, los materiales y las instancias),
`simready_usd/Textures/` (albedo, ORM y normales) y `.metadata/LICENSE.txt` (la licencia). `--download` los baja a
`reloop/asset-sources/<asset>/` (carpeta fuera de git: pesan ~100 MB) sin las miniaturas (`.thumbs/`) ni las copias de
las texturas de `source_assets/`. Créditos de lo que se publica: `web/public/models/CREDITS.md`.

Uso, desde la raíz del kit (headless, Blender 5.3; el reloj tarda unos 4 minutos en un Ryzen 7 5700G):

    "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" --background --factory-startup \
        --python-exit-code 1 --python reloop/blender/simready.py -- [--only clock] [--download] \
        [--out CARPETA] [--renders CARPETA] [--samples N] [--size PX]

  --only      qué objetos armar, separados por coma (por defecto, todos los de `PROPS`).
  --download  antes, baja de Hugging Face lo que falte del asset.
  --out       dónde escribir los GLB (por defecto, reloop/web/public/models/).
  --renders   además, deja en CARPETA renders del original (Cycles) y de lo horneado tal como lo dibuja el visor.
  --samples   muestras de Cycles del horneado (por defecto 128) y --size, el lado de la textura (por defecto 1024).

Para sumar otro objeto: agregalo a `PROPS` (su asset, su USD, qué mallas quedan, hacia dónde mira su frente y cuál
malla marca su frente), sumalo a `PROP_MODELS` en `room-places.ts` y a los créditos.
"""
import argparse
import json
import math
import sys
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass
from pathlib import Path

import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
import diorama  # noqa: E402  (the room, its light, the bake and the export: the same as the furniture's)
from diorama import DESK, to_blender  # noqa: E402

RELOOP_DIR = diorama.RELOOP_DIR
SOURCES_DIR = RELOOP_DIR / "asset-sources"
DEFAULT_OUTPUT = diorama.DEFAULT_OUTPUT
DATASET = "nvidia/simready-assets"
DATASET_API = f"https://huggingface.co/api/datasets/{DATASET}/tree/main"
DATASET_FILES = f"https://huggingface.co/datasets/{DATASET}/resolve/main"
# what --download leaves out: the thumbnails and the copies of the textures next to the MDL shaders
SKIPPED_DOWNLOADS = ("/.thumbs/", "/source_assets/")
DOWNLOAD_TIMEOUT_SECONDS = 60
# how high over the desk what rests on it goes (so it does not go through the desk: the light goes black there)
REST_LIFT = 0.001
POSES = ("standing", "lying")
# the least roughness a metal is baked with (see `rough_metal`)
MIN_BAKED_ROUGHNESS = 0.45


@dataclass(frozen=True)
class PropSpec:
    """A SimReady asset as the viewer uses it."""
    asset: str
    usd: str
    # the start of the names of the meshes that stay (the USD's `<part>_mesh_00`)
    keep: tuple
    # the start of the name of the mesh whose middle is the prop's face (it may be one left out, like the glass)
    face: str
    # which way the face looks in the USD, in Blender's axes (Z up)
    front: str
    triangles: int
    node: str
    # where it is baked, in Three.js' space: on the desk, where the engine puts it the most
    baked_at: tuple


PROPS = {
    # «measurement_clock_alarm_a01»: a brass twin-bell alarm clock, 29 cm tall with its handle (its own scale)
    "clock": PropSpec(asset="measurement_clock_alarm_a01", usd="simready_usd/sm_measurement_clock_alarm_a01_01.usd",
                      keep=("body_",), face="bodyGlass_", front="+x", triangles=10000, node="prop-clock",
                      baked_at=(0.0, DESK["height"] + REST_LIFT, 0.5)),
}
FRONT_TURN = {"+x": -math.pi / 2, "-x": math.pi / 2, "+y": math.pi, "-y": 0.0}


class PropError(RuntimeError):
    """A prop that cannot be made: the message says which, what failed and what to do."""


# ---- the download ----

def remote_files(asset):
    """The asset's files in the dataset: [(path in the dataset, size)], without what --download leaves out."""
    url = f"{DATASET_API}/{urllib.parse.quote(asset)}?recursive=true"
    try:
        with urllib.request.urlopen(url, timeout=DOWNLOAD_TIMEOUT_SECONDS) as response:
            listing = json.load(response)
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as failure:
        raise PropError(f"simready:remote_files GET {url} falló ({failure}): revisá la conexión o bajalo a mano desde "
                        f"https://huggingface.co/datasets/{DATASET}/tree/main/{asset}") from failure
    files = [(entry["path"], entry.get("size", 0)) for entry in listing if entry.get("type") == "file"]
    if not files:
        raise PropError(f"simready:remote_files el dataset {DATASET} no tiene «{asset}»: revisá el nombre del asset")
    return [(path, size) for path, size in files if not any(skip in f"/{path}" for skip in SKIPPED_DOWNLOADS)]


def download(asset, console):
    """Downloads what is missing of `asset` into reloop/asset-sources/<asset>/ (a file of the right size stays)."""
    files = remote_files(asset)
    fetched = 0
    with console.spinner(f"Bajando {asset}") as spinner:
        for number, (path, size) in enumerate(files, start=1):
            target = SOURCES_DIR / path
            if target.exists() and target.stat().st_size == size:
                continue
            spinner.update(f"Bajando {asset} · {number}/{len(files)} · {Path(path).name} ({size / 2**20:.1f} MB)")
            target.parent.mkdir(parents=True, exist_ok=True)
            url = f"{DATASET_FILES}/{urllib.parse.quote(path)}"
            partial = target.with_name(target.name + ".part")
            try:
                with urllib.request.urlopen(url, timeout=DOWNLOAD_TIMEOUT_SECONDS) as response, open(partial, "wb") as out:
                    while chunk := response.read(1 << 20):
                        out.write(chunk)
            except (urllib.error.URLError, TimeoutError, OSError) as failure:
                partial.unlink(missing_ok=True)
                raise PropError(f"simready:download GET {url} falló ({failure}): volvé a correr con --download "
                                f"(sigue desde donde quedó)") from failure
            partial.replace(target)
            fetched += 1
    console.status("ok", f"{asset}: {len(files)} archivos", f"{fetched} bajados ahora" if fetched else "ya estaban")


# ---- the import and the bake ----

def import_prop(spec):
    """Imports the asset's USD. Returns (the kept meshes joined into one object, the face's center in Blender)."""
    usd = SOURCES_DIR / spec.asset / spec.usd
    if not usd.exists():
        raise PropError(f"simready:import_prop falta {usd}: corré con --download (o bajalo de "
                        f"https://huggingface.co/datasets/{DATASET}/tree/main/{spec.asset})")
    before = set(bpy.data.objects)
    bpy.ops.wm.usd_import(filepath=str(usd))
    imported = [made for made in bpy.data.objects if made not in before]
    meshes = [made for made in imported if made.type == "MESH"]
    kept = [made for made in meshes if made.name.startswith(spec.keep)]
    faces = [made for made in meshes if made.name.startswith(spec.face)]
    if not kept or not faces:
        names = ", ".join(sorted(made.name for made in meshes)) or "ninguna"
        raise PropError(f"simready:import_prop {spec.asset} no tiene las mallas que espera PROPS (que empiecen con "
                        f"{spec.keep} y {spec.face!r}); tiene: {names}")
    face_corners = [faces[0].matrix_world @ Vector(corner) for corner in faces[0].bound_box]
    face_center = sum(face_corners, Vector()) / 8
    for made in kept:  # the transforms into the meshes: the prop at the USD's own scale, in meters
        # out of the USD's hidden instancing collections (`proto.*`), into the scene: hidden, it would not bake
        for collection in list(made.users_collection):
            collection.objects.unlink(made)
        bpy.context.scene.collection.objects.link(made)
        made.data = made.data.copy()
        made.data.transform(made.matrix_world)
        made.parent = None
        made.matrix_world = Matrix.Identity(4)
    for made in imported:
        if made not in kept:
            bpy.data.objects.remove(made)
    body = diorama.join(kept, spec.node) if len(kept) > 1 else kept[0]
    body.name = spec.node
    return body, face_center


def standing_frame(body, face_center, spec):
    """Turns the prop's face toward the phone (+Z of Three.js) and puts its origin at the middle of its base.
    Returns the face's center in that frame (Blender's axes)."""
    turn = Matrix.Rotation(FRONT_TURN[spec.front], 4, "Z")
    body.data.transform(turn)
    face_center = turn @ face_center
    corners = [vertex.co for vertex in body.data.vertices]
    base = Vector(((min(c.x for c in corners) + max(c.x for c in corners)) / 2,
                   (min(c.y for c in corners) + max(c.y for c in corners)) / 2,
                   min(c.z for c in corners)))
    body.data.transform(Matrix.Translation(-base))
    body.data.update()
    return face_center - base


def rough_metal(body):
    """For the bake: each metal at least `MIN_BAKED_ROUGHNESS` rough. A bake sees each face's reflection along its
    normal (not from where the phone looks): blurred, it is a soft tint of the room that reads as metal; sharp, it
    leaves white stains. Without the reflections (`diorama.bake`'s default) a metal scatters no light: it bakes black."""
    for slot in body.material_slots:
        tree = diorama.node_tree_of(slot.material)
        shader = next((node for node in tree.nodes if node.type == "BSDF_PRINCIPLED"), None)
        if shader is None:
            raise PropError(f"simready:rough_metal el material «{slot.material.name}» no es un Principled BSDF: "
                            f"revisá cómo lo importa Blender")
        roughness = shader.inputs["Roughness"]
        floor = tree.nodes.new("ShaderNodeMath")
        floor.operation = "MAXIMUM"
        floor.inputs[1].default_value = MIN_BAKED_ROUGHNESS
        if roughness.links:
            tree.links.new(roughness.links[0].from_socket, floor.inputs[0])
        else:
            floor.inputs[0].default_value = roughness.default_value
        tree.links.new(floor.outputs["Value"], roughness)


def light_room():
    """The open room with its rug and the desk, lit as the furniture is: the prop is baked on the desk."""
    materials = diorama.make_materials()
    room = diorama.Scene()
    diorama.build_room(room, materials)
    diorama.build_rug(room, materials)
    desk_body, desk_top = diorama.build_desk(room, materials)
    desk_parts = [made for made in room.exported if made in desk_body or made is desk_top]
    desk = diorama.assemble(lambda: desk_parts, "desk")
    desk.location = to_blender((0.0, DESK["height"], DESK["center"][1]))
    diorama.build_light(96, diorama.LAMP_FOOT)
    return [made for made in bpy.context.scene.objects if made.type == "MESH"]


def decimate(body, triangles):
    """Lowers the mesh to about `triangles` (collapse keeps the texture coordinates). Returns how many it has."""
    body.data.calc_loop_triangles()
    current = len(body.data.loop_triangles)
    if current > triangles:
        modifier = body.modifiers.new("decimate", "DECIMATE")
        modifier.decimate_type = "COLLAPSE"
        modifier.ratio = triangles / current
        modifier.use_collapse_triangulate = True
        diorama.realize(body)
    body.data.calc_loop_triangles()
    return len(body.data.loop_triangles)


def three_rotation(matrix3):
    """A rotation of Three.js' space as the same rotation in Blender's."""
    to_blender_axes = Matrix(((1, 0, 0), (0, 0, -1), (0, 1, 0)))
    return (to_blender_axes @ matrix3 @ to_blender_axes.inverted()).to_4x4()


def lying_matrix(body, face_center):
    """On its back, face up, its top toward +Z of Three.js (it reads upright from above, with the phone's top at +Z),
    its origin on the table under its face. Returns (the matrix, the face's center in the pose)."""
    # tipped back about X (the face to +Y, its top toward the person) and turned half a turn (its top away from them)
    tipped = three_rotation(Matrix.Rotation(math.pi, 3, "Y") @ Matrix.Rotation(-math.pi / 2, 3, "X"))
    corners = [tipped @ vertex.co for vertex in body.data.vertices]
    face = tipped @ face_center
    lift = Matrix.Translation(Vector((-face.x, -face.y, -min(corner.z for corner in corners))))
    return lift @ tipped, lift @ face


def pose_nodes(body, spec, face_center):
    """The poses: an empty node `<node>-<pose>` at the origin (the code puts it on the desk), with the mesh
    (`<node>-<pose>-mesh`, the same mesh for both) and the face's empty node (`<node>-<pose>-face`)."""
    lying, lying_face = lying_matrix(body, face_center)
    placements = {"standing": (Matrix.Identity(4), face_center), "lying": (lying, lying_face)}
    made = []
    for pose, (matrix, face) in placements.items():
        root = diorama.anchor(f"{spec.node}-{pose}", (0.0, 0.0, 0.0))
        mesh = body if pose == "standing" else bpy.data.objects.new(f"{spec.node}-{pose}-mesh", body.data)
        if mesh is not body:
            bpy.context.scene.collection.objects.link(mesh)
        mesh.name = f"{spec.node}-{pose}-mesh"
        mesh.parent = root
        mesh.matrix_world = matrix
        marker = bpy.data.objects.new(f"{spec.node}-{pose}-face", None)
        bpy.context.scene.collection.objects.link(marker)
        marker.parent = root
        marker.location = face
        made += [root, mesh, marker]
    return made


# ---- the renders, to look at it before trusting the GLB ----

def render_prop(objects, folder, prefix, console):
    """The prop up close as the scene's camera shows it: from the front, three quarters and above."""
    folder.mkdir(parents=True, exist_ok=True)
    corners = [made.matrix_world @ Vector(corner) for made in objects for corner in made.bound_box]
    center = sum(corners, Vector()) / len(corners)
    reach = max((corner - center).length for corner in corners)
    views = {"frente": Vector((0.0, -1.0, 0.15)), "tres-cuartos": Vector((0.7, -0.8, 0.45)),
             "arriba": Vector((0.0, -0.02, 1.0))}
    written = []
    scene = bpy.context.scene
    with console.spinner(f"Renderizando {prefix}") as spinner:
        for view, direction in views.items():
            spinner.update(f"Renderizando {prefix} · {view}")
            eye = center + direction.normalized() * reach * 3.4
            camera = bpy.data.objects.new(f"camera-{prefix}-{view}", bpy.data.cameras.new("closeup"))
            scene.collection.objects.link(camera)
            camera.location = eye
            camera.rotation_mode = "QUATERNION"
            camera.rotation_quaternion = (center - eye).to_track_quat("-Z", "Y")
            camera.data.lens = 50
            scene.camera = camera
            scene.render.resolution_x, scene.render.resolution_y = 700, 700
            target = folder / f"{prefix}-{view}.png"
            scene.render.filepath = str(target)
            bpy.ops.render.render(write_still=True)
            written.append(target)
    return written


# ---- the whole prop ----

def make_prop(name, options, console):
    """Imports, bakes, lowers and exports one prop. Returns the GLB's path and how many triangles it has."""
    spec = PROPS[name]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    if options.download:
        download(spec.asset, console)
    room = light_room()
    body, face_center = import_prop(spec)
    face_center = standing_frame(body, face_center, spec)
    body.data.calc_loop_triangles()
    console.status("ok", f"{spec.asset}: {len(body.data.loop_triangles)} triángulos",
                   "{:.2f} × {:.2f} × {:.2f} m".format(*body.dimensions))
    body.location = to_blender(spec.baked_at)
    bpy.context.view_layer.update()
    rough_metal(body)
    if options.renders:
        for path in render_prop([body], options.renders, f"{spec.node}-original", console):
            console.status("ok", str(path))
    for layer in list(body.data.color_attributes):
        body.data.color_attributes.remove(layer)
    motion = body.data.color_attributes.new("motion", "BYTE_COLOR", "POINT")  # nothing of it moves
    for value in motion.data:
        value.color = (0.0, 0.0, 0.0, 1.0)
    image_path = (options.renders or options.out) / f"{spec.node}-light.png"
    diorama.bake([body], spec.node, options.size, options.samples, image_path, console, glossy=True)
    triangles = decimate(body, spec.triangles)
    diorama.lightmapped([body], image_path)
    if options.renders:
        restore = diorama.unlit_baked_look(bpy.data.materials["baked"])
        for path in render_prop([body], options.renders, f"{spec.node}-horneado", console):
            console.status("ok", str(path))
        restore()
    for made in room:
        bpy.data.objects.remove(made)
    body.location = (0.0, 0.0, 0.0)
    nodes = pose_nodes(body, spec, face_center)
    path = options.out / f"{spec.node}.glb"
    diorama.export(nodes, path)
    return path, triangles


def arguments():
    parser = argparse.ArgumentParser(prog="simready.py", description="Convierte assets SimReady en GLB del visor.")
    parser.add_argument("--only", default=",".join(PROPS), help=f"qué objetos, separados por coma: {', '.join(PROPS)}")
    parser.add_argument("--download", action="store_true", help="bajar antes de Hugging Face lo que falte")
    parser.add_argument("--out", type=Path, default=DEFAULT_OUTPUT, help="carpeta de los GLB")
    parser.add_argument("--renders", type=Path, help="carpeta para los renders de verificación")
    parser.add_argument("--samples", type=int, default=128, help="muestras del horneado")
    parser.add_argument("--size", type=int, default=1024, help="lado de la textura horneada, en píxeles")
    return parser.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])


def main():
    options = arguments()
    names = [name.strip() for name in options.only.split(",") if name.strip()]
    unknown = [name for name in names if name not in PROPS]
    console = diorama.Console()
    console.header("Objetos SimReady del visor", bpy.app.version_string,
                   "Hornea la luz de la habitación en cada objeto, lo baja y lo exporta liviano")
    if unknown:
        console.summary("error", f"desconocido: {', '.join(unknown)}", [f"Se puede armar: {', '.join(PROPS)}"])
        raise SystemExit(2)
    results = []
    try:
        for number, name in enumerate(names, start=1):
            console.step(number, len(names), f"«{name}» ({PROPS[name].asset})")
            path, triangles = make_prop(name, options, console)
            size = path.stat().st_size
            console.status("ok", str(path), f"{size / 1024:.0f} KB · {triangles} triángulos")
            results.append(f"{path.name}: {size / 1024:.0f} KB, {triangles} triángulos")
    except Exception as failure:  # one clear line and a non-zero exit, with the cause for whoever fixes it
        console.summary("error", f"simready.py falló: {failure}", [f"{type(failure).__name__}: {failure}"])
        raise SystemExit(1) from failure
    console.summary("ok", "Listo", results)


if __name__ == "__main__":
    main()
