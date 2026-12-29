/** Splits the texts of a script into the phrases that are said, without the notes for the camera. */
import { capitalsAsWords } from "../routes/preproduction/reading/reading-match.ts";
import { SENTENCE_BREAK } from "../routes/preproduction/script-text.ts";

export interface Phrase {
  /** The text it belongs to. */
  field: string;
  /** What the voice says. Every letter is where the page shows it, counting from `from`. */
  text: string;
  /** Its place in the text of the field. */
  from: number;
  to: number;
}

/** «[mirá a cámara]» is for whoever records. */
const CAMERA_NOTE = /\[[^\]]*\]/g;

/**
 * The phrases of a text, as the page shows it.
 *
 * @param from and `to` keep only a part of it.
 */
export function phrasesOf(field: string, shown: string, from = 0, to = shown.length): Phrase[] {
  // the notes become spaces, so every place is still the one on the page
  const said = shown.replace(CAMERA_NOTE, (note) => " ".repeat(note.length)).slice(from, to);
  const breaks = [...said.matchAll(new RegExp(SENTENCE_BREAK, "g"))];
  const starts = [0, ...breaks.map((space) => space.index + space[0].length)];
  return starts.flatMap((start, index) => {
    const slice = said.slice(start, breaks[index]?.index ?? said.length);
    if (!/[\p{L}\p{N}]/u.test(slice)) return [];
    const at = from + start + slice.search(/\S/);
    const text = capitalsAsWords(slice.trim());
    return [{ field, text, from: at, to: at + text.length }];
  });
}
