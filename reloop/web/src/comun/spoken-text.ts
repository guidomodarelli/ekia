/** Spoken dialogue. Keep the same rules as tools/editorial/opening_times.py (tests/script-texts-parity.test.ts). */
// Match a closing inch mark through real formatting tags, so replacements keep the original offsets.
const quotesOrBrackets =
  /(«[^»]*»|“[^”]*”|(?<![0-9¼-¾⅐-⅞](?:<\/?[a-z][\w-]*(?:\s[^<>]*)?\s*\/?>)*)"[^"]*")|\[([^[\]]*)\]/gi;
const stageDirection = /^\s*(?:mir(?:á|a|ar) a (?:la )?cámara|pausa|(?:cámara|edición|nota)\s*:[^[\]]+)\s*$/i;

/** Remove explicit directions from dialogue without changing the remaining text. */
export const withoutSpokenDirections = (text: string, preserveOffsets = false): string =>
  text.replace(quotesOrBrackets, (match, quote: string | undefined, bracket: string | undefined) => {
    if (quote || !stageDirection.test(visibleText(bracket ?? ""))) return match;
    return preserveOffsets ? " ".repeat(match.length) : " ";
  });

const visibleText = (text: string): string =>
  text
    .replace(/\s+/g, " ")
    .replace(/<\/?[a-z][\w-]*(?:\s[^<>]*)?\s*\/?>/gi, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

const countVisibleWords = (dialogue: string): number =>
  dialogue.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;

/** Count the dialogue used to estimate a voiced script. Quoted directions and literal bracketed references stay. */
export const countSpokenWords = (text: string | null | undefined): number =>
  countVisibleWords(visibleText(withoutSpokenDirections(text ?? "")));

/** Count a fragment of dialogue after directions have been resolved in the complete line. */
export const countDialogueWords = (text: string): number => countVisibleWords(visibleText(text));
