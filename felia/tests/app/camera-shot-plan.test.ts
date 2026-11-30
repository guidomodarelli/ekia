/**
 * The camera viewer's engine, without Three.js: from a shot of the script (framing, angle, movement, posture, gesture,
 * transition) to where the phone and the person are at each instant and how the edit frames the result. These are the
 * meanings Guido gave each value (30/11/2026): a zoom is done in the edit (the phone does not move), «camina hacia
 * cámara» brings the person and leaves the phone still, a «barrido» whips the phone, and so on.
 */
import { describe, expect, it } from "vitest";
import type { Shot } from "../../web/src/server/storage/shots.ts";
import {
  BODY,
  SHOULDER_WIDTH,
  headHeightOf,
  shoulderHeightOf,
} from "../../web/src/app/routes/preproduction/camera/body.ts";
import {
  FACE_HEIGHT,
  frameHeightOf,
  frameShare,
  frameWidthShare,
  planShot,
  poseAt,
  type ShotPlan,
  type Vec3,
} from "../../web/src/app/routes/preproduction/camera/shot-plan.ts";

const LINE = "Esto que te voy a contar cambia cómo grabás tus reels";
const plan = (shot: Shot, text = LINE): ShotPlan => planShot(shot, { text, wordsPerSecond: 2.5 });
const start = (shotPlan: ShotPlan) => poseAt(shotPlan, 0);
const end = (shotPlan: ShotPlan) => poseAt(shotPlan, shotPlan.seconds);

const minus = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const length = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
const distance = (a: Vec3, b: Vec3) => length(minus(a, b));
const unit = (a: Vec3): Vec3 => {
  const size = length(a);
  return [a[0] / size, a[1] / size, a[2] / size];
};
/** Where the phone looks, as a horizontal angle in degrees. */
const headingOf = (shotPlan: ShotPlan, seconds: number) => {
  const { camera } = poseAt(shotPlan, seconds);
  const look = minus(camera.target, camera.position);
  return (Math.atan2(look[0], look[2]) * 180) / Math.PI;
};
/** How many degrees apart two headings are (0 to 180, without the jump at ±180°). */
const turnBetween = (first: number, second: number) => Math.abs(((((second - first) % 360) + 540) % 360) - 180);
/** The poses of the whole shot, 60 per second. */
const timeline = (shotPlan: ShotPlan) =>
  Array.from({ length: Math.ceil(shotPlan.seconds * 60) + 1 }, (_, frame) =>
    poseAt(shotPlan, Math.min(shotPlan.seconds, frame / 60)),
  );
/** How much of the result's height the face fills at the start of the shot. */
const faceShare = (shotPlan: ShotPlan) => {
  const pose = start(shotPlan);
  return frameShare(pose, pose.subject.head, FACE_HEIGHT);
};

describe("framing", () => {
  it("a close-up fills more of the frame with the face than a medium shot, and that more than a wide shot", () => {
    const closeUp = faceShare(plan({ plano: "primer_plano" }));
    const medium = faceShare(plan({ plano: "medio" }));
    const wide = faceShare(plan({ plano: "general" }));
    expect(closeUp).toBeGreaterThan(medium * 1.8);
    expect(medium).toBeGreaterThan(wide * 1.8);
    expect(closeUp).toBeLessThan(1);
  });

  it("without fields it is a medium shot, from the front, still, standing", () => {
    const shotPlan = plan({});
    expect(shotPlan.shot).toMatchObject({
      plano: "medio",
      angulo: "frontal",
      movimiento: "fija",
      postura: "de_pie",
      gesto: "ninguno",
      transicion: "corte",
    });
    const pose = start(shotPlan);
    expect(pose.camera.position[2]).toBeGreaterThan(pose.subject.position[2]); // in front of the person
    expect(Math.abs(pose.camera.position[1] - pose.camera.target[1])).toBeLessThan(0.01); // at eye level
  });

  it("seated, the head is lower and there is a seat", () => {
    const seated = plan({ postura: "sentado", lugar: "sillón" });
    expect(start(seated).subject.head[1]).toBeLessThan(start(plan({})).subject.head[1] - 0.3);
    expect(seated.props.seat).toMatchObject({ kind: "sillon" });
    expect(plan({}).props.seat).toBeNull();
  });

  it("«cenital» puts the phone above, looking down", () => {
    const pose = start(plan({ plano: "detalle", angulo: "cenital", gesto: "escribe", postura: "sentado" }));
    const look = unit(minus(pose.camera.target, pose.camera.position));
    expect(pose.camera.position[1]).toBeGreaterThan(pose.camera.target[1]);
    expect(-look[1]).toBeGreaterThan(0.95);
  });

  it("«picado» looks down at the person and «contrapicado» looks up", () => {
    const high = start(plan({ angulo: "picado" })).camera;
    const low = start(plan({ angulo: "contrapicado" })).camera;
    expect(high.position[1]).toBeGreaterThan(high.target[1] + 0.2);
    expect(low.position[1]).toBeLessThan(low.target[1] - 0.2);
  });

  it("«sobre_hombro» puts the phone behind the person, looking at what they look at", () => {
    const shotPlan = plan({ plano: "pantalla", angulo: "sobre_hombro" });
    const pose = start(shotPlan);
    const facing: Vec3 = [Math.sin(pose.subject.yaw), 0, Math.cos(pose.subject.yaw)];
    const behind = minus(pose.camera.position, pose.subject.head);
    const ahead = minus(pose.camera.target, pose.subject.head);
    expect(behind[0] * facing[0] + behind[2] * facing[2]).toBeLessThan(0);
    expect(ahead[0] * facing[0] + ahead[2] * facing[2]).toBeGreaterThan(0.3);
    expect(shotPlan.props.screen).not.toBeNull();
    expect(distance(pose.camera.target, shotPlan.props.screen!.center)).toBeLessThan(0.01);
  });

  it("«pantalla» frames the screen and «detalle» the hands with the object", () => {
    const screenPlan = plan({ plano: "pantalla" });
    const screenPose = start(screenPlan);
    expect(distance(screenPose.camera.target, screenPlan.props.screen!.center)).toBeLessThan(0.01);
    expect(frameShare(screenPose, screenPlan.props.screen!.center, screenPlan.props.screen!.size[1])).toBeGreaterThan(
      0.8,
    );

    const detailPlan = plan({ plano: "detalle", gesto: "muestra_objeto" });
    const middle = poseAt(detailPlan, detailPlan.seconds / 2);
    expect(middle.subject.holding).toBe(true);
    expect(distance(middle.camera.target, middle.subject.rightHand)).toBeLessThan(0.12);
  });
});

/** How much of the frame's width the head takes, halfway through the shot. */
const headWidthShare = (shotPlan: ShotPlan) => {
  const pose = poseAt(shotPlan, shotPlan.seconds / 2);
  return frameWidthShare(pose, pose.subject.head, BODY.head.width);
};

describe("framing as a phone frames a person (Guido, 30/11/2026)", () => {
  it("the head takes about a third of the width in a medium close-up and most of it in a close-up", () => {
    expect(headWidthShare(plan({ plano: "primer_plano" }))).toBeGreaterThan(0.55);
    const mediumCloseUp = headWidthShare(plan({ plano: "medio_corto" }));
    expect(mediumCloseUp).toBeGreaterThan(0.28);
    expect(mediumCloseUp).toBeLessThan(0.4);
    const medium = headWidthShare(plan({ plano: "medio" }));
    expect(medium).toBeGreaterThan(0.18);
    expect(medium).toBeLessThan(0.3);
    expect(headWidthShare(plan({ plano: "general" }))).toBeLessThan(0.15);
  });

  it("in a medium close-up the head sits high, with a little room above, and the hips are out of the frame", () => {
    const pose = start(plan({ plano: "medio_corto" }));
    const headTop: Vec3 = [pose.subject.head[0], pose.subject.head[1] + BODY.head.height / 2, pose.subject.head[2]];
    const top = frameHeightOf(pose, headTop);
    expect(top).toBeGreaterThan(0.75); // 1 is the top edge, -1 the bottom one
    expect(top).toBeLessThan(1);
    expect(frameHeightOf(pose, [0, BODY.hipHeight, 0])).toBeLessThan(-1);
  });

  it("the body is an adult's: the head about 1/7.5 of the height, the shoulders about two heads, a neck", () => {
    const height = headHeightOf(false) + BODY.head.height / 2;
    expect(height / BODY.head.height).toBeGreaterThan(7);
    expect(height / BODY.head.height).toBeLessThan(8);
    expect(SHOULDER_WIDTH / BODY.head.height).toBeGreaterThan(1.8);
    expect(SHOULDER_WIDTH / BODY.head.height).toBeLessThan(2.2);
    const chin = headHeightOf(false) - BODY.head.height / 2;
    expect(chin - shoulderHeightOf(false)).toBeGreaterThan(0.04);
  });
});

describe("what holds the phone", () => {
  it("handheld close, the person holds it with the left arm stretched, like a selfie, all along", () => {
    const selfie = plan({ plano: "primer_plano", angulo: "tres_cuartos", movimiento: "en_mano" });
    expect(selfie.support).toBe("selfie");
    for (const pose of timeline(selfie)) {
      expect(distance(pose.subject.leftHand, pose.camera.position)).toBeLessThan(0.1);
      expect(pose.holder).toBeNull();
    }
  });

  it("handheld out of reach, the person holds a selfie stick: its hand at one end, the phone at the other", () => {
    for (const shot of [
      { plano: "medio_corto", movimiento: "en_mano" },
      { plano: "medio_corto", movimiento: "barrido" },
    ] as const) {
      const onAStick = plan(shot);
      expect(onAStick.support).toBe("palo");
      for (const pose of timeline(onAStick)) {
        const stick = pose.stick!;
        expect(distance(pose.subject.leftHand, stick.hand)).toBeLessThan(0.01);
        expect(distance(stick.tip, pose.camera.position)).toBeLessThan(0.1);
        expect(distance(stick.hand, stick.tip)).toBeGreaterThan(0.15);
        expect(pose.holder).toBeNull();
      }
    }
    expect(start(plan({ plano: "primer_plano", movimiento: "en_mano" })).stick).toBeNull();
  });

  it("only what one person alone cannot do, orbiting and following, takes someone else's hand from behind", () => {
    expect(plan({ plano: "primer_plano", movimiento: "sigue" }).support).toBe("mano");
    const handheld = plan({ plano: "medio_corto", movimiento: "orbita" });
    expect(handheld.support).toBe("mano");
    for (const pose of timeline(handheld)) {
      expect(pose.stick).toBeNull();
      const holder = pose.holder!;
      expect(distance(holder.hand, pose.camera.position)).toBeLessThan(0.1);
      const looking = unit(minus(pose.camera.target, pose.camera.position));
      const toShoulder = minus(holder.shoulder, pose.camera.position);
      expect(toShoulder[0] * looking[0] + toShoulder[1] * looking[1] + toShoulder[2] * looking[2]).toBeLessThan(-0.15);
    }
  });

  it("a tripod stands under the phone, and over a desk a stand beside it reaches with an arm over the table", () => {
    const tripod = plan({});
    expect(tripod.stand).toMatchObject({ kind: "tripode" });
    const phone = start(tripod).camera.position;
    expect([tripod.stand!.foot[0], tripod.stand!.foot[2]]).toEqual([phone[0], phone[2]]);
    expect(plan({ plano: "primer_plano", movimiento: "en_mano" }).stand).toBeNull();

    const overhead = plan({ plano: "detalle", angulo: "cenital", gesto: "escribe", postura: "sentado" });
    const desk = overhead.props.desk!;
    const stand = overhead.stand!;
    const above = start(overhead).camera.position;
    expect(stand.kind).toBe("brazo");
    expect(Math.abs(stand.foot[0] - desk.center[0])).toBeGreaterThan(desk.width / 2 + 0.1); // its foot is off the desk
    expect(stand.top[1]).toBeGreaterThan(above[1]);
    expect(Math.hypot(stand.grip[0] - above[0], stand.grip[2] - above[2])).toBeLessThan(0.01); // the arm ends over the phone
  });
});

describe("movement", () => {
  it("«fija» keeps the phone and the framing still", () => {
    const poses = timeline(plan({ movimiento: "fija" }));
    expect(new Set(poses.map((pose) => pose.camera.position.join()))).toHaveLength(1);
    expect(new Set(poses.map((pose) => pose.outputFov))).toHaveLength(1);
  });

  it("«acercamiento» does not move the phone but tightens the frame of the result; «alejamiento» widens it", () => {
    const zoomIn = plan({ movimiento: "acercamiento" });
    expect(end(zoomIn).camera.position).toEqual(start(zoomIn).camera.position);
    expect(end(zoomIn).outputFov).toBeLessThan(start(zoomIn).outputFov * 0.75);
    const zoomOut = plan({ movimiento: "alejamiento" });
    expect(end(zoomOut).camera.position).toEqual(start(zoomOut).camera.position);
    expect(end(zoomOut).outputFov).toBeGreaterThan(start(zoomOut).outputFov * 1.3);
  });

  it("«camina_hacia_camara» brings the person closer walking and leaves the phone still", () => {
    const walkIn = plan({ movimiento: "camina_hacia_camara" });
    const [first, last] = [start(walkIn), end(walkIn)];
    expect(last.camera.position).toEqual(first.camera.position);
    expect(last.camera.target).toEqual(first.camera.target);
    const away = (pose: typeof first) => distance(pose.subject.position, pose.camera.position);
    expect(away(first) - away(last)).toBeGreaterThan(1.5);
    expect(first.subject.walk).toBeGreaterThan(0.5);
    expect(last.subject.walk).toBe(0);
  });

  it("«sigue» moves the phone with the person, at the same distance", () => {
    const follow = plan({ movimiento: "sigue" });
    const [first, last] = [start(follow), end(follow)];
    expect(distance(first.camera.position, last.camera.position)).toBeGreaterThan(1);
    const away = (pose: typeof first) => distance(pose.subject.position, pose.camera.position);
    expect(Math.abs(away(first) - away(last))).toBeLessThan(0.05);
  });

  it("«paneo» turns the phone in place to follow the person", () => {
    const pan = plan({ movimiento: "paneo" });
    expect(end(pan).camera.position).toEqual(start(pan).camera.position);
    expect(turnBetween(headingOf(pan, 0), headingOf(pan, pan.seconds))).toBeGreaterThan(15);
  });

  it("«barrido» whips the phone fast at the end", () => {
    const whip = plan({ movimiento: "barrido" });
    const turned = turnBetween(headingOf(whip, whip.seconds - 0.4), headingOf(whip, whip.seconds));
    expect(turned).toBeGreaterThan(60);
    expect(turnBetween(headingOf(whip, 0), headingOf(whip, whip.seconds / 2))).toBeLessThan(1);
    expect(Math.max(...timeline(whip).map((pose) => pose.blur))).toBeGreaterThan(0.5);
    expect(Math.max(...timeline(plan({})).map((pose) => pose.blur))).toBe(0);
  });

  it("«en_mano» drifts a little, a tripod does not", () => {
    const handheld = timeline(plan({ movimiento: "en_mano" }));
    const drift = Math.max(...handheld.map((pose) => distance(pose.camera.position, handheld[0]!.camera.position)));
    expect(drift).toBeGreaterThan(0.004);
    expect(drift).toBeLessThan(0.06);
    expect(plan({ movimiento: "en_mano" }).support).toBe("palo");
    expect(plan({ movimiento: "fija" }).support).toBe("tripode");
  });

  it("«orbita» goes around the person at the same distance", () => {
    const orbit = plan({ movimiento: "orbita" });
    const [first, last] = [start(orbit), end(orbit)];
    expect(
      Math.abs(
        distance(first.camera.position, first.camera.target) - distance(last.camera.position, last.camera.target),
      ),
    ).toBeLessThan(0.01);
    expect(turnBetween(headingOf(orbit, 0), headingOf(orbit, orbit.seconds))).toBeGreaterThan(45);
  });
});

describe("gestures and transitions", () => {
  it("covering the lens: the hand goes to the phone and the result goes dark at the end", () => {
    const cover = plan({ plano: "primer_plano", transicion: "mano_al_lente" });
    const [first, last] = [start(cover), end(cover)];
    expect(first.lensCover).toBe(0);
    expect(last.lensCover).toBe(1);
    expect(distance(last.subject.rightHand, last.camera.position)).toBeLessThan(
      distance(first.subject.rightHand, first.camera.position) - 0.15,
    );
  });

  it("raising the hand lifts it above the head in the middle of the shot", () => {
    const raise = plan({ gesto: "levanta_mano" });
    const middle = poseAt(raise, raise.seconds / 2);
    expect(middle.subject.rightHand[1]).toBeGreaterThan(middle.subject.head[1]);
    expect(start(raise).subject.rightHand[1]).toBeLessThan(start(raise).subject.head[1] - 0.5);
  });

  it("writing sits at a desk with a notebook under the right hand", () => {
    const write = plan({ gesto: "escribe", postura: "sentado" });
    expect(write.props.desk).not.toBeNull();
    expect(write.props.notebook).not.toBeNull();
    const middle = poseAt(write, write.seconds / 2);
    expect(Math.abs(middle.subject.rightHand[1] - write.props.desk!.height)).toBeLessThan(0.08);
  });
});

describe("duration", () => {
  it("grows with the words said, at the script's pace", () => {
    const few = plan({ dice: "Tres palabras nomás" }, LINE).seconds;
    const many = plan({}, `${LINE} y además te cuento otra cosa que también suma`).seconds;
    expect(many).toBeGreaterThan(plan({}, LINE).seconds);
    expect(plan({}, LINE).seconds).toBeGreaterThan(few);
    const slower = planShot({}, { text: LINE, wordsPerSecond: 1.5 }).seconds;
    expect(slower).toBeGreaterThan(plan({}, LINE).seconds);
  });

  it("gives the movement time even with few words", () => {
    expect(plan({ dice: "Hola" }).seconds).toBeGreaterThanOrEqual(1.5);
    expect(plan({ dice: "Hola", movimiento: "camina_hacia_camara" }).seconds).toBeGreaterThanOrEqual(2.5);
  });
});
