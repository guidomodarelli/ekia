/** Spoken dialogue. Keep the same rules as tools/editorial/opening_times.py (tests/script-texts-parity.test.ts). */
const quotedOrDirection =
  /(«[^»]*»|“[^”]*”|"[^"]*")|\[\s*(?:mir(?:á|a|ar) a (?:la )?cámara|pausa|(?:cámara|edición|nota)\s*:[^[\]]+)\s*\]/gi;

/** Remove explicit directions from dialogue without changing the remaining text. */
export const withoutSpokenDirections = (text: string): string =>
  text.replace(quotedOrDirection, (_match, quote: string | undefined) => quote ?? " ");

/** Count the dialogue used to estimate a voiced script. Quoted directions and literal bracketed references stay. */
export function countSpokenWords(text: string | null | undefined): number {
  const dialogue = (text ?? "")
    .replace(/\s+/g, " ")
    .replace(/<[^>]*>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

  return withoutSpokenDirections(dialogue)
    .split(/\s+/)
    .filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
}
