/**
 * The mannequin's arm, without Three.js: when the engine asks a hand to go somewhere (the phone held in a selfie, the
 * lens it covers, the notebook it writes on), the hand lands there, whichever side the point is on, as long as the arm
 * reaches it.
 */
import { describe, expect, it } from "vitest";
import {
  ARM_REACH,
  armJoints,
  reachToward,
  shoulderOf,
  type Side,
} from "../../web/src/app/routes/preproduction/camera/body.ts";
import type { Vec3 } from "../../web/src/app/routes/preproduction/camera/vector.ts";

const distance = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

describe("reaching", () => {
  const points: [Side, boolean, Vec3][] = [
    ["left", false, [0.35, 1.35, 0.3]], // out to its side, at the chest
    ["left", false, [-0.05, 1.55, 0.42]], // across, in front of the face (a selfie)
    ["left", false, [0.2, 1.0, 0.3]], // low, in front
    ["right", false, [-0.3, 1.2, 0.3]],
    ["right", true, [-0.1, 0.77, 0.38]], // seated, on the desk
    ["left", true, [0.15, 1.15, 0.45]],
  ];

  it("puts the hand on the point when the arm reaches it", () => {
    for (const [side, seated, point] of points) {
      expect(distance(shoulderOf(side, seated), point)).toBeLessThan(ARM_REACH);
      const hand = armJoints(side, reachToward(side, seated, point, 0), seated).hand;
      expect(distance(hand, point), `${side} → ${point.join(", ")}`).toBeLessThan(0.005);
    }
  });

  it("stops short by the margin, and stretches toward a point out of reach", () => {
    const point: Vec3 = [0.1, 1.5, 0.5];
    const hand = armJoints("left", reachToward("left", false, point, 0.05), false).hand;
    expect(distance(hand, point)).toBeCloseTo(0.05, 2);
    const far: Vec3 = [0.2, 1.4, 2];
    const stretched = armJoints("left", reachToward("left", false, far, 0), false).hand;
    expect(distance(stretched, shoulderOf("left", false))).toBeGreaterThan(ARM_REACH - 0.01);
    expect(distance(stretched, far)).toBeCloseTo(distance(shoulderOf("left", false), far) - ARM_REACH, 2);
  });
});
