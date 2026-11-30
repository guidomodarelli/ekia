/**
 * The mannequin's body, without Three.js: its measures (an average adult, 1.77 m) and where its joints are for a pose,
 * with the same conventions the 3D mannequin uses (`mannequin.ts`), so the engine knows where the head and the hands
 * are and the scene puts them there.
 *
 * The body's frame: the origin between the feet, on the floor, the person looking toward +Z; their left is +X.
 */
import { add, clamp, normalize, rotateX, rotateY, rotateZ, subtract, type Vec3 } from "./vector.ts";

/** The measures of the mannequin, in meters. */
export const BODY = {
  /** The hips standing, and sitting (on a seat of {@link SEAT_HEIGHT}). */
  hipHeight: 0.92,
  seatedHipHeight: 0.46,
  /** From the hips to the shoulders. */
  torso: 0.55,
  /** From the shoulders to the bottom of the head. */
  neck: 0.08,
  headRadius: 0.11,
  shoulderHalfWidth: 0.2,
  hipHalfWidth: 0.1,
  upperArm: 0.3,
  forearm: 0.28,
  thigh: 0.45,
  shin: 0.45,
} as const;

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
export const headHeightOf = (seated: boolean): number => shoulderHeightOf(seated) + BODY.neck + BODY.headRadius;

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
  const toPoint = subtract(point, shoulderOf(side, seated));
  const distance = Math.hypot(toPoint[0], toPoint[1], toPoint[2]);
  const upper = BODY.upperArm;
  const lower = BODY.forearm;
  const reach = clamp(distance - margin, 0.12, upper + lower - 0.001);
  // the law of cosines: how much the elbow bends to shorten the arm to `reach`, and how much the upper arm then
  // drops under the line to the point so the forearm, bending up, lands on it
  const elbow =
    Math.PI - Math.acos(clamp((upper * upper + lower * lower - reach * reach) / (2 * upper * lower), -1, 1));
  const offLine = Math.acos(clamp((upper * upper + reach * reach - lower * lower) / (2 * upper * reach), -1, 1));
  const direction = normalize(toPoint);
  return {
    raise: Math.atan2(direction[2], -direction[1]) - offLine,
    spread: SIDE_SIGN[side] * Math.asin(clamp(direction[0], -1, 1)),
    elbow,
  };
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
