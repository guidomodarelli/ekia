/**
 * The places of the camera viewer and their furniture, as `reloop/blender/diorama.py` makes them and Reloop serves them
 * (`web/public/models/`, fixed names): each place is a modern, minimal room with its light baked in one texture
 * (`place-<lugar>.glb`), and the furniture (`furniture.glb`) is one node per piece, also baked, that the viewer puts
 * where the engine says (`plan.props`). Without Three.js: the page asks which places its shots use before it loads the
 * 3D (`load-camera-stage.ts` loads them, with `place-models.ts`).
 *
 * Which place a shot happens in: a desk is the study; an armchair, or a `lugar` that names the living room, the
 * living; a `lugar` that names a desk or an office, the study; anything else (standing, walking) the open room.
 */
import type { AlarmClockPose, ResolvedShot, StageProps } from "../shot-plan.ts";

/** The places, as `diorama.py` names them. */
export const PLACES = ["living", "estudio", "abierto"] as const;
export type Place = (typeof PLACES)[number];

/** Where Reloop serves a place. */
export const placeModelPath = (place: Place) => `/models/place-${place}.glb`;
/** Where Reloop serves the furniture. */
export const FURNITURE_MODEL_PATH = "/models/furniture.glb";
/**
 * The furniture's nodes, each with its origin where the engine puts the piece: the seats on the floor under the
 * person's hips, the desk at the middle of its top, the notebook at its center, the laptop's and the standing
 * screen's at their display's center (facing +Z, turned by the plan's `yaw`), the screen's pole on the floor (one
 * meter tall: the code stretches it up to the screen).
 */
export const FURNITURE_NODES = {
  armchair: "furniture-armchair",
  chair: "furniture-chair",
  desk: "furniture-desk",
  notebook: "furniture-notebook",
  laptop: "furniture-laptop",
  screen: "furniture-screen",
  screenPole: "furniture-screen-pole",
} as const;

/**
 * The realistic props (`reloop/blender/simready.py`, from NVIDIA's SimReady assets, CC BY 4.0: `models/CREDITS.md`),
 * each in a file of its own that loads only when a shot has it: one node per pose (`<node>-<pose>`, its origin where it
 * touches the desk, put by the code where the engine says), with its mesh and its face's empty node
 * (`<node>-<pose>-face`).
 */
export const PROP_MODELS = {
  alarmClock: { path: "/models/prop-clock.glb", node: "prop-clock", poses: ["standing", "lying"] },
} as const satisfies Record<string, { path: string; node: string; poses: readonly AlarmClockPose[] }>;
export type PropName = keyof typeof PROP_MODELS;

/** A prop's node for a pose, and its face's. */
export const propNode = (prop: PropName, pose: AlarmClockPose) => `${PROP_MODELS[prop].node}-${pose}`;
export const propFaceNode = (prop: PropName, pose: AlarmClockPose) => `${propNode(prop, pose)}-face`;

/**
 * The realistic props a shot shows (its file loads with the viewer only when some shot has it).
 *
 * @param plan the shot's plan.
 * @returns their names.
 */
export function propsOfPlan(plan: { props: StageProps }): PropName[] {
  return plan.props.alarmClock ? ["alarmClock"] : [];
}

/** The lowercase text without accents. */
const plainWords = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

/**
 * The place a shot happens in.
 *
 * @param plan the shot's plan: its props and its `lugar`.
 * @returns its place.
 */
export function placeOf(plan: { props: StageProps; shot: Pick<ResolvedShot, "lugar"> }): Place {
  if (plan.props.desk) return "estudio";
  if (plan.props.seat?.kind === "sillon") return "living";
  const words = plainWords(plan.shot.lugar);
  if (["living", "sillon", "sofa", "sala"].some((word) => words.includes(word))) return "living";
  if (["escritorio", "oficina", "estudio", "compu"].some((word) => words.includes(word))) return "estudio";
  return "abierto";
}
