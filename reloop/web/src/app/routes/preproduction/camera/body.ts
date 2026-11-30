/**
 * The mannequin's body, without Three.js: its measures (an average adult, 1.77 m) and where its joints are for a pose,
 * with the same conventions the 3D mannequin uses (`mannequin.ts`), so the engine knows where the head and the hands
 * are and the scene puts them there.
 *
 * The body's frame: the origin between the feet, on the floor, the person looking toward +Z; their left is +X.
 */
import MEASURES from "./body-measures.json";
import { add, clamp, normalize, rotateX, rotateY, rotateZ, scale, subtract, type Vec3 } from "./vector.ts";

/** The mannequin's measures, in meters. */
export interface BodyMeasures {
  /** The hips standing, and sitting (on a seat of {@link SEAT_HEIGHT}). */
  hipHeight: number;
  seatedHipHeight: number;
  /** From the hips to the shoulder joints. */
  torso: number;
  /** From the shoulder joints to the chin: the neck that shows. */
  neck: number;
  /** The head, chin to crown, ear to ear and nose to nape. */
  head: { height: number; width: number; depth: number };
  shoulderHalfWidth: number;
  /** The round of each shoulder, over its joint. */
  shoulderRadius: number;
  hipHalfWidth: number;
  upperArm: number;
  forearm: number;
  thigh: number;
  shin: number;
}

/**
 * The measures of the mannequin: an adult of 1.75 m (Guido, 30/11/2026: the head about 1/7.5 of the height, the
 * shoulders about two heads wide, a neck that shows), so a framing looks as it does with a real person. They live in
 * `body-measures.json`, which the Blender script that makes the 3D mannequin reads too (`reloop/blender/mannequin.py`):
 * one source for the engine and the model.
 */
export const BODY: Readonly<BodyMeasures> = MEASURES;

/** From the outer edge of one shoulder to the other. */
export const SHOULDER_WIDTH = 2 * (BODY.shoulderHalfWidth + BODY.shoulderRadius);
/** How far a stretched arm reaches from its shoulder. */
export const ARM_REACH = BODY.upperArm + BODY.forearm;

/** The seat's top, a little under the seated hips. */
export const SEAT_HEIGHT = 0.43;

/**
 * An arm's pose, in radians: `raise` lifts it forward (0 hanging, π/2 pointing ahead), `spread` opens it to its side
 * (π/2 horizontal, more than that above the shoulder) and `elbow` bends the forearm forward (0 straight).
 */
export interface ArmPose {
  raise: number;
  spread: number;
  elbow: number;
}

/** One leg's pose, in radians: `hip` swings the thigh forward, `knee` bends the shin back. */
export interface LegPose {
  hip: number;
  knee: number;
}

export type Side = "left" | "right";
/** Which way is outward for each side, along X. */
export const SIDE_SIGN: Record<Side, 1 | -1> = { left: 1, right: -1 };

export const hipHeightOf = (seated: boolean): number => (seated ? BODY.seatedHipHeight : BODY.hipHeight);
export const shoulderHeightOf = (seated: boolean): number => hipHeightOf(seated) + BODY.torso;
/** The center of the head. */
export const headHeightOf = (seated: boolean): number => shoulderHeightOf(seated) + BODY.neck + BODY.head.height / 2;
/** The crown, the top of the head. */
export const headTopOf = (seated: boolean): number => headHeightOf(seated) + BODY.head.height / 2;

/** Where a shoulder is, in the body's frame. */
export const shoulderOf = (side: Side, seated: boolean): Vec3 => [
  SIDE_SIGN[side] * BODY.shoulderHalfWidth,
  shoulderHeightOf(seated),
  0,
];

/**
 * Where the elbow and the hand of an arm are for a pose, in the body's frame. The shoulder turns as Three.js' Euler
 * `XYZ` with `x = -raise` and `z = ±spread` (outward), and the elbow as `x = -elbow`: the hierarchy of `mannequin.ts`.
 *
 * @param side which arm.
 * @param arm its pose.
 * @param seated whether the person is sitting (the shoulders are lower).
 * @returns the shoulder, the elbow and the hand.
 */
export function armJoints(side: Side, arm: ArmPose, seated: boolean): { shoulder: Vec3; elbow: Vec3; hand: Vec3 } {
  const shoulder = shoulderOf(side, seated);
  const turnShoulder = (offset: Vec3) => rotateX(rotateZ(offset, SIDE_SIGN[side] * arm.spread), -arm.raise);
  const upperArm: Vec3 = [0, -BODY.upperArm, 0];
  const forearm = rotateX([0, -BODY.forearm, 0], -arm.elbow);
  return {
    shoulder,
    elbow: add(shoulder, turnShoulder(upperArm)),
    hand: add(shoulder, turnShoulder(add(upperArm, forearm))),
  };
}

/**
 * The arm pose that takes the hand to a point, or as close as the arm reaches (stopping `margin` before it: a hand
 * that covers the lens does not go through the phone).
 *
 * @param side which arm.
 * @param seated whether the person is sitting.
 * @param point where, in the body's frame.
 * @param margin how far before the point the hand stops.
 * @returns the pose.
 */
export function reachToward(side: Side, seated: boolean, point: Vec3, margin = 0.04): ArmPose {
  const upper = BODY.upperArm;
  const lower = BODY.forearm;
  const toPoint = subtract(point, shoulderOf(side, seated));
  const distance = Math.hypot(toPoint[0], toPoint[1], toPoint[2]);
  const reach = clamp(distance - margin, 0.12, upper + lower - 0.001);
  // where the hand goes, from the shoulder
  const [x, y, z] = scale(normalize(toPoint), reach);
  // the law of cosines: how much the elbow bends (0 straight) to shorten the arm to `reach`
  const elbow = Math.acos(clamp((reach * reach - upper * upper - lower * lower) / (2 * upper * lower), -1, 1));
  // The forearm bends in the plane of the upper arm `u` and the shoulder's own +Z, `w` = (0, sin raise, cos raise)
  // (the elbow turns around the upper arm's own X, not the world's). The hand's part along `w` is the forearm's
  // sideways reach, which gives the raise; the hand has nothing along the shoulder's own X, which gives the spread.
  const sideways = lower * Math.sin(elbow);
  const around = Math.hypot(y, z);
  const tilt = Math.atan2(y, z);
  const offset = Math.acos(clamp(around > 1e-6 ? sideways / around : 0, -1, 1));
  const solutions = [tilt + offset, tilt - offset].map((raise) => ({
    raise,
    spread: Math.atan2(x, -(y * Math.cos(raise) - z * Math.sin(raise))),
  }));
  // of the two, the one that opens the arm least (the other one turns it inside out)
  const best = solutions.reduce((first, second) => (Math.abs(second.spread) < Math.abs(first.spread) ? second : first));
  return { raise: best.raise, spread: SIDE_SIGN[side] * best.spread, elbow };
}

/** Each leg's pose: standing still, walking (`walk` 0 to 1, at `stride`, its phase in radians) or sitting. */
export function legPoses(seated: boolean, walk: number, stride: number): Record<Side, LegPose> {
  if (seated) return { left: { hip: Math.PI / 2, knee: Math.PI / 2 }, right: { hip: Math.PI / 2, knee: Math.PI / 2 } };
  const swing = 0.42 * walk * Math.sin(stride);
  const bend = (phase: number) => 0.55 * walk * Math.max(0, Math.sin(phase));
  return {
    left: { hip: swing, knee: bend(stride + Math.PI / 2) },
    right: { hip: -swing, knee: bend(stride - Math.PI / 2) },
  };
}

/** A point of the body's frame in the world, for a person standing at `position` and turned `yaw`. */
export const bodyToWorld = (position: Vec3, yaw: number, point: Vec3): Vec3 => add(position, rotateY(point, yaw));
/** A point of the world in the body's frame. */
export const worldToBody = (position: Vec3, yaw: number, point: Vec3): Vec3 => rotateY(subtract(point, position), -yaw);
