/**
 * How the documents the person edits on a page (Series, Historias) clean the text they receive: one line or several,
 * cut at a limit, and how a wrong value is shown in an error. Shared so that every document says the same thing in the
 * same words (`tools/series.py` and `tools/stories.py` copy the messages; a test compares them).
 */
import { fail } from "../http.ts";
import { paragraphText } from "./recording-plan.ts";

/** A wrong value as the error shows it: text as is, anything else as JSON (the tools say it the same way), cut at 40. */
export const shown = (sent: unknown): string =>
  (typeof sent === "string" ? sent : (JSON.stringify(sent) ?? String(sent))).slice(0, 40);

/** «Un   texto\n largo» → «Un texto largo», cut at `max` ("" for anything that is not text). */
export const oneLine = (text: unknown, max: number): string =>
  (typeof text === "string" ? text : "").replace(/\s+/g, " ").trim().slice(0, max);

/**
 * A longer text: lines and blank lines stay, the spaces inside a line collapse. Absent and `null` are an empty one.
 *
 * @param text what came.
 * @param max where it is cut.
 * @param field the field's name, for the error.
 * @throws a 400 when it is not text.
 */
export const paragraphs = (text: unknown, max: number, field: string): string =>
  paragraphText(
    typeof text === "string" ? text : text == null ? "" : fail(400, `«${field}» tiene que ser un texto`),
    max,
  );

/**
 * The next `updatedAt`: now, or the millisecond after the stored one when the clock has not moved (two saves in the same
 * millisecond must still tell which one is older).
 */
export function nextUpdatedAt(now: string, previous: string | undefined): string {
  if (!previous || now > previous) return now;
  return new Date(Date.parse(previous) + 1).toISOString();
}

/**
 * A field that takes one value of a list: absent, `null` and "" leave it empty.
 *
 * @param sent what came.
 * @param where what the error starts with («El episodio 2»), or "" for a field of the document itself.
 * @param field the field's name.
 * @param allowed the values that go (the keys).
 * @throws a 400 that says where, the field and which values go.
 */
export function listValue(sent: unknown, where: string, field: string, allowed: Record<string, string>): string {
  if (sent === undefined || sent === null || sent === "") return "";
  if (typeof sent !== "string" || !Object.hasOwn(allowed, sent))
    fail(
      400,
      `${where ? `${where}: ` : ""}«${field}» dice «${shown(sent)}», que no es un valor válido; usá uno de estos: ${Object.keys(allowed).join(", ")}`,
    );
  return sent;
}
