"""Los lugares del visor de cámara de Reloop y sus muebles, armados en Blender desde cero, con la luz horneada.

Cada lugar es la misma habitación moderna y minimalista (paredes de revoque fino, piso de roble claro en tablas anchas,
una ventana grande con sol, un aparador de roble con pocos objetos, una alfombra, una planta grande y una lámpara de
pie): `living` (con una mesa auxiliar y la lámpara al lado del sillón), `estudio` y `abierto`. Los muebles van aparte,
en `furniture.glb` (el sillón, la silla, el escritorio con su taza y una plantita, el cuaderno, la notebook, la pantalla
sobre pie y su caño): el visor pone cada uno donde dice el motor de tomas (`shot-plan.ts`) y muestra solo los de la toma.

La luz (sol por la ventana, cielo, la lámpara y el rebote, con sus sombras de contacto y su oclusión) se hornea con
Cycles en una textura WebP por archivo; el visor dibuja todo sin luces. Cada archivo tiene un solo material, `baked`.
Lo que se mueve en el visor va marcado en el atributo de color `motion` (rojo: las hojas que se mecen, cuánto; verde:
las pantallas que titilan), y nodos vacíos dicen dónde están la lámpara y la ventana (`anchor-lamp`, `anchor-window`),
la taza (`anchor-mug`, del escritorio) y el asiento de cada silla (`furniture-<mueble>-seat-top`).

El contrato con el motor y con el código (`web/src/app/routes/preproduction/camera/static/place-models.ts`), en el
espacio de Three.js (Y arriba, la persona termina cada toma en el origen mirando hacia +Z): las paredes del set están
atrás (z = -3) y a la izquierda de la persona (x = 2,6). Cada mueble se exporta con su origen donde el motor lo pone:
los asientos en el piso, bajo la cadera, con su asiento a 0,43 m; el escritorio en el medio de su tapa (1,1 × 0,6 m, a
0,75 m); el cuaderno en el medio de su hoja; la notebook (0,36 × 0,23 m) y la pantalla (0,34 × 0,6 m) en el centro de
su pantalla, mirando hacia +Z; el caño de la pantalla en el piso, de un metro (el código lo estira). El test
`tests/app/camera-places-model.test.ts` compara cada uno con el motor.

Uso, desde la raíz del kit (headless; probado con Blender 5.3 en un Ryzen 7 5700G: unos 25 minutos todo, con los renders):

    "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" --background --factory-startup \
        --python-exit-code 1 --python reloop/blender/diorama.py -- [--only living,estudio,abierto,muebles] \
        [--out CARPETA] [--renders CARPETA] [--samples N] [--size PX] [--no-bake]

  --only     qué armar (por defecto, todo).
  --out      dónde escribir los GLB (por defecto, reloop/web/public/models/: `place-<lugar>.glb` y `furniture.glb`).
  --renders  además, deja en CARPETA un render de Cycles de cada lugar desde la vista del set y desde el celu, las
             texturas horneadas y primeros planos de lo horneado tal como lo dibuja el visor (`horneado-*` y
             `cerca-*`: cada mueble de frente, de costado y desde arriba; el aparador, la planta, la lámpara y la
             mesita de cada lugar), para mirarlos antes de dar por buenos los GLB.
  --samples  muestras de Cycles del horneado (por defecto 128) y --size, el lado de la textura (por defecto 1536).
  --no-bake  solo los renders (para mirar el diseño sin esperar el horneado).

Después: `cd reloop && bun run test tests/app/camera-places-model.test.ts` comprueba el contrato de los GLB.
"""
import argparse
import math
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

RELOOP_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(RELOOP_DIR.parent / "tools"))
from console_ui import Console  # noqa: E402  (the kit's console output, the same as its other commands)

DEFAULT_OUTPUT = RELOOP_DIR / "web" / "public" / "models"
PLACES = ("living", "estudio", "abierto")
TARGETS = (*PLACES, "muebles")
# the WebP quality of the baked textures
IMAGE_QUALITY = 84

# ---- the room, in Three.js' space (Y up, the person looks toward +Z, their left is +X), in meters ----
ROOM = {"min_x": -3.0, "max_x": 2.6, "min_z": -3.0, "max_z": 3.4, "height": 3.2, "wall": 0.12, "slab": 0.1}
WINDOW = {"z": (-2.3, 0.1), "y": (0.3, 2.75), "frame": 0.06}
SEAT_HEIGHT = 0.43
DESK = {"center": (0.0, 0.48), "width": 1.1, "depth": 0.6, "height": 0.75}
NOTEBOOK = {"center": (-0.1, 0.38), "width": 0.21, "length": 0.28}
# the laptop's and the standing screen's displays (`LAPTOP_SIZE` and `SCREEN_SIZE` in shot-plan.ts)
LAPTOP_SIZE = (0.36, 0.23)
SCREEN_SIZE = (0.34, 0.6)
# the mug on the desk, from the middle of its top: at the person's left (+X), toward the back
MUG = (DESK["width"] / 2 - 0.16, 0.0, 0.05)
LAMP_FOOT = (-1.95, -2.55)
# in the living, a reading lamp at the armchair's right (the person's right is -X)
LIVING_LAMP_FOOT = (-0.8, -0.45)
LAMP_HEIGHT = 1.62
PLANT_FOOT = (2.0, -2.45)
SIDEBOARD = {"from_x": -1.55, "to_x": 0.45, "depth": 0.44, "height": 0.46}
# where the sun's rays go (traveling), in Three.js' space: in through the window, down onto the floor
SUN_TRAVEL = (-1.0, -0.5, 0.42)

# ---- the palette: warm neutrals, light oak, matte black, one green and one terracotta (hex, sRGB) ----
COLORS = {
    "plaster": 0xEAE4DC,
    "plaster_side": 0xE4DDD3,
    "sky": 0xF4F8FC,
    "oak_light": 0xD9C6AA,
    "oak": 0xCFB89A,
    "oak_dark": 0xC5AC8B,
    "oak_seam": 0x9F8A70,
    "slab": 0xCDB79C,
    "oak_furniture": 0xB8A084,
    "boucle": 0xE4DACB,
    "rug": 0xD9CFC1,
    "rug_border": 0xCDC1B0,
    "black": 0x1E1D1C,
    "terracotta": 0xB8643F,
    "stone": 0xCFC7BC,
    "concrete": 0xBDB6AC,
    "leaf": 0x3E6B3A,
    "leaf_light": 0x5A8A4C,
    "bark": 0x6B5644,
    "ceramic": 0xF3F0EA,
    "linen": 0xF2E6D2,
    "paper": 0xFBF8F2,
    "rule": 0xA9BBD3,
    "aluminium": 0xC9C9CB,
    "screen": 0xEEF3FA,
    "screen_ui": 0x8FA3C2,
    "book_sand": 0xD9C7AA,
    "book_sage": 0x9AA88E,
    "book_charcoal": 0x3A3836,
    "art_base": 0xEDE4D6,
    "art_shape": 0xC98A5E,
    "art_line": 0x2B2A28,
    "soil": 0x3B2F27,
}


def linear(hex_color):
    """A hex sRGB color as Blender's linear RGB."""
    channels = [((hex_color >> shift) & 0xFF) / 255 for shift in (16, 8, 0)]
    return tuple(value / 12.92 if value <= 0.04045 else ((value + 0.055) / 1.055) ** 2.4 for value in channels)


def to_blender(point):
    """A point of Three.js' space (Y up, +Z the front) in Blender's (Z up, -Y the front)."""
    x, y, z = point
    return Vector((x, -z, y))


# ---- materials ----

def node_tree_of(material):
    if getattr(material, "node_tree", None) is None and hasattr(material, "use_nodes"):
        material.use_nodes = True
    return material.node_tree


def principled(name, color, roughness=0.8, variation=0.0, variation_scale=40.0, bump=0.0, bump_scale=80.0,
               sheen=0.0, emission=None, emission_strength=0.0):
    """A Principled material with a subtle variation of its color and a fine bump (what makes it read as a real
    material, not a flat color), and, if asked, a glow of its own."""
    material = bpy.data.materials.new(name)
    tree = node_tree_of(material)
    nodes, links = tree.nodes, tree.links
    shader = nodes.get("Principled BSDF")
    base = (*linear(color), 1.0)
    shader.inputs["Base Color"].default_value = base
    shader.inputs["Roughness"].default_value = roughness
    if sheen:
        shader.inputs["Sheen Weight"].default_value = sheen
    coordinates = nodes.new("ShaderNodeTexCoord")
    if variation:
        noise = nodes.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = variation_scale
        noise.inputs["Detail"].default_value = 3.0
        links.new(coordinates.outputs["Object"], noise.inputs["Vector"])
        mix = nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        darker = tuple(channel * (1 - variation * 2) for channel in base[:3])
        mix.inputs["A"].default_value = (*darker, 1.0)
        mix.inputs["B"].default_value = base
        links.new(noise.outputs["Fac"], mix.inputs["Factor"])
        links.new(mix.outputs["Result"], shader.inputs["Base Color"])
    if bump:
        bump_noise = nodes.new("ShaderNodeTexNoise")
        bump_noise.inputs["Scale"].default_value = bump_scale
        bump_noise.inputs["Detail"].default_value = 6.0
        links.new(coordinates.outputs["Object"], bump_noise.inputs["Vector"])
        bump_node = nodes.new("ShaderNodeBump")
        bump_node.inputs["Strength"].default_value = bump
        links.new(bump_noise.outputs["Fac"], bump_node.inputs["Height"])
        links.new(bump_node.outputs["Normal"], shader.inputs["Normal"])
    if emission is not None:
        shader.inputs["Emission Color"].default_value = (*linear(emission), 1.0)
        shader.inputs["Emission Strength"].default_value = emission_strength
    return material


def oak_planks(name, width=0.22, length=1.9):
    """Light oak floor in wide planks: each plank its own tone, thin seams, a long grain."""
    material = principled(name, COLORS["oak"], roughness=0.42)
    tree = material.node_tree
    nodes, links = tree.nodes, tree.links
    shader = nodes.get("Principled BSDF")
    coordinates = nodes.new("ShaderNodeTexCoord")
    bricks = nodes.new("ShaderNodeTexBrick")
    bricks.offset = 0.37
    bricks.inputs["Color1"].default_value = (*linear(COLORS["oak_light"]), 1.0)
    bricks.inputs["Color2"].default_value = (*linear(COLORS["oak_dark"]), 1.0)
    bricks.inputs["Mortar"].default_value = (*linear(COLORS["oak_seam"]), 1.0)
    bricks.inputs["Scale"].default_value = 1.0
    bricks.inputs["Mortar Size"].default_value = 0.0016
    bricks.inputs["Mortar Smooth"].default_value = 0.3
    bricks.inputs["Bias"].default_value = 0.0
    bricks.inputs["Brick Width"].default_value = length
    bricks.inputs["Row Height"].default_value = width
    links.new(coordinates.outputs["Object"], bricks.inputs["Vector"])
    grain = nodes.new("ShaderNodeTexNoise")
    grain.inputs["Scale"].default_value = 6.0
    grain.inputs["Detail"].default_value = 8.0
    stretch = nodes.new("ShaderNodeMapping")
    stretch.inputs["Scale"].default_value = (0.25, 9.0, 1.0)
    links.new(coordinates.outputs["Object"], stretch.inputs["Vector"])
    links.new(stretch.outputs["Vector"], grain.inputs["Vector"])
    mix = nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "MULTIPLY"
    mix.inputs["Factor"].default_value = 0.28
    links.new(bricks.outputs["Color"], mix.inputs["A"])
    links.new(grain.outputs["Color"], mix.inputs["B"])
    links.new(mix.outputs["Result"], shader.inputs["Base Color"])
    return material


def oak_grain(name, color):
    """Oak for furniture: its color with a long fine grain."""
    material = principled(name, color, roughness=0.5)
    tree = material.node_tree
    nodes, links = tree.nodes, tree.links
    shader = nodes.get("Principled BSDF")
    coordinates = nodes.new("ShaderNodeTexCoord")
    stretch = nodes.new("ShaderNodeMapping")
    stretch.inputs["Scale"].default_value = (2.0, 2.0, 60.0)
    links.new(coordinates.outputs["Object"], stretch.inputs["Vector"])
    grain = nodes.new("ShaderNodeTexWave")
    grain.wave_type = "RINGS"
    grain.inputs["Scale"].default_value = 3.0
    grain.inputs["Distortion"].default_value = 6.0
    grain.inputs["Detail"].default_value = 4.0
    links.new(stretch.outputs["Vector"], grain.inputs["Vector"])
    mix = nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "MULTIPLY"
    mix.inputs["Factor"].default_value = 0.12
    mix.inputs["A"].default_value = (*linear(color), 1.0)
    links.new(grain.outputs["Color"], mix.inputs["B"])
    links.new(mix.outputs["Result"], shader.inputs["Base Color"])
    return material


def make_materials():
    return {
        "plaster": principled("plaster", COLORS["plaster"], 0.92, variation=0.025, variation_scale=6, bump=0.04),
        "plaster_side": principled("plaster_side", COLORS["plaster_side"], 0.92, variation=0.025, variation_scale=6,
                                   bump=0.04),
        "plaster_inner": principled("plaster_inner", COLORS["plaster"], 0.92, variation=0.025, variation_scale=6,
                                    bump=0.04),
        "floor": oak_planks("floor"),
        "slab": principled("slab", COLORS["slab"], 0.6, variation=0.03),
        "oak": oak_grain("oak", COLORS["oak_furniture"]),
        "boucle": principled("boucle", COLORS["boucle"], 1.0, variation=0.04, variation_scale=90, bump=0.7,
                             bump_scale=420, sheen=0.4),
        "sky": principled("sky", COLORS["sky"], 1.0, emission=COLORS["sky"], emission_strength=3.0),
        "rug": principled("rug", COLORS["rug"], 1.0, variation=0.02, variation_scale=90, bump=0.15, bump_scale=300),
        "rug_border": principled("rug_border", COLORS["rug_border"], 1.0, bump=0.15, bump_scale=300),
        "black": principled("black", COLORS["black"], 0.55),
        "terracotta": principled("terracotta", COLORS["terracotta"], 0.85, variation=0.05, variation_scale=30),
        "stone": principled("stone", COLORS["stone"], 0.6, variation=0.05, variation_scale=8),
        "concrete": principled("concrete", COLORS["concrete"], 0.9, variation=0.05, variation_scale=12, bump=0.1),
        "leaf": principled("leaf", COLORS["leaf"], 0.55, variation=0.08, variation_scale=4),
        "leaf_light": principled("leaf_light", COLORS["leaf_light"], 0.55, variation=0.08, variation_scale=4),
        "bark": principled("bark", COLORS["bark"], 0.9),
        "soil": principled("soil", COLORS["soil"], 1.0),
        "ceramic": principled("ceramic", COLORS["ceramic"], 0.35),
        "linen": principled("linen", COLORS["linen"], 0.9, emission=0xFFC98A, emission_strength=1.6),
        "paper": principled("paper", COLORS["paper"], 0.9),
        "rule": principled("rule", COLORS["rule"], 0.9),
        "aluminium": principled("aluminium", COLORS["aluminium"], 0.35),
        "screen": principled("screen", COLORS["screen"], 0.3, emission=COLORS["screen"], emission_strength=1.2),
        "screen_ui": principled("screen_ui", COLORS["screen_ui"], 0.3, emission=COLORS["screen_ui"],
                                emission_strength=1.0),
        "book_sand": principled("book_sand", COLORS["book_sand"], 0.8),
        "book_sage": principled("book_sage", COLORS["book_sage"], 0.8),
        "book_charcoal": principled("book_charcoal", COLORS["book_charcoal"], 0.8),
        "art_base": principled("art_base", COLORS["art_base"], 0.95, variation=0.02, variation_scale=30),
        "art_shape": principled("art_shape", COLORS["art_shape"], 0.95, variation=0.04, variation_scale=20),
        "art_line": principled("art_line", COLORS["art_line"], 0.9),
    }


# ---- geometry (all built in Three.js' space and placed in Blender's) ----

class Scene:
    """What is being built: the objects that go to the GLB, the ones only for the light (the room's missing walls and
    ceiling), and the anchors."""

    def __init__(self):
        self.exported = []
        self.light_only = []
        self.collection = bpy.context.scene.collection

    def add(self, name, mesh, material, light_only=False, motion=(0.0, 0.0, 0.0)):
        made = bpy.data.objects.new(name, mesh)
        self.collection.objects.link(made)
        made.data.materials.append(material)
        (self.light_only if light_only else self.exported).append(made)
        attribute = made.data.color_attributes.new("motion", "BYTE_COLOR", "POINT")
        for value in attribute.data:
            value.color = (*motion, 1.0)
        return made


def _mesh_from(name, build):
    made = bpy.data.meshes.new(name)
    editable = bmesh.new()
    build(editable)
    editable.to_mesh(made)
    editable.free()
    return made


# a face of a box by the way it faces (Three.js' space), in the box's own Blender frame
FACES = {"+x": (1, 0, 0), "-x": (-1, 0, 0), "+y": (0, 0, 1), "-y": (0, 0, -1), "+z": (0, -1, 0), "-z": (0, 1, 0)}


def box(scene, name, center, size, material, bevel=0.0, yaw=0.0, light_only=False, motion=(0.0, 0.0, 0.0),
        hidden=("-y",)):
    """A box of `size` (width along X, height, depth along Z) centered at `center`, turned `yaw` about the vertical,
    without the faces in `hidden` (nobody sees them: they would only take room in the baked texture)."""
    width, height, depth = size

    def build(editable):
        bmesh.ops.create_cube(editable, size=1.0, matrix=Matrix.Diagonal((width, depth, height, 1.0)))
        if not bevel:  # a bevel needs the box closed; a bevelled box keeps its faces
            gone = [face for face in editable.faces
                    if any(face.normal.dot(Vector(FACES[side])) > 0.9 for side in hidden)]
            bmesh.ops.delete(editable, geom=gone, context="FACES")
    made = scene.add(name, _mesh_from(name, build), material, light_only, motion)
    made.location = to_blender(center)
    made.rotation_euler.z = yaw
    if bevel:
        modifier = made.modifiers.new("bevel", "BEVEL")
        modifier.width = min(bevel, min(size) / 2.05)
        modifier.segments = 4
        modifier.limit_method = "NONE"
        modifier.harden_normals = False
        for face in made.data.polygons:
            face.use_smooth = True
        # a bevel needs the box closed: its hidden faces go when the bevel is applied (`realize`)
        made["hidden"] = list(hidden)
    return made


def cylinder(scene, name, base, radius, height, material, top_radius=None, segments=40, caps=True, motion=(0.0, 0.0, 0.0)):
    """An upright (tapered) cylinder standing on `base`."""
    made = scene.add(name, _mesh_from(name, lambda editable: bmesh.ops.create_cone(
        editable, cap_ends=caps, cap_tris=False, segments=segments, radius1=radius,
        radius2=radius if top_radius is None else top_radius, depth=height,
        matrix=Matrix.Translation((0.0, 0.0, height / 2)))), material, motion=motion)
    made.location = to_blender(base)
    for face in made.data.polygons:
        face.use_smooth = len(face.vertices) == 4
    return made


def sphere(scene, name, center, radius, material, scale=(1.0, 1.0, 1.0)):
    made = scene.add(name, _mesh_from(name, lambda editable: bmesh.ops.create_uvsphere(
        editable, u_segments=32, v_segments=16, radius=radius,
        matrix=Matrix.Diagonal((scale[0], scale[2], scale[1], 1.0)))), material)
    made.location = to_blender(center)
    for face in made.data.polygons:
        face.use_smooth = True
    return made


def leaf(scene, name, base, direction, length, width, material, sway):
    """A big oval leaf from `base` along `direction` (Three.js' space), a little cupped, with its own sway weight."""
    def build(editable):
        steps = 14
        rim = []
        for step in range(steps + 1):
            share = step / steps
            half = width / 2 * math.sin(math.pi * share) ** 0.8
            rim.append((share * length, half))
        top = [editable.verts.new((x, y, 0.012 * (1 - (2 * y / width) ** 2 if width else 0))) for x, y in rim]
        bottom = [editable.verts.new((x, -y, 0.012 * (1 - (2 * y / width) ** 2 if width else 0))) for x, y in rim]
        middle = [editable.verts.new((x, 0.0, 0.02 * math.sin(math.pi * x / length))) for x, _ in rim]
        for index in range(steps):
            editable.faces.new((middle[index], top[index], top[index + 1], middle[index + 1]))
            editable.faces.new((middle[index], middle[index + 1], bottom[index + 1], bottom[index]))
        # its back, a hair behind the front (away from where the front faces) and facing the other way: the baked
        # material shows each face's front only, and neither side may shadow the other
        editable.normal_update()
        front = list(editable.faces)
        facing = {vertex: vertex.normal.copy() for vertex in editable.verts}
        copied = bmesh.ops.duplicate(editable, geom=front)
        back = [element for element in copied["geom"] if isinstance(element, bmesh.types.BMFace)]
        bmesh.ops.reverse_faces(editable, faces=back)
        for original, copy in copied["vert_map"].items():
            if original in facing:
                copy.co -= facing[original] * 0.0015
    made = scene.add(name, _mesh_from(name, build), material, motion=(sway, 0.0, 0.0))
    made.location = to_blender(base)
    forward = to_blender(direction).normalized()
    made.rotation_mode = "QUATERNION"
    made.rotation_quaternion = forward.to_track_quat("X", "Z")
    for face in made.data.polygons:
        face.use_smooth = True
    return made


def stem(scene, name, start, end, radius, material, sway_start=0.0, sway_end=0.0):
    """A thin round stem from `start` to `end` (Three.js' space)."""
    a, b = to_blender(start), to_blender(end)
    length = (b - a).length
    made = scene.add(name, _mesh_from(name, lambda editable: bmesh.ops.create_cone(
        editable, cap_ends=False, segments=8, radius1=radius, radius2=radius * 0.7, depth=length,
        matrix=Matrix.Translation((0.0, 0.0, length / 2)))), material)
    made.location = a
    made.rotation_mode = "QUATERNION"
    made.rotation_quaternion = (b - a).normalized().to_track_quat("Z", "Y")
    attribute = made.data.color_attributes["motion"]
    for vertex, value in zip(made.data.vertices, attribute.data):
        share = max(0.0, min(1.0, vertex.co.z / length))
        value.color = (sway_start + (sway_end - sway_start) * share, 0.0, 0.0, 1.0)
    return made


# ---- the room and its things ----

def inward_plane(scene, name, center, size, facing, material):
    """A one-sided rectangle centered at `center`, `size` (its two sides) across, facing `facing` (Three.js' space)."""
    normal = to_blender(facing).normalized()
    width, height = size

    def build(editable):
        corners = [(-width / 2, -height / 2), (width / 2, -height / 2), (width / 2, height / 2), (-width / 2, height / 2)]
        verts = [editable.verts.new((x, y, 0.0)) for x, y in corners]
        face = editable.faces.new(verts)
        # subdivided, so its light can vary across it
        bmesh.ops.subdivide_edges(editable, edges=editable.edges[:], cuts=8, use_grid_fill=True)
        del face
    made = scene.add(name, _mesh_from(name, build), material)
    made.location = to_blender(center)
    made.rotation_mode = "QUATERNION"
    made.rotation_quaternion = normal.to_track_quat("Z", "Y" if abs(normal.z) < 0.9 else "X")
    return made


def build_room(scene, materials):
    """The floor slab, the back wall and the side wall with its window, and the walls and ceiling that are there only
    for the light (the view of the set looks in from where they would be)."""
    room, window = ROOM, WINDOW
    width = room["max_x"] - room["min_x"]
    depth = room["max_z"] - room["min_z"]
    middle_x = room["min_x"] + width / 2
    middle_z = room["min_z"] + depth / 2
    # the floor's planks on top, the slab's edge in a darker oak
    box(scene, "floor", (middle_x, -0.004, middle_z), (width, 0.008, depth), materials["floor"])
    box(scene, "slab", (middle_x, -room["slab"] / 2 - 0.008, middle_z), (width, room["slab"], depth), materials["slab"],
        hidden=("-y", "+y", "-z", "+x"))
    wall = room["wall"]
    height = room["height"]
    box(scene, "wall-back", (middle_x + wall / 2, height / 2, room["min_z"] - wall / 2), (width + wall, height, wall),
        materials["plaster"], hidden=("-y", "-z"))
    # the side wall in pieces around the window's opening
    side_x = room["max_x"] + wall / 2
    z0, z1 = room["min_z"], room["max_z"]
    w0, w1 = window["z"]
    y0, y1 = window["y"]
    for name, (from_z, to_z, from_y, to_y) in {
        "wall-side-back": (z0, w0, 0.0, height),
        "wall-side-front": (w1, z1, 0.0, height),
        "wall-side-under": (w0, w1, 0.0, y0),
        "wall-side-over": (w0, w1, y1, height),
    }.items():
        box(scene, name, (side_x, (from_y + to_y) / 2, (from_z + to_z) / 2), (wall, to_y - from_y, to_z - from_z),
            materials["plaster_side"], hidden=("-y", "+x"))
    # what is seen through the window: a bright, soft daylight
    view = box(scene, "window-view", (room["max_x"] + 0.9, (y0 + y1) / 2, (w0 + w1) / 2),
               (0.01, (y1 - y0) + 1.2, (w1 - w0) + 1.6), materials["sky"])
    view.visible_shadow = False
    # a slim skirting in the walls' own color, the shadow line that makes a wall read as built
    box(scene, "skirting-back", (middle_x, 0.035, room["min_z"] + 0.006), (width, 0.07, 0.012), materials["plaster"])
    box(scene, "skirting-side-back", (room["max_x"] - 0.006, 0.035, (z0 + w0) / 2), (0.012, 0.07, w0 - z0),
        materials["plaster_side"])
    box(scene, "skirting-side-front", (room["max_x"] - 0.006, 0.035, (w1 + z1) / 2), (0.012, 0.07, z1 - w1),
        materials["plaster_side"])
    # the window's black frame: its edges, a mullion and a transom
    frame = window["frame"]
    inner_x = room["max_x"] + 0.02
    for name, (center, size) in {
        "window-bottom": ((inner_x, y0 + frame / 2, (w0 + w1) / 2), (0.05, frame, w1 - w0)),
        "window-top": ((inner_x, y1 - frame / 2, (w0 + w1) / 2), (0.05, frame, w1 - w0)),
        "window-left": ((inner_x, (y0 + y1) / 2, w0 + frame / 2), (0.05, y1 - y0, frame)),
        "window-right": ((inner_x, (y0 + y1) / 2, w1 - frame / 2), (0.05, y1 - y0, frame)),
        "window-mullion": ((inner_x, (y0 + y1) / 2, (w0 + w1) / 2), (0.05, y1 - y0, 0.04)),
        "window-transom": ((inner_x, y1 - 0.62, (w0 + w1) / 2), (0.05, 0.04, w1 - w0)),
    }.items():
        box(scene, name, center, size, materials["black"])
    # the two walls and the ceiling the view of the set looks through: one-sided, facing in. From inside the room (the
    # phone) they are there; from outside (the view of the set) the viewer culls their backs and sees in.
    inward_plane(scene, "inner-wall-front", (middle_x, height / 2, room["max_z"]), (width, height), (0.0, 0.0, -1.0),
                 materials["plaster_inner"])
    inward_plane(scene, "inner-wall-left", (room["min_x"], height / 2, middle_z), (depth, height), (1.0, 0.0, 0.0),
                 materials["plaster_inner"])
    inward_plane(scene, "inner-ceiling", (middle_x, height, middle_z), (width, depth), (0.0, -1.0, 0.0),
                 materials["plaster_inner"])


def build_rug(scene, materials, center=(0.0, 0.3), size=(2.3, 1.6)):
    """A big low wool rug, soft corners, a slightly darker border."""
    x, z = center
    box(scene, "rug", (x, 0.006, z), (size[0], 0.012, size[1]), materials["rug"], bevel=0.05)


def build_sideboard(scene, materials):
    """A low oak sideboard on the back wall, with few things on it, and one big quiet artwork over it."""
    board = SIDEBOARD
    back = ROOM["min_z"]
    center_x = (board["from_x"] + board["to_x"]) / 2
    length = board["to_x"] - board["from_x"]
    z = back + board["depth"] / 2 + 0.03
    box(scene, "sideboard", (center_x, board["height"] / 2 + 0.08, z), (length, board["height"], board["depth"]),
        materials["oak"], bevel=0.012)
    for side in (-1, 1):  # slim black legs
        for front in (-1, 1):
            box(scene, f"sideboard-leg-{side}-{front}",
                (center_x + side * (length / 2 - 0.08), 0.04, z + front * (board["depth"] / 2 - 0.06)),
                (0.025, 0.08, 0.025), materials["black"])
    # the doors' seams, in a darker line
    for index in (1, 2, 3):
        box(scene, f"sideboard-seam-{index}", (board["from_x"] + index * length / 4, board["height"] / 2 + 0.08,
                                                z + board["depth"] / 2 + 0.0005),
            (0.004, board["height"] - 0.04, 0.002), materials["black"])
    top = board["height"] + 0.08
    # a tall white vase with a dried branch, a terracotta bowl, a short stack of books
    cylinder(scene, "vase", (board["from_x"] + 0.32, top, z - 0.04), 0.07, 0.34, materials["ceramic"], top_radius=0.045)
    for index, (dx, dy) in enumerate([(-0.08, 0.3), (0.05, 0.38), (0.12, 0.25)]):
        stem(scene, f"branch-{index}", (board["from_x"] + 0.32, top + 0.3, z - 0.04),
             (board["from_x"] + 0.32 + dx, top + 0.3 + dy, z - 0.04 + 0.03 * index), 0.004, materials["bark"])
    cylinder(scene, "bowl", (center_x + 0.25, top, z), 0.13, 0.07, materials["terracotta"], top_radius=0.16)
    for index, (material, height) in enumerate([("book_charcoal", 0.03), ("book_sand", 0.025), ("book_sage", 0.028)]):
        offset = sum(h for _, h in [("", 0.03), ("", 0.025), ("", 0.028)][:index])
        box(scene, f"book-{index}", (board["to_x"] - 0.32, top + offset + height / 2, z + 0.02),
            (0.28 - index * 0.02, height, 0.2), materials[material], bevel=0.003, yaw=0.08 * (index - 1))
    # the artwork: a calm abstract, a terracotta arc and a thin line, in a thin oak frame
    art_center = (center_x - 0.1, 1.55, back + 0.025)
    box(scene, "art-frame", art_center, (1.04, 0.78, 0.03), materials["oak"])
    box(scene, "art", (art_center[0], art_center[1], back + 0.041), (0.98, 0.72, 0.002), materials["art_base"])
    cylinder_art = sphere(scene, "art-shape", (art_center[0] + 0.12, art_center[1] - 0.06, back + 0.043), 0.2,
                          materials["art_shape"], scale=(1.0, 1.0, 0.01))
    cylinder_art.name = "art-shape"
    box(scene, "art-line", (art_center[0] - 0.2, art_center[1] + 0.1, back + 0.044), (0.42, 0.006, 0.002),
        materials["art_line"])


def build_plant(scene, materials):
    """A tall fiddle-leaf fig in a big concrete pot, in the back corner: big calm leaves that sway a little."""
    x, z = PLANT_FOOT
    pot_height = 0.46
    cylinder(scene, "plant-pot", (x, 0.0, z), 0.22, pot_height, materials["concrete"], top_radius=0.26)
    cylinder(scene, "plant-soil", (x, pot_height - 0.03, z), 0.245, 0.02, materials["soil"])
    trunk_top = 1.55
    stem(scene, "plant-trunk", (x, pot_height - 0.02, z), (x + 0.04, trunk_top, z + 0.03), 0.02, materials["bark"],
         0.0, 0.25)
    random_state = [7]

    def random():
        random_state[0] = (random_state[0] * 1103515245 + 12345) % 2 ** 31
        return random_state[0] / 2 ** 31

    for index in range(34):
        height = pot_height + 0.3 + (trunk_top + 0.4 - pot_height - 0.3) * index / 33
        angle = index * 2.39996 + random() * 0.5
        reach = 0.06 + 0.1 * random()
        base = (x + 0.04 * (height - pot_height) / trunk_top + math.cos(angle) * reach, height,
                z + math.sin(angle) * reach)
        direction = (math.cos(angle), 0.35 + 0.5 * random(), math.sin(angle))
        sway = 0.25 + 0.75 * (height - pot_height) / (trunk_top + 0.45 - pot_height)
        leaf(scene, f"plant-leaf-{index}", base, direction, 0.3 + 0.12 * random(), 0.2 + 0.07 * random(),
             materials["leaf" if index % 3 else "leaf_light"], min(1.0, sway))


def build_lamp(scene, materials, foot):
    """A slim black floor lamp with a linen shade that glows warm."""
    x, z = foot
    cylinder(scene, "lamp-base", (x, 0.0, z), 0.16, 0.025, materials["black"])
    cylinder(scene, "lamp-pole", (x, 0.02, z), 0.011, LAMP_HEIGHT - 0.2, materials["black"], segments=16)
    cylinder(scene, "lamp-shade", (x, LAMP_HEIGHT - 0.3, z), 0.24, 0.32, materials["linen"], top_radius=0.2,
             caps=False)


def build_side_table(scene, materials):
    """A small stone side table with a terracotta vase and a book, next to where the living's armchair goes."""
    table = (0.85, -0.1)
    cylinder(scene, "side-table-foot", (table[0], 0.0, table[1]), 0.17, 0.02, materials["stone"])
    cylinder(scene, "side-table-stem", (table[0], 0.02, table[1]), 0.07, 0.46, materials["stone"])
    cylinder(scene, "side-table-top", (table[0], 0.48, table[1]), 0.24, 0.03, materials["stone"])
    cylinder(scene, "side-table-vase", (table[0] - 0.06, 0.51, table[1] - 0.04), 0.05, 0.16, materials["terracotta"],
             top_radius=0.03)
    box(scene, "side-table-book", (table[0] + 0.07, 0.525, table[1] + 0.05), (0.16, 0.03, 0.22),
        materials["book_sand"], bevel=0.003, yaw=0.3)


# ---- the furniture: each piece built around its own origin (where the engine puts it), baked in the room ----

def build_armchair(scene, materials):
    """A design armchair in bouclé, low and deep, on round oak legs. Its origin: the floor under the person's hips; the
    cushion's top at the seat's height."""
    seat = SEAT_HEIGHT
    width = 0.92
    box(scene, "armchair-base", (0.0, (0.12 + seat - 0.13) / 2, -0.06), (width, seat - 0.13 - 0.12, 0.78),
        materials["boucle"], bevel=0.07)
    box(scene, "armchair-cushion", (0.0, seat - 0.065, -0.02), (width - 0.26, 0.13, 0.66), materials["boucle"],
        bevel=0.06)
    box(scene, "armchair-back", (0.0, seat + 0.2, -0.38), (width, 0.62, 0.2), materials["boucle"], bevel=0.09)
    for side in (-1, 1):
        box(scene, f"armchair-arm-{side}", (side * (width / 2 - 0.07), seat + 0.06, -0.06), (0.15, 0.36, 0.78),
            materials["boucle"], bevel=0.07)
        for front in (-1, 1):
            cylinder(scene, f"armchair-leg-{side}-{front}", (side * (width / 2 - 0.1), 0.0, -0.06 + front * 0.3),
                     0.022, 0.13, materials["oak"], top_radius=0.026, segments=16)


def build_chair(scene, materials):
    """An oak chair on slim black legs. Its origin: the floor under the person's hips; the seat's top at its height."""
    seat = SEAT_HEIGHT
    box(scene, "chair-seat", (0.0, seat - 0.02, -0.02), (0.46, 0.04, 0.44), materials["oak"], bevel=0.015)
    box(scene, "chair-back", (0.0, seat + 0.28, -0.25), (0.44, 0.2, 0.03), materials["oak"], bevel=0.012)
    for side in (-1, 1):
        for front in (-1, 1):
            box(scene, f"chair-leg-{side}-{front}", (side * 0.19, (seat - 0.04) / 2, -0.02 + front * 0.18),
                (0.022, seat - 0.04, 0.022), materials["black"])
        box(scene, f"chair-post-{side}", (side * 0.19, seat + 0.13, -0.24), (0.02, 0.3, 0.02), materials["black"])


def build_desk(scene, materials):
    """A solid oak desk with a mug and a small plant. Its origin: the middle of its top. Returns (its body, its top)."""
    height, width, depth = DESK["height"], DESK["width"], DESK["depth"]
    top = box(scene, "desk-top", (0.0, -0.02, 0.0), (width, 0.04, depth), materials["oak"], bevel=0.01)
    body = []
    for side in (-1, 1):  # two solid slab legs, the oak's own
        body.append(box(scene, f"desk-leg-{side}", (side * (width / 2 - 0.05), -(height + 0.04) / 2, 0.0),
                        (0.04, height - 0.04, depth - 0.08), materials["oak"], bevel=0.006))
    body.append(box(scene, "desk-rail", (0.0, -0.09, depth / 2 - 0.08), (width - 0.14, 0.08, 0.025), materials["oak"]))
    # the mug at the person's left (+X), a small plant in a far corner
    body.append(cylinder(scene, "mug", MUG, 0.04, 0.095, materials["ceramic"], top_radius=0.041))
    pot = (-width / 2 + 0.12, 0.0, depth / 2 - 0.12)
    body.append(cylinder(scene, "desk-pot", pot, 0.045, 0.08, materials["terracotta"], top_radius=0.055))
    for index in range(6):
        angle = index * 2.4
        body.append(leaf(scene, f"desk-leaf-{index}", (pot[0], 0.07, pot[2]),
                         (math.cos(angle), 1.2, math.sin(angle)), 0.09, 0.05, materials["leaf"], 0.0))
    return body, top


def build_notebook(scene, materials):
    """The open notebook, ruled, with a pen. Its origin: the middle of its top."""
    # its origin is 6 mm over the desk (the engine's): the pages a millimeter over it, not into it
    parts = [box(scene, "notebook", (0.0, -0.0025, 0.0), (NOTEBOOK["width"], 0.005, NOTEBOOK["length"]),
                 materials["paper"])]
    for line in range(10):
        parts.append(box(scene, f"notebook-rule-{line}", (0.0, 0.0003, -0.11 + line * 0.024),
                         (NOTEBOOK["width"] - 0.03, 0.0006, 0.0015), materials["rule"]))
    # the pen lies on the page
    parts.append(box(scene, "pen", (0.04, 0.005, 0.03), (0.009, 0.009, 0.13), materials["black"], yaw=0.5))
    return parts


def build_display(scene, materials, name, size):
    """A glowing display of `size`, facing +Z, centered on the origin, with a quiet interface (it flickers)."""
    width, height = size
    parts = [box(scene, name, (0.0, 0.0, 0.0), (width, height, 0.001), materials["screen"], motion=(0.0, 1.0, 0.0),
                 hidden=("-z",))]
    rows = max(3, int(height / 0.045))
    for row in range(rows):
        y = height / 2 - 0.035 - row * (height - 0.06) / rows
        parts.append(box(scene, f"{name}-row-{row}", (-width * 0.08 + 0.015 * (row % 2), y, 0.0008),
                         (width * (0.62 - 0.12 * (row % 3)), min(0.012, height / 30), 0.0006), materials["screen_ui"],
                         motion=(0.0, 1.0, 0.0), hidden=("-z",)))
    return parts


def build_laptop(scene, materials):
    """A laptop open toward +Z: the lid behind its display, the keyboard in front. Its origin: the display's center.
    Returns (its body, its display)."""
    width, height = LAPTOP_SIZE
    body = [
        box(scene, "laptop-lid", (0.0, 0.0, -0.0045), (width + 0.02, height + 0.02, 0.008), materials["aluminium"],
            bevel=0.003),
        # a millimeter over the desk: resting exactly on it, its bevel went into the desk's top
        box(scene, "laptop-base", (0.0, -height / 2 - 0.02 + 0.008, 0.125), (width + 0.02, 0.014, 0.24),
            materials["aluminium"], bevel=0.004),
    ]
    return body, build_display(scene, materials, "laptop-display", LAPTOP_SIZE)


def build_screen(scene, materials):
    """A standing screen facing +Z in a slim black frame. Its origin: the display's center. Returns (frame, display)."""
    width, height = SCREEN_SIZE
    frame = [box(scene, "screen-frame", (0.0, 0.0, -0.013), (width + 0.03, height + 0.03, 0.025), materials["black"],
                 bevel=0.006)]
    return frame, build_display(scene, materials, "screen-display", SCREEN_SIZE)


def build_screen_pole(scene, materials):
    """The standing screen's pole and its round foot: one meter from the floor (the code stretches it to the screen)."""
    return [cylinder(scene, "screen-pole", (0.0, 0.0, 0.0), 0.014, 1.0, materials["black"], segments=16),
            cylinder(scene, "screen-foot", (0.0, 0.0, 0.0), 0.16, 0.02, materials["black"])]


def anchor(name, where, parent=None):
    """An empty node that tells the viewer where something is (the lamp's glow, the window's light, the seat, the
    steam), at `where` (Three.js' space, in its parent's frame when it has one)."""
    made = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(made)
    if parent is not None:
        made.parent = parent
    made.location = to_blender(where)
    return made


def build_place(place, materials):
    """A place: the room and its few things (no furniture: that is the engine's, `furniture.glb`)."""
    scene = Scene()
    build_room(scene, materials)
    build_sideboard(scene, materials)
    build_plant(scene, materials)
    lamp_foot = LIVING_LAMP_FOOT if place == "living" else LAMP_FOOT
    build_lamp(scene, materials, lamp_foot)
    build_rug(scene, materials)
    if place == "living":
        build_side_table(scene, materials)
    anchors = [
        anchor("anchor-lamp", (lamp_foot[0], LAMP_HEIGHT - 0.15, lamp_foot[1])),
        anchor("anchor-window", (ROOM["max_x"], sum(WINDOW["y"]) / 2, sum(WINDOW["z"]) / 2)),
    ]
    return scene, anchors, lamp_foot


def build_furniture(materials):
    """The furniture, in the open room (only for the light). Each piece: its parts joined into one object around its
    origin, where it is baked (as the engine uses it, not overlapping the others) and the transform it is exported
    with (at the origin: the code puts it where the plan says). Returns the pieces, the room's scene and the anchors."""
    room = Scene()
    build_room(room, materials)
    build_rug(room, materials)
    pieces = Scene()

    def piece(name, parts, baked_at, yaw=0.0, stretch=1.0):
        """`parts` builds the piece's parts (or gives the ones already built); joined around the origin."""
        before = len(pieces.exported)
        built = parts()
        made = assemble(lambda: built if built is not None else pieces.exported[before:], name)
        made.location = to_blender(baked_at)
        made.rotation_euler.z = yaw
        made.scale.z = stretch
        return made

    desk_body, desk_top = build_desk(pieces, materials)
    laptop_body, laptop_display = build_laptop(pieces, materials)
    screen_frame, screen_display = build_screen(pieces, materials)
    furniture = {
        "furniture-armchair": piece("furniture-armchair", lambda: build_armchair(pieces, materials), (-1.3, 0.0, 1.5)),
        "furniture-chair": piece("furniture-chair", lambda: build_chair(pieces, materials), (0.0, 0.0, 0.0)),
        "furniture-desk": piece("furniture-desk", lambda: desk_body, (0.0, DESK["height"], DESK["center"][1])),
        "furniture-notebook": piece("furniture-notebook", lambda: build_notebook(pieces, materials),
                                    (NOTEBOOK["center"][0], DESK["height"] + 0.006, NOTEBOOK["center"][1])),
        # where the engine puts it (`screenOf` in shot-plan.ts): in front of the person, the mug at its side
        "furniture-laptop": piece("furniture-laptop", lambda: laptop_body,
                                  (0.0, DESK["height"] + LAPTOP_SIZE[1] / 2 + 0.02, DESK["center"][1] + 0.12),
                                  yaw=math.pi),
        "furniture-screen": piece("furniture-screen", lambda: screen_frame, (0.95, 1.15, 0.1)),
        "furniture-screen-pole": piece("furniture-screen-pole", lambda: build_screen_pole(pieces, materials),
                                       # up to under the screen's frame (the code takes it to the display's
                                       # bottom, hidden in the frame; here it would go dark into it)
                                       (0.95, 0.0, 0.1), stretch=1.15 - SCREEN_SIZE[1] / 2 - 0.016),
    }
    children = {
        "furniture-desk-top": (assemble(lambda: [desk_top], "furniture-desk-top"), "furniture-desk"),
        "furniture-laptop-display": (assemble(lambda: laptop_display, "furniture-laptop-display"), "furniture-laptop"),
        "furniture-screen-display": (assemble(lambda: screen_display, "furniture-screen-display"), "furniture-screen"),
    }
    for name, (child, parent) in children.items():
        child.parent = furniture[parent]
        furniture[name] = child
    anchors = [
        anchor("furniture-armchair-seat-top", (0.0, SEAT_HEIGHT, -0.02), furniture["furniture-armchair"]),
        anchor("furniture-chair-seat-top", (0.0, SEAT_HEIGHT, -0.02), furniture["furniture-chair"]),
        anchor("anchor-mug", (MUG[0], 0.1, MUG[2]), furniture["furniture-desk"]),
    ]
    return furniture, room, anchors


def assemble(build_parts, name):
    """Joins the parts `build_parts()` makes (around the origin) into one object `name`, its origin at the origin."""
    parts = build_parts()
    made = join(parts, name)
    made.data.transform(made.matrix_world)
    made.matrix_world = Matrix.Identity(4)
    return made


# ---- the light ----

def build_light(cycles_samples, lamp_foot):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = cycles_samples
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 6
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Medium High Contrast"
    scene.view_settings.exposure = -0.1
    world = bpy.data.worlds.new("sky")
    scene.world = world
    tree = node_tree_of(world)
    background = tree.nodes.get("Background")
    background.inputs["Color"].default_value = (*linear(0xCFE0F2), 1.0)
    background.inputs["Strength"].default_value = 0.7
    # the sun through the window: warm, a little soft
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy = 8.0
    sun.data.angle = math.radians(1.2)
    sun.data.color = (1.0, 0.86, 0.68)
    travel = to_blender(SUN_TRAVEL).normalized()
    sun.rotation_mode = "QUATERNION"
    sun.rotation_quaternion = travel.to_track_quat("-Z", "Y")
    scene.collection.objects.link(sun)
    # the bulb in the lamp's shade
    bulb = bpy.data.objects.new("bulb", bpy.data.lights.new("bulb", "POINT"))
    bulb.data.energy = 70
    bulb.data.shadow_soft_size = 0.06
    bulb.data.color = (1.0, 0.72, 0.42)
    bulb.location = to_blender((lamp_foot[0], LAMP_HEIGHT - 0.14, lamp_foot[1]))
    scene.collection.objects.link(bulb)
    # the window's own soft light (the sky seen through it) and a soft warm fill from the room's ceiling
    window = bpy.data.objects.new("window-light", bpy.data.lights.new("window-light", "AREA"))
    window.data.shape = "RECTANGLE"
    window.data.size = WINDOW["z"][1] - WINDOW["z"][0]
    window.data.size_y = WINDOW["y"][1] - WINDOW["y"][0]
    window.data.energy = 160
    window.data.color = (0.86, 0.92, 1.0)
    window.location = to_blender((ROOM["max_x"] + 0.3, sum(WINDOW["y"]) / 2, sum(WINDOW["z"]) / 2))
    window.rotation_euler = (0.0, math.radians(90), 0.0)
    scene.collection.objects.link(window)
    fill = bpy.data.objects.new("fill", bpy.data.lights.new("fill", "AREA"))
    fill.data.shape = "RECTANGLE"
    fill.data.size, fill.data.size_y = 3.5, 3.5
    fill.data.energy = 35
    fill.data.color = (1.0, 0.94, 0.86)
    fill.location = to_blender((-0.2, ROOM["height"] - 0.05, 0.3))
    scene.collection.objects.link(fill)


# ---- the renders, to look at it like an art director ----

OBSERVER_DIRECTION = Vector((-1.25, 0.9, 1.1)).normalized()
# the share of the baked texture's density for what is seen only from inside the room
INNER_TEXEL_SHARE = 0.35
# room between UV islands, and how far the bake extends each island's edge into it (no dark seams on small parts)
UV_MARGIN = 0.004
# faces this close in angle share an island: a bevel's steps and a cylinder's sides, with the face they round, so no
# thin strip gets a few texels of its own (the stair-steps on the chair's edges)
UV_ANGLE_LIMIT = 70
# the furniture's texture is bigger than a place's: its pieces are small and the phone sees them up close
FURNITURE_TEXTURE_SCALE = 4 / 3
BAKE_MARGIN_PIXELS = 12
# what stands on the desk, each baked apart (with the others away), so its footprint does not go dark into the desk
# (it is not always there) and they do not shadow each other (they are never on the desk together)
ON_THE_DESK = ("furniture-laptop", "furniture-notebook")
# how parallel two touching faces are to be a contact (a laptop resting on the desk), not one going through the other
CONTACT_PARALLEL = 0.999


def camera_at(name, eye, target, vertical_fov, width, height):
    scene = bpy.context.scene
    camera = bpy.data.objects.new(name, bpy.data.cameras.new(name))
    scene.collection.objects.link(camera)
    camera.data.sensor_fit = "VERTICAL"
    camera.data.angle = math.radians(vertical_fov)
    camera.location = to_blender(eye)
    camera.rotation_mode = "QUATERNION"
    camera.rotation_quaternion = (to_blender(target) - to_blender(eye)).to_track_quat("-Z", "Y")
    scene.camera = camera
    scene.render.resolution_x, scene.render.resolution_y = width, height
    return camera


def render_views(place, scene_objects, folder, console):
    """The place as the viewer shows it: the set from the front-left and above, and a phone at the person's height."""
    folder.mkdir(parents=True, exist_ok=True)
    inner = [made for made in scene_objects.exported if made.name.startswith("inner-")]
    focus = Vector((0.0, 0.85, 0.2))
    views = {
        "set": (tuple(focus + OBSERVER_DIRECTION * 5.6), tuple(focus), 38, 1280, 760),
        "celu": ((0.55, 1.15, 2.1), (0.0, 0.95, -0.4), 52, 540, 960),
    }
    written = []
    with console.spinner(f"Renderizando {place}") as spinner:
        for view, (eye, target, fov, width, height) in views.items():
            spinner.update(f"Renderizando {place} · {view}")
            for made in inner:  # the dollhouse: seen from inside the room, not from outside
                made.visible_camera = view == "celu"
            camera_at(f"camera-{view}", eye, target, fov, width, height)
            path = folder / f"{place}-{view}.png"
            bpy.context.scene.render.filepath = str(path)
            bpy.ops.render.render(write_still=True)
            written.append(path)
    for made in inner:
        made.visible_camera = True
    return written


# ---- the bake and the export ----

def realize(made):
    """Applies the object's modifiers to its mesh, and leaves out the faces nobody sees of a bevelled box (its flat
    face on each hidden side: they would only take room in the baked texture)."""
    depsgraph = bpy.context.evaluated_depsgraph_get()
    evaluated = made.evaluated_get(depsgraph)
    mesh = bpy.data.meshes.new_from_object(evaluated, preserve_all_data_layers=True, depsgraph=depsgraph)
    made.modifiers.clear()
    made.data = mesh
    hidden = list(made.get("hidden", []))
    if hidden:
        editable = bmesh.new()
        editable.from_mesh(mesh)
        editable.normal_update()
        gone = []
        for side in hidden:
            direction = Vector(FACES[side])
            reach = max(vertex.co.dot(direction) for vertex in editable.verts)
            gone += [face for face in editable.faces if face.normal.dot(direction) > 0.999
                     and abs(face.calc_center_median().dot(direction) - reach) < 1e-5]
        bmesh.ops.delete(editable, geom=list(set(gone)), context="FACES")
        editable.to_mesh(mesh)
        editable.free()


def join(objects, name):
    for made in objects:
        realize(made)
    view_layer = bpy.context.view_layer
    if len(objects) > 1:
        for made in bpy.context.scene.objects:
            made.select_set(False)
        for made in objects:
            made.select_set(True)
        view_layer.objects.active = objects[0]
        with bpy.context.temp_override(active_object=objects[0], selected_editable_objects=objects,
                                       selected_objects=objects):
            bpy.ops.object.join()
    joined = objects[0]
    joined.name = name
    joined.data.name = name
    return joined


def select_only(objects):
    view_layer = bpy.context.view_layer
    for other in bpy.context.scene.objects:
        other.select_set(False)
    for made in objects:
        made.select_set(True)
    view_layer.objects.active = objects[0]


def unwrap(objects):
    """One shared UV layout for all `objects` (the texture is one): projected, then packed together. What is seen only
    from inside the room (the inner walls, the ceiling) gets a third of the texture's density."""
    select_only(objects)
    for made in objects:
        for layer in list(made.data.uv_layers):
            made.data.uv_layers.remove(layer)
        made.data.uv_layers.new(name="lightmap")
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(UV_ANGLE_LIMIT), island_margin=UV_MARGIN, area_weight=0.0,
                             scale_to_bounds=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    for made in objects:
        inner = {index for index, slot in enumerate(made.material_slots) if slot.material.name == "plaster_inner"}
        if not inner:
            continue
        editable = bmesh.new()
        editable.from_mesh(made.data)
        layer = editable.loops.layers.uv["lightmap"]
        for face in editable.faces:
            if face.material_index in inner:
                for loop in face.loops:
                    loop[layer].uv *= INNER_TEXEL_SHARE
        editable.to_mesh(made.data)
        editable.free()
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(rotate=True, scale=True, margin=UV_MARGIN)
    bpy.ops.object.mode_set(mode="OBJECT")


def bake(objects, name, size, samples, image_path, console, passes=None, glossy=False):
    """Bakes all the light (direct, bounced, the ambient occlusion it brings) into one texture of all `objects`. With
    `passes` (lists of objects), into the same texture: the first pass with the others hidden (the desk without what
    stands on it), then each other pass with the first and itself only (each thing on the desk, on the desk). With
    `glossy`, the reflections too: only for rough metals (`simready.py`), whose reflection seen along each face's
    normal is a soft, even tint of the room; on glossy surfaces it leaves white stains."""
    passes = passes or [objects]
    check_apart(passes)
    image = bpy.data.images.new(f"{name}-light", size, size, float_buffer=True)
    for made in objects:
        for slot in made.material_slots:
            tree = node_tree_of(slot.material)
            texture = tree.nodes.get("bake-target") or tree.nodes.new("ShaderNodeTexImage")
            texture.name = "bake-target"
            texture.image = image
            tree.nodes.active = texture
    scene = bpy.context.scene
    scene.cycles.samples = samples
    scene.render.bake.margin = BAKE_MARGIN_PIXELS
    scene.render.bake.margin_type = "EXTEND"
    # only what does not change with where one looks from: the light the surfaces scatter and what glows. The glossy
    # reflections a bake sees from each face's normal turned the edges and the mug into white, chrome-like stains.
    bake_settings = scene.render.bake
    bake_settings.use_pass_direct = True
    bake_settings.use_pass_indirect = True
    bake_settings.use_pass_diffuse = True
    bake_settings.use_pass_emit = True
    bake_settings.use_pass_glossy = glossy
    bake_settings.use_pass_transmission = False
    for number, group in enumerate(passes):
        away = [made for index, other in enumerate(passes) if index not in (0, number) for made in other]
        for made in away:
            made.hide_render = True
        select_only(group)
        scene.render.bake.use_clear = number == 0
        with console.spinner(f"Horneando la luz de {name} ({size} px, {samples} muestras, parte {number + 1})"):
            bpy.ops.object.bake(type="COMBINED")
        for made in away:
            made.hide_render = False
    # saved through the scene's color management (AgX), as the renders look
    settings = scene.render.image_settings
    settings.file_format = "PNG"
    image.save_render(str(image_path), scene=scene)
    return image_path


def check_apart(passes):
    """Refuses to bake pieces that go through each other: where one is inside another the bake goes black (the laptop
    once stood through the desk's mug: a black disc on its keyboard). Each pass is checked with the first (what is
    baked together); faces that only touch, parallel (the laptop on the desk), are fine."""
    depsgraph = bpy.context.evaluated_depsgraph_get()

    def tree_of(made):
        mesh = made.evaluated_get(depsgraph).to_mesh()
        world = made.matrix_world
        corners = [world @ vertex.co for vertex in mesh.vertices]
        faces = [tuple(face.vertices) for face in mesh.polygons]
        made.evaluated_get(depsgraph).to_mesh_clear()
        return BVHTree.FromPolygons(corners, faces), corners, faces

    def normal(corners, face):
        first, second, third = (corners[index] for index in face[:3])
        return (second - first).cross(third - first).normalized()

    base = passes[0]
    trees = {made.name: tree_of(made) for group in passes for made in group if made.type == "MESH"}
    crossed = set()
    for number, group in enumerate(passes):
        together = group if number == 0 else [*base, *group]
        meshes = [made for made in together if made.type == "MESH"]
        for index, first in enumerate(meshes):
            for second in meshes[index + 1:]:
                if first.parent == second or second.parent == first:
                    continue
                tree_a, corners_a, faces_a = trees[first.name]
                tree_b, corners_b, faces_b = trees[second.name]
                crossing = [pair for pair in tree_a.overlap(tree_b)
                            if abs(normal(corners_a, faces_a[pair[0]]).dot(normal(corners_b, faces_b[pair[1]])))
                            < CONTACT_PARALLEL]
                if crossing:
                    crossed.add(f"{first.name} y {second.name} ({len(crossing)} caras)")
    if crossed:
        raise RuntimeError(f"se atraviesan en el horneado: {'; '.join(sorted(crossed))}. La luz sale negra donde se "
                           f"cruzan: separalos en build_furniture o hornealos en pasadas distintas (`passes`).")


def lightmapped(objects, image_path):
    """Leaves all `objects` with one material, `baked`, that shows the baked texture (the viewer draws it unlit), seen
    from the front of each face only (the leaves have both sides of their own)."""
    material = bpy.data.materials.new("baked")
    tree = node_tree_of(material)
    shader = tree.nodes.get("Principled BSDF")
    shader.inputs["Roughness"].default_value = 1.0
    texture = tree.nodes.new("ShaderNodeTexImage")
    texture.image = bpy.data.images.load(str(image_path))
    tree.links.new(texture.outputs["Color"], shader.inputs["Base Color"])
    material.use_backface_culling = True
    for made in objects:
        made.data.materials.clear()
        made.data.materials.append(material)
        for face in made.data.polygons:
            face.material_index = 0
        made.data.color_attributes.active_color = made.data.color_attributes["motion"]


def export(objects, path):
    select_only(objects)
    path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(path), check_existing=False, export_format="GLB", export_yup=True, export_apply=False,
        export_texcoords=True, export_normals=False, export_tangents=False, export_materials="EXPORT",
        export_image_format="WEBP", export_image_quality=IMAGE_QUALITY, export_vertex_color="ACTIVE",
        export_all_vertex_colors=False, export_attributes=False, export_extras=False, export_cameras=False,
        export_lights=False, export_animations=False, export_skins=False, export_morph=False,
        export_draco_mesh_compression_enable=False, use_selection=True, will_save_settings=False)


def arguments():
    parser = argparse.ArgumentParser(prog="diorama.py", description="Arma los lugares y los muebles del visor.")
    parser.add_argument("--only", default=",".join(TARGETS), help=f"qué armar, separado por coma: {', '.join(TARGETS)}")
    parser.add_argument("--out", type=Path, default=DEFAULT_OUTPUT, help="carpeta de los GLB")
    parser.add_argument("--renders", type=Path, help="carpeta para los renders de verificación")
    parser.add_argument("--samples", type=int, default=128, help="muestras del horneado")
    parser.add_argument("--size", type=int, default=1536, help="lado de la textura horneada, en píxeles")
    parser.add_argument("--no-bake", action="store_true", help="solo los renders")
    return parser.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])


def make_place(place, options, console):
    """Builds, bakes and exports one place. Returns the GLB's path."""
    materials = make_materials()
    built, anchors, lamp_foot = build_place(place, materials)
    build_light(96, lamp_foot)
    console.status("ok", f"{len(built.exported)} piezas")
    if options.renders:
        for path in render_views(place, built, options.renders, console):
            console.status("ok", str(path))
    if options.no_bake:
        return None
    room = join(built.exported, "room")
    unwrap([room])
    image_path = (options.renders or options.out) / f"place-{place}-light.png"
    bake([room], f"place-{place}", options.size, options.samples, image_path, console)
    lightmapped([room], image_path)
    if options.renders:
        for written in render_baked(place_shots(place, lamp_foot), options.renders, console):
            console.status("ok", str(written))
    path = options.out / f"place-{place}.glb"
    export([room, *anchors], path)
    return path


def make_furniture(options, console):
    """Builds the furniture in the open room, bakes it and exports it, each piece at the origin. Returns the path."""
    materials = make_materials()
    furniture, room, anchors = build_furniture(materials)
    build_light(96, LAMP_FOOT)
    console.status("ok", f"{len(furniture)} piezas", "en la habitación abierta, para la luz")
    if options.no_bake:
        return None
    meshes = list(furniture.values())
    unwrap(meshes)
    image_path = (options.renders or options.out) / "furniture-light.png"
    on_the_desk = {name: [made for made in meshes if name in (made.name, made.parent and made.parent.name)]
                   for name in ON_THE_DESK}
    standing = [made for group in on_the_desk.values() for made in group]
    bake(meshes, "furniture", round(options.size * FURNITURE_TEXTURE_SCALE), options.samples, image_path, console,
         passes=[[made for made in meshes if made not in standing], *on_the_desk.values()])
    lightmapped(meshes, image_path)
    for made in room.exported:
        bpy.data.objects.remove(made)
    for made in meshes:  # exported at the origin: the code puts each piece where the plan says
        if made.parent is None:
            made.matrix_world = Matrix.Identity(4)
    if options.renders:
        for written in render_closeups(meshes, options.renders, console):
            console.status("ok", str(written))
    path = options.out / "furniture.glb"
    export([*meshes, *anchors], path)
    return path


CLOSEUP_VIEWS = {"frente": (0.0, 0.35), "costado": (70.0, 0.5), "arriba": (-35.0, 1.1)}


def place_shots(place, lamp_foot):
    """What to look at in a baked place: the whole room from the set and from the phone, and its few things up close,
    each from the front and from the observer's side. Returns {file name: (eye, target, vertical fov)} in Three.js'
    space."""
    focus = Vector((0.0, 0.85, 0.2))
    board = SIDEBOARD
    spots = {
        "aparador": (Vector(((board["from_x"] + board["to_x"]) / 2, 0.75, ROOM["min_z"] + 0.4)), 1.5),
        "planta": (Vector((PLANT_FOOT[0], 1.0, PLANT_FOOT[1])), 1.4),
        "lampara": (Vector((lamp_foot[0], 0.85, lamp_foot[1])), 1.1),
    }
    if place == "living":
        spots["mesita"] = (Vector((0.85, 0.4, -0.1)), 0.45)
    shots = {
        f"horneado-{place}-set": (tuple(focus + OBSERVER_DIRECTION * 5.6), tuple(focus), 38),
        f"horneado-{place}-celu": ((0.55, 1.15, 2.1), (0.0, 0.95, -0.4), 52),
    }
    for spot, (center, reach) in spots.items():
        for view, direction in {"frente": Vector((0.0, 0.25, 1.0)), "costado": Vector((-0.8, 0.45, 0.6))}.items():
            eye = center + direction.normalized() * reach * 1.9
            shots[f"cerca-{place}-{spot}-{view}"] = (tuple(eye), tuple(center), 40)
    return shots


def unlit_baked_look(material):
    """Renders `material` as the viewer draws it: its baked texture as it is, no light of its own (Eevee, no world,
    no lights). Returns a function that puts the material back."""
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.view_settings.exposure = 0.0
    scene.world.node_tree.nodes.get("Background").inputs["Strength"].default_value = 0.0
    for light in [made for made in scene.objects if made.type == "LIGHT"]:
        light.hide_render = True
    tree = material.node_tree
    emission = tree.nodes.new("ShaderNodeEmission")
    tree.links.new(tree.nodes["Image Texture"].outputs["Color"], emission.inputs["Color"])
    tree.links.new(emission.outputs["Emission"], tree.nodes["Material Output"].inputs["Surface"])

    def restore():
        tree.links.new(tree.nodes["Principled BSDF"].outputs["BSDF"], tree.nodes["Material Output"].inputs["Surface"])
        tree.nodes.remove(emission)

    return restore


def render_baked(shots, folder, console):
    """The baked place from each of `shots` ({file name: (eye, target, vertical fov)}), as the viewer draws it."""
    folder.mkdir(parents=True, exist_ok=True)
    restore = unlit_baked_look(bpy.data.materials["baked"])
    written = []
    with console.spinner("Renderizando lo horneado") as spinner:
        for name, (eye, target, fov) in shots.items():
            spinner.update(f"Renderizando {name}")
            width, height = (540, 960) if name.endswith("-celu") else (1000, 760)
            camera_at(f"camera-{name}", eye, target, fov, width, height)
            target_path = folder / f"{name}.png"
            bpy.context.scene.render.filepath = str(target_path)
            bpy.ops.render.render(write_still=True)
            written.append(target_path)
    restore()
    return written


def render_closeups(meshes, folder, console):
    """Each baked piece close up, from three sides, as the viewer draws it (its baked texture, unlit), to look at it
    before exporting: clean edges, even materials, soft contact shadows, no stains."""
    scene = bpy.context.scene
    restore = unlit_baked_look(meshes[0].data.materials[0])
    pieces = [made for made in meshes if made.parent is None]
    written = []
    with console.spinner("Renderizando los muebles de cerca") as spinner:
        for piece in pieces:
            for other in pieces:
                other.hide_render = other is not piece
                for child in other.children:
                    child.hide_render = other is not piece
            corners = [piece.matrix_world @ Vector(corner) for corner in piece.bound_box]
            center = sum(corners, Vector()) / 8
            reach = max((corner - center).length for corner in corners)
            for view, (around, up) in CLOSEUP_VIEWS.items():
                spinner.update(f"Renderizando {piece.name} · {view}")
                angle = math.radians(around)
                eye = center + Vector((math.sin(angle), -math.cos(angle), up)).normalized() * reach * 3.2
                camera = bpy.data.objects.new(f"camera-{piece.name}-{view}", bpy.data.cameras.new("closeup"))
                scene.collection.objects.link(camera)
                camera.location = eye
                camera.rotation_mode = "QUATERNION"
                camera.rotation_quaternion = (center - eye).to_track_quat("-Z", "Y")
                camera.data.lens = 50
                scene.camera = camera
                scene.render.resolution_x, scene.render.resolution_y = 900, 700
                target = folder / f"cerca-{piece.name}-{view}.png"
                scene.render.filepath = str(target)
                bpy.ops.render.render(write_still=True)
                written.append(target)
    for piece in pieces:
        piece.hide_render = False
        for child in piece.children:
            child.hide_render = False
    restore()
    return written


def main():
    options = arguments()
    targets = [target.strip() for target in options.only.split(",") if target.strip()]
    unknown = [target for target in targets if target not in TARGETS]
    console = Console()
    console.header("Lugares del visor", bpy.app.version_string, "Arma cada lugar y los muebles, hornea su luz y los exporta")
    if unknown:
        console.summary("error", f"desconocido: {', '.join(unknown)}", [f"Se puede armar: {', '.join(TARGETS)}"])
        raise SystemExit(2)
    results = []
    try:
        for number, target in enumerate(targets, start=1):
            console.step(number, len(targets), f"«{target}»")
            bpy.ops.wm.read_factory_settings(use_empty=True)
            path = make_furniture(options, console) if target == "muebles" else make_place(target, options, console)
            if path is None:
                continue
            size = path.stat().st_size
            console.status("ok", str(path), f"{size / 1024:.0f} KB")
            results.append(f"{path.name}: {size / 1024:.0f} KB")
    except Exception as failure:  # one clear line and a non-zero exit, with the cause for whoever fixes it
        console.summary("error", f"diorama.py falló: {failure}", [f"{type(failure).__name__}: {failure}"])
        raise SystemExit(1) from failure
    console.summary("ok", "Listo", results or ["Solo renders (--no-bake)"])


if __name__ == "__main__":
    main()
