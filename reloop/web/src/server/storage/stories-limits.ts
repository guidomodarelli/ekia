/**
 * What a story (Historias) may hold, and the lists its fields take. Only data here, no server code: the page imports it
 * (the fields' `maxLength`, what the file picker asks for, the menus) without pulling the server, as `series-limits.ts`
 * and `recording-limits.ts` do. `tools/stories.py` keeps the same numbers and lists (a test compares them).
 */
export const MAX_STORY_TITLE_LENGTH = 160;
/** Why it may work. */
export const MAX_STORY_WHY_LENGTH = 600;
/** Screens of a story: the server takes up to {@link MAX_STORY_FRAMES}; {@link RECOMMENDED_FRAMES} is only a tip (the tool warns, the server does not refuse). */
export const MAX_STORY_FRAMES = 10;
export const RECOMMENDED_FRAMES = { min: 3, max: 5 } as const;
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

/** What the story is for → how the page says it. */
export const STORY_PURPOSES = { connect: "Acercar", show: "Mostrar", sell: "Vender" } as const;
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
