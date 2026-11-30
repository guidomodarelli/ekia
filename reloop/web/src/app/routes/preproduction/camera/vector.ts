/**
 * The little vector math of the camera viewer's engine, without Three.js (so the engine is tested in Node): points and
 * directions in meters, Y up, and the rotations with Three.js' conventions (a positive angle around Y turns +Z toward
 * +X, as `object.rotation.y`), so what the engine computes is what the 3D scene shows.
 */

/** A point or a direction, in meters: x to the person's left, y up, z toward the front of the person. */
export type Vec3 = readonly [number, number, number];

export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const subtract = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: Vec3, factor: number): Vec3 => [a[0] * factor, a[1] * factor, a[2] * factor];
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const lengthOf = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);
export const distanceBetween = (a: Vec3, b: Vec3): number => lengthOf(subtract(a, b));

/** The same direction with length 1 (a zero vector stays zero). */
export function normalize(a: Vec3): Vec3 {
  const size = lengthOf(a);
  return size > 1e-9 ? scale(a, 1 / size) : [0, 0, 0];
}

/** The point `amount` of the way from `from` to `to` (0 → `from`, 1 → `to`). */
export const lerpVec = (from: Vec3, to: Vec3, amount: number): Vec3 => add(from, scale(subtract(to, from), amount));
export const lerp = (from: number, to: number, amount: number): number => from + (to - from) * amount;
export const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

/** 0 before `edge0`, 1 after `edge1` and a soft S between them. */
export function smoothstep(edge0: number, edge1: number, value: number): number {
  if (edge1 <= edge0) return value < edge0 ? 0 : 1;
  const amount = clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return amount * amount * (3 - 2 * amount);
}

/** Rotation around X, as Three.js' `rotation.x` (a positive angle turns +Y toward +Z). */
export const rotateX = (a: Vec3, angle: number): Vec3 => [
  a[0],
  a[1] * Math.cos(angle) - a[2] * Math.sin(angle),
  a[1] * Math.sin(angle) + a[2] * Math.cos(angle),
];

/** Rotation around Y, as Three.js' `rotation.y` (a positive angle turns +Z toward +X). */
export const rotateY = (a: Vec3, angle: number): Vec3 => [
  a[0] * Math.cos(angle) + a[2] * Math.sin(angle),
  a[1],
  -a[0] * Math.sin(angle) + a[2] * Math.cos(angle),
];

/** Rotation around Z, as Three.js' `rotation.z` (a positive angle turns +X toward +Y). */
export const rotateZ = (a: Vec3, angle: number): Vec3 => [
  a[0] * Math.cos(angle) - a[1] * Math.sin(angle),
  a[0] * Math.sin(angle) + a[1] * Math.cos(angle),
  a[2],
];

/** The horizontal angle a direction points to, in radians (0 toward +Z, π/2 toward +X), as a yaw for `rotateY`. */
export const headingOf = (direction: Vec3): number => Math.atan2(direction[0], direction[2]);

/** Degrees to radians. */
export const radians = (degrees: number): number => (degrees * Math.PI) / 180;
