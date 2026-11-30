/**
 * The camera viewer's own time for a shot (Guido, 30/11/2026: «en esas animaciones rápidas le des una pausa al usuario
 * para que procese el movimiento… en cámara lenta»). Where the phone moves too fast to follow (the plan's `fastMoves`:
 * the whip), the viewer stops on the frame before, plays the move several times slower and holds its last frame before
 * going on; the rest of the shot goes at its own pace. The viewer's player and bar count this time, so the slow stretch
 * takes its share of the bar and can be dragged back and forth; the pose comes from the shot's own instant.
 */
import type { ShotPlan } from "./shot-plan.ts";

/** How long the viewer stops on the frame before a fast move, in seconds. */
const PAUSE_BEFORE_SECONDS = 0.8;
/** How many times slower a fast move goes. */
const SLOW_MOTION_FACTOR = 7;
/** How long the viewer holds the frame after a fast move. */
const PAUSE_AFTER_SECONDS = 1;

/** A slowed stretch, in the viewer's seconds: the pause before, the move in slow motion and the pause after. */
export interface SlowedStretch {
  /** Where the pause before starts. */
  start: number;
  slowStart: number;
  slowEnd: number;
  /** Where the pause after ends. */
  end: number;
}

/** A shot as the viewer plays it. */
export interface ViewerTimeline {
  /** The seconds the viewer takes for the shot (its own, plus the pauses and the slow motion). */
  seconds: number;
  slowed: SlowedStretch[];
  /** The shot's own instant (what `poseAt` takes) at an instant of the viewer. */
  shotTimeAt(viewerSeconds: number): number;
}

/** A piece of the viewer's time that maps linearly onto the shot's (a pause maps onto one instant). */
interface Piece {
  viewerStart: number;
  viewerEnd: number;
  shotStart: number;
  shotEnd: number;
}

/**
 * How the viewer plays a shot.
 *
 * @param plan the shot's plan.
 * @returns its timeline: the shot as it is when it has no fast moves.
 */
export function viewerTimeline(plan: Pick<ShotPlan, "seconds" | "fastMoves">): ViewerTimeline {
  const pieces: Piece[] = [];
  const slowed: SlowedStretch[] = [];
  let viewer = 0;
  let shot = 0;
  const add = (seconds: number, shotSeconds: number) => {
    pieces.push({ viewerStart: viewer, viewerEnd: viewer + seconds, shotStart: shot, shotEnd: shot + shotSeconds });
    viewer += seconds;
    shot += shotSeconds;
  };
  // the plan lists them in the order they happen
  for (const move of plan.fastMoves) {
    add(Math.max(0, move.start - shot), Math.max(0, move.start - shot));
    const start = viewer;
    add(PAUSE_BEFORE_SECONDS, 0);
    const slowStart = viewer;
    add((move.end - move.start) * SLOW_MOTION_FACTOR, move.end - move.start);
    const slowEnd = viewer;
    add(PAUSE_AFTER_SECONDS, 0);
    slowed.push({ start, slowStart, slowEnd, end: viewer });
  }
  add(Math.max(0, plan.seconds - shot), Math.max(0, plan.seconds - shot));
  const seconds = viewer;
  return {
    seconds,
    slowed,
    shotTimeAt(viewerSeconds) {
      const at = Math.min(Math.max(0, viewerSeconds), seconds);
      const piece = pieces.find((each) => at <= each.viewerEnd) ?? pieces.at(-1);
      if (!piece) return 0;
      const length = piece.viewerEnd - piece.viewerStart;
      const share = length > 0 ? (at - piece.viewerStart) / length : 1;
      return piece.shotStart + share * (piece.shotEnd - piece.shotStart);
    },
  };
}
