/**
 * What the camera viewer says of a shot, in Spanish: how to record it (one or a few sentences, in the voice of the
 * page: «Entrá caminando hacia la cámara desde unos 3 pasos y frená en plano medio»), and its details, one by one
 * (framing, angle, movement, posture, gesture, place, action). Every value of the lists has its words (the `Record`s
 * fail to compile when a value is added to `server/storage/shots.ts` without them).
 */
import type {
  ShotAngle,
  ShotFraming,
  ShotGesture,
  ShotMovement,
  ShotPosture,
  ShotTransition,
} from "../../../../server/storage/shots.ts";
import type { PhoneStand, ResolvedShot, ShotPlan } from "./shot-plan.ts";

/** The framing's name, as said in a sentence («frená en plano medio»). */
const FRAMING_NAMES: Record<ShotFraming, string> = {
  general: "plano general",
  medio: "plano medio",
  medio_corto: "plano medio corto",
  primer_plano: "primer plano",
  detalle: "plano detalle",
  pantalla: "pantalla",
};

/** What each framing shows. */
const FRAMING_HINTS: Record<ShotFraming, string> = {
  general: "de cuerpo entero",
  medio: "de la cintura para arriba",
  medio_corto: "del pecho para arriba",
  primer_plano: "la cara y los hombros",
  detalle: "las manos o el objeto",
  pantalla: "la pantalla del celu o de la compu",
};

const ANGLE_NAMES: Record<ShotAngle, string> = {
  frontal: "de frente",
  tres_cuartos: "de tres cuartos",
  perfil: "de perfil",
  picado: "desde arriba (picado)",
  contrapicado: "desde abajo (contrapicado)",
  cenital: "desde arriba, mirando para abajo (cenital)",
  sobre_hombro: "por encima del hombro",
};

const MOVEMENT_NAMES: Record<ShotMovement, string> = {
  fija: "fija",
  acercamiento: "acercamiento",
  alejamiento: "alejamiento",
  camina_hacia_camara: "caminás hacia la cámara",
  sigue: "el celu te sigue",
  paneo: "paneo",
  barrido: "barrido",
  en_mano: "en la mano",
  orbita: "órbita",
};

const POSTURE_NAMES: Record<ShotPosture, string> = { de_pie: "De pie", sentado: "Sentado", caminando: "Caminando" };

const GESTURE_SENTENCES: Record<ShotGesture, string> = {
  ninguno: "",
  levanta_mano: "Levantá la mano.",
  senala: "Señalá a la cámara.",
  mano_al_lente: "Al final, tapá el lente con la mano.",
  muestra_objeto: "Mostrale el objeto a la cámara.",
  escribe: "Escribí mientras hablás.",
  cuenta_con_dedos: "Contá con los dedos.",
};

const TRANSITION_SENTENCES: Record<ShotTransition, string> = {
  corte: "",
  ninguna: "",
  mano_al_lente: "Para pasar a la próxima, tapá el lente con la mano.",
  barrido: "Para pasar a la próxima, girá el celu rápido hacia un costado (barrido).",
};

/** «, de tres cuartos» when it is not from the front (the default, not worth saying in every sentence). */
const unlessFrontal = (shot: ResolvedShot) => (shot.angulo === "frontal" ? "" : `, ${ANGLE_NAMES[shot.angulo]}`);

/**
 * How the person holds the phone in a handheld shot: in the left hand with the arm stretched (the engine decides it
 * when the phone is within reach), or on a selfie stick in that hand. Guido records alone.
 */
const HELD_BY = {
  selfie: "Celu en tu mano izquierda, con el brazo estirado como en una selfie",
  palo: "Celu en un palo de selfie, en tu mano izquierda",
} as const;
/** Orbiting and following: what one person alone cannot do. */
const NEEDS_SOMEONE = "hace falta alguien que lleve el celu, o un gimbal";

/** What the phone stands on when it is still, at the start of a sentence. */
const STANDING_ON: Record<PhoneStand["kind"], string> = {
  tripode: "Celu fijo en el trípode",
  brazo: "Celu fijo arriba de la mesa, en un soporte con brazo o una pinza en el borde",
};

/** What the phone and the person do: the first sentence (or two) of the instruction. */
function movementSentence(plan: InstructionPlan): string {
  const { shot } = plan;
  const held = HELD_BY[plan.support === "selfie" ? "selfie" : "palo"];
  const still = STANDING_ON[plan.stand?.kind ?? "tripode"];
  const framing = FRAMING_NAMES[shot.plano];
  const angle = ANGLE_NAMES[shot.angulo];
  const editZoom =
    shot.movimiento === "acercamiento" || shot.movimiento === "alejamiento"
      ? `el ${shot.movimiento} lo hacés en la edición, sin mover el celu`
      : "";
  if (shot.plano === "pantalla")
    return [
      shot.angulo === "sobre_hombro"
        ? "Grabá por encima de tu hombro, mirando la pantalla: que se vea lo que hacés."
        : "Grabá la pantalla del celu o de la compu (o una captura): en el reel va a pantalla completa.",
      editZoom ? `${editZoom.charAt(0).toUpperCase()}${editZoom.slice(1)}.` : "",
    ]
      .filter(Boolean)
      .join(" ");
  if (shot.angulo === "sobre_hombro" && shot.movimiento !== "camina_hacia_camara")
    return `Celu detrás tuyo, por encima de tu hombro, mirando lo que mirás, en ${framing}${editZoom ? `: ${editZoom}` : ""}.`;
  switch (shot.movimiento) {
    case "fija":
      return `${still}, en ${framing}, ${angle}.`;
    case "acercamiento":
    case "alejamiento":
      return `${still}, en ${framing}, ${angle}: ${editZoom}.`;
    case "camina_hacia_camara":
      return `Entrá caminando hacia la cámara desde unos 3 pasos y frená en ${framing}. El celu queda quieto en el trípode${unlessFrontal(shot)}.`;
    case "sigue":
      return `Caminá mientras hablás y que el celu te acompañe a la misma distancia (${NEEDS_SOMEONE}), en ${framing}${unlessFrontal(shot)}.`;
    case "paneo":
      return `Entrá desde el costado: el celu, en el trípode, gira siguiéndote hasta dejarte en ${framing}.`;
    case "barrido":
      return `${held}, en ${framing}, ${angle}. Al final, giralo rápido hacia un costado: ese barrido es el pase a la próxima toma.`;
    case "en_mano":
      return `${held}, en ${framing}, ${angle}: un poco de movimiento está bien.`;
    case "orbita":
      return `El celu gira alrededor tuyo mientras hablás (media vuelta; ${NEEDS_SOMEONE}), en ${framing}.`;
  }
}

/** What the instruction needs of a shot's plan: its fields and what holds the phone. */
type InstructionPlan = Pick<ShotPlan, "shot" | "support" | "stand">;

/**
 * How to record a shot, in a few sentences: what holds the phone and what it and the person do, the gesture and how to
 * pass to the next one.
 *
 * @param plan the shot's plan ({@link planShot}): its fields with their defaults and what holds the phone.
 * @returns the instruction.
 */
export function shotInstruction(plan: InstructionPlan): string {
  const { shot } = plan;
  const gesture = GESTURE_SENTENCES[shot.gesto];
  const transition =
    shot.movimiento === "barrido" && shot.transicion === "barrido" ? "" : TRANSITION_SENTENCES[shot.transicion];
  const coversTwice = shot.gesto === "mano_al_lente" && shot.transicion === "mano_al_lente";
  return [movementSentence(plan), coversTwice ? "" : gesture, transition].filter(Boolean).join(" ");
}

/** One thing a shot says («Plano», «Plano medio: de la cintura para arriba»). */
export interface ShotDetail {
  name: string;
  value: string;
}

/** «sillón» → «Sillón». */
const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * Everything a shot says, one by one, under its instruction: the viewer is the only place where the page shows it.
 *
 * @param shot the shot with its defaults.
 * @returns its details (the gesture, the place and the action only when it has them).
 */
export function shotDetails(shot: ResolvedShot): ShotDetail[] {
  return [
    { name: "Plano", value: `${FRAMING_NAMES[shot.plano]}: ${FRAMING_HINTS[shot.plano]}` },
    { name: "Ángulo", value: ANGLE_NAMES[shot.angulo] },
    { name: "Movimiento", value: MOVEMENT_NAMES[shot.movimiento] },
    { name: "Postura", value: POSTURE_NAMES[shot.postura] },
    { name: "Gesto", value: GESTURE_SENTENCES[shot.gesto].replace(/\.$/, "") },
    { name: "Lugar", value: shot.lugar.trim() },
    { name: "Acción", value: shot.accion.trim() },
  ]
    .filter((detail) => detail.value)
    .map(({ name, value }) => ({ name, value: capitalized(value) }));
}
