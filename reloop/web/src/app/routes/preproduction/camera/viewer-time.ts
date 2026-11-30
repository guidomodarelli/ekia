/**
 * The camera viewer's own time for a shot. A shot lasts what saying its line takes, and the viewer shows what matters
 * of it without making the person wait (Guido, 30/11/2026):
 *
 * - **Still stretches** («no quiero que muestres el personaje tanto tiempo quieto»): where neither the phone nor the
 *   person change (found in the poses themselves, whatever makes them still), the viewer keeps at most
 *   {@link STILL_BEFORE_MOVE_SECONDS} before what comes next and cuts the rest, like a jump cut; a shot still to its
 *   end keeps {@link STILL_AT_END_SECONDS}, enough to read its subtitle.
 * - **Fast moves** («en esas animaciones rápidas le des una pausa… en cámara lenta»): where the phone moves too fast to
 *   follow (the plan's `fastMoves`: the whip), the viewer stops on the frame before, plays the move several times
 *   slower and holds its last frame before going on.
 *
 * The viewer's player and bar count this time, so the slow stretch takes its share of the bar and can be dragged back
 * and forth; the pose comes from the shot's own instant ({@link ViewerTimeline.shotTimeAt}).
 */
import { poseAt, type ShotPlan, type ShotPose } from "./shot-plan.ts";
import type { Vec3 } from "./vector.ts";

/** How long the viewer stops on the frame before a fast move, in seconds. */
const PAUSE_BEFORE_SECONDS = 0.8;
/** How many times slower a fast move goes. */
const SLOW_MOTION_FACTOR = 7;
/** How long the viewer holds the frame after a fast move. */
const PAUSE_AFTER_SECONDS = 1;
/** The most a still stretch lasts in the viewer before something moves. */
export const STILL_BEFORE_MOVE_SECONDS = 1;
/** The most a still stretch lasts in the viewer when the shot ends still (time to read what it says). */
export const STILL_AT_END_SECONDS = 2.5;
/** How often the poses are compared to find the still stretches. */
const SAMPLE_SECONDS = 0.1;
/** How much a pose may change and still count as still: the handheld drift is still, a gesture is not. */
const STILL_TOLERANCE = { meters: 0.03, radians: 0.04 } as const;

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
  /** The seconds the viewer takes for the shot (its own, shorter where it is still, longer where it goes slowly). */
  seconds: number;
  slowed: SlowedStretch[];
  /** The shot's own instant (what `poseAt` takes) at an instant of the viewer. */
  shotTimeAt(viewerSeconds: number): number;
}

/** A piece of the viewer's time that maps linearly onto the shot's (a pause maps onto one instant, a cut onto none). */
interface Piece {
  viewerStart: number;
  viewerEnd: number;
  shotStart: number;
  shotEnd: number;
}

/** What the viewer does with a stretch of the shot: skip it (a still one, cut) or play it slowly (a fast move). */
type Change = { kind: "cut"; start: number; end: number } | { kind: "slow"; start: number; end: number };

const distance = (first: Vec3, second: Vec3) =>
  Math.hypot(first[0] - second[0], first[1] - second[1], first[2] - second[2]);

/** Whether two instants of a shot look the same: the phone, the person, their arms and what they show. */
function looksTheSame(first: ShotPose, second: ShotPose): boolean {
  const { meters, radians } = STILL_TOLERANCE;
  const arms = (["rightArm", "leftArm"] as const).every((side) =>
    (["raise", "spread", "elbow"] as const).every(
      (angle) => Math.abs(first.subject[side][angle] - second.subject[side][angle]) < radians,
    ),
  );
  return (
    arms &&
    distance(first.camera.position, second.camera.position) < meters &&
    distance(first.camera.target, second.camera.target) < 2 * meters &&
    distance(first.subject.position, second.subject.position) < meters / 3 &&
    Math.abs(first.subject.yaw - second.subject.yaw) < radians &&
    Math.abs(first.subject.walk - second.subject.walk) < 0.01 &&
    first.subject.fingers === second.subject.fingers &&
    first.subject.holding === second.subject.holding &&
    Math.abs(first.lensCover - second.lensCover) < 0.02 &&
    Math.abs(first.blur - second.blur) < 0.02 &&
    Math.abs(first.outputFov - second.outputFov) < 0.5
  );
}

/** The still stretches longer than the viewer keeps, as cuts: their middle goes, their last seconds stay. */
function stillCuts(plan: ShotPlan): Change[] {
  const steps = Math.floor(plan.seconds / SAMPLE_SECONDS);
  const times = Array.from({ length: steps + 1 }, (_, index) => Math.min(plan.seconds, index * SAMPLE_SECONDS));
  if (times.at(-1)! < plan.seconds) times.push(plan.seconds);
  const poses = times.map((time) => poseAt(plan, time));
  const cuts: Change[] = [];
  let runStart = 0;
  for (let index = 1; index <= times.length; index++) {
    const moved = index === times.length || !looksTheSame(poses[runStart]!, poses[index]!);
    if (!moved) continue;
    const start = times[runStart]!;
    const end = times[index - 1]!;
    const keep = index === times.length ? STILL_AT_END_SECONDS : STILL_BEFORE_MOVE_SECONDS;
    if (end - start > keep) cuts.push({ kind: "cut", start, end: end - keep });
    runStart = index;
  }
  return cuts;
}

/** Two lists of changes, each already in the order they happen, as one in that order. */
function inOrder(first: readonly Change[], second: readonly Change[]): Change[] {
  const merged: Change[] = [];
  let firstIndex = 0;
  let secondIndex = 0;
  while (firstIndex < first.length || secondIndex < second.length) {
    const fromFirst = first[firstIndex];
    const fromSecond = second[secondIndex];
    if (fromFirst && (!fromSecond || fromFirst.start <= fromSecond.start)) {
      merged.push(fromFirst);
      firstIndex += 1;
    } else if (fromSecond) {
      merged.push(fromSecond);
      secondIndex += 1;
    }
  }
  return merged;
}

/**
 * How the viewer plays a shot.
 *
 * @param plan the shot's plan.
 * @returns its timeline: the shot as it is when it moves all along and has no fast moves.
 */
export function viewerTimeline(plan: ShotPlan): ViewerTimeline {
  const changes = inOrder(
    stillCuts(plan),
    plan.fastMoves.map((move): Change => ({ kind: "slow", start: move.start, end: move.end })),
  );
  const pieces: Piece[] = [];
  const slowed: SlowedStretch[] = [];
  let viewer = 0;
  let shot = 0;
  const add = (seconds: number, shotSeconds: number) => {
    pieces.push({ viewerStart: viewer, viewerEnd: viewer + seconds, shotStart: shot, shotEnd: shot + shotSeconds });
    viewer += seconds;
    shot += shotSeconds;
  };
  for (const change of changes) {
    if (change.start < shot) continue;
    add(change.start - shot, change.start - shot);
    if (change.kind === "cut") {
      add(0, change.end - change.start);
      continue;
    }
    const start = viewer;
    add(PAUSE_BEFORE_SECONDS, 0);
    const slowStart = viewer;
    add((change.end - change.start) * SLOW_MOTION_FACTOR, change.end - change.start);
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
      // a cut takes no viewer time: an instant at its edge is already past it
      const piece = pieces.find((each) => at < each.viewerEnd) ?? pieces.at(-1);
      if (!piece) return 0;
      const length = piece.viewerEnd - piece.viewerStart;
      const share = length > 0 ? (at - piece.viewerStart) / length : 1;
      return piece.shotStart + share * (piece.shotEnd - piece.shotStart);
    },
  };
}
