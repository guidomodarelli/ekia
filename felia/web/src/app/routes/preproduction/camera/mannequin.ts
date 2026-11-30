/**
 * The mannequin of the camera viewer: simple shapes (capsules, spheres and tapered cylinders) in a flat neutral color,
 * with joints that the engine's poses move (`shot-plan.ts`): it walks, sits, raises a hand, points, covers the lens,
 * holds the phone in a selfie, shows an object, writes and counts with its fingers. Its measures (an adult's, the head
 * 1/7.5 of the height) and the way its joints turn are those of `body.ts`, so its head and hands are where the engine
 * computed them (the framing depends on it).
 *
 * Two dark eyes and a nose show where it looks: what makes «de perfil» or «de tres cuartos» readable.
 */
import {
  BoxGeometry,
  CapsuleGeometry,
  Color,
  CylinderGeometry,
  Group,
  Mesh,
  MeshLambertMaterial,
  SphereGeometry,
  type Material,
} from "three";
import { BODY, SIDE_SIGN, hipHeightOf, legPoses, type Side } from "./body.ts";
import type { SubjectPose } from "./shot-plan.ts";

const FINGERS = 5;
/** The trunk over the hip joints, in meters: the chest narrows from its top to the waist and is flatter than wide. */
const TRUNK = { chestBottom: 0.12, chestTop: 0.5, chestWidth: 0.34, chestDepth: 0.21, neckLength: 0.13 } as const;
/** The face, from the center of the head: the eyes' size, how far from the middle and how high, and the nose's height. */
const FACE = { eyeRadius: 0.013, eyeApart: 0.033, eyeHeight: 0.018, noseHeight: -0.014 } as const;

/** One arm's joints, to turn them. */
interface ArmRig {
  shoulder: Group;
  elbow: Group;
  hand: Group;
}

/** One leg's joints. */
interface LegRig {
  hip: Group;
  knee: Group;
}

/** The mannequin in the scene and how to pose it. */
export interface Mannequin {
  root: Group;
  /** Puts it as the person is at one instant. */
  pose(subject: SubjectPose): void;
}

/** A capsule of `length` between the centers of its ends, hanging down from its group's origin. */
function limb(radius: number, length: number, material: Material): Mesh {
  const mesh = new Mesh(new CapsuleGeometry(radius, Math.max(0.001, length - 2 * radius), 4, 10), material);
  mesh.position.y = -length / 2;
  return mesh;
}

function buildArm(side: Side, body: Material, ink: Material, object: Material): ArmRig {
  const shoulder = new Group();
  shoulder.position.set(SIDE_SIGN[side] * BODY.shoulderHalfWidth, BODY.torso, 0);
  shoulder.add(limb(0.042, BODY.upperArm, body));
  const elbow = new Group();
  elbow.position.y = -BODY.upperArm;
  elbow.add(limb(0.035, BODY.forearm, body));
  shoulder.add(elbow);
  const hand = new Group();
  hand.position.y = -BODY.forearm;
  const palm = new Mesh(new SphereGeometry(0.042, 12, 8), body);
  palm.scale.set(0.8, 1.15, 0.6);
  hand.add(palm);
  elbow.add(hand);
  if (side === "right") {
    // «muestra_objeto»: a box held up in front of the hand
    const held = new Mesh(new BoxGeometry(0.13, 0.17, 0.03), object);
    held.name = "held-object";
    held.position.set(0, -0.06, 0.06);
    held.visible = false;
    hand.add(held);
    // «cuenta_con_dedos»: up to five fingers, shown one by one
    for (let finger = 0; finger < FINGERS; finger++) {
      const stick = new Mesh(new CapsuleGeometry(0.011, 0.05, 2, 6), ink);
      stick.name = `finger-${finger}`;
      stick.position.set(-0.03 + finger * 0.015, -0.075, 0.02);
      stick.visible = false;
      hand.add(stick);
    }
  }
  return { shoulder, elbow, hand };
}

function buildLeg(side: Side, body: Material): LegRig {
  const hip = new Group();
  hip.position.set(SIDE_SIGN[side] * BODY.hipHalfWidth, 0, 0);
  hip.add(limb(0.068, BODY.thigh, body));
  const knee = new Group();
  knee.position.y = -BODY.thigh;
  knee.add(limb(0.05, BODY.shin, body));
  const foot = new Mesh(new BoxGeometry(0.09, 0.05, 0.22), body);
  foot.position.set(0, -BODY.shin + 0.005, 0.05);
  knee.add(foot);
  hip.add(knee);
  return { hip, knee };
}

/** An ellipsoid of these sizes (width, height, depth), at `center`. */
function ellipsoid(
  size: readonly [number, number, number],
  center: readonly [number, number, number],
  material: Material,
) {
  const mesh = new Mesh(new SphereGeometry(0.5, 20, 14), material);
  mesh.scale.set(size[0], size[1], size[2]);
  mesh.position.set(center[0], center[1], center[2]);
  return mesh;
}

/**
 * The trunk, from the hip joints up: the pelvis, a chest that narrows to the waist and is flatter than wide, the round
 * of each shoulder (named, the tests measure them) and the neck, which shows between them and the chin.
 */
function buildTrunk(body: Material): Mesh[] {
  const pelvis = ellipsoid([0.3, 0.17, 0.19], [0, 0.04, 0], body);
  const chestHeight = TRUNK.chestTop - TRUNK.chestBottom;
  const chest = new Mesh(new CylinderGeometry(0.5, 0.4, 1, 24), body);
  chest.scale.set(TRUNK.chestWidth, chestHeight, TRUNK.chestDepth);
  chest.position.y = TRUNK.chestBottom + chestHeight / 2;
  // the slope from the neck to the shoulders (the trapezius), so the chest does not end flat
  const upperBack = ellipsoid([TRUNK.chestWidth * 0.95, 0.15, TRUNK.chestDepth * 0.9], [0, TRUNK.chestTop, 0], body);
  const shoulders = (["left", "right"] as const).map((side) => {
    const cap = new Mesh(new SphereGeometry(BODY.shoulderRadius, 14, 10), body);
    cap.name = `shoulder-${side}`;
    cap.position.set(SIDE_SIGN[side] * BODY.shoulderHalfWidth, BODY.torso, 0);
    return cap;
  });
  const neck = new Mesh(new CylinderGeometry(0.052, 0.058, TRUNK.neckLength, 14), body);
  neck.name = "neck";
  neck.position.y = TRUNK.chestTop + TRUNK.neckLength / 2;
  return [pelvis, chest, upperBack, ...shoulders, neck];
}

/**
 * The head, with a face that says where it looks from any side: two dark eyes and a nose, on the front of an ellipsoid
 * of a real head's measures (`BODY.head`).
 */
function buildHead(body: Material, ink: Material, noseColor: Color): Group {
  const { width, height, depth } = BODY.head;
  const head = new Group();
  head.position.y = BODY.torso + BODY.neck + height / 2;
  const skull = ellipsoid([width, height, depth], [0, 0, 0], body);
  skull.name = "head";
  head.add(skull);
  // a point of the front of the ellipsoid, a little inside so it does not float
  const onTheFace = (x: number, y: number) =>
    (depth / 2) * Math.sqrt(Math.max(0, 1 - (x / (width / 2)) ** 2 - (y / (height / 2)) ** 2)) - 0.0015;
  for (const side of [-1, 1]) {
    const eye = new Mesh(new SphereGeometry(FACE.eyeRadius, 12, 8), ink);
    eye.name = "eye";
    eye.scale.set(1, 1.15, 0.6);
    eye.position.set(side * FACE.eyeApart, FACE.eyeHeight, onTheFace(FACE.eyeApart, FACE.eyeHeight));
    head.add(eye);
  }
  const nose = new Mesh(new SphereGeometry(0.017, 10, 8), new MeshLambertMaterial({ color: noseColor }));
  nose.scale.set(0.85, 1.3, 1);
  nose.position.set(0, FACE.noseHeight, onTheFace(0, FACE.noseHeight) + 0.006);
  head.add(nose);
  return head;
}

/**
 * Builds the mannequin.
 *
 * @param colors its neutral color, the darker one (nose, fingers) and the held object's.
 * @returns the mannequin (its root goes in the scene; disposing the scene frees its geometries and materials).
 */
export function createMannequin(colors: { body: number; ink: number; object: number }): Mannequin {
  const body = new MeshLambertMaterial({ color: colors.body });
  const ink = new MeshLambertMaterial({ color: colors.ink });
  const object = new MeshLambertMaterial({ color: colors.object });
  const root = new Group();
  root.name = "mannequin";
  const pelvis = new Group();
  root.add(pelvis);

  pelvis.add(...buildTrunk(body), buildHead(body, ink, new Color(colors.body).lerp(new Color(colors.ink), 0.3)));

  const arms: Record<Side, ArmRig> = {
    left: buildArm("left", body, ink, object),
    right: buildArm("right", body, ink, object),
  };
  const legs: Record<Side, LegRig> = { left: buildLeg("left", body), right: buildLeg("right", body) };
  for (const side of ["left", "right"] as const) pelvis.add(arms[side].shoulder, legs[side].hip);
  const held = arms.right.hand.getObjectByName("held-object");
  const fingers = Array.from({ length: FINGERS }, (_, finger) => arms.right.hand.getObjectByName(`finger-${finger}`));

  return {
    root,
    pose(subject) {
      const bob = 0.02 * subject.walk * Math.abs(Math.sin(subject.stride));
      root.position.set(subject.position[0], subject.position[1], subject.position[2]);
      root.rotation.y = subject.yaw;
      pelvis.position.y = hipHeightOf(subject.seated) + bob;
      for (const side of ["left", "right"] as const) {
        const arm = side === "right" ? subject.rightArm : subject.leftArm;
        arms[side].shoulder.rotation.set(-arm.raise, 0, SIDE_SIGN[side] * arm.spread);
        arms[side].elbow.rotation.set(-arm.elbow, 0, 0);
      }
      const legPose = legPoses(subject.seated, subject.walk, subject.stride);
      for (const side of ["left", "right"] as const) {
        legs[side].hip.rotation.set(-legPose[side].hip, 0, 0);
        legs[side].knee.rotation.set(legPose[side].knee, 0, 0);
      }
      if (held) held.visible = subject.holding;
      fingers.forEach((finger, index) => {
        if (finger) finger.visible = index < subject.fingers;
      });
    },
  };
}
