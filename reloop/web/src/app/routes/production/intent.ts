/** Local shortcuts. Never infer a destructive operation, approval or publication from text. */
import { quantity, requestedPieces } from "../../../comun/production/quantities.ts";
import type { JobKind } from "../../../comun/production/jobs.ts";

export type Intent =
  | { action: "learn" | "unpublished" | "review" | "idea" }
  | { action: "find"; query: string }
  | { action: "record"; minutes?: number }
  | { action: "create"; kind: JobKind };
export const searchable = (value: string) =>
  value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/**
 * Recognize what Reloop can open by itself. Claude interprets the rest, except a count of pieces, which can be verified.
 * @param text - Typed or dictated request.
 * @param hasVideo - Whether a video is already attached.
 * @returns A request for Claude or an immediate read-only destination.
 */
export function intentOf(text: string, hasVideo: boolean): Intent {
  const words = searchable(text);
  if (/^(?:que aprendimos|que funciono|mostrame (?:los )?aprendizajes|ver resultados)\b/.test(words))
    return { action: "learn" };
  if (/\b(sin publicar|no publique|pendiente de publicar|falta publicar|no esta publicado)\b/.test(words))
    return { action: "unpublished" };
  if (/^(?:que (?:me )?falta revisar|mostrame .*revisar|revisar pendientes)$/.test(words)) return { action: "review" };
  if (/^(?:anota|guarda|guardar|guardame|anotame)\b/.test(words) && /\bidea\b/.test(words)) return { action: "idea" };
  if (/^(?:busca|buscar|encontra|buscame) /.test(words))
    return { action: "find", query: text.trim().replace(/^\S+\s+/, "") };
  if (/\b(grabar|filmar|grabo|filmo)\b/.test(words)) {
    const amount = words.match(/\b(\w+) (?:minutos?|min)\b/)?.[1];
    const minutes = quantity(amount);
    return minutes && minutes > 0 ? { action: "record", minutes } : { action: "record" };
  }
  return { action: "create", kind: hasVideo && requestedPieces(words) ? "variants" : "freeform" };
}
