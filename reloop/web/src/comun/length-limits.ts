/**
 * How long a text may be and how its refusal says it, in one place for the server (`withinLimit` in
 * `server/storage/document-text.ts`) and for the few boxes that must answer before sending anything: a new video's
 * title, and the text written on a video's frame or on a slide, which goes with a comment that is still being written. `tools/text_limits.py` says
 * the same words for the tools.
 */

/** A video's title. «Nuevo video» checks it before recording, not once the video is made. */
export const MAX_VIDEO_TITLE_LENGTH = 200;
/** How its refusal names it. */
export const VIDEO_TITLE_FIELD = "El título";

/** The text written on a frame or on a slide, with a comment's drawing. */
export const MAX_DRAWN_TEXT_LENGTH = 200;
/** How its refusal names it. */
export const DRAWN_TEXT_FIELD = "El texto escrito sobre la imagen";

/**
 * Why a text does not go, or `null` when it fits.
 *
 * @param text the text as it would be saved.
 * @param max how much goes.
 * @param field how the message names it, with its place («El episodio 2: el tema»).
 * @param length how long it is: JavaScript's own length (UTF-16 units, an emoji is two or more) unless said otherwise.
 */
export const tooLong = (text: string, max: number, field: string, length = text.length): string | null =>
  length > max ? `${field} tiene ${length} caracteres y se admiten hasta ${max}: acortá el texto` : null;

/** Where a project's raw video is on the computer. The dialog checks it before uploading anything. */
export const MAX_RAW_VIDEO_PATH_LENGTH = 300;
/** How its refusal names it. */
export const RAW_VIDEO_PATH_FIELD = "La ubicación de la grabación";
