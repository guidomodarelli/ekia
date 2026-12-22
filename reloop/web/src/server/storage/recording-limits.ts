/**
 * How much «Para grabar» and «Recursos para compartir» of a script may hold, and which files the resources accept. Only
 * data here, no server code: the page imports it (how many things a list takes, what the file picker asks for) without pulling
 * the server, as `series-limits.ts` and `script-intent.ts` do. `tools/preproduction.py` keeps the same numbers and
 * types (`tests/recording-parity.test.ts` compares them).
 */
/** The hooks the page numbers (G1 is the chosen one, G2 and G3 the extra ones for Trial Reels). */
export const MAX_HOOK_NUMBER = 3;
/** What to prepare and what order to record in: items of each list, and the length of an item. */
export const MAX_RECORDING_LIST_ITEMS = 12;
export const MAX_RECORDING_ITEM_LENGTH = 200;
/** Why that hook is recommended. */
export const MAX_RECORDING_REASON_LENGTH = 400;
/** The message that goes with the files and the question that follows when they answer. */
export const MAX_SHARE_MESSAGE_LENGTH = 1000;
export const MAX_FOLLOW_UP_QUESTION_LENGTH = 300;

/** Files a script's resources keep, how much each one weighs and the length of its name. */
export const MAX_RESOURCE_FILES = 6;
export const MAX_RESOURCE_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_RESOURCE_FILE_NAME_LENGTH = 120;
/**
 * What can be shared (the type the server finds in the file's own first bytes, never the one the sender says → the
 * extensions it may have). Nothing a browser could run: no HTML, no SVG.
 */
export const RESOURCE_FILE_TYPES = {
  "image/png": ["png"],
  "image/jpeg": ["jpg", "jpeg"],
  "image/webp": ["webp"],
  "image/gif": ["gif"],
  "application/pdf": ["pdf"],
} as const;
