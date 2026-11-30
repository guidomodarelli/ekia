/**
 * The room's quality that adapts by itself (`room/frame-rate-governor.ts`): after a warm-up it measures the frames'
 * pace and steps down while they are slow, straight to the lowest tier when they are far too slow, and gives up (the
 * viewer goes back to today's set) only when even the lowest tier does not reach 20 frames a second.
 */
import { describe, expect, it } from "vitest";
import {
  FRAME_RATE_GOVERNOR,
  createFrameRateGovernor,
  type GovernorDecision,
} from "../../web/src/app/routes/preproduction/camera/room/frame-rate-governor.ts";

const TIERS = 3;

/** Feeds the governor frames at these paces (frames a second), each for `seconds`; returns what it decided. */
function run(paces: readonly number[], seconds = 4): { decisions: GovernorDecision[]; tiers: number[] } {
  const governor = createFrameRateGovernor(TIERS);
  const decisions: GovernorDecision[] = [];
  const tiers: number[] = [];
  let now = 0;
  for (const pace of paces)
    for (let frame = 0; frame < seconds * pace; frame++) {
      now += 1000 / pace;
      const decision = governor.frame(now);
      if (decision !== "keep") {
        decisions.push(decision);
        tiers.push(governor.tier);
      }
    }
  return { decisions, tiers };
}

describe("the frame rate governor", () => {
  it("keeps the best tier while the frames are fast", () => {
    expect(run([60, 60, 60])).toEqual({ decisions: [], tiers: [] });
  });

  it("steps down one tier at a time while they are slow, and stays where they are fast enough", () => {
    // 30 a second is under the 40 it wants: down to the second tier, then (still 30) to the third, and there it stays
    expect(run([30, 30, 30])).toEqual({ decisions: ["lower", "lower"], tiers: [1, 2] });
    // slow at first, fast once lowered: one step
    expect(run([30, 60, 60])).toEqual({ decisions: ["lower"], tiers: [1] });
  });

  it("goes straight to the lowest tier when far too slow, and gives up if even that one does not reach 20", () => {
    expect(run([5, 5, 5])).toEqual({ decisions: ["lower", "give-up"], tiers: [2, 2] });
    // far too slow at the best, enough at the lowest: no giving up
    expect(run([5, 25, 25])).toEqual({ decisions: ["lower"], tiers: [2] });
  });

  it("measures only after the warm-up (the first frames load things) and then stops measuring", () => {
    const governor = createFrameRateGovernor(TIERS);
    // a very slow warm-up does not count
    expect(governor.frame(0)).toBe("keep");
    expect(governor.frame(FRAME_RATE_GOVERNOR.warmupSeconds * 1000 - 1)).toBe("keep");
    let now = FRAME_RATE_GOVERNOR.warmupSeconds * 1000;
    for (let frame = 0; frame < 60 * (FRAME_RATE_GOVERNOR.sampleSeconds + 1); frame++)
      expect(governor.frame((now += 1000 / 60))).toBe("keep");
    // done: a slow stretch later (a tab in the background) changes nothing
    for (let frame = 0; frame < 20; frame++) expect(governor.frame((now += 500))).toBe("keep");
    expect(governor.tier).toBe(0);
  });
});
