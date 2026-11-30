/**
 * The camera viewer without the 3D: which shots it plays and in which order (the hook, the extra hooks, the lines and
 * the final question, only those with shots), what each one says, and the player that goes through them (play,
 * pause, the previous and next shot, and on by itself to the next one until the last).
 */
import { describe, expect, it } from "vitest";
import {
  cameraSteps,
  stepOf,
  highlightFragment,
  type CameraLine,
} from "../../web/src/app/routes/preproduction/camera/camera-steps.ts";
import { createShotPlayer } from "../../web/src/app/routes/preproduction/camera/shot-player.ts";

const LINES: CameraLine[] = [
  {
    key: "hook",
    label: "Gancho",
    text: "Esto <em>cambia</em> todo. Mirá.",
    shots: [
      { dice: "Esto cambia todo", movimiento: "camina_hacia_camara" },
      { dice: "Mirá", movimiento: "acercamiento" },
    ],
  },
  { key: "line-1", label: "Línea 1", text: "Una línea sin tomas", shots: [] },
  { key: "line-2", label: "Línea 2", text: "Otra línea", shots: [{ plano: "primer_plano" }] },
];

describe("the steps", () => {
  it("are the shots of the lines that have them, in order, each with what it says", () => {
    const steps = cameraSteps(LINES, 2.5);
    expect(steps.map((step) => step.label)).toEqual(["Gancho · toma 1 de 2", "Gancho · toma 2 de 2", "Línea 2"]);
    expect(steps.map((step) => step.said)).toEqual(["Esto cambia todo", "Mirá", "Otra línea"]);
    expect(steps[0]!.plan.shot.movimiento).toBe("camina_hacia_camara");
    expect(steps[2]!.lineText).toBe("Otra línea");
  });

  it("a phrase's button opens at its shot: the first by default, the one it names when the phrase has several", () => {
    const steps = cameraSteps(LINES, 2.5);
    expect(stepOf(steps, "line-2")).toBe(2);
    expect(stepOf(steps, "hook")).toBe(0);
    expect(stepOf(steps, "hook", 1)).toBe(1);
    // a line without shots, or a shot it does not have: the first of all
    expect(stepOf(steps, "line-1")).toBe(0);
    expect(stepOf(steps, "line-2", 4)).toBe(0);
  });

  it("finds the fragment said in the line, to mark it", () => {
    expect(highlightFragment("Esto <em>cambia</em> todo. Mirá.", "Esto cambia todo")).toEqual({
      before: "",
      match: "Esto cambia todo",
      after: ". Mirá.",
    });
    expect(highlightFragment("Esto cambia todo. Mirá.", "mirá")).toEqual({
      before: "Esto cambia todo. ",
      match: "Mirá",
      after: ".",
    });
    expect(highlightFragment("Esto cambia todo.", "otra cosa")).toBeNull();
  });
});

describe("the player", () => {
  it("plays on to the next shot by itself and stops at the end of the last", () => {
    const player = createShotPlayer({ durations: [2, 1, 3], start: 0, playing: true });
    player.tick(1);
    expect(player.state()).toEqual({ step: 0, time: 1, playing: true });
    player.tick(1.5);
    expect(player.state()).toEqual({ step: 1, time: 0.5, playing: true });
    player.tick(0.6);
    expect(player.state().step).toBe(2);
    expect(player.state().time).toBeCloseTo(0.1);
    player.tick(5);
    expect(player.state()).toEqual({ step: 2, time: 3, playing: false });
    player.play();
    expect(player.state()).toEqual({ step: 2, time: 0, playing: true });
  });

  it("pauses, goes to the next and previous shot and starts paused when asked", () => {
    const player = createShotPlayer({ durations: [2, 1, 3], start: 1, playing: false });
    player.tick(0.5);
    expect(player.state()).toEqual({ step: 1, time: 0, playing: false });
    player.next();
    expect(player.state()).toEqual({ step: 2, time: 0, playing: false });
    player.next();
    expect(player.state().step).toBe(2);
    player.toggle();
    player.tick(0.5);
    player.previous();
    expect(player.state()).toEqual({ step: 1, time: 0, playing: true });
    player.previous();
    player.previous();
    expect(player.state().step).toBe(0);
    player.toggle();
    expect(player.state().playing).toBe(false);
  });

  it("goes to an instant of the shot like a video's bar: never to another shot, and on from there if it played", () => {
    const player = createShotPlayer({ durations: [2, 1, 3], start: 1, playing: true });
    player.tick(0.5);
    player.seek(0.2);
    expect(player.state()).toEqual({ step: 1, time: 0.2, playing: true });
    // the start and the end of the shot are as far as it goes: it does not jump to the shot before or after
    player.seek(-4);
    expect(player.state()).toEqual({ step: 1, time: 0, playing: true });
    player.seek(9);
    expect(player.state()).toEqual({ step: 1, time: 1, playing: true });
    // dragging holds the instant where the finger is, still playing; letting go goes on from there
    player.seek(0.3);
    player.holdForScrub(true);
    player.tick(0.4);
    expect(player.state()).toEqual({ step: 1, time: 0.3, playing: true });
    player.holdForScrub(false);
    player.tick(0.4);
    expect(player.state().time).toBeCloseTo(0.7);
    // paused, it stays paused at the instant
    player.pause();
    player.seek(0.9);
    player.tick(1);
    expect(player.state()).toEqual({ step: 1, time: 0.9, playing: false });
  });

  it("tells who listens when the shot or play changes, not on every frame", () => {
    const player = createShotPlayer({ durations: [1, 1], start: 0, playing: true });
    let changes = 0;
    const stop = player.subscribe(() => changes++);
    const firstView = player.view();
    player.tick(0.2);
    player.tick(0.2);
    expect(changes).toBe(0);
    expect(player.view()).toBe(firstView); // the same object while nothing the page shows changed (useSyncExternalStore)
    player.tick(0.7);
    expect(changes).toBe(1);
    expect(player.view()).toEqual({ step: 1, playing: true });
    player.toggle();
    expect(changes).toBe(2);
    stop();
    player.toggle();
    expect(changes).toBe(2);
  });
});
