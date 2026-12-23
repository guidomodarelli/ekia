/** Large type for hooks and key ideas, on the warm black and without the room. */
import { useRef } from "react";
import * as THREE from "three";
import { FRAME_WIDTH } from "./frame";
import { PALETTE } from "./palette";
import { useText, worldPerPixel } from "./pieces";
import { useMovie, type View } from "./stage";
import { clamp01, easeIn, easeOutQuint, ramp } from "./timing";

const DISTANCE = 10, UNIT = worldPerPixel(DISTANCE), CENTER_Y = 795;
const ENTER_BEFORE = 0.14, ENTER_AFTER = 0.2, LEAVE_BEFORE = 0.1, LEAVE_AFTER = 0.03, BARELY_VISIBLE = 0.004;

/** Camera that shows a pixel of the reel as a pixel. `move` brings it closer, in world units per second. */
export const letteringView = (elapsed = 0, move = 0.13): View =>
  ({ position: [0, 0, DISTANCE + 0.3 - elapsed * move], look: [0, 0, 0], floor: false, aperture: 0 });

/** From pixels of the reel to the plane of the type. */
export const letteringPosition = (x: number, y: number) => [(x - FRAME_WIDTH / 2) * UNIT, (CENTER_Y - y) * UNIT] as const;

export interface WordProps {
  text: string; x: number; y: number;
  /** Size of the type, in pixels of the reel. */
  size: number;
  /** When the voice says it and, if it leaves before the shot ends, until when. */
  at: number; until?: number;
  color?: string;
  /** `x` is the middle of the word instead of its left edge. */
  center?: boolean;
}

/** A word that rises to its place when the voice says it. */
export function Word({ text, x, y, size, at, until, color = PALETTE.bone, center }: WordProps) {
  const mesh = useRef<THREE.Mesh>(null!), { geometry, material, width } = useText(text, size, color, UNIT);
  const [homeX, homeY] = letteringPosition(x, y);
  useMovie((time) => {
    const enter = ramp(time, at - ENTER_BEFORE, at + ENTER_AFTER, easeOutQuint);
    const leave = until === undefined ? 0 : ramp(time, until - LEAVE_BEFORE, until + LEAVE_AFTER, easeIn);
    mesh.current.position.set(homeX - (center ? width / 2 : 0), homeY - (1 - enter) * size * 0.5 * UNIT + leave * 0.5, (1 - enter) * 0.9);
    material.opacity = clamp01(enter * 1.6) * (1 - leave);
    mesh.current.visible = material.opacity > BARELY_VISIBLE;
  });
  return <mesh ref={mesh} geometry={geometry} material={material} />;
}
