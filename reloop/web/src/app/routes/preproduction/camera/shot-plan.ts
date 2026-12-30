/**
 * The camera viewer's engine: from one shot of the script (a «toma»: framing, angle, movement, posture, gesture,
 * transition, place) to where the phone and the person are at each instant and how the edit frames the result. It
 * knows nothing of Three.js (the scene, `camera-stage.ts`, only draws what this says), so it is tested in Node.
 *
 * The meanings it respects (Guido, 30/11/2026, from a study of real reels):
 * - `acercamiento`/`alejamiento`: a zoom in the edit. The phone does not move; only the frame of the result tightens
 *   or opens (`outputFov`).
 * - `camina_hacia_camara`: the person walks in from about 3 steps and stops in the framing; the phone stays still.
 * - `sigue`: the phone goes with the person at the same distance. `paneo`: the phone turns in place following them.
 * - `barrido`: a fast whip of the phone at the end (a transition). `en_mano`: a little handheld drift. `orbita`: the
 *   phone goes around the person.
 * - `pantalla`: the result is the screen of a phone or a computer (in the set, a plane with a screen). `detalle`: the
 *   hands or the object (the alarm clock on the desk, when the shot names a clock: {@link ALARM_CLOCK}). `sobre_hombro`: the phone behind the person, looking at what they look at.
 *
 * Units: meters, seconds and, for the fields of view, degrees (vertical, of the 9:16 frame). The person ends each
 * shot at the origin looking toward +Z (where the phone usually is).
 */
import type {
  Shot,
  ShotAngle,
  ShotFraming,
  ShotGesture,
  ShotMovement,
  ShotPosture,
  ShotTransition,
} from "../../../../server/storage/shots.ts";
import { countSpokenWords } from "../../../../comun/spoken-text.ts";
import {
  ARM_REACH,
  BODY,
  SEAT_HEIGHT,
  armJoints,
  bodyToWorld,
  headHeightOf,
  headTopOf,
  reachToward,
  shoulderOf,
  worldToBody,
  type ArmPose,
} from "./body.ts";
import {
  add,
  clamp,
  cross,
  distanceBetween,
  dot,
  headingOf,
  lerp,
  lerpVec,
  normalize,
  radians,
  rotateY,
  scale,
  smoothstep,
  subtract,
  type Vec3,
} from "./vector.ts";

export type { Vec3 } from "./vector.ts";

/** The phone's own field of view in vertical (its main camera, about), before any zoom of the edit. */
export const BASE_FOV_DEGREES = 52;
/** The height of a face, to measure how much of the frame it fills. */
export const FACE_HEIGHT = BODY.head.height;
/** The 9:16 frame of a reel: width over height. */
export const REEL_ASPECT = 9 / 16;
/** «acercamiento»: the edit crops this much into what the phone recorded. */
const ZOOM_CROP = 1.6;
/** «camina_hacia_camara»: unos 3 pasos. */
const WALK_IN_METERS = 2.1;
const STEP_METERS = 0.7;
const LONGEST_WALK_IN_SECONDS = 2;
/** «sigue»: walking while talking, at most this far (the set is a room: the back wall is at 3 m). */
const FOLLOW_METERS_PER_SECOND = 0.8;
const LONGEST_FOLLOW_METERS = 2.4;
/**
 * The walls of the set, in meters from the origin: the back one behind the person and the one at their left (+X), the
 * far side for the view of the set, which looks from the front-right.
 */
export const SET_WALLS = { back: -3, side: 2.6, height: 2.8 } as const;
/** «paneo»: the person comes in from the side. */
const PAN_METERS = 1.4;
const WHIP_SECONDS = 0.35;
/** A movement of the phone shorter than this is too fast to follow in the viewer: it goes in slow motion. */
export const FAST_CAMERA_MOVE_SECONDS = 0.5;
const WHIP_DEGREES = 110;
/** How long the hand takes to reach the lens, and how long the result takes to go dark. */
const COVER_SECONDS = 0.9;
const LENS_DARK_SECONDS = 0.4;
const ORBIT_DEGREES = 70;
const HANDHELD_SHAKE_METERS = 0.008;
const MIN_SHOT_SECONDS = 1.6;
/** A breath after what is said. */
const SPEECH_PADDING_SECONDS = 0.4;
/** What a movement needs to be seen, even with few words. */
const MOVEMENT_MIN_SECONDS: Partial<Record<ShotMovement, number>> = {
  camina_hacia_camara: 2.8,
  sigue: 2.4,
  paneo: 2.6,
  orbita: 3,
};
const GESTURE_RAMP_SECONDS = 0.35;
const COUNT_SECONDS = 0.6;
/** A phone's screen standing up (what «pantalla» shows, at a size that reads in the set) and a laptop's. */
const SCREEN_SIZE: readonly [number, number] = [0.34, 0.6];
const LAPTOP_SIZE: readonly [number, number] = [0.36, 0.23];
/** «detalle»: the hands, the object or the notebook, with some of what is around (a notebook is 28 cm long). */
const DETAIL_HEIGHT = 0.45;
/** «sobre_hombro»: the phone behind the person's right shoulder, a little above, from the head. */
const OVER_THE_SHOULDER: Vec3 = [-0.34, 0.2, -0.62];
const DESK = { height: 0.75, depth: 0.6, width: 1.1, distance: 0.48 } as const;
const SAMPLES = 48;
/**
 * The framings around a face, as a phone frames a person in vertical: how much of the frame's width the head takes
 * and the room left above it (Guido, 30/11/2026: «medio corto del pecho para arriba, con la cabeza ocupando alrededor de
 * un tercio del ancho; primer plano con la cara llenando el cuadro»).
 */
const HEAD_FRAMINGS = {
  medio: { headWidthShare: 0.25, headroom: 0.1 },
  medio_corto: { headWidthShare: 0.33, headroom: 0.07 },
  primer_plano: { headWidthShare: 0.6, headroom: 0.025 },
} as const;
/** Where the hand holds the phone: this far under its center, toward its bottom edge. */
const PHONE_GRIP_BELOW_CENTER = 0.06;
/** On a selfie stick, the hand goes this far from the shoulder toward the phone (the arm forward, a little bent). */
const STICK_HAND_FROM_SHOULDER = 0.42;
/** A tripod's head, under the phone. */
const TRIPOD_HEAD_BELOW_PHONE = 0.09;
/**
 * The stand with an arm, when the phone is over the desk: its column this far off the desk's side, and its arm this
 * high over the phone. Also how much room a tripod's legs need around it (they would go through the desk).
 */
const ARM_STAND = { offDesk: 0.35, overPhone: 0.12, legsRoom: 0.3 } as const;
/**
 * The alarm clock on the desk (`prop-clock.glb`, from NVIDIA's SimReady `measurement_clock_alarm_a01`, made by
 * `reloop/blender/simready.py`), for a shot whose `lugar` or `accion` names a clock or a stopwatch (Guido, 02/12/2026:
 * «un reloj o el celu con el cronómetro sobre la mesa»). Standing, its face toward the phone; in a «cenital», lying on
 * its back so the phone sees its face from above, its top away from the person (upright in the frame). `face` is the
 * middle of its face from where it touches the desk, in each pose, and `footprint` what it covers of the desk ([from,
 * to] in x and in z, from there): the GLB's, checked by `camera-props-model.test.ts`. `spots` is where it goes on the
 * desk ([x, z], from the person's feet): in front of the person, between their hands, or beside the notebook or the
 * laptop when they are on the desk (and the mug always free).
 */
export const ALARM_CLOCK = {
  words: ["reloj", "cronometro", "despertador", "temporizador", "timer"],
  face: { standing: [0, 0.109, 0.047], lying: [0, 0.097, 0] },
  footprint: {
    standing: { x: [-0.106, 0.106], z: [-0.05, 0.05] },
    lying: { x: [-0.106, 0.106], z: [-0.109, 0.185] },
  },
  spots: { alone: [0, 0.5], besideNotebook: [0.2, 0.45], besideLaptop: [-0.32, 0.4] },
  /** How far over the desk it rests (so the two never cross). */
  lift: 0.001,
} as const satisfies {
  words: readonly string[];
  face: Record<AlarmClockPose, Vec3>;
  footprint: Record<AlarmClockPose, { x: readonly [number, number]; z: readonly [number, number] }>;
  spots: Record<string, readonly [number, number]>;
  lift: number;
};

/** A shot with every field filled: what was missing, with its default (nothing of this is saved). */
export interface ResolvedShot {
  /** What is said in this shot: its `dice` or, without it, the whole line. */
  dice: string;
  plano: ShotFraming;
  angulo: ShotAngle;
  movimiento: ShotMovement;
  postura: ShotPosture;
  gesto: ShotGesture;
  transicion: ShotTransition;
  lugar: string;
  accion: string;
}

/** What the set has for this shot, in the world. */
export interface StageProps {
  seat: { kind: "silla" | "sillon"; position: Vec3; height: number } | null;
  /** `center` is the middle of its top. */
  desk: { center: Vec3; width: number; depth: number; height: number } | null;
  notebook: { center: Vec3 } | null;
  /** A screen facing `yaw` (0: toward +Z): on a stand to the floor, or a laptop's on the desk. */
  screen: { center: Vec3; size: readonly [number, number]; yaw: number; base: "stand" | "laptop" } | null;
  /**
   * The alarm clock ({@link ALARM_CLOCK}): `position` is where it touches the desk, `face` the middle of its face (what
   * a «detalle» frames).
   */
  alarmClock: { position: Vec3; pose: AlarmClockPose; face: Vec3 } | null;
}

/** How the alarm clock rests on the desk: standing, or lying on its back (face up). */
export type AlarmClockPose = "standing" | "lying";

/** The phone at one instant: where it is, where it looks and which way is up in its frame. */
export interface CameraPose {
  position: Vec3;
  target: Vec3;
  up: Vec3;
}

/** The person at one instant. */
export interface SubjectPose {
  /** Between the feet, on the floor. */
  position: Vec3;
  /** Where they face, in radians (0: toward +Z). */
  yaw: number;
  seated: boolean;
  /** How much they walk (0 still, 1 walking) and the phase of the step. */
  walk: number;
  stride: number;
  rightArm: ArmPose;
  leftArm: ArmPose;
  head: Vec3;
  rightHand: Vec3;
  leftHand: Vec3;
  /** Holds the object in the right hand («muestra_objeto»). */
  holding: boolean;
  /** «cuenta_con_dedos»: how many fingers are up now (0 otherwise). */
  fingers: number;
}

/** Everything at one instant of the shot. */
export interface ShotPose {
  camera: CameraPose;
  /** The vertical field of view of the result, with the zoom of the edit. */
  outputFov: number;
  /** How smeared the result is (a whip), 0 to 1. */
  blur: number;
  /** How covered the lens is by the hand, 0 to 1. */
  lensCover: number;
  subject: SubjectPose;
  /** With `support: "mano"`: the arm of whoever holds the phone, from behind it (its hand on the phone). */
  holder: { hand: Vec3; elbow: Vec3; shoulder: Vec3 } | null;
  /** With `support: "palo"`: the selfie stick, from the person's left hand to the phone. */
  stick: { hand: Vec3; tip: Vec3 } | null;
}

/**
 * What the phone stands on: a tripod under it, or («brazo») a stand beside the desk with an arm over the table, so
 * nothing goes through it. `foot` is on the floor, `top` is the top of the column and `grip` where it holds the phone.
 */
export interface PhoneStand {
  kind: "tripode" | "brazo";
  foot: Vec3;
  top: Vec3;
  grip: Vec3;
}

type WalkMode = "none" | "in" | "follow" | "across";

/** How the shot moves, worked out once. */
interface ShotLayout {
  walkMode: WalkMode;
  seated: boolean;
  /** Toward the phone, on the floor (the way the person walks in). */
  walkDirection: Vec3;
  walkSeconds: number;
  /** Where the person starts walking from (they always end at the origin). */
  subjectStart: Vec3;
  cameraBase: Vec3;
  targetBase: Vec3;
  up: Vec3;
  zoom: { from: number; to: number };
  whipStart: number | null;
  coverStart: number | null;
  shake: number;
  orbit: boolean;
  gesture: { start: number; end: number } | null;
  /** The right arm's pose at the height of its gesture (some follow the phone or the notebook, see `poseAt`). */
  gesturePose: (seconds: number, camera: Vec3) => ArmPose | null;
  restingArms: { right: ArmPose; left: ArmPose };
}

/** A shot ready to play: its filled fields, how long it takes, what the set has and the paths to draw. */
export interface ShotPlan {
  shot: ResolvedShot;
  seconds: number;
  /**
   * On a stand; held by the person, with the arm stretched (a selfie) or on a selfie stick in that hand when the arm
   * does not reach; or, for what one person alone cannot do (orbiting, following), by someone else's hand.
   */
  support: "tripode" | "selfie" | "palo" | "mano";
  /** The tripod or the stand with an arm, when it is on one. */
  stand: PhoneStand | null;
  props: StageProps;
  baseFov: number;
  /** Where the phone goes, where its frame points (a little ahead of it) and where the person walks. */
  paths: { camera: Vec3[]; aim: Vec3[]; subject: Vec3[] };
  /** A sphere with everything that happens in the shot, to frame the view of the set. */
  focus: { center: Vec3; radius: number };
  /**
   * The phone's movements too fast to follow (shorter than {@link FAST_CAMERA_MOVE_SECONDS}: the whip), in the shot's
   * seconds and in the order they happen: the viewer stops before them and shows them slowly (`viewer-time.ts`).
   */
  fastMoves: { start: number; end: number }[];
  layout: ShotLayout;
}

const DEFAULTS = {
  plano: "medio",
  angulo: "frontal",
  movimiento: "fija",
  gesto: "ninguno",
  transicion: "corte",
} as const satisfies Partial<ResolvedShot>;

/** From the frame's center toward the phone, for each angle (not «sobre_hombro», which sits behind the person). */
const ANGLE_DIRECTIONS: Record<Exclude<ShotAngle, "sobre_hombro">, Vec3> = {
  frontal: [0, 0, 1],
  tres_cuartos: [Math.sin(radians(40)), 0, Math.cos(radians(40))],
  perfil: [1, 0, 0],
  picado: [0, Math.sin(radians(32)), Math.cos(radians(32))],
  contrapicado: [0, -Math.sin(radians(22)), Math.cos(radians(22))],
  cenital: [0, 1, 0],
};

const ON_A_TRIPOD: ReadonlySet<ShotMovement> = new Set<ShotMovement>([
  "fija",
  "acercamiento",
  "alejamiento",
  "camina_hacia_camara",
  "paneo",
]);
const RELAXED_ARM: ArmPose = { raise: 0.06, spread: 0.1, elbow: 0.15 };
/** Both hands in front of the chest, as holding something up to the phone. */
const HANDS_FRONT: ArmPose = { raise: 0.55, spread: 0.05, elbow: 1.25 };
const RAISED_HAND: ArmPose = { raise: -0.25, spread: 2.6, elbow: 0.4 };
const COUNTING_HAND: ArmPose = { raise: 0.45, spread: 0.35, elbow: 2 };

/** The lowercase text without accents, to look for a word in `lugar` and `accion`. */
const plainWords = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/**
 * The shot with its defaults: medium shot, from the front, still, standing (walking when the movement is walking),
 * no gesture, a cut to the next one.
 */
export function resolveShot(shot: Shot, lineText: string): ResolvedShot {
  const movimiento = shot.movimiento ?? DEFAULTS.movimiento;
  const walks = movimiento === "camina_hacia_camara" || movimiento === "sigue";
  return {
    dice: shot.dice?.trim() || lineText,
    plano: shot.plano ?? DEFAULTS.plano,
    angulo: shot.angulo ?? DEFAULTS.angulo,
    movimiento,
    postura: shot.postura ?? (walks ? "caminando" : "de_pie"),
    gesto: shot.gesto ?? DEFAULTS.gesto,
    transicion: shot.transicion ?? DEFAULTS.transicion,
    lugar: shot.lugar ?? "",
    accion: shot.accion ?? "",
  };
}

function walkModeOf(shot: ResolvedShot): WalkMode {
  if (shot.movimiento === "camina_hacia_camara") return "in";
  if (shot.movimiento === "sigue") return "follow";
  if (shot.movimiento === "paneo") return "across";
  return shot.postura === "caminando" ? "in" : "none";
}

function propsOf(shot: ResolvedShot, seated: boolean, walkMode: WalkMode): StageProps {
  const words = plainWords(`${shot.lugar} ${shot.accion}`);
  const mentions = (...names: string[]) => names.some((name) => words.includes(name));
  const hasDesk = walkMode === "none" && (shot.gesto === "escribe" || mentions("escritorio", "mesa"));
  const desk = hasDesk
    ? { center: [0, DESK.height, DESK.distance] as Vec3, width: DESK.width, depth: DESK.depth, height: DESK.height }
    : null;
  const notebook =
    desk && shot.gesto === "escribe" ? { center: [-0.1, DESK.height + 0.006, DESK.distance - 0.1] as Vec3 } : null;
  const screen = screenOf(shot, seated, desk, !!notebook);
  return {
    seat: seated
      ? { kind: mentions("sillon", "sofa") ? "sillon" : "silla", position: [0, 0, 0], height: SEAT_HEIGHT }
      : null,
    desk,
    notebook,
    screen,
    alarmClock:
      desk && mentions(...ALARM_CLOCK.words) ? alarmClockOf(shot, desk, !!notebook, screen?.base === "laptop") : null,
  };
}

/**
 * Where the alarm clock goes on the desk: standing, or lying face up in a «cenital» (from above a standing clock is
 * only its bells); in front of the person, or beside the notebook or the laptop when one is there.
 */
function alarmClockOf(
  shot: ResolvedShot,
  desk: NonNullable<StageProps["desk"]>,
  notebook: boolean,
  laptop: boolean,
): NonNullable<StageProps["alarmClock"]> {
  const pose: AlarmClockPose = shot.angulo === "cenital" ? "lying" : "standing";
  const [x, z] = laptop
    ? ALARM_CLOCK.spots.besideLaptop
    : notebook
      ? ALARM_CLOCK.spots.besideNotebook
      : ALARM_CLOCK.spots.alone;
  const position: Vec3 = [x, desk.height + ALARM_CLOCK.lift, z];
  return { position, pose, face: add(position, ALARM_CLOCK.face[pose]) };
}

/**
 * The screen of the set: for «pantalla», a phone's beside the person, facing the phone that records it; over the
 * shoulder, what the person looks at, in front of them (a laptop's on the desk, when there is one and they are not
 * writing; a phone's held up otherwise).
 */
function screenOf(
  shot: ResolvedShot,
  seated: boolean,
  desk: StageProps["desk"],
  writes: boolean,
): StageProps["screen"] {
  if (shot.angulo === "sobre_hombro") {
    if (desk && !writes)
      return {
        center: [0, desk.height + LAPTOP_SIZE[1] / 2 + 0.02, desk.center[2] + 0.12],
        size: LAPTOP_SIZE,
        yaw: Math.PI,
        base: "laptop",
      };
    if (shot.plano === "pantalla" || !desk)
      return { center: [0, seated ? 1.02 : 1.38, 0.7], size: SCREEN_SIZE, yaw: Math.PI, base: "stand" };
    return null;
  }
  return shot.plano === "pantalla" ? { center: [0.95, 1.15, 0.1], size: SCREEN_SIZE, yaw: 0, base: "stand" } : null;
}

/** What the frame holds at the end of the shot: its center and its height in meters. */
function frameOf(shot: ResolvedShot, seated: boolean, props: StageProps): { center: Vec3; height: number } {
  switch (shot.plano) {
    case "general":
      return seated ? { center: [0, 0.78, 0], height: 1.9 } : { center: [0, 0.97, 0], height: 2.4 };
    // in a vertical frame the width is what fits the person: the height follows from the head's share of the width
    case "medio":
    case "medio_corto":
    case "primer_plano": {
      const { headWidthShare, headroom } = HEAD_FRAMINGS[shot.plano];
      const height = BODY.head.width / headWidthShare / REEL_ASPECT;
      return { center: [0, headTopOf(seated) + headroom - height / 2, 0], height };
    }
    case "pantalla": {
      const screen = props.screen!;
      return { center: screen.center, height: screen.size[1] * 1.12 };
    }
    case "detalle": {
      // the clock the shot names first (with a notebook too, the clock is what it talks about)
      if (props.alarmClock) return { center: props.alarmClock.face, height: DETAIL_HEIGHT };
      if (props.notebook) return { center: props.notebook.center, height: DETAIL_HEIGHT };
      const pose =
        shot.gesto === "levanta_mano" ? RAISED_HAND : shot.gesto === "cuenta_con_dedos" ? COUNTING_HAND : HANDS_FRONT;
      return { center: armJoints("right", pose, seated).hand, height: DETAIL_HEIGHT };
    }
  }
}

/** Where the person looks when the phone is over their shoulder. */
function lookedAt(props: StageProps, seated: boolean): Vec3 {
  if (props.screen) return props.screen.center;
  if (props.notebook) return props.notebook.center;
  if (props.desk) return props.desk.center;
  return [0, headHeightOf(seated) - 0.25, 1.6];
}

/** The vertical field of view that frames `height` meters at `distance`, and the inverse. */
const fovFor = (height: number, distance: number) => (2 * Math.atan(height / 2 / distance) * 180) / Math.PI;
const distanceFor = (height: number, fov: number) => height / 2 / Math.tan(radians(fov) / 2);

/**
 * A «detalle» shows the hands, held up in front of the chest, unless it shows the clock on the desk: then they rest on
 * the desk beside it (held up, they would cover it from above).
 */
const handsInDetail = (shot: ResolvedShot, props: StageProps) => shot.plano === "detalle" && !props.alarmClock;

/** The right arm's pose at the height of the gesture, if it has one. */
function gesturePoseOf(
  shot: ResolvedShot,
  seated: boolean,
  props: StageProps,
): (seconds: number, camera: Vec3) => ArmPose | null {
  switch (shot.gesto) {
    case "levanta_mano":
      return () => RAISED_HAND;
    case "senala":
      return (_seconds, camera) => reachToward("right", seated, camera, 0.35);
    case "muestra_objeto":
      return () => HANDS_FRONT;
    case "cuenta_con_dedos":
      return (seconds) => ({
        ...COUNTING_HAND,
        raise: COUNTING_HAND.raise + 0.06 * Math.sin((2 * Math.PI * seconds) / COUNT_SECONDS),
      });
    case "escribe": {
      const notebook = props.notebook?.center ?? [-0.1, 0.8, 0.4];
      return (seconds) =>
        reachToward("right", seated, add(notebook, [0.025 * Math.sin(seconds * 2 * Math.PI * 2.5), 0.01, 0]), 0);
    }
    case "ninguno":
    case "mano_al_lente":
      return handsInDetail(shot, props) ? () => HANDS_FRONT : () => null;
  }
}

function restingArmsOf(seated: boolean, props: StageProps): { right: ArmPose; left: ArmPose } {
  if (props.desk && seated)
    return {
      right: reachToward("right", true, [-0.18, props.desk.height + 0.02, props.desk.center[2] - 0.2], 0),
      left: reachToward("left", true, [0.18, props.desk.height + 0.02, props.desk.center[2] - 0.15], 0),
    };
  if (seated)
    return {
      right: reachToward("right", true, [-0.13, BODY.seatedHipHeight + 0.08, 0.3], 0),
      left: reachToward("left", true, [0.13, BODY.seatedHipHeight + 0.08, 0.3], 0),
    };
  return { right: RELAXED_ARM, left: RELAXED_ARM };
}

/** How long the shot takes: what is said at the script's pace and a breath, and what the movement needs. */
function secondsOf(shot: ResolvedShot, wordsPerSecond: number, whips: boolean, covers: boolean): number {
  const speech = countSpokenWords(shot.dice) / Math.max(0.5, wordsPerSecond) + SPEECH_PADDING_SECONDS;
  const base = Math.max(MIN_SHOT_SECONDS, speech, MOVEMENT_MIN_SECONDS[shot.movimiento] ?? 0);
  return base + (whips ? WHIP_SECONDS : 0) + (covers ? COVER_SECONDS * 0.5 : 0);
}

/** Where a hand holds the phone: toward its bottom edge, a little under its center. */
const phoneGrip = (camera: CameraPose): Vec3 =>
  subtract(camera.position, scale(phoneAxes(camera).up, PHONE_GRIP_BELOW_CENTER));

/**
 * What holds the phone (Guido records alone, 30/11/2026): a stand for the still movements; for orbiting and following,
 * which one person alone cannot do, someone else's hand (or a gimbal); otherwise the person's own left hand (the
 * right one stays for the gestures), with the arm stretched when it reaches the phone (a selfie) or on a selfie stick.
 */
function supportOf(shot: ResolvedShot, seated: boolean, camera: CameraPose): ShotPlan["support"] {
  if (ON_A_TRIPOD.has(shot.movimiento)) return "tripode";
  if (shot.movimiento === "orbita" || shot.movimiento === "sigue") return "mano";
  return distanceBetween(shoulderOf("left", seated), phoneGrip(camera)) <= ARM_REACH - 0.02 ? "selfie" : "palo";
}

/**
 * What the phone stands on: a tripod under it, unless it is over the desk (its legs would go through the table): then a
 * column beside the desk, on the side away from the person, with an arm over the table to the phone.
 */
function standOf(support: ShotPlan["support"], phone: Vec3, desk: StageProps["desk"]): PhoneStand | null {
  if (support !== "tripode") return null;
  const overDesk =
    !!desk &&
    phone[1] > desk.height &&
    Math.abs(phone[0] - desk.center[0]) < desk.width / 2 + ARM_STAND.legsRoom &&
    Math.abs(phone[2] - desk.center[2]) < desk.depth / 2 + ARM_STAND.legsRoom;
  if (!desk || !overDesk) {
    const top: Vec3 = [phone[0], phone[1] - TRIPOD_HEAD_BELOW_PHONE, phone[2]];
    return { kind: "tripode", foot: [phone[0], 0, phone[2]], top, grip: top };
  }
  const column = desk.center[0] + desk.width / 2 + ARM_STAND.offDesk;
  const armHeight = phone[1] + ARM_STAND.overPhone;
  return {
    kind: "brazo",
    foot: [column, 0, phone[2]],
    top: [column, armHeight, phone[2]],
    grip: [phone[0], armHeight, phone[2]],
  };
}

/** The arm of whoever holds the phone from behind it: the hand on its back, the forearm and the arm going away. */
function holderOf(camera: CameraPose): NonNullable<ShotPose["holder"]> {
  const { forward, up } = phoneAxes(camera);
  const hand = add(phoneGrip(camera), scale(forward, -0.015));
  const elbow = add(hand, scale(normalize(add(scale(forward, -0.75), scale(up, -0.65))), BODY.forearm));
  const shoulder = add(elbow, scale(normalize(add(scale(forward, -0.9), scale(up, -0.2))), BODY.upperArm));
  return { hand, elbow, shoulder };
}

/** The phone's own movements that take part of the shot (the rest move along it all, or not at all): the whip. */
function cameraMovesOf(layout: ShotLayout): { start: number; end: number }[] {
  return layout.whipStart === null ? [] : [{ start: layout.whipStart, end: layout.whipStart + WHIP_SECONDS }];
}

/**
 * Plans one shot.
 *
 * @param shot the shot as Reloop keeps it (missing fields take their defaults).
 * @param context the text of its line (what is said when the shot has no `dice`) and the speaking pace.
 * @returns the plan, to ask {@link poseAt} for each instant.
 */
export function planShot(shot: Shot, context: { text: string; wordsPerSecond: number }): ShotPlan {
  const resolved = resolveShot(shot, context.text);
  const walkMode = walkModeOf(resolved);
  const seated = resolved.postura === "sentado" && walkMode === "none";
  const props = propsOf(resolved, seated, walkMode);
  const whips = resolved.movimiento === "barrido" || resolved.transicion === "barrido";
  const covers = resolved.transicion === "mano_al_lente" || resolved.gesto === "mano_al_lente";
  const seconds = secondsOf(resolved, context.wordsPerSecond, whips, covers);

  let cameraBase: Vec3;
  let targetBase: Vec3;
  let up: Vec3 = [0, 1, 0];
  if (resolved.angulo === "sobre_hombro") {
    const head: Vec3 = [0, headHeightOf(seated), 0];
    cameraBase = add(head, OVER_THE_SHOULDER);
    targetBase = lookedAt(props, seated);
  } else {
    const frame = frameOf(resolved, seated, props);
    const direction = ANGLE_DIRECTIONS[resolved.angulo];
    targetBase = frame.center;
    cameraBase = add(frame.center, scale(direction, distanceFor(frame.height, BASE_FOV_DEGREES)));
    cameraBase = [cameraBase[0], Math.max(0.08, cameraBase[1]), cameraBase[2]];
    if (resolved.angulo === "cenital") up = [0, 0, 1];
  }
  const toPhone = subtract(cameraBase, [0, 0, 0]);
  const walkDirection = normalize([toPhone[0], 0, toPhone[2]]);
  const flatDirection: Vec3 = walkDirection[0] || walkDirection[2] ? walkDirection : [0, 0, 1];
  const phoneRight = normalize(cross(scale(flatDirection, -1), [0, 1, 0]));
  const subjectStart: Vec3 =
    walkMode === "in"
      ? scale(flatDirection, -WALK_IN_METERS)
      : walkMode === "follow"
        ? scale(flatDirection, -Math.min(FOLLOW_METERS_PER_SECOND * seconds, LONGEST_FOLLOW_METERS))
        : walkMode === "across"
          ? scale(phoneRight, -PAN_METERS)
          : [0, 0, 0];
  const zoomFov = fovFor(Math.tan(radians(BASE_FOV_DEGREES) / 2) * 2, ZOOM_CROP);
  const coverStart = covers ? seconds - COVER_SECONDS : null;
  const gestureStarts = resolved.gesto === "escribe" || resolved.plano === "detalle" ? 0 : seconds * 0.15;
  const gestureEnds = resolved.gesto === "escribe" ? seconds : (coverStart ?? seconds * 0.88);
  const layout: ShotLayout = {
    walkMode,
    seated,
    walkDirection: flatDirection,
    walkSeconds:
      walkMode === "in"
        ? Math.min(LONGEST_WALK_IN_SECONDS, seconds * 0.7)
        : walkMode === "across"
          ? seconds * 0.6
          : walkMode === "follow"
            ? seconds
            : 0,
    subjectStart,
    cameraBase,
    targetBase,
    up,
    zoom:
      resolved.movimiento === "acercamiento"
        ? { from: BASE_FOV_DEGREES, to: zoomFov }
        : resolved.movimiento === "alejamiento"
          ? { from: zoomFov, to: BASE_FOV_DEGREES }
          : { from: BASE_FOV_DEGREES, to: BASE_FOV_DEGREES },
    whipStart: whips ? seconds - WHIP_SECONDS : null,
    coverStart,
    shake: resolved.movimiento === "en_mano" ? 1 : resolved.movimiento === "sigue" ? 0.6 : 0,
    orbit: resolved.movimiento === "orbita",
    gesture:
      resolved.gesto === "ninguno" && !handsInDetail(resolved, props)
        ? null
        : { start: gestureStarts, end: gestureEnds },
    gesturePose: gesturePoseOf(resolved, seated, props),
    restingArms: restingArmsOf(seated, props),
  };
  const support = supportOf(resolved, seated, { position: cameraBase, target: targetBase, up });
  const plan: ShotPlan = {
    shot: resolved,
    seconds,
    support,
    stand: standOf(support, cameraBase, props.desk),
    props,
    baseFov: BASE_FOV_DEGREES,
    paths: { camera: [], aim: [], subject: [] },
    focus: { center: [0, 1, 0], radius: 2 },
    fastMoves: cameraMovesOf(layout).filter((move) => move.end - move.start < FAST_CAMERA_MOVE_SECONDS),
    layout,
  };
  return withPathsAndFocus(plan);
}

/** A point a little ahead of the phone, where its frame points: its path shows a pan or a whip. */
const aimOf = (pose: ShotPose): Vec3 =>
  add(pose.camera.position, scale(normalize(subtract(pose.camera.target, pose.camera.position)), 0.45));

/** Samples the shot for the paths the set draws and the sphere its view frames. */
function withPathsAndFocus(plan: ShotPlan): ShotPlan {
  const poses = Array.from({ length: SAMPLES + 1 }, (_, index) => poseAt(plan, (plan.seconds * index) / SAMPLES));
  const points = [
    ...poses.flatMap((pose) => [pose.camera.position, pose.subject.position, pose.subject.head]),
    ...(plan.props.screen ? [plan.props.screen.center] : []),
    ...(plan.props.desk ? [plan.props.desk.center] : []),
    ...(plan.props.alarmClock ? [plan.props.alarmClock.face] : []),
  ];
  const low = points.reduce<Vec3>(
    (min, point) => [Math.min(min[0], point[0]), Math.min(min[1], point[1]), Math.min(min[2], point[2])],
    points[0]!,
  );
  const high = points.reduce<Vec3>(
    (max, point) => [Math.max(max[0], point[0]), Math.max(max[1], point[1]), Math.max(max[2], point[2])],
    points[0]!,
  );
  const center = lerpVec(low, high, 0.5);
  return {
    ...plan,
    paths: {
      camera: poses.map((pose) => pose.camera.position),
      aim: poses.map(aimOf),
      subject: poses.map((pose) => pose.subject.position),
    },
    focus: { center, radius: Math.max(0.9, distanceBetween(low, high) / 2) },
  };
}

/** The handheld drift: a few slow waves, the same every time (no randomness: the viewer replays exactly). */
const shakeAt = (seconds: number, amount: number): Vec3 =>
  scale(
    [
      Math.sin(2 * Math.PI * 0.7 * seconds) + 0.6 * Math.sin(2 * Math.PI * 1.9 * seconds + 1),
      0.8 * (Math.sin(2 * Math.PI * 0.9 * seconds + 2) + 0.5 * Math.sin(2 * Math.PI * 2.3 * seconds)),
      0.5 * Math.sin(2 * Math.PI * 0.5 * seconds + 0.5),
    ],
    HANDHELD_SHAKE_METERS * amount,
  );

/** The shortest turn from one angle to another, `amount` of the way. */
function turnToward(from: number, to: number, amount: number): number {
  const difference = Math.atan2(Math.sin(to - from), Math.cos(to - from));
  return from + difference * amount;
}

const blendArms = (from: ArmPose, to: ArmPose, amount: number): ArmPose => ({
  raise: lerp(from.raise, to.raise, amount),
  spread: lerp(from.spread, to.spread, amount),
  elbow: lerp(from.elbow, to.elbow, amount),
});

/** Where the person is, how they walk and where they face. */
function subjectPlace(plan: ShotPlan, seconds: number): { position: Vec3; walk: number; stride: number; yaw: number } {
  const { layout } = plan;
  if (layout.walkMode === "none") return { position: [0, 0, 0], walk: 0, stride: 0, yaw: 0 };
  if (layout.walkMode === "follow") {
    const traveled = distanceBetween(layout.subjectStart, [0, 0, 0]) * (seconds / plan.seconds);
    return {
      position: add(layout.subjectStart, scale(layout.walkDirection, traveled)),
      walk: 1,
      stride: (traveled / STEP_METERS) * Math.PI,
      yaw: headingOf(layout.walkDirection),
    };
  }
  const progress = clamp(seconds / layout.walkSeconds, 0, 1);
  const covered = 1 - (1 - progress) * (1 - progress); // slows down to stop
  const length = distanceBetween(layout.subjectStart, [0, 0, 0]);
  const walkHeading = headingOf(subtract([0, 0, 0], layout.subjectStart));
  return {
    position: lerpVec(layout.subjectStart, [0, 0, 0], covered),
    walk: clamp((1 - progress) * 3, 0, 1),
    stride: ((length * covered) / STEP_METERS) * Math.PI,
    yaw: turnToward(walkHeading, 0, smoothstep(layout.walkSeconds - 0.3, layout.walkSeconds + 0.3, seconds)),
  };
}

/** Where the phone is and looks. */
function cameraAt(plan: ShotPlan, seconds: number, subjectPosition: Vec3): { camera: CameraPose; blur: number } {
  const { layout } = plan;
  let position = layout.cameraBase;
  let target = layout.targetBase;
  if (layout.walkMode === "follow") {
    position = add(position, subjectPosition);
    target = add(target, subjectPosition);
  } else if (layout.walkMode === "across") {
    target = add(target, subjectPosition);
  }
  if (layout.orbit) {
    const angle = radians(-ORBIT_DEGREES / 2 + ORBIT_DEGREES * smoothstep(0, plan.seconds, seconds));
    position = add(target, rotateY(subtract(position, target), angle));
  }
  if (layout.shake) {
    const shake = shakeAt(seconds, layout.shake);
    position = add(position, shake);
    target = add(target, scale(shake, 0.5));
  }
  let blur = 0;
  if (layout.whipStart !== null && seconds > layout.whipStart) {
    const progress = clamp((seconds - layout.whipStart) / WHIP_SECONDS, 0, 1);
    target = add(position, rotateY(subtract(target, position), radians(WHIP_DEGREES) * progress * progress));
    blur = Math.sin(Math.PI * progress);
  }
  return { camera: { position, target, up: layout.up }, blur };
}

/**
 * The shot at one instant.
 *
 * @param plan the shot's plan ({@link planShot}).
 * @param seconds from its start (outside 0 to its length, the nearest end).
 * @returns where the phone and the person are, the frame of the result and how covered or smeared it is.
 */
export function poseAt(plan: ShotPlan, seconds: number): ShotPose {
  const time = clamp(seconds, 0, plan.seconds);
  const { layout } = plan;
  const place = subjectPlace(plan, time);
  const { camera, blur } = cameraAt(plan, time, place.position);
  const phoneInBody = worldToBody(place.position, place.yaw, camera.position);

  const walkSwing = 0.3 * place.walk * Math.sin(place.stride);
  let rightArm: ArmPose = { ...layout.restingArms.right, raise: layout.restingArms.right.raise - walkSwing };
  let leftArm: ArmPose = { ...layout.restingArms.left, raise: layout.restingArms.left.raise + walkSwing };
  let gestureWeight = 0;
  const gestureArm = layout.gesture ? layout.gesturePose(time, phoneInBody) : null;
  if (layout.gesture && gestureArm) {
    const { start, end } = layout.gesture;
    const comingIn = start === 0 ? 1 : smoothstep(start, start + GESTURE_RAMP_SECONDS, time);
    const goingOut = end >= plan.seconds ? 1 : 1 - smoothstep(end - GESTURE_RAMP_SECONDS, end, time);
    gestureWeight = comingIn * goingOut;
    rightArm = blendArms(rightArm, gestureArm, gestureWeight);
    if (handsInDetail(plan.shot, plan.props) && plan.shot.gesto !== "escribe")
      leftArm = blendArms(leftArm, { ...HANDS_FRONT, spread: HANDS_FRONT.spread + 0.1 }, gestureWeight);
  }
  const bob = 0.02 * place.walk * Math.abs(Math.sin(place.stride));
  const lifted = add(place.position, [0, bob, 0]);
  // the person's left hand holds the phone all along, wherever it goes (its shake, a whip): on it (a selfie), or on a
  // selfie stick that goes from the hand to the phone
  let stick: ShotPose["stick"] = null;
  if (plan.support === "selfie")
    leftArm = reachToward("left", layout.seated, worldToBody(lifted, place.yaw, phoneGrip(camera)), 0);
  if (plan.support === "palo") {
    const tip = add(phoneGrip(camera), scale(phoneAxes(camera).forward, -0.01));
    const shoulder = shoulderOf("left", layout.seated);
    const towardPhone = normalize(subtract(worldToBody(lifted, place.yaw, tip), shoulder));
    leftArm = reachToward("left", layout.seated, add(shoulder, scale(towardPhone, STICK_HAND_FROM_SHOULDER)), 0);
    stick = { hand: bodyToWorld(lifted, place.yaw, armJoints("left", leftArm, layout.seated).hand), tip };
  }
  let lensCover = 0;
  if (layout.coverStart !== null) {
    const reach = smoothstep(layout.coverStart, layout.coverStart + COVER_SECONDS * 0.6, time);
    rightArm = blendArms(rightArm, reachToward("right", layout.seated, phoneInBody, 0.03), reach);
    lensCover = smoothstep(plan.seconds - LENS_DARK_SECONDS, plan.seconds, time);
  }

  const fingers =
    plan.shot.gesto === "cuenta_con_dedos" && layout.gesture && gestureWeight > 0.5
      ? 1 + (Math.floor((time - layout.gesture.start) / COUNT_SECONDS) % 5)
      : 0;
  return {
    camera,
    outputFov: lerp(layout.zoom.from, layout.zoom.to, smoothstep(plan.seconds * 0.1, plan.seconds * 0.9, time)),
    blur,
    lensCover,
    subject: {
      position: place.position,
      yaw: place.yaw,
      seated: layout.seated,
      walk: place.walk,
      stride: place.stride,
      rightArm,
      leftArm,
      head: bodyToWorld(lifted, place.yaw, [0, headHeightOf(layout.seated), 0]),
      rightHand: bodyToWorld(lifted, place.yaw, armJoints("right", rightArm, layout.seated).hand),
      leftHand: bodyToWorld(lifted, place.yaw, armJoints("left", leftArm, layout.seated).hand),
      holding: plan.shot.gesto === "muestra_objeto",
      fingers,
    },
    holder: plan.support === "mano" ? holderOf(camera) : null,
    stick,
  };
}

/** The phone's own axes at one instant: where it looks, its right and its up (square to the look). */
function phoneAxes(camera: CameraPose): { forward: Vec3; right: Vec3; up: Vec3 } {
  const forward = normalize(subtract(camera.target, camera.position));
  const right = normalize(cross(forward, camera.up));
  return { forward, right, up: cross(right, forward) };
}

/**
 * How much of the result's height something of `size` meters at `point` fills (1: the whole frame), for the zoom of
 * that instant. Behind the phone, 0.
 */
export function frameShare(pose: ShotPose, point: Vec3, size: number): number {
  const forward = normalize(subtract(pose.camera.target, pose.camera.position));
  const depth = dot(subtract(point, pose.camera.position), forward);
  if (depth <= 0) return 0;
  return size / (2 * depth * Math.tan(radians(pose.outputFov) / 2));
}

/** The same across: how much of the result's width (9:16) something of `size` meters at `point` takes. */
export function frameWidthShare(pose: ShotPose, point: Vec3, size: number): number {
  return frameShare(pose, point, size) / REEL_ASPECT;
}

/**
 * Where a point falls in the height of the result: 1 at its top edge, 0 in the middle, -1 at its bottom edge (beyond
 * them, out of the frame).
 */
export function frameHeightOf(pose: ShotPose, point: Vec3): number {
  const { forward, up } = phoneAxes(pose.camera);
  const offset = subtract(point, pose.camera.position);
  const depth = dot(offset, forward);
  return dot(offset, up) / (depth * Math.tan(radians(pose.outputFov) / 2));
}
