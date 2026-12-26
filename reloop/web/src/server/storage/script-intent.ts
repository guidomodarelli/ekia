/**
 * What a video is for and how it is built (Guido, 07/12/2026): three separate decisions of a script, each in its own
 * field of the script's JSON (in Spanish, as every Guiones one). Not to be mixed:
 *
 * - `intencion`: what the video does to whoever watches it. One per video.
 * - `forma` (shown as «Formato»): how it is built. Any format goes with any intention.
 * - `pedido.tipo`: what the viewer is asked at the end (one only); it decides the closing line (`cierre`).
 *
 * «Alcance», «seguidores» and the like are results wanted for the account, not intentions; «contar un caso» and «paso
 * a paso» are formats. `tools/preproduction.py` keeps the same lists (`INTENTS`, `SHAPES`, `REQUEST_TYPES`: a test
 * compares them); the page imports these ones.
 *
 * Only data here, no server code: the app imports the lists without pulling the server (as `shots.ts`).
 */

/** The intentions (value → what the person reads). */
export const SCRIPT_INTENTS = {
  educar: "Enseñar",
  inspirar: "Inspirar",
  entretener: "Entretener",
  vender: "Vender",
} as const;

/** The formats (value → what the person reads). `caso` is a real result with its proof; `historia` is a story with conflict and a turn. */
export const SCRIPT_SHAPES = {
  pasos: "Paso a paso",
  lista: "Lista",
  demo: "Demostración",
  comparacion: "Comparación",
  mito: "Mito o verdad",
  error: "Error común",
  objecion: "Responder una objeción",
  oferta: "Oferta",
  caso: "Caso real",
  antes_despues: "Antes y después",
  historia: "Historia",
  comentario: "Respondo un comentario",
  sketch: "Sketch",
  reto: "Reto",
  diario: "Día X de…",
  error_propio: "Mi error más grande",
  dia_en_mi_vida: "Un día en mi vida",
  aprendizajes: "Lo que aprendí",
  expectativa_realidad: "Expectativa vs. realidad",
  haria_diferente: "Qué haría diferente",
  tip: "Tip rápido",
  que_hago: "Qué hago",
  texto_corto: "Texto corto sin voz",
} as const;

/** What the viewer is asked at the end (value → what the person reads). */
export const SCRIPT_REQUEST_TYPES = {
  pregunta: "Pregunta para comentar",
  guardar: "Que lo guarde",
  compartir: "Que lo mande",
  comenta: "Que comente una palabra clave",
  mensaje: "Que escriba por privado",
  seguime: "Que siga la cuenta",
  enlace: "Que entre al link",
  ninguno: "Sin pedido",
} as const;

export type ScriptIntent = keyof typeof SCRIPT_INTENTS;
export type ScriptShape = keyof typeof SCRIPT_SHAPES;
export type ScriptRequestType = keyof typeof SCRIPT_REQUEST_TYPES;

/** What each intention suggests (it only guides, nothing is required): its formats and its requests. */
export const SUGGESTED_BY_INTENT: Record<
  ScriptIntent,
  { shapes: readonly ScriptShape[]; requests: readonly ScriptRequestType[] }
> = {
  educar: {
    shapes: ["pasos", "lista", "demo", "mito", "error", "tip", "aprendizajes", "haria_diferente", "texto_corto"],
    requests: ["guardar", "pregunta"],
  },
  inspirar: {
    shapes: [
      "caso",
      "antes_despues",
      "historia",
      "diario",
      "error_propio",
      "aprendizajes",
      "haria_diferente",
      "dia_en_mi_vida",
      "texto_corto",
    ],
    requests: ["ninguno", "compartir"],
  },
  entretener: {
    shapes: ["sketch", "reto", "comparacion", "expectativa_realidad", "dia_en_mi_vida"],
    requests: ["ninguno"],
  },
  vender: {
    shapes: ["comparacion", "objecion", "demo", "oferta", "caso", "que_hago", "antes_despues"],
    requests: ["mensaje", "comenta", "enlace"],
  },
};
