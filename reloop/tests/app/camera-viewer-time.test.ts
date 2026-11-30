/**
 * The camera viewer's own time for a shot (Guido, 30/11/2026). Slow motion («en esas animaciones rápidas le des una
 * pausa al usuario… en cámara lenta»): the plan marks the phone's movements too fast to follow (the whip at the end),
 * and the viewer stops before it, plays it slowly and holds its last frame. Still stretches («no quiero que muestres el
 * personaje tanto tiempo quieto»): where nothing changes, the viewer keeps only a moment before what comes next.
 */
import { describe, expect, it } from "vitest";
import { planShot } from "../../web/src/app/routes/preproduction/camera/shot-plan.ts";
import { viewerTimeline } from "../../web/src/app/routes/preproduction/camera/viewer-time.ts";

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

  it("leaves a shot that moves all along as it is", () => {
    for (const shot of [
      { movimiento: "orbita" },
      { movimiento: "sigue" },
      { gesto: "escribe", postura: "sentado", plano: "detalle" },
    ] as const) {
      const plan = planShot(shot, longContext);
      const timeline = viewerTimeline(plan);
      expect([timeline.seconds, timeline.slowed], `${JSON.stringify(shot)} no se acorta ni va lento`).toEqual([
        plan.seconds,
        [],
      ]);
      expect(timeline.shotTimeAt(2.3)).toBeCloseTo(2.3);
    }
  });
});

/** A long line: its shot lasts what saying it takes, many seconds in which nothing may move. */
const longContext = {
  text: "Me siento en el sillón y lo cuento tranquilo, con una mano arriba para marcar el punto más importante de todo esto que te estoy contando hoy",
  wordsPerSecond: 2.5,
};

describe("still stretches (Guido, 30/11/2026: «no quiero que muestres el personaje tanto tiempo quieto»)", () => {
  it("a whip at the end of a long line: at most a second still before it, then the move with its pauses", () => {
    const plan = planShot({ plano: "medio_corto", movimiento: "en_mano", transicion: "barrido" }, longContext);
    expect(plan.seconds).toBeGreaterThan(8);
    const timeline = viewerTimeline(plan);
    const [slowed] = timeline.slowed;
    expect(slowed!.start).toBeLessThanOrEqual(1.05);
    // from there on, the whip as before: its slow motion and the end of the shot
    expect(timeline.shotTimeAt(slowed!.start)).toBeCloseTo(plan.fastMoves[0]!.start, 1);
    expect(timeline.shotTimeAt(timeline.seconds)).toBeCloseTo(plan.seconds);
  });

  it("a long still before the hand covers the lens: at most a second, and the reach whole", () => {
    const plan = planShot({ plano: "primer_plano", gesto: "mano_al_lente" }, longContext);
    const timeline = viewerTimeline(plan);
    expect(plan.seconds - timeline.seconds).toBeGreaterThan(4);
    expect(timeline.shotTimeAt(timeline.seconds)).toBeCloseTo(plan.seconds);
  });

  it("a shot still to its end (a raised hand held while it talks) lasts a little, enough to read it", () => {
    const plan = planShot({ gesto: "levanta_mano" }, longContext);
    const timeline = viewerTimeline(plan);
    expect(timeline.seconds).toBeLessThan(5);
    expect(timeline.seconds).toBeGreaterThan(2.5);
  });
});
