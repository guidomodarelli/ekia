/**
 * What a story (Historias) may hold, and the lists its fields take. Only data here, no server code: the page imports it
 * (what the request for Claude says, what the file picker asks for, the menus) without pulling the server, as `series-limits.ts`
 * and `recording-limits.ts` do. `tools/stories.py` keeps the same numbers and lists (a test compares them).
 */
export const MAX_STORY_TITLE_LENGTH = 160;
/** Why it may work. */
export const MAX_STORY_WHY_LENGTH = 600;
/** Screens of a story: the most the server takes. */
export const MAX_STORY_FRAMES = 10;
/**
 * How many screens work best: {@link RECOMMENDED_FRAMES}, or the kind's own when {@link RECOMMENDED_FRAMES_BY_KIND} has
 * one. Only a tip (the tool warns, the server does not refuse).
 */
export const RECOMMENDED_FRAMES = { min: 3, max: 5 } as const;
export const RECOMMENDED_FRAMES_BY_KIND = { strategic_qa: { min: 5, max: 7 } } as const;
/** What is seen on a screen (a photo, a video, a screen) and the text written on it. */
export const MAX_FRAME_VISUAL_LENGTH = 300;
export const MAX_FRAME_TEXT_LENGTH = 400;
/** The sticker's question, word or button text, and each option of a poll (the app itself keeps them short). */
export const MAX_STICKER_PROMPT_LENGTH = 120;
export const MAX_STICKER_OPTION_LENGTH = 40;
export const MIN_POLL_OPTIONS = 2;
export const MAX_POLL_OPTIONS = 4;
/** What the person learned. */
export const MAX_FEEDBACK_NOTE_LENGTH = 1000;
export const MAX_FEEDBACK_REPLIES = 1_000_000;

const MEGABYTE = 1024 * 1024;
export const MAX_STORY_IMAGE_BYTES = 20 * MEGABYTE;
export const MAX_STORY_VIDEO_BYTES = 100 * MEGABYTE;
export const MAX_STORY_FILE_NAME_LENGTH = 120;

/**
 * What a screen's file can be (the type the server finds in the file's own first bytes, never the one the sender says →
 * the extensions it may have). Nothing a browser could run: no HTML, no SVG.
 */
export const STORY_FILE_TYPES = {
  "image/png": ["png"],
  "image/jpeg": ["jpg", "jpeg"],
  "image/webp": ["webp"],
  "video/mp4": ["mp4"],
  "video/quicktime": ["mov"],
} as const;
export type StoryFileType = keyof typeof STORY_FILE_TYPES;

/** The group a story belongs to (what it is for) → how the page says it, in the order the page lists the groups. */
export const STORY_PURPOSES = { brand: "De marca", show: "Vender sin vender", sell: "De venta" } as const;
export type StoryPurpose = keyof typeof STORY_PURPOSES;
/** What each group is for, in one line (under its heading). */
export const STORY_PURPOSE_HINTS: Record<StoryPurpose, string> = {
  brand: "Crean confianza: que te conozcan, sin pedir nada.",
  show: "Muestran que lo que ofrecés funciona, sin un pedido directo.",
  sell: "Llevan a una acción: contratar, escribir, descargar.",
};
/**
 * The kinds of story, each in one group (`purpose`): how the page says it, what it is in a few words, and whether it
 * only goes when it really happened (a real story, a real client, a real result: nothing is made up).
 */
export const STORY_KINDS = {
  behind_scenes: { purpose: "brand", label: "Detrás de escena", hint: "lo que nadie ve de tu trabajo" },
  daily_life: { purpose: "brand", label: "Tu día a día", hint: "rutinas y gustos" },
  personal_story: {
    purpose: "brand",
    label: "Historia personal",
    hint: "un error, un cambio, un aprendizaje",
    onlyIfItHappened: true,
  },
  opinion: { purpose: "brand", label: "Opiniones y valores", hint: "cómo pensás" },
  life_result: {
    purpose: "show",
    label: "El resultado en tu día",
    hint: "se ve que lo que ofrecés funciona",
    onlyIfItHappened: true,
  },
  new_client: { purpose: "show", label: "Cliente nuevo", hint: "alguien nuevo se suma", onlyIfItHappened: true },
  client_win: { purpose: "show", label: "Logro de un cliente", hint: "lo que consiguió", onlyIfItHappened: true },
  service_review: {
    purpose: "show",
    label: "Opinión sobre tu servicio",
    hint: "lo que dicen de lo que hacés",
    onlyIfItHappened: true,
  },
  testimonial: {
    purpose: "sell",
    label: "Testimonio",
    hint: "una persona cuenta lo que vivió",
    onlyIfItHappened: true,
  },
  method: { purpose: "sell", label: "Tu método", hint: "por qué funciona y qué creencia da vuelta" },
  own_result: { purpose: "sell", label: "Resultado propio", hint: "lo que lograste vos", onlyIfItHappened: true },
  tutorial: { purpose: "sell", label: "Tutorial corto", hint: "algo útil en el momento" },
  free_resource: { purpose: "sell", label: "Recurso gratis", hint: "algo para llevarse" },
  direct_offer: { purpose: "sell", label: "Oferta directa", hint: "si querés esto, hacé esto" },
  strategic_qa: {
    purpose: "sell",
    label: "Preguntas y respuestas",
    hint: `responde dudas y objeciones (conviene de ${RECOMMENDED_FRAMES_BY_KIND.strategic_qa.min} a ${RECOMMENDED_FRAMES_BY_KIND.strategic_qa.max})`,
  },
  launch: { purpose: "sell", label: "Lanzamiento", hint: "genera expectativa" },
} as const satisfies Record<string, { purpose: StoryPurpose; label: string; hint: string; onlyIfItHappened?: true }>;
export type StoryKind = keyof typeof STORY_KINDS;

/**
 * The kinds of a group, in order.
 *
 * @param purpose a key of {@link STORY_PURPOSES}, or "" (no group: no kinds).
 * @returns the kinds' keys.
 */
export const kindsOfPurpose = (purpose: string): StoryKind[] =>
  (Object.keys(STORY_KINDS) as StoryKind[]).filter((kind) => STORY_KINDS[kind].purpose === purpose);
/** Where the story is → how the page says it. */
export const STORY_STATUSES = {
  idea: "Idea",
  ready: "Lista para publicar",
  published: "Publicada",
  discarded: "Descartada",
} as const;
/** The stickers a screen may carry → how the page says them. */
export const STICKER_TYPES = {
  none: "Sin sticker",
  poll: "Encuesta",
  question: "Caja de preguntas",
  reply: "Que respondan la historia",
  link: "Enlace",
} as const;
