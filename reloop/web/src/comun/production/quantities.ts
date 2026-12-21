/** A duration and a number of pieces are different instructions. Match the unit immediately after the number. */
const numbers: Readonly<Record<string, number>> = {
  un: 1,
  una: 1,
  uno: 1,
  dos: 2,
  tres: 3,
  cuatro: 4,
  cinco: 5,
  seis: 6,
  siete: 7,
  ocho: 8,
  nueve: 9,
  diez: 10,
  once: 11,
  doce: 12,
  trece: 13,
  catorce: 14,
  quince: 15,
  dieciseis: 16,
  diecisiete: 17,
  dieciocho: 18,
  diecinueve: 19,
  veinte: 20,
  treinta: 30,
};
export function quantity(word: string | undefined) {
  if (!word) return;
  if (/^\d+$/.test(word)) return Number(word);
  return Object.hasOwn(numbers, word) ? numbers[word] : undefined;
}

const SOURCE_PREFIX =
  /\b(?:con|de|desde|sobre|entre|tengo|adjunto|paso|subi|usa|usando|utiliza|utilizando|uni|combina|converti|transforma)\s+(?:(?:los|las|mis|tus|estos|estas|esos|esas)\s+)?$/;
const PIECES = /\b(\w+)\s+(?:variantes|versiones|reels|videos|clips|recortes|piezas|cortes)\b/g;

/**
 * Only enforce one unambiguous output count. Input footage, ranges and per-source goals do not set a total.
 * @param text - The original request, which may describe both sources and deliveries.
 * @returns A minimum delivery count for a batch, or undefined when the assistant needs to interpret it.
 */
export function requestedPieces(text: string) {
  const words = text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
  if (/\bpor cada\b/.test(words)) return;
  let output: number | undefined;
  for (const match of words.matchAll(PIECES)) {
    const count = quantity(match[1]);
    if (!count) continue;
    const prefix = words.slice(0, match.index);
    if (SOURCE_PREFIX.test(prefix)) continue;
    const alternative = prefix.match(/\b(\w+)\s+(?:o|a|y)\s+$/);
    if (output !== undefined || quantity(alternative?.[1])) return;
    output = count;
  }
  return output && output > 1 ? output : undefined;
}
