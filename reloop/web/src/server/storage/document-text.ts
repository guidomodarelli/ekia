/**
 * How the server cleans the texts a person or Claude writes: one line or several, refused over a limit (never cut), and
 * how a wrong value is shown in an error. Shared so that every document says the same thing in the same words
 * (`tools/text_limits.py` does the same for the tools; the parity tests compare them).
 */
import { tooLong } from "../../comun/length-limits.ts";
import { fail } from "../http.ts";

/** A wrong value as the error shows it: text as is, anything else as JSON (the tools say it the same way), cut at 40. */
export const shown = (sent: unknown): string =>
  (typeof sent === "string" ? sent : (JSON.stringify(sent) ?? String(sent))).slice(0, 40);

/** «Un   texto\n largo» → «Un texto largo» ("" for anything that is not text). */
export const oneLine = (text: unknown): string => (typeof text === "string" ? text : "").replace(/\s+/g, " ").trim();

/** A longer plain text: lines and blank lines stay, the spaces inside a line collapse. */
export const paragraphText = (text: string): string =>
  text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

/**
 * {@link paragraphText} of a value that may not be text. Absent and `null` are an empty one.
 *
 * @param text what came.
 * @param field the field's name, for the error.
 * @throws a 400 when it is not text.
 */
export const paragraphs = (text: unknown, field: string): string =>
  paragraphText(typeof text === "string" ? text : text == null ? "" : fail(400, `«${field}» tiene que ser un texto`));

/**
 * A text with marks as the person reads it, on one line: no tags, and the escaped `&`, `<` and `>` as one character. A
 * script's texts are saved escaped and with `<em>`: their length is this one's.
 */
export const visibleText = (text: unknown): string =>
  oneLine(String(text ?? ""))
    .replace(/<\/?[a-z][\w-]*(?:\s[^<>]*)?\s*\/?>/gi, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .trim();

/**
 * A clean text that fits. Its length is JavaScript's own (UTF-16 units, an emoji is two or more), the same that
 * `tools/text_limits.py` counts. The page's boxes have no limit of their own: they show this refusal and keep the text.
 *
 * @param clean the text, already cleaned.
 * @param max how much goes.
 * @param field how the error names it, with its place («El episodio 2: el tema»).
 * @throws a 400 that says the field, how long it is and how much goes.
 */
export function withinLimit(clean: string, max: number, field: string): string {
  const refusal = tooLong(clean, max, field);
  return refusal ? fail(400, refusal) : clean;
}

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
