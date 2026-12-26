/**
 * Viewer-facing checks for each playable opening and its common body. Findings are cues for review,
 * not editorial decisions. Local audience dictionaries never travel with the script.
 * @module recording-review
 */
import { isPlainObject } from "../http.ts";
import { closingReviewId } from "../../comun/script-review.ts";
import { MAX_EXTRA_CLOSINGS } from "./recording-limits.ts";
import type { Script, ScriptRequest } from "./preproduction.ts";
import type { RecordingBlock } from "./recording-session.ts";

export interface ReviewTerm {
  blockId: string;
  offset: number;
  length: number;
  opening: number;
}

export interface ViewerFinding {
  blockId: string;
  openingIds: string[];
  code: "term" | "reference" | "closing";
  message: string;
}

const plainText = (text: string) =>
  text
    .replace(/<\/?em>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
const wordsOf = (value: string) =>
  plainText(value)
    .normalize("NFC")
    .match(/[\p{L}\p{N}_]+/gu) ?? [];
const normalized = (text: string) => text.toLocaleLowerCase("es").normalize("NFD").replace(/\p{M}/gu, "");
const REFERENCE = /(?<![\p{L}\p{N}])(?:esas?|ese|esos)\s+(\p{L}+)/giu;
const INITIALISM = /^[A-ZÁÉÍÓÚÑ]{2,8}$/;
const COMMON_WORDS = new Set([
  "yo",
  "en",
  "lo",
  "la",
  "un",
  "una",
  "no",
  "te",
  "tu",
  "que",
  "por",
  "de",
  "el",
  "si",
  "mi",
  "los",
  "las",
]);

const closingIds = new Set(Array.from({ length: MAX_EXTRA_CLOSINGS + 1 }, (_, index) => closingReviewId(index + 1)));

/** Accepts locations only. The displayed text always comes from the saved script. */
export function reviewTermsOf(input: unknown): ReviewTerm[] {
  if (!Array.isArray(input)) return [];
  return input.flatMap((value) => {
    if (!isPlainObject(value)) return [];
    const { blockId, offset, length, opening } = value;
    if (
      typeof blockId !== "string" ||
      (!/^(?:hook|body)-[1-9]\d*$/.test(blockId) && !closingIds.has(blockId)) ||
      typeof offset !== "number" ||
      !Number.isSafeInteger(offset) ||
      offset < 0 ||
      typeof length !== "number" ||
      !Number.isSafeInteger(length) ||
      length < 1 ||
      typeof opening !== "number" ||
      !Number.isSafeInteger(opening) ||
      opening < 1
    )
      return [];
    return [{ blockId, offset, length, opening }];
  });
}

function closingAdvice(request: ScriptRequest, closing: string): string | null {
  const text = normalized(plainText(closing));
  const keyword = normalized(request.palabra.trim());
  switch (request.tipo) {
    case "pregunta":
      return text.includes("?") ? null : "Cerrá con la pregunta que querés que respondan.";
    case "comenta":
      if (!keyword || !request.que.trim()) return "Aclarales qué palabra comentar y qué les vas a mandar.";
      if (!` ${wordsOf(text).join(" ")} `.includes(` ${keyword} `) || !/\b(?:comenta|escribi|deja)/.test(text))
        return `En el cierre pedí que comenten «${request.palabra}».`;
      return null;
    case "guardar":
      return /\b(?:guarda|guardes)/.test(text) ? null : "Recordá qué conviene guardar y cuándo usarlo.";
    case "compartir":
      return /\b(?:comparti|manda|envia|pasa)/.test(text) ? null : "Contá a quién podría servirle que se lo manden.";
    case "mensaje":
      return /\b(?:escribime|mensaje|privado|dm|inbox)\b/.test(text)
        ? null
        : "Indicá cómo pueden escribirte por privado.";
    case "enlace":
      return /\b(?:link|enlace|bio|perfil)\b/.test(text) ? null : "Indicá dónde está el enlace.";
    case "seguime":
      return /\b(?:segui|siga)/.test(text) ? null : "Decí para qué les sirve seguir la cuenta.";
    default:
      return null;
  }
}

const initials = (parts: string[]) =>
  parts
    .map((part) => part[0])
    .join("")
    .toLocaleUpperCase("es");

/** Treat a spelled-out name immediately before or after the initials as an explanation. */
function spelledOut(words: string[], index: number, acronym: string) {
  return (
    initials(words.slice(Math.max(0, index - acronym.length), index)) === acronym ||
    initials(words.slice(index + 1, index + 1 + acronym.length)) === acronym
  );
}

/**
 * Reviews each path independently. A noun introduced in G1 does not clarify a reference after G2.
 * @param script - The active, cleaned document.
 * @param blocks - Only the spoken openings, common body and chosen closing.
 * @returns The relevant openings for each distinct prompt, with no saved recommendations.
 */
export function reviewForViewer(script: Script, blocks: RecordingBlock[]): ViewerFinding[] {
  const findings = new Map<string, ViewerFinding>();
  const openings = blocks.filter((block) => block.id.startsWith("hook-"));
  const shared = blocks.slice(openings.length);
  const request = script.pedido ?? { tipo: "", palabra: "", que: "" };
  const closing = closingAdvice(request, script.cierre ?? "");
  openings.forEach((opening, index) => {
    const add = (blockId: string, code: ViewerFinding["code"], message: string) => {
      const key = `${blockId}/${code}/${message}`;
      const finding = findings.get(key) ?? { blockId, code, message, openingIds: [] as string[] };
      if (!finding.openingIds.includes(opening.id)) finding.openingIds.push(opening.id);
      findings.set(key, finding);
    };
    const known = new Set<string>();
    for (const block of [opening, ...shared]) {
      const text = plainText(block.text).normalize("NFC");
      const words = wordsOf(block.text);
      const fromKit = new Set<string>();
      for (const term of script.reviewTerms ?? []) {
        if (term.blockId !== block.id || term.opening !== index + 1 || term.offset + term.length > words.length)
          continue;
        const phrase = words.slice(term.offset, term.offset + term.length).join(" ");
        fromKit.add(phrase);
        add(block.id, "term", `Explicá «${phrase}» antes de nombrarlo.`);
      }
      for (const match of text.matchAll(REFERENCE)) {
        const noun = normalized(match[1]!);
        const before = text.slice(0, match.index);
        if (!known.has(noun) && !wordsOf(before).some((word) => normalized(word) === noun))
          add(block.id, "reference", `¿A qué te referís con «${match[0]}»? Aclará de qué hablás antes de seguir.`);
      }
      words.forEach((word, position) => {
        const key = normalized(word);
        if (
          INITIALISM.test(word) &&
          !known.has(key) &&
          !fromKit.has(word) &&
          !COMMON_WORDS.has(key) &&
          key !== normalized(request.palabra) &&
          !spelledOut(words, position, word)
        )
          add(block.id, "term", `¿Tu público conoce «${word}»? Si hace falta, explicalo con un ejemplo.`);
        known.add(key);
      });
    }
    if (closing) add("closing", "closing", script.cierre ? closing : `Falta el cierre. ${closing}`);
  });
  return [...findings.values()];
}
