/**
 * The mannequin of the camera viewer: an artist's jointed mannequin made in Blender (`reloop/blender/mannequin.py`,
 * loaded from `mannequin.glb` by `mannequin-model.ts`), painted (a T-shirt, trousers, sneakers, skin and hair: the
 * model's own named materials and colors, which this keeps), with joints that the engine's
 * poses move (`shot-plan.ts`): it walks, sits, raises a hand, points, covers the lens, holds the phone in a selfie,
 * shows an object, writes and counts with its fingers. Its measures (an adult's, the head 1/7.5 of the height) and the
 * way its joints turn are those of `body.ts`, so its head and hands are where the engine computed them (the framing
 * depends on it): the model's contract test (`tests/app/camera-mannequin-model.test.ts`) holds each pivot there.
 *
 * Two dark eyes and a nose show where it looks: what makes «de perfil» or «de tres cuartos» readable.
 */
import { BoxGeometry, Color, Mesh, MeshLambertMaterial, type Material, type Object3D } from "three";
import { SIDE_SIGN, hipHeightOf, legPoses, type Side } from "./body.ts";
import type { SubjectPose } from "./shot-plan.ts";

const FINGERS = 5;
const SIDES: readonly Side[] = ["left", "right"];
/** The box held up in front of the right hand («muestra_objeto»): its size and where, from the palm. */
const HELD_OBJECT = { size: [0.13, 0.17, 0.03], offset: [0, -0.06, 0.06] } as const;
const REGENERATE =
  'regeneralo con: "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" --background --factory-startup --python reloop/blender/mannequin.py';

/**
 * The names of the model's nodes the code reads (`reloop/blender/mannequin.py` makes them). Each segment's node has its
 * pivot on the joint it turns about and no turn at rest.
 */
export const MANNEQUIN_NODES = {
  root: "mannequin",
  /** The hips' center: it goes up and down (standing, sitting, the walk's bob). */
  pelvis: "pelvis",
  /** The chest: the room's mannequin breathes with it (the head and the arms hang from the pelvis, not from it). */
  chest: "chest",
  arm: (side: Side) => ({ shoulder: `upper-arm-${side}`, elbow: `forearm-${side}`, hand: `hand-${side}` }),
  leg: (side: Side) => ({ hip: `thigh-${side}`, knee: `shin-${side}` }),
  /** The right hand's fingers together and its thumb: hidden while it counts with its fingers. */
  mitten: "mitten-right",
  /** «cuenta_con_dedos»: index, middle, ring and little finger, then the thumb, on the right hand. */
  finger: (index: number) => `finger-${index}`,
} as const;

/**
 * The model's named materials (`reloop/blender/mannequin.py` paints each segment with them): each keeps the model's
 * color, lit by the scene.
 */
export const MANNEQUIN_MATERIALS: ReadonlySet<string> = new Set([
  "shirt",
  "pants",
  "shoes",
  "skin",
  "hair",
  "ink",
  "nose",
]);

/** One arm's joints, to turn them. */
interface ArmRig {
  shoulder: Object3D;
  elbow: Object3D;
  hand: Object3D;
}

/** One leg's joints. */
interface LegRig {
  hip: Object3D;
  knee: Object3D;
}

/** The mannequin in the scene and how to pose it. */
export interface Mannequin {
  root: Object3D;
  /** Puts it as the person is at one instant. */
  pose(subject: SubjectPose): void;
}

/** The node of the copy with that name; a model without it is not the one this code was written for. */
function partOf(root: Object3D, name: string): Object3D {
  const part = root.getObjectByName(name);
  if (!part)
    throw new Error(`mannequin:createMannequin el modelo mannequin.glb no tiene el nodo «${name}»: ${REGENERATE}`);
  return part;
}

/**
 * Gives each mesh of the copy its own geometry and a lit material in its painted color (one per named material), so
 * the scene owns (and frees) everything it draws and the template stays as it was loaded.
 */
function paint(root: Object3D): void {
  const made = new Map<string, Material>();
  root.traverse((object) => {
    const mesh = object as Partial<Mesh>;
    if (!mesh.isMesh || !mesh.geometry) return;
    const original = mesh.material as (Material & { color?: Color }) | undefined;
    const slot = original?.name ?? "";
    if (!MANNEQUIN_MATERIALS.has(slot) || !original?.color)
      throw new Error(
        `mannequin:createMannequin la pieza «${object.name}» de mannequin.glb tiene el material «${slot}», que el visor no conoce (${[...MANNEQUIN_MATERIALS].join(", ")}): ${REGENERATE}`,
      );
    if (!made.has(slot)) made.set(slot, new MeshLambertMaterial({ color: original.color.clone(), name: slot }));
    mesh.geometry = mesh.geometry.clone();
    mesh.material = made.get(slot)!;
  });
}

/**
 * Builds the mannequin from the model.
 *
 * @param model the loaded `mannequin.glb` (its scene): a template, copied here and never changed.
 * @param colors the held object's color (the props').
 * @returns the mannequin (its root goes in the scene; disposing the scene frees its geometries and materials).
 * @throws when the model lacks a node or has a material slot this code does not know (an old or broken GLB).
 */
export function createMannequin(model: Object3D, colors: { object: number }): Mannequin {
  const root = partOf(model, MANNEQUIN_NODES.root).clone();
  paint(root);
  const pelvis = partOf(root, MANNEQUIN_NODES.pelvis);
  const arms = Object.fromEntries(
    SIDES.map((side) => {
      const names = MANNEQUIN_NODES.arm(side);
      return [
        side,
        { shoulder: partOf(root, names.shoulder), elbow: partOf(root, names.elbow), hand: partOf(root, names.hand) },
      ];
    }),
  ) as Record<Side, ArmRig>;
  const legs = Object.fromEntries(
    SIDES.map((side) => {
      const names = MANNEQUIN_NODES.leg(side);
      return [side, { hip: partOf(root, names.hip), knee: partOf(root, names.knee) }];
    }),
  ) as Record<Side, LegRig>;
  const mitten = partOf(root, MANNEQUIN_NODES.mitten);
  const fingers = Array.from({ length: FINGERS }, (_, finger) => partOf(root, MANNEQUIN_NODES.finger(finger)));

  // «muestra_objeto»: a box held up in front of the right hand, in the props' color
  const held = new Mesh(new BoxGeometry(...HELD_OBJECT.size), new MeshLambertMaterial({ color: colors.object }));
  held.name = "held-object";
  held.position.set(...HELD_OBJECT.offset);
  arms.right.hand.add(held);
  held.visible = false;
  for (const finger of fingers) finger.visible = false;

  return {
    root,
    pose(subject) {
      const bob = 0.02 * subject.walk * Math.abs(Math.sin(subject.stride));
      root.position.set(subject.position[0], subject.position[1], subject.position[2]);
      root.rotation.y = subject.yaw;
      pelvis.position.y = hipHeightOf(subject.seated) + bob;
      for (const side of SIDES) {
        const arm = side === "right" ? subject.rightArm : subject.leftArm;
        arms[side].shoulder.rotation.set(-arm.raise, 0, SIDE_SIGN[side] * arm.spread);
        arms[side].elbow.rotation.set(-arm.elbow, 0, 0);
      }
      const legPose = legPoses(subject.seated, subject.walk, subject.stride);
      for (const side of SIDES) {
        legs[side].hip.rotation.set(-legPose[side].hip, 0, 0);
        legs[side].knee.rotation.set(legPose[side].knee, 0, 0);
      }
      held.visible = subject.holding;
      fingers.forEach((finger, index) => {
        finger.visible = index < subject.fingers;
      });
      mitten.visible = subject.fingers === 0;
    },
  };
}
