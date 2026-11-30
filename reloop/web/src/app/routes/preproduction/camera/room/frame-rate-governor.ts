/**
 * How the camera viewer's room adapts to the computer, without asking anyone: it measures the pace of the frames
 * after a warm-up and, while they are slow, steps down a quality tier; if even the lowest one is too slow, it gives
 * up (the viewer then goes back to today's set, which needs far less). Pure: the room's stage feeds it each frame's
 * time and acts on what it answers.
 */

/**
 * The adaptation: after `warmupSeconds` it measures `sampleSeconds` of frames and steps down while they are slower
 * than `minFramesPerSecond`; under `giveUpFramesPerSecond` at the lowest tier, it gives up.
 */
export const FRAME_RATE_GOVERNOR = {
  warmupSeconds: 1,
  sampleSeconds: 2,
  minFramesPerSecond: 40,
  giveUpFramesPerSecond: 20,
} as const;

/** What to do after a frame. */
export type GovernorDecision = "keep" | "lower" | "give-up";

/** The governor of {@link createFrameRateGovernor}. */
export interface FrameRateGovernor {
  /** The tier to draw at now (0 the best). */
  readonly tier: number;
  /** One more frame, drawn at `now` (milliseconds). */
  frame(now: number): GovernorDecision;
}

/**
 * A governor for a stage with this many tiers.
 *
 * @param tiers how many quality tiers there are.
 * @returns the governor, at the best tier.
 */
export function createFrameRateGovernor(tiers: number): FrameRateGovernor {
  const lowest = Math.max(0, tiers - 1);
  const settings = FRAME_RATE_GOVERNOR;
  let tier = 0;
  let started: number | null = null;
  let sampleFrom: number | null = null;
  let frames = 0;
  let done = false;
  return {
    get tier() {
      return tier;
    },
    frame(now) {
      if (done) return "keep";
      started ??= now;
      if (now - started < settings.warmupSeconds * 1000) return "keep";
      sampleFrom ??= now;
      frames += 1;
      const span = (now - sampleFrom) / 1000;
      if (span < settings.sampleSeconds) return "keep";
      const framesPerSecond = frames / span;
      sampleFrom = null;
      frames = 0;
      if (framesPerSecond < settings.minFramesPerSecond && tier < lowest) {
        // far too slow (no graphics card to speak of): straight to the lowest tier, the one that can still make it
        tier = framesPerSecond < settings.giveUpFramesPerSecond / 2 ? lowest : tier + 1;
        // the new tier settles (it may rebuild things) before it is measured
        started = now;
        return "lower";
      }
      done = true;
      return framesPerSecond < settings.giveUpFramesPerSecond ? "give-up" : "keep";
    },
  };
}
