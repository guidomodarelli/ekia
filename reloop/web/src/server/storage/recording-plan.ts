/**
 * «Para grabar» of a script (`para_grabar`): which hook to record and why, what to prepare before and in which order to
 * record. Claude writes it with `tools/preproduction.py save` and the person corrects it on the page. Plain text (the
 * page shows it as text; no marks), each field keeps what the script had when it is absent.
 */
import { fail, isPlainObject } from "../http.ts";
import {
  MAX_HOOK_NUMBER,
  MAX_RECORDING_ITEM_LENGTH,
  MAX_RECORDING_LIST_ITEMS,
  MAX_RECORDING_REASON_LENGTH,
} from "./recording-limits.ts";

/** The hook the page shows as G1, G2 or G3. */
export type HookNumber = 1 | 2 | 3;

/** What to know before recording (`para_grabar`). */
export interface RecordingPlan {
  /** The recommended hook, by the position the page shows it in (G1 the chosen one), or null when none is recommended. */
  gancho: HookNumber | null;
  /** Why that hook. */
  porque: string;
  /** What to have ready: clothes, objects, printed pages, light. */
  preparar: string[];
  /** In which order to record, to change and move the camera as little as possible. */
  orden: string[];
}

/** What a save sends of «Para grabar» (each field optional: what is absent stays as it was). */
export type RecordingPlanEdit = { [Field in keyof RecordingPlan]?: RecordingPlan[Field] | null };

/** A script with nothing in «Para grabar» (what one saved before it has). */
export const EMPTY_RECORDING_PLAN: RecordingPlan = { gancho: null, porque: "", preparar: [], orden: [] };

/** «Un   texto\n largo» → «Un texto largo», cut at `max`. */
export const oneLineText = (text: string, max: number): string => text.replace(/\s+/g, " ").trim().slice(0, max);

/**
 * A longer plain text: lines and blank lines stay, the spaces inside a line collapse.
 *
 * @param text what came.
 * @param max where it is cut.
 */
export const paragraphText = (text: string, max: number): string =>
  text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, max);

/** A value as an error shows it: text as is, anything else as JSON, cut at 40. */
const shown = (sent: unknown): string =>
  (typeof sent === "string" ? sent : (JSON.stringify(sent) ?? String(sent))).slice(0, 40);

/**
 * A text field: absent keeps `previous`, `null` empties it.
 *
 * @param sent what came.
 * @param field its name, for the error («para_grabar.porque»).
 * @param previous what the script had.
 * @param clean how the text is cleaned and cut.
 * @throws a 400 when it is neither text nor `null`.
 */
export function textField(sent: unknown, field: string, previous: string, clean: (text: string) => string): string {
  if (sent === undefined) return previous;
  if (sent === null) return "";
  if (typeof sent !== "string") fail(400, `«${field}» tiene que ser un texto`);
  return clean(sent);
}

/** The list of a field: absent keeps `previous`, `null` empties it. @throws a 400 for what is not a list of texts or has too many. */
function listField(sent: unknown, field: string, previous: string[]): string[] {
  if (sent === undefined) return previous;
  if (sent === null) return [];
  if (!Array.isArray(sent) || sent.some((item) => typeof item !== "string"))
    fail(400, `«${field}» tiene que ser una lista de textos`);
  const items = sent.map((item) => oneLineText(item, MAX_RECORDING_ITEM_LENGTH)).filter(Boolean);
  if (items.length > MAX_RECORDING_LIST_ITEMS)
    fail(400, `«${field}» tiene ${items.length} cosas y van hasta ${MAX_RECORDING_LIST_ITEMS}: dejá las que importan`);
  return items;
}

/** The hook: absent keeps `previous`, `null` and "" mean none. @throws a 400 for anything but 1, 2 or 3. */
function hookField(sent: unknown, previous: HookNumber | null): HookNumber | null {
  if (sent === undefined) return previous;
  if (sent === null || sent === "") return null;
  if (!Number.isInteger(sent) || (sent as number) < 1 || (sent as number) > MAX_HOOK_NUMBER)
    fail(
      400,
      `«para_grabar.gancho» dice «${shown(sent)}», que no es un gancho; usá 1, 2 o 3 (el número con el que la página muestra los ganchos: G1, G2, G3)`,
    );
  return sent as HookNumber;
}

/**
 * «Para grabar» as it comes: absent keeps the script's, `null` empties it, an object changes only the fields it brings.
 *
 * @param sent the `para_grabar` that came.
 * @param previous the script's, or undefined when it has none (a new script, or one saved before this field).
 * @throws a 400 that says the field and what goes.
 */
export function recordingPlanOf(sent: unknown, previous: RecordingPlan | undefined): RecordingPlan {
  const kept = previous ?? EMPTY_RECORDING_PLAN;
  if (sent === undefined) return kept;
  if (sent === null) return EMPTY_RECORDING_PLAN;
  if (!isPlainObject(sent)) fail(400, "«para_grabar» tiene que ser un objeto con gancho, porque, preparar y orden");
  return {
    gancho: hookField(sent.gancho, kept.gancho),
    porque: textField(sent.porque, "para_grabar.porque", kept.porque, (text) =>
      oneLineText(text, MAX_RECORDING_REASON_LENGTH),
    ),
    preparar: listField(sent.preparar, "para_grabar.preparar", kept.preparar),
    orden: listField(sent.orden, "para_grabar.orden", kept.orden),
  };
}
