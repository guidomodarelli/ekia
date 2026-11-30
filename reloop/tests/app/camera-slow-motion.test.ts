/**
 * The camera viewer's slow motion (Guido, 30/11/2026: «en esas animaciones rápidas le des una pausa al usuario para que
 * procese el movimiento… en cámara lenta»): the plan marks the phone's movements too fast to follow (the whip at the
 * end), and the viewer's time for that shot stops before it, plays it slowly and holds its last frame before going on.
 */
import { describe, expect, it } from "vitest";
import { planShot } from "../../web/src/app/routes/preproduction/camera/shot-plan.ts";
import { viewerTimeline } from "../../web/src/app/routes/preproduction/camera/slow-motion.ts";

const context = { text: "Esto que te voy a contar cambia cómo grabás", wordsPerSecond: 2.5 };

describe("slow motion", () => {
  it("the plan marks the whip as a move too fast to follow, and nothing in a still shot", () => {
    const whip = planShot({ movimiento: "barrido" }, context);
    expect(whip.fastMoves).toHaveLength(1);
    const [move] = whip.fastMoves;
    expect(move!.end).toBeCloseTo(whip.seconds);
    expect(move!.end - move!.start).toBeLessThan(0.5);
    expect(planShot({ transicion: "barrido" }, context).fastMoves).toHaveLength(1);
    expect(planShot({ movimiento: "fija" }, context).fastMoves).toEqual([]);
    expect(planShot({ movimiento: "orbita" }, context).fastMoves).toEqual([]);
  });

  it("stops before the fast move, plays it slowly and holds its last frame", () => {
    const plan = planShot({ movimiento: "barrido" }, context);
    const [move] = plan.fastMoves;
    const timeline = viewerTimeline(plan);
    const [slowed] = timeline.slowed;
    // before it, the shot's own time
    expect(timeline.shotTimeAt(1)).toBeCloseTo(1);
    expect(slowed!.start).toBeCloseTo(move!.start);
    // the pause before: the frame before the move, still
    const pauseBefore = slowed!.slowStart - slowed!.start;
    expect(pauseBefore).toBeGreaterThan(0.4);
    expect(timeline.shotTimeAt(slowed!.start + pauseBefore / 2)).toBeCloseTo(move!.start);
    // the move, several times slower: its middle in the middle of the slow stretch
    const slowSeconds = slowed!.slowEnd - slowed!.slowStart;
    expect(slowSeconds).toBeGreaterThan(4 * (move!.end - move!.start));
    expect(timeline.shotTimeAt(slowed!.slowStart + slowSeconds / 2)).toBeCloseTo((move!.start + move!.end) / 2);
    // the pause after: its last frame, still, until the end of the viewer's time
    expect(slowed!.end - slowed!.slowEnd).toBeGreaterThan(0.4);
    expect(timeline.shotTimeAt((slowed!.slowEnd + slowed!.end) / 2)).toBeCloseTo(move!.end);
    expect(timeline.seconds).toBeCloseTo(slowed!.end + (plan.seconds - move!.end));
    expect(timeline.shotTimeAt(timeline.seconds)).toBeCloseTo(plan.seconds);
  });

  it("leaves a shot without fast moves as it is", () => {
    const plan = planShot({ movimiento: "orbita" }, context);
    const timeline = viewerTimeline(plan);
    expect([timeline.seconds, timeline.slowed]).toEqual([plan.seconds, []]);
    expect(timeline.shotTimeAt(2.3)).toBeCloseTo(2.3);
  });
});
