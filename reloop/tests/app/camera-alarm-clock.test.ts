/**
 * The alarm clock of the camera viewer's engine (`ALARM_CLOCK` in `shot-plan.ts`): a shot whose `lugar` or `accion`
 * names a clock or a stopwatch gets a clock on the desk, and its «detalle» frames the clock's face, not the hand (Guido,
 * 02/12/2026: «Un reloj o el celu con el cronómetro sobre la mesa», a «detalle» «cenital» seated at the desk, framed
 * the right hand). From above the clock lies face up, centered, upright in the frame and with the hands beside it, not
 * over it. A shot that names no clock, or has no desk to put it on, has none.
 */
import { describe, expect, it } from "vitest";
import type { Shot } from "../../web/src/server/storage/shots.ts";
import {
  ALARM_CLOCK,
  planShot,
  poseAt,
  type ShotPlan,
  type StageProps,
  type Vec3,
} from "../../web/src/app/routes/preproduction/camera/shot-plan.ts";

const LINE = "Pasé de horas a minutos con algo que armé una sola vez.";
const plan = (shot: Shot): ShotPlan => planShot(shot, { text: LINE, wordsPerSecond: 2.5 });
/** The shot of Guido's script «Una skill: resolverlo una vez» (30/11/2026) that framed the hand. */
const STOPWATCH_FROM_ABOVE: Shot = {
  dice: "Pasé de horas a minutos",
  plano: "detalle",
  angulo: "cenital",
  movimiento: "fija",
  transicion: "corte",
  lugar: "escritorio",
  postura: "sentado",
  accion: "un reloj o el celu con el cronómetro sobre la mesa",
};
/** A hand's half width, as the room's mannequin draws it (a closed hand is about 9 cm across). */
const HAND_RADIUS = 0.045;
/** The mug on the desk, as `reloop/blender/diorama.py` puts it ([x, z] and its radius). */
const MUG = { center: [0.39, 0.53], radius: 0.041 } as const;

/** What the clock covers of the desk: [x from, x to, z from, z to]. */
function footprintOf(clock: NonNullable<StageProps["alarmClock"]>): [number, number, number, number] {
  const { x, z } = ALARM_CLOCK.footprint[clock.pose];
  return [clock.position[0] + x[0], clock.position[0] + x[1], clock.position[2] + z[0], clock.position[2] + z[1]];
}

/** Whether two [x from, x to, z from, z to] boxes overlap. */
const overlap = (a: readonly number[], b: readonly number[]) =>
  a[0]! < b[1]! && b[0]! < a[1]! && a[2]! < b[3]! && b[2]! < a[3]!;

/** What else is on the desk, by name, as [x from, x to, z from, z to]: the mug, and the notebook or the laptop. */
function onTheDesk(props: StageProps): [string, number[]][] {
  const [mugX, mugZ] = MUG.center;
  const things: [string, number[]][] = [
    ["la taza", [mugX - MUG.radius, mugX + MUG.radius, mugZ - MUG.radius, mugZ + MUG.radius]],
  ];
  const notebook = props.notebook?.center;
  if (notebook)
    things.push(["el cuaderno", [notebook[0] - 0.105, notebook[0] + 0.105, notebook[2] - 0.14, notebook[2] + 0.14]]);
  const screen = props.screen?.base === "laptop" ? props.screen : null;
  // the laptop's lid and, toward the person, its keyboard
  if (screen)
    things.push([
      "la notebook",
      [
        screen.center[0] - screen.size[0] / 2,
        screen.center[0] + screen.size[0] / 2,
        screen.center[2] - screen.size[1] - 0.02,
        screen.center[2] + 0.02,
      ],
    ]);
  return things;
}

/** Whether a hand, seen from straight above, is over the clock. */
function handOver(hand: Vec3, clock: NonNullable<StageProps["alarmClock"]>): boolean {
  const [fromX, toX, fromZ, toZ] = footprintOf(clock);
  return (
    hand[0] + HAND_RADIUS > fromX &&
    hand[0] - HAND_RADIUS < toX &&
    hand[2] + HAND_RADIUS > fromZ &&
    hand[2] - HAND_RADIUS < toZ
  );
}

describe("the alarm clock on the desk", () => {
  it("frames the clock from straight above, lying face up and centered, not the hand", () => {
    const shot = plan(STOPWATCH_FROM_ABOVE);
    const clock = shot.props.alarmClock;
    expect(clock, "la toma nombra un reloj: el escritorio lo tiene").not.toBeNull();
    expect(clock!.pose).toBe("lying");
    expect(clock!.position[1]).toBeCloseTo(shot.props.desk!.height + ALARM_CLOCK.lift, 6);
    for (const seconds of [0, shot.seconds / 2, shot.seconds]) {
      const { camera, subject } = poseAt(shot, seconds);
      // straight over its face, looking down at it, the clock's top at the frame's top (+Z)
      expect(camera.target).toEqual(clock!.face);
      expect(camera.position[0]).toBeCloseTo(clock!.face[0], 6);
      expect(camera.position[2]).toBeCloseTo(clock!.face[2], 6);
      expect(camera.position[1]).toBeGreaterThan(clock!.face[1] + 0.3);
      expect(camera.up).toEqual([0, 0, 1]);
      // the hands rest on the desk beside it: near, but not over it (held up, they covered it)
      for (const hand of [subject.rightHand, subject.leftHand]) {
        expect(handOver(hand, clock!), `una mano tapa el reloj: ${hand.map((value) => value.toFixed(2))}`).toBe(false);
        expect(hand[1]).toBeLessThan(shot.props.desk!.height + 0.1);
      }
      // nor the head, which stays far out of the frame
      expect(subject.head[2]).toBeLessThan(clock!.face[2] - 0.3);
    }
  });

  it("stands with its face toward the phone in a frontal «detalle», and the frame is its face", () => {
    const shot = plan({ ...STOPWATCH_FROM_ABOVE, angulo: "frontal" });
    const clock = shot.props.alarmClock!;
    expect(clock.pose).toBe("standing");
    const { camera, subject } = poseAt(shot, shot.seconds / 2);
    expect(camera.target).toEqual(clock.face);
    expect(camera.position[2]).toBeGreaterThan(clock.face[2] + 0.3);
    for (const hand of [subject.rightHand, subject.leftHand]) expect(handOver(hand, clock)).toBe(false);
  });

  it("is named by a clock or a stopwatch in `accion` or `lugar`, with or without accents", () => {
    for (const shot of [
      { accion: "mira el cronómetro" },
      { accion: "el despertador suena" },
      { lugar: "escritorio con un reloj" },
      { accion: "pone un temporizador" },
      { accion: "el CRONOMETRO del celu" },
    ] satisfies Shot[]) {
      const { alarmClock } = plan({ postura: "sentado", lugar: "escritorio", ...shot }).props;
      expect(alarmClock, `sin reloj: ${JSON.stringify(shot)}`).not.toBeNull();
    }
  });

  it("is not there when the shot names no clock, and the «detalle» frames the hands as before", () => {
    const shot = plan({ ...STOPWATCH_FROM_ABOVE, accion: "apoya las manos sobre la mesa" });
    expect(shot.props.alarmClock).toBeNull();
    const middle = poseAt(shot, shot.seconds / 2);
    // the frame is the right hand, held up in front of the chest, as before
    const [x, y, z] = middle.subject.rightHand;
    expect(
      Math.hypot(middle.camera.target[0] - x, middle.camera.target[1] - y, middle.camera.target[2] - z),
    ).toBeLessThan(0.03);
  });

  it("is not there without a desk to put it on", () => {
    expect(plan({ plano: "detalle", accion: "mira el reloj" }).props.alarmClock).toBeNull();
    expect(
      plan({ movimiento: "camina_hacia_camara", lugar: "escritorio", accion: "mira el reloj" }).props.alarmClock,
    ).toBeNull();
  });

  it("goes beside the notebook or the laptop when they are on the desk, never on them nor on the mug", () => {
    const desks = [
      plan({ ...STOPWATCH_FROM_ABOVE, gesto: "escribe" }),
      plan({ ...STOPWATCH_FROM_ABOVE, angulo: "frontal", gesto: "escribe" }),
      plan({ ...STOPWATCH_FROM_ABOVE, angulo: "sobre_hombro", plano: "medio" }),
      plan(STOPWATCH_FROM_ABOVE),
    ];
    for (const shot of desks) {
      const clock = shot.props.alarmClock!;
      const covered = footprintOf(clock);
      const desk = shot.props.desk!;
      expect(covered[0]).toBeGreaterThan(desk.center[0] - desk.width / 2);
      expect(covered[1]).toBeLessThan(desk.center[0] + desk.width / 2);
      expect(covered[2]).toBeGreaterThan(desk.center[2] - desk.depth / 2);
      expect(covered[3]).toBeLessThan(desk.center[2] + desk.depth / 2);
      for (const [thing, box] of onTheDesk(shot.props))
        expect(overlap(covered, box), `el reloj sobre ${thing}`).toBe(false);
    }
    expect(desks.map((shot) => onTheDesk(shot.props).length)).toEqual([2, 2, 2, 1]);
    expect(desks[0]!.props.notebook, "con el cuaderno, el detalle sigue siendo el reloj").not.toBeNull();
    expect(desks[0]!.layout.targetBase).toEqual(desks[0]!.props.alarmClock!.face);
  });
});
