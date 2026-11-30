/**
 * The mannequin of the camera viewer: simple shapes (capsules and spheres) in a flat neutral color, with joints that
 * the engine's poses move (`shot-plan.ts`): it walks, sits, raises a hand, points, covers the lens, shows an object,
 * writes and counts with its fingers. Its measures and the way its joints turn are those of `body.ts`, so its head
 * and hands are where the engine computed them (the framing depends on it).
 *
 * A small nose, a little darker, shows where it looks: what makes «de perfil» or «de tres cuartos» readable.
 */
import {
  BoxGeometry,
  CapsuleGeometry,
  Color,
  Group,
  Mesh,
  MeshLambertMaterial,
  SphereGeometry,
  type Material,
} from "three";
import { BODY, SIDE_SIGN, hipHeightOf, legPoses, type Side } from "./body.ts";
import type { SubjectPose } from "./shot-plan.ts";

const FINGERS = 5;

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
  shoulder.add(limb(0.045, BODY.upperArm, body));
  const elbow = new Group();
  elbow.position.y = -BODY.upperArm;
  elbow.add(limb(0.04, BODY.forearm, body));
  shoulder.add(elbow);
  const hand = new Group();
  hand.position.y = -BODY.forearm;
  hand.add(new Mesh(new SphereGeometry(0.048, 12, 8), body));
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
  hip.add(limb(0.065, BODY.thigh, body));
  const knee = new Group();
  knee.position.y = -BODY.thigh;
  knee.add(limb(0.052, BODY.shin, body));
  const foot = new Mesh(new BoxGeometry(0.09, 0.05, 0.22), body);
  foot.position.set(0, -BODY.shin + 0.005, 0.05);
  knee.add(foot);
  hip.add(knee);
  return { hip, knee };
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

  const torso = new Mesh(new CapsuleGeometry(0.14, BODY.torso - 0.28, 4, 12), body);
  torso.position.y = BODY.torso / 2;
  torso.scale.set(1.25, 1, 0.75);
  // a head as tall as `headRadius` says but narrower and less deep, as a real one (a sphere looked huge in a close-up)
  const head = new Mesh(new SphereGeometry(BODY.headRadius, 18, 12), body);
  head.scale.set(0.74, 1, 0.86);
  head.position.y = BODY.torso + BODY.neck + BODY.headRadius;
  // a nose a little darker than the body: from the side it says where the face looks, from the front it is a soft dot
  const noseColor = new Color(colors.body).lerp(new Color(colors.ink), 0.3);
  const nose = new Mesh(new SphereGeometry(0.03, 10, 8), new MeshLambertMaterial({ color: noseColor }));
  nose.scale.set(0.8, 1, 1);
  nose.position.set(0, head.position.y - 0.005, BODY.headRadius * 0.86 - 0.004);
  pelvis.add(torso, head, nose);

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
