"""El maniquí del visor de cámara de Reloop («Ver movimiento de cámara» en Guiones), armado en Blender desde cero.

Arma un maniquí articulado de artista (segmentos con forma, bolas en cada articulación, cara con ojos y nariz, manos
tipo mitón con pulgar y los cinco dedos para contar) y lo exporta a `reloop/web/public/models/mannequin.glb`, que el
visor carga con el GLTFLoader de Three.js. Las medidas salen de `body-measures.json`, las mismas que usa el motor de
tomas (`body.ts`); correrlo de nuevo da el mismo archivo.

Uso, desde la raíz del kit (headless, sin abrir Blender; probado con Blender 5.3):

    "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" --background --factory-startup \
        --python-exit-code 1 --python reloop/blender/mannequin.py -- [--out ARCHIVO.glb] [--renders CARPETA]

  --out       dónde escribir el GLB (por defecto, reloop/web/public/models/mannequin.glb).
  --renders   además, deja en CARPETA unos PNG del maniquí (frente, tres cuartos, perfil, espalda, la cara y poses
              exigentes: sentado con el brazo levantado, la selfie, caminando y contando con los dedos) para mirarlo.

Después: `cd reloop && bun run test tests/app/camera-mannequin-model.test.ts` comprueba el contrato del GLB.

El contrato con el código (`reloop/web/src/app/routes/preproduction/camera/mannequin.ts`), en el espacio de Three.js
(Y arriba, la persona mira hacia +Z y su izquierda es +X; en Blender, frente hacia -Y y Z arriba: el exportador lo
convierte con `export_yup`):

- Un nodo por segmento, con el pivote exactamente en la articulación sobre la que gira y sin rotación en reposo:
  `pelvis` (la cadera), `upper-arm-<lado>` (el hombro), `forearm-<lado>` (el codo), `hand-<lado>` (el centro de la
  palma, donde va el celu), `thigh-<lado>` (la cadera de esa pierna) y `shin-<lado>` (la rodilla), todos bajo
  `mannequin` (el piso entre los pies). Las poses los giran como hoy: hombro (-raise, 0, ±spread), codo, cadera y
  rodilla en X.
- `head` (en el centro de la cabeza) con `eye-left`, `eye-right` y `nose`; `neck`; `shoulder-left` y `shoulder-right`
  (la bola de cada hombro, sobre el tronco); `mitten-<lado>` (los dedos juntos y el pulgar) y, en la mano derecha,
  `finger-0` … `finger-4` (índice, medio, anular, meñique y pulgar, para «cuenta_con_dedos»).
- Pintado, sin geometría nueva: materiales con nombre y sin textura, con su color, asignados por segmento y, en la
  cabeza y las canillas, por cara: `shirt` (una remera lisa en el torso, los hombros y la parte alta de los brazos),
  `pants` (la pelvis y las piernas), `shoes` (los pies), `skin` (la cara, el cuello, los antebrazos, las manos y los
  dedos), `hair` (arriba y atrás de la cabeza), `ink` (los ojos) y `nose`. El código respeta sus colores.
"""
import argparse
import json
import math
import sys
from dataclasses import dataclass
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

RELOOP_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(RELOOP_DIR.parent / "tools"))
from console_ui import Console  # noqa: E402  (the kit's console output, the same as its other commands)

MEASURES_FILE = RELOOP_DIR / "web" / "src" / "app" / "routes" / "preproduction" / "camera" / "body-measures.json"
DEFAULT_OUTPUT = RELOOP_DIR / "web" / "public" / "models" / "mannequin.glb"
SIDE_SIGN = {"left": 1, "right": -1}
SIDES = ("left", "right")

# ---- the material slots the shapes are built with (`dress` paints them over) ----
MATERIAL_COLORS = {"body": (0.46, 0.46, 0.48), "ink": (0.03, 0.03, 0.035), "nose": (0.34, 0.34, 0.36)}
# ---- what it wears (sRGB hex): a petrol-blue T-shirt, charcoal trousers, off-white sneakers, warm skin, dark hair ----
DRESS_COLORS = {"skin": 0xD8A486, "shirt": 0x3F6670, "pants": 0x2E3138, "shoes": 0xEDE9E2, "hair": 0x3A2A21,
                "ink": 0x1A1412, "nose": 0xC9906F}
# what each segment wears, by its mesh's name (the head and the shins are split by face: hair, sneakers)
WEARS = {"pelvis": "pants", "chest": "shirt", "neck": "skin", "shoulder": "shirt", "upper-arm": "shirt",
         "forearm": "skin", "hand": "skin", "thigh": "pants", "eye": "ink", "nose": "nose"}

# ---- the shapes, in meters (the joints' places come from body-measures.json) ----
SHOULDER_SEGMENTS = 16
LIMB_SEGMENTS = 12
TRUNK_SEGMENTS = 16
HEAD_SEGMENTS = 20
FINGER_SEGMENTS = 6
BALL_RINGS = 8
ELBOW_RADIUS = 0.037
WRIST_RADIUS = 0.024
HIP_RADIUS = 0.055
KNEE_RADIUS = 0.05
ANKLE_RADIUS = 0.03
# the hand's own frame: the node is the center of the palm, where the phone goes; the wrist is above it
WRIST_ABOVE_PALM = 0.035
KNUCKLES_BELOW_PALM = 0.05
# the shin's own frame: the ankle, and the sole on the floor when standing (body.ts' shin ends 2 cm over the floor)
ANKLE_BELOW_KNEE = 0.385
EAR_OUT = 0.005
EYE = {"apart": 0.032, "height": 0.004, "radius": 0.0125, "inset": 0.003}
# where the hair starts: above this share of the head's height, plus this much more the further to the front
HAIRLINE = (0.5, 0.32)


@dataclass(frozen=True)
class Ring:
    """One cross-section of a lofted segment, in Three.js' space: at height `y` (down the segment is negative), half as
    wide as `half_width` along X, reaching `front` toward +Z and `back` toward -Z from `center_z`."""

    y: float
    half_width: float
    front: float
    back: float
    center_z: float = 0.0


def to_blender(point):
    """A point of Three.js' space (Y up, +Z the front) in Blender's (Z up, -Y the front)."""
    x, y, z = point
    return Vector((x, -z, y))


def from_blender(point):
    x, y, z = point
    return (x, z, -y)


def _superellipse(value, power):
    return math.copysign(abs(value) ** (2.0 / power), value)


def loft(rings, top, bottom, segments, power=2.0):
    """A closed surface through `rings` (from the top down), with a pole at each end. Returns (vertices, faces)."""
    vertices = [tuple(top)]
    for ring in rings:
        for step in range(segments):
            angle = 2 * math.pi * step / segments
            cosine, sine = math.cos(angle), math.sin(angle)
            depth = ring.front if sine >= 0 else ring.back
            vertices.append((ring.half_width * _superellipse(cosine, power), ring.y,
                             ring.center_z + depth * _superellipse(sine, power)))
    vertices.append(tuple(bottom))
    faces = [(0, 1 + (step + 1) % segments, 1 + step) for step in range(segments)]
    for index in range(len(rings) - 1):
        upper, lower = 1 + index * segments, 1 + (index + 1) * segments
        for step in range(segments):
            following = (step + 1) % segments
            faces.append((upper + step, upper + following, lower + following, lower + step))
    last, pole = 1 + (len(rings) - 1) * segments, len(vertices) - 1
    faces += [(pole, last + step, last + (step + 1) % segments) for step in range(segments)]
    return vertices, faces


def sphere(radius, segments=12, rings=BALL_RINGS, center=(0.0, 0.0, 0.0), scale=(1.0, 1.0, 1.0)):
    """A UV sphere (an ellipsoid with `scale`): its poles and equator exactly at its radius."""
    sections = [Ring(radius * math.cos(math.pi * index / rings), radius * math.sin(math.pi * index / rings),
                     radius * math.sin(math.pi * index / rings), radius * math.sin(math.pi * index / rings))
                for index in range(1, rings)]
    part = loft(sections, (0.0, radius, 0.0), (0.0, -radius, 0.0), segments)
    return moved(scaled(part, scale), center)


def moved(part, offset):
    vertices, faces = part
    return [(x + offset[0], y + offset[1], z + offset[2]) for x, y, z in vertices], faces


def scaled(part, factors):
    vertices, faces = part
    return [(x * factors[0], y * factors[1], z * factors[2]) for x, y, z in vertices], faces


def turned(part, rotation):
    """The part turned by a 3×3 `rotation` (in Three.js' space) around its origin."""
    vertices, faces = part
    return [tuple(rotation @ Vector(vertex)) for vertex in vertices], faces


def pointing(direction):
    """The rotation that takes a segment lofted down -Y to `direction`."""
    return Vector((0.0, -1.0, 0.0)).rotation_difference(Vector(direction).normalized()).to_matrix()


def merged(*parts):
    vertices, faces = [], []
    for part_vertices, part_faces in parts:
        offset = len(vertices)
        vertices += part_vertices
        faces += [tuple(index + offset for index in face) for face in part_faces]
    return vertices, faces


def bounds(part):
    vertices = part[0]
    return [min(vertex[axis] for vertex in vertices) for axis in range(3)], \
        [max(vertex[axis] for vertex in vertices) for axis in range(3)]


def subdivided(part, levels):
    """The part smoothed by Blender's Subdivision Surface (Catmull-Clark), applied: what gets exported."""
    vertices, faces = part
    mesh = bpy.data.meshes.new("subdividing")
    mesh.from_pydata([to_blender(vertex) for vertex in vertices], [], faces)
    holder = bpy.data.objects.new("subdividing", mesh)
    bpy.context.scene.collection.objects.link(holder)
    modifier = holder.modifiers.new("subdivision", "SUBSURF")
    modifier.levels = levels
    modifier.render_levels = levels
    baked = bpy.data.meshes.new_from_object(holder.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    result = ([from_blender(vertex.co) for vertex in baked.vertices], [tuple(face.vertices) for face in baked.polygons])
    bpy.data.objects.remove(holder)
    bpy.data.meshes.remove(mesh)
    bpy.data.meshes.remove(baked)
    return result


def limb(rings, top, bottom, segments=LIMB_SEGMENTS, power=2.0, levels=1):
    return subdivided(loft(rings, (0.0, top, rings[0].center_z), (0.0, bottom, rings[-1].center_z), segments, power),
                      levels)


# ---- the parts, each in its node's own frame (its pivot at the origin) ----

def pelvis_shell():
    """The hips: wide at the hip joints (the thighs' balls well inside), the buttocks behind, narrowing up to the waist
    and down to the crotch."""
    return limb([Ring(0.16, 0.112, 0.074, 0.074), Ring(0.12, 0.14, 0.084, 0.086), Ring(0.06, 0.162, 0.09, 0.096),
                 Ring(0.0, 0.172, 0.09, 0.104), Ring(-0.04, 0.162, 0.08, 0.104), Ring(-0.075, 0.115, 0.06, 0.078)],
                top=0.178, bottom=-0.098, segments=TRUNK_SEGMENTS, power=2.2)


def chest(measures):
    """The chest over the hip joints: a ribcage flatter than wide, widest under the arms and narrowing to the waist,
    and the slope of the shoulders (the trapezius) from the neck down to the shoulder balls."""
    shoulders = measures["torso"]
    return limb([Ring(shoulders + 0.065, 0.045, 0.035, 0.045, -0.008), Ring(shoulders + 0.05, 0.085, 0.05, 0.06, -0.008),
                 Ring(shoulders + 0.03, 0.125, 0.07, 0.07, -0.005), Ring(shoulders + 0.005, 0.15, 0.085, 0.08),
                 Ring(shoulders - 0.04, 0.164, 0.098, 0.088), Ring(shoulders - 0.11, 0.163, 0.104, 0.092),
                 Ring(shoulders - 0.19, 0.15, 0.098, 0.09), Ring(shoulders - 0.27, 0.133, 0.088, 0.086),
                 Ring(shoulders - 0.34, 0.12, 0.08, 0.08), Ring(shoulders - 0.4, 0.117, 0.078, 0.078)],
                top=shoulders + 0.07, bottom=shoulders - 0.44, segments=TRUNK_SEGMENTS)


def neck(measures):
    """From inside the chest to inside the head, behind the jaw."""
    chin = measures["torso"] + measures["neck"]
    back = -0.018
    return limb([Ring(chin + 0.045, 0.046, 0.042, 0.05, back), Ring(chin - 0.015, 0.05, 0.047, 0.054, back),
                 Ring(chin - 0.055, 0.055, 0.05, 0.058, back)],
                top=chin + 0.055, bottom=chin - 0.065)


def skull(measures):
    """The head without the face's pieces: the cranium round at the back, the jaw narrowing to a chin that comes
    forward, and an ear on each side. Sized exactly to `head` (chin to crown, ear to ear, nose to nape), its center at
    the origin."""
    head = measures["head"]
    part = limb([Ring(0.108, 0.047, 0.06, 0.05, -0.002), Ring(0.09, 0.066, 0.08, 0.08, -0.002),
                 Ring(0.06, 0.076, 0.092, 0.095, -0.003), Ring(0.02, 0.0775, 0.095, 0.095),
                 Ring(-0.02, 0.075, 0.09, 0.09, 0.004), Ring(-0.055, 0.071, 0.074, 0.084, 0.015),
                 Ring(-0.085, 0.063, 0.052, 0.07, 0.03), Ring(-0.105, 0.046, 0.034, 0.045, 0.046)],
                top=0.1165, bottom=-0.1165, segments=HEAD_SEGMENTS)
    # exactly a real head's size: chin to crown, the skull's width under the ears, nape to the tip of the face
    low, high = bounds(part)
    size = (head["width"] - 2 * EAR_OUT, head["height"], head["depth"])
    factors = [size[axis] / (high[axis] - low[axis]) for axis in range(3)]
    centers = [(high[axis] + low[axis]) / 2 for axis in range(3)]
    part = ([tuple((vertex[axis] - centers[axis]) * factors[axis] for axis in range(3)) for vertex in part[0]], part[1])
    half_width = size[0] / 2
    ears = [sphere(0.5, segments=10, rings=6, center=(side * (half_width + EAR_OUT - 0.0045), -0.012, -0.01),
                   scale=(0.009, 0.056, 0.032))
            for side in (-1, 1)]
    return merged(part, *ears)


def face_point(head_part, x, y):
    """Where the front of the head is at (x, y): a ray from in front of the face."""
    vertices, faces = head_part
    tree = BVHTree.FromPolygons([Vector(vertex) for vertex in vertices], faces)
    hit = tree.ray_cast(Vector((x, y, 1.0)), Vector((0.0, 0.0, -1.0)))[0]
    if hit is None:
        raise RuntimeError(f"mannequin.py:face_point no hay cara en x={x}, y={y}: revisá la forma de skull()")
    return hit


def eye():
    return sphere(EYE["radius"], segments=12, rings=8, scale=(1.0, 1.1, 0.55))


def nose():
    """From between the eyes down to its tip, coming out of the face more the lower it goes."""
    return limb([Ring(0.0, 0.006, 0.003, 0.006), Ring(-0.015, 0.008, 0.008, 0.008), Ring(-0.03, 0.0115, 0.014, 0.01),
                 Ring(-0.04, 0.0145, 0.017, 0.01)], top=0.006, bottom=-0.047, segments=8)


def upper_arm():
    """From inside the shoulder ball (over the joint) to inside the elbow's: the deltoid and a little biceps in front."""
    return limb([Ring(0.02, 0.04, 0.04, 0.04), Ring(-0.04, 0.045, 0.044, 0.044), Ring(-0.12, 0.042, 0.046, 0.042),
                 Ring(-0.2, 0.037, 0.038, 0.037), Ring(-0.26, 0.033, 0.032, 0.032)], top=0.04, bottom=-0.29)


def forearm(measures):
    """The elbow's ball and the forearm, wider across (the palm faces forward) and narrowing to the wrist."""
    wrist = -(measures["forearm"] - WRIST_ABOVE_PALM)
    return merged(sphere(ELBOW_RADIUS),
                  limb([Ring(-0.03, 0.035, 0.033, 0.034), Ring(-0.075, 0.039, 0.034, 0.033),
                        Ring(-0.14, 0.034, 0.027, 0.027), Ring(wrist + 0.035, 0.028, 0.02, 0.02),
                        Ring(wrist + 0.01, 0.026, 0.018, 0.018)], top=0.0, bottom=wrist - 0.005))


def palm():
    """The wrist's ball and the palm, facing forward (+Z), from the wrist to the knuckles."""
    return merged(sphere(WRIST_RADIUS, center=(0.0, WRIST_ABOVE_PALM, 0.0)),
                  limb([Ring(0.03, 0.027, 0.014, 0.013), Ring(0.005, 0.038, 0.017, 0.014),
                        Ring(-0.03, 0.042, 0.016, 0.012), Ring(-KNUCKLES_BELOW_PALM, 0.041, 0.013, 0.011)],
                       top=WRIST_ABOVE_PALM + 0.005, bottom=-KNUCKLES_BELOW_PALM - 0.008, power=2.5))


def thumb(side, length=0.05, direction=(0.35, -0.8, 0.45)):
    """The thumb, out of the palm's outer edge (the palm faces forward, so it is on the outside), toward the front."""
    outward = SIDE_SIGN[side]
    part = limb([Ring(0.0, 0.0125, 0.0115, 0.0115), Ring(-0.025, 0.0118, 0.0108, 0.0108),
                 Ring(-length + 0.013, 0.0098, 0.0092, 0.0092)], top=0.012, bottom=-length, segments=FINGER_SEGMENTS)
    return moved(turned(part, pointing((outward * direction[0], direction[1], direction[2]))),
                 (outward * 0.03, -0.002, 0.01))


def mitten(side):
    """The four fingers together, curling a little toward the palm, and the thumb."""
    fingers = limb([Ring(-0.05, 0.039, 0.012, 0.01), Ring(-0.08, 0.04, 0.011, 0.01, 0.002),
                    Ring(-0.11, 0.037, 0.01, 0.009, 0.005), Ring(-0.128, 0.03, 0.009, 0.008, 0.008)],
                   top=-0.04, bottom=-0.138, power=2.4)
    return merged(fingers, thumb(side))


# index, middle, ring and little fingers of the right hand (across the knuckles from the thumb's side), then the thumb
COUNTING_FINGERS = ((0.027, 0.075, 0.0098), (0.009, 0.082, 0.0098), (-0.009, 0.077, 0.0095), (-0.027, 0.062, 0.0088))


def counting_finger(length, radius):
    """One finger up, from the knuckles (its node) to its tip."""
    return limb([Ring(0.0, radius, radius, radius), Ring(-length * 0.5, radius * 0.95, radius * 0.95, radius * 0.95),
                 Ring(-length + radius, radius * 0.85, radius * 0.85, radius * 0.85)],
                top=0.008, bottom=-length, segments=FINGER_SEGMENTS)


def thigh(measures):
    """The hip's ball (inside the pelvis) and the thigh, narrowing to the knee."""
    knee = -measures["thigh"]
    return merged(sphere(HIP_RADIUS, segments=12),
                  limb([Ring(0.0, 0.058, 0.06, 0.058), Ring(-0.06, 0.07, 0.072, 0.066), Ring(-0.12, 0.075, 0.076, 0.07),
                        Ring(-0.2, 0.068, 0.07, 0.063), Ring(-0.29, 0.058, 0.06, 0.054),
                        Ring(knee + 0.06, 0.048, 0.048, 0.046), Ring(knee + 0.03, 0.046, 0.045, 0.045)],
                       top=0.02, bottom=knee, segments=14))


def foot(floor):
    """From the heel to the toes, lofted forward, its sole flat on `floor` (height in the shin's frame)."""
    # lofted down -Y, then turned so it runs forward (+Z): a ring's `front` is its top and its `back` the sole
    rings = [Ring(0.05, 0.03, 0.03, 0.03), Ring(0.015, 0.035, 0.05, 0.03), Ring(-0.04, 0.041, 0.034, 0.03),
             Ring(-0.1, 0.046, 0.02, 0.03), Ring(-0.155, 0.045, 0.012, 0.03), Ring(-0.18, 0.038, 0.009, 0.026)]
    part = limb(rings, top=0.066, bottom=-0.196, power=2.6)
    part = turned(part, Matrix.Rotation(-math.pi / 2, 3, "X"))
    low, _ = bounds(part)
    return moved(part, (0.0, floor - low[1], 0.0))


def shin(measures):
    """The knee's ball, the shin with its calf behind, the ankle's ball and the foot on the floor."""
    floor = -(measures["hipHeight"] - measures["thigh"])
    return merged(sphere(KNEE_RADIUS),
                  limb([Ring(-0.03, 0.046, 0.045, 0.047), Ring(-0.11, 0.046, 0.042, 0.056),
                        Ring(-0.2, 0.04, 0.037, 0.048), Ring(-0.3, 0.031, 0.03, 0.032),
                        Ring(-ANKLE_BELOW_KNEE + 0.025, 0.027, 0.026, 0.027)], top=0.0, bottom=-ANKLE_BELOW_KNEE - 0.005),
                  sphere(ANKLE_RADIUS, segments=10, rings=6, center=(0.0, -ANKLE_BELOW_KNEE, 0.0)),
                  foot(floor))


# ---- Blender: meshes, materials, nodes ----

def material(name):
    made = bpy.data.materials.new(name)
    color = (*MATERIAL_COLORS[name], 1.0)
    made.diffuse_color = color
    made.roughness = 0.8
    made.metallic = 0.0
    shader = made.node_tree.nodes.get("Principled BSDF") if made.node_tree else None
    if shader:
        shader.inputs["Base Color"].default_value = color
        shader.inputs["Roughness"].default_value = 0.8
    return made


def mesh(name, part, surface):
    """A smooth-shaded mesh of the part, its faces looking outward, with one material."""
    vertices, faces = part
    made = bpy.data.meshes.new(name)
    made.from_pydata([to_blender(vertex) for vertex in vertices], [], faces)
    editable = bmesh.new()
    editable.from_mesh(made)
    bmesh.ops.recalc_face_normals(editable, faces=editable.faces)
    editable.to_mesh(made)
    editable.free()
    for face in made.polygons:
        face.use_smooth = True
    made.materials.append(surface)
    made.update()
    return made


def node(name, data, parent, location=(0.0, 0.0, 0.0)):
    """An object at `location` (Three.js' space, in its parent's frame), with no turn and no scale."""
    made = bpy.data.objects.new(name, data)
    bpy.context.scene.collection.objects.link(made)
    made.parent = parent
    made.location = to_blender(location)
    return made


def build(measures):
    """The whole mannequin, standing at rest. Returns its nodes by name."""
    surfaces = {name: material(name) for name in MATERIAL_COLORS}
    body, ink = surfaces["body"], surfaces["ink"]
    nodes = {}

    def add(name, data, parent, location=(0.0, 0.0, 0.0)):
        nodes[name] = node(name, data, nodes[parent] if parent else None, location)
        return nodes[name]

    add("mannequin", None, None)
    add("pelvis", mesh("pelvis", pelvis_shell(), body), "mannequin", (0.0, measures["hipHeight"], 0.0))
    add("chest", mesh("chest", chest(measures), body), "pelvis")
    add("neck", mesh("neck", neck(measures), body), "pelvis")
    shoulder_ball = mesh("shoulder", sphere(measures["shoulderRadius"], segments=SHOULDER_SEGMENTS), body)
    for side in SIDES:
        add(f"shoulder-{side}", shoulder_ball, "pelvis",
            (SIDE_SIGN[side] * measures["shoulderHalfWidth"], measures["torso"], 0.0))

    head_center = measures["torso"] + measures["neck"] + measures["head"]["height"] / 2
    head_part = skull(measures)
    add("head", mesh("head", head_part, body), "pelvis", (0.0, head_center, 0.0))
    eye_mesh = mesh("eye", eye(), ink)
    for side in SIDES:
        x = SIDE_SIGN[side] * EYE["apart"]
        surface = face_point(head_part, x, EYE["height"])
        add(f"eye-{side}", eye_mesh, "head", (x, EYE["height"], surface.z - EYE["inset"]))
    bridge = face_point(head_part, 0.0, -0.005)
    add("nose", mesh("nose", nose(), surfaces["nose"]), "head", (0.0, -0.005, bridge.z - 0.006))

    arm_meshes = {"upper-arm": mesh("upper-arm", upper_arm(), body), "forearm": mesh("forearm", forearm(measures), body),
                  "hand": mesh("hand", palm(), body)}
    leg_meshes = {"thigh": mesh("thigh", thigh(measures), body), "shin": mesh("shin", shin(measures), body)}
    for side in SIDES:
        outward = SIDE_SIGN[side]
        add(f"upper-arm-{side}", arm_meshes["upper-arm"], "pelvis",
            (outward * measures["shoulderHalfWidth"], measures["torso"], 0.0))
        add(f"forearm-{side}", arm_meshes["forearm"], f"upper-arm-{side}", (0.0, -measures["upperArm"], 0.0))
        add(f"hand-{side}", arm_meshes["hand"], f"forearm-{side}", (0.0, -measures["forearm"], 0.0))
        add(f"mitten-{side}", mesh(f"mitten-{side}", mitten(side), body), f"hand-{side}")
        add(f"thigh-{side}", leg_meshes["thigh"], "pelvis", (outward * measures["hipHalfWidth"], 0.0, 0.0))
        add(f"shin-{side}", leg_meshes["shin"], f"thigh-{side}", (0.0, -measures["thigh"], 0.0))

    # «cuenta_con_dedos»: index to little finger up from the knuckles, then the thumb out to the side
    outward = SIDE_SIGN["right"]
    for index, (across, length, radius) in enumerate(COUNTING_FINGERS):
        add(f"finger-{index}", mesh(f"finger-{index}", counting_finger(length, radius), body), "hand-right",
            (outward * across, -KNUCKLES_BELOW_PALM + 0.006, 0.0))
    add("finger-4", mesh("finger-4", thumb("right", length=0.06, direction=(0.85, -0.45, 0.25)), body), "hand-right")
    return nodes


def dressed_material(name):
    """A named material in its color (`ink` and `nose` already exist: the same slot, recolored)."""
    hex_color = DRESS_COLORS[name]
    channels = [((hex_color >> shift) & 0xFF) / 255 for shift in (16, 8, 0)]
    color = (*[value / 12.92 if value <= 0.04045 else ((value + 0.055) / 1.055) ** 2.4 for value in channels], 1.0)
    made = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    made.diffuse_color = color
    shader = made.node_tree.nodes.get("Principled BSDF") if made.node_tree else None
    if shader:
        shader.inputs["Base Color"].default_value = color
        shader.inputs["Roughness"].default_value = 0.85
    return made


def _share(value, low, high):
    return (value - low) / max(high - low, 1e-6)


def dress(nodes):
    """Paints the mannequin without touching its shape: each segment's faces get the material of what it wears. The
    head's back and crown are hair (so where the person looks reads from far), its face and ears skin; the shins' feet
    are sneakers."""
    surfaces = {name: dressed_material(name) for name in DRESS_COLORS}
    done = set()
    for made in nodes.values():
        mesh = made.data
        if mesh is None or mesh.name in done:
            continue
        done.add(mesh.name)
        base = mesh.name.rsplit("-", 1)[0] if mesh.name.startswith(("mitten-", "finger-")) else mesh.name
        mesh.materials.clear()
        if base == "head":
            for name in ("skin", "hair"):
                mesh.materials.append(surfaces[name])
            xs = [vertex.co.x for vertex in mesh.vertices]
            fronts = [-vertex.co.y for vertex in mesh.vertices]  # Three.js' +Z, the face
            ups = [vertex.co.z for vertex in mesh.vertices]
            reach = max(abs(min(xs)), abs(max(xs)))
            for face in mesh.polygons:
                up = _share(face.center.z, min(ups), max(ups))
                front = _share(-face.center.y, min(fronts), max(fronts))
                ear = abs(face.center.x) > 0.92 * reach and up < 0.62
                # a hairline that slopes from the forehead down to the nape
                hair = up > HAIRLINE[0] + HAIRLINE[1] * front or (front < 0.3 and up > 0.22)
                face.material_index = 1 if hair and not ear else 0
        elif base == "shin":
            for name in ("pants", "shoes"):
                mesh.materials.append(surfaces[name])
            for face in mesh.polygons:
                face.material_index = 1 if face.center.z < -(ANKLE_BELOW_KNEE - 0.02) else 0
        else:
            mesh.materials.append(surfaces[WEARS.get(base, "skin")])
            for face in mesh.polygons:
                face.material_index = 0
    if (unused := bpy.data.materials.get("body")) is not None:
        bpy.data.materials.remove(unused)


def export(path):
    path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(path), check_existing=False, export_format="GLB", export_yup=True, export_apply=False,
        export_texcoords=False, export_normals=True, export_tangents=False, export_materials="EXPORT",
        export_image_format="NONE", export_vertex_color="NONE", export_attributes=False, export_extras=False,
        export_cameras=False, export_lights=False, export_animations=False, export_skins=False, export_morph=False,
        export_draco_mesh_compression_enable=False, use_selection=False, will_save_settings=False)


# ---- the renders, to look at it (the same turns the viewer's poses give each joint) ----

def turn(x_angle, z_angle=0.0):
    """Three.js' Euler XYZ (x, 0, z) as a Blender rotation: about X the same, about Three.js' +Z is Blender's -Y."""
    return (Matrix.Rotation(x_angle, 3, "X") @ Matrix.Rotation(-z_angle, 3, "Y")).to_quaternion()


RELAXED_ARM = (0.06, 0.1, 0.15)


def pose(nodes, measures, seated=False, arms=None, legs=None, fingers=0, yaw=0.0):
    """Puts the mannequin as `mannequin.ts` does: `arms[side]` = (raise, spread, elbow), `legs[side]` = (hip, knee)."""
    arms = arms or {}
    legs = legs or {}
    nodes["mannequin"].rotation_mode = "QUATERNION"
    nodes["mannequin"].rotation_quaternion = Matrix.Rotation(yaw, 3, "Z").to_quaternion()
    nodes["pelvis"].location = to_blender((0.0, measures["seatedHipHeight" if seated else "hipHeight"], 0.0))
    for side in SIDES:
        raise_angle, spread, elbow = arms.get(side, RELAXED_ARM)
        hip, knee = legs.get(side, (math.pi / 2, math.pi / 2) if seated else (0.0, 0.0))
        for name, rotation in ((f"upper-arm-{side}", turn(-raise_angle, SIDE_SIGN[side] * spread)),
                               (f"forearm-{side}", turn(-elbow)), (f"thigh-{side}", turn(-hip)),
                               (f"shin-{side}", turn(knee))):
            nodes[name].rotation_mode = "QUATERNION"
            nodes[name].rotation_quaternion = rotation
    for index in range(5):
        nodes[f"finger-{index}"].hide_render = index >= fingers
    nodes["mitten-right"].hide_render = fingers > 0


def look(camera, location, target, lens=50):
    camera.location = location
    camera.data.lens = lens
    camera.rotation_euler = (Vector(target) - Vector(location)).to_track_quat("-Z", "Y").to_euler()


def render_views(nodes, measures, folder, console):
    """PNGs of the mannequin from around it and in the poses that test its joints the most."""
    folder.mkdir(parents=True, exist_ok=True)
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.display.shading.light = "STUDIO"
    scene.display.shading.color_type = "MATERIAL"
    scene.display.shading.show_cavity = True
    scene.display.shading.show_shadows = True
    scene.render.resolution_x, scene.render.resolution_y = 900, 1200
    scene.world = bpy.data.worlds.new("paper")
    scene.world.color = (0.96, 0.96, 0.95)
    floor = bpy.data.meshes.new("floor")
    floor.from_pydata([(-3, -3, 0), (3, -3, 0), (3, 3, 0), (-3, 3, 0)], [], [(0, 1, 2, 3)])
    floor.materials.append(bpy.data.materials.new("floor"))
    floor.materials[0].diffuse_color = (0.85, 0.85, 0.84, 1.0)
    bpy.context.scene.collection.objects.link(bpy.data.objects.new("floor", floor))
    camera = bpy.data.objects.new("camera", bpy.data.cameras.new("camera"))
    bpy.context.scene.collection.objects.link(camera)
    scene.camera = camera

    def around(degrees, distance=3.4, height=1.0, target_height=0.9):
        """Where the camera goes `degrees` around the person, from their front (0) toward their left (90)."""
        angle = math.radians(degrees)
        return (distance * math.sin(angle), -distance * math.cos(angle), height), (0.0, 0.0, target_height)

    head = measures["hipHeight"] + measures["torso"] + measures["neck"] + measures["head"]["height"] / 2
    counting = {"right": (0.45, 0.35, 2.0)}
    views = [
        ("01-frente", {}, around(0)),
        ("02-tres-cuartos", {}, around(40)),
        ("03-perfil", {}, around(90)),
        ("04-espalda", {}, around(180)),
        ("05-cara-frente", {}, ((0.0, -0.75, head), (0.0, 0.0, head))),
        ("06-cara-tres-cuartos", {}, ((0.5, -0.55, head + 0.05), (0.0, 0.0, head))),
        ("07-cara-perfil", {}, ((0.75, 0.0, head), (0.0, 0.0, head))),
        ("08-sentado-brazo-arriba", {"seated": True, "arms": {"right": (-0.25, 2.6, 0.4), "left": (1.1, 0.25, 1.6)}},
         around(35, distance=3.0, height=1.1, target_height=0.75)),
        ("09-sentado-perfil", {"seated": True, "arms": {"right": (-0.25, 2.6, 0.4), "left": (1.1, 0.25, 1.6)}},
         around(90, distance=3.0, height=0.9, target_height=0.75)),
        ("10-selfie", {"arms": {"left": (1.45, 0.35, 0.55)}}, around(-30, distance=2.6, height=1.5, target_height=1.3)),
        ("11-caminando", {"legs": {"left": (0.42, 0.0), "right": (-0.42, 0.55)},
                          "arms": {"left": (-0.25, 0.1, 0.2), "right": (0.3, 0.1, 0.35)}}, around(70)),
        ("12-cuenta-tres", {"arms": counting, "fingers": 3}, ((-0.3, -1.0, 1.5), (-0.25, 0.0, 1.42))),
        ("13-cuenta-cinco", {"arms": counting, "fingers": 5}, ((-0.3, -1.0, 1.5), (-0.25, 0.0, 1.42))),
        ("14-mano-al-frente", {"arms": {"right": (0.55, 0.05, 1.25), "left": (0.65, 0.15, 1.15)}},
         around(25, distance=1.8, height=1.4, target_height=1.15)),
    ]
    with console.spinner("Renderizando") as spinner:
        for name, settings, (location, target) in views:
            spinner.update(f"Renderizando {name}")
            pose(nodes, measures, **settings)
            look(camera, location, target)
            scene.render.filepath = str(folder / f"{name}.png")
            bpy.ops.render.render(write_still=True)
    pose(nodes, measures)
    return [folder / f"{name}.png" for name, _, _ in views]


def arguments():
    parser = argparse.ArgumentParser(prog="mannequin.py", description="Arma el maniquí del visor de cámara y lo exporta a GLB.")
    parser.add_argument("--out", type=Path, default=DEFAULT_OUTPUT, help="dónde escribir el GLB")
    parser.add_argument("--renders", type=Path, help="carpeta para los PNG de verificación")
    return parser.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])


def main():
    options = arguments()
    console = Console()
    console.header("Maniquí de Reloop", bpy.app.version_string, "Lo arma en Blender y lo exporta para el visor de cámara")
    total = 3 if options.renders else 2
    try:
        console.step(1, total, "Armar el maniquí")
        measures = json.loads(MEASURES_FILE.read_text(encoding="utf-8"))
        bpy.ops.wm.read_factory_settings(use_empty=True)
        nodes = build(measures)
        dress(nodes)
        console.status("ok", f"{len(nodes)} piezas, pintadas", f"medidas de {MEASURES_FILE.name}")
        console.step(2, total, "Exportar a GLB")
        export(options.out)
        size = options.out.stat().st_size
        console.status("ok", str(options.out), f"{size / 1024:.0f} KB")
        renders = []
        if options.renders:
            console.step(3, total, "Renders para mirarlo")
            renders = render_views(nodes, measures, options.renders, console)
            console.status("ok", f"{len(renders)} PNG", str(options.renders))
    except Exception as failure:  # one clear line and a non-zero exit, with the cause for whoever fixes it
        console.summary("error", f"mannequin.py falló: {failure}", [f"{type(failure).__name__}: {failure}"])
        raise SystemExit(1) from failure
    console.summary("ok", "Listo", [f"GLB: {options.out} ({size / 1024:.0f} KB)",
                                    "Comprobalo con: cd reloop && bun run test tests/app/camera-mannequin-model.test.ts"])


if __name__ == "__main__":
    main()
