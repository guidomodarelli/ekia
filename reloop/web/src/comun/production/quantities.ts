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
export function requestedPieces(text: string) {
  const words = text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
  const count = quantity(
    words.match(/\b(\w+)\s+(?:variantes|versiones|reels|videos|clips|recortes|piezas|cortes)\b/)?.[1],
  );
  return count && count > 1 ? count : undefined;
}
