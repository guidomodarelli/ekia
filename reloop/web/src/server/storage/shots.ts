/**
 * How to record each line of a script (Guido, 30/11/2026): the «tomas» Claude writes with `tools/preproduction.py`
 * (the same lists, `SHOT_VALUES` there) and the camera viewer of Guiones shows. Each line, the hook, each extra hook
 * and the final question may carry a list of shots; each shot says what part of the line goes in it and how to film
 * it. The documents of Guiones stay in Spanish (AGENTS.md, «Datos guardados y su esquema»), so these names do too.
 *
 * Only data here, no server code: the app imports the types (and could import the lists) without pulling the server.
 */

/** The values of each field of a shot that has a list. */
export const SHOT_VALUES = {
  /** How much of the person (or what) the frame shows. */
  plano: ["general", "medio", "medio_corto", "primer_plano", "detalle", "pantalla"],
  /** Where the phone looks from. */
  angulo: ["frontal", "tres_cuartos", "perfil", "picado", "contrapicado", "cenital", "sobre_hombro"],
  /**
   * What the camera (or the framing) does: `acercamiento`/`alejamiento` are a zoom in the edit (the phone does not
   * move), `camina_hacia_camara` the person walks in while the phone stays, `sigue` the phone goes with the person,
   * `barrido` a fast whip of the phone (a transition), `en_mano` handheld drift, `orbita` around the person.
   */
  movimiento: [
    "fija",
    "acercamiento",
    "alejamiento",
    "camina_hacia_camara",
    "sigue",
    "paneo",
    "barrido",
    "en_mano",
    "orbita",
  ],
  postura: ["de_pie", "sentado", "caminando"],
  gesto: ["ninguno", "levanta_mano", "senala", "mano_al_lente", "muestra_objeto", "escribe", "cuenta_con_dedos"],
  /** How this shot passes to the next one. */
  transicion: ["corte", "mano_al_lente", "barrido", "ninguna"],
} as const;

/** The fields of a shot that take a value of {@link SHOT_VALUES}. */
export type ShotChoiceField = keyof typeof SHOT_VALUES;
export type ShotFraming = (typeof SHOT_VALUES.plano)[number];
export type ShotAngle = (typeof SHOT_VALUES.angulo)[number];
export type ShotMovement = (typeof SHOT_VALUES.movimiento)[number];
export type ShotPosture = (typeof SHOT_VALUES.postura)[number];
export type ShotGesture = (typeof SHOT_VALUES.gesto)[number];
export type ShotTransition = (typeof SHOT_VALUES.transicion)[number];

/** The free-text fields of a shot and how long each one can be. */
export const SHOT_TEXT_LIMITS = {
  /** The viewer times the entire spoken fragment, so it has no character limit. */
  dice: undefined,
  /** Where (sillón, escritorio, otra pared). */
  lugar: 60,
  /** What the person does (tira el expediente sobre la mesa). */
  accion: 200,
} as const;

/** The free-text fields of a shot. */
export type ShotTextField = keyof typeof SHOT_TEXT_LIMITS;

/** Shots of one line, at most (a hook usually has 2 to 4, a line 1). */
export const MAX_SHOTS = 6;

/**
 * One shot as Reloop keeps it: only the fields that were sent (the viewer fills the missing ones with sensible defaults,
 * nothing is invented in what is saved).
 */
export interface Shot {
  dice?: string;
  plano?: ShotFraming;
  angulo?: ShotAngle;
  movimiento?: ShotMovement;
  postura?: ShotPosture;
  gesto?: ShotGesture;
  transicion?: ShotTransition;
  lugar?: string;
  accion?: string;
}
