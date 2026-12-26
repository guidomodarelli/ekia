/** Script and resource limits shared by the editor and the API. */
export const MAX_HOOK_NUMBER = 3;
/** El cierre elegido se guarda aparte en `cierre`. */
export const MAX_EXTRA_CLOSINGS = 2;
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
