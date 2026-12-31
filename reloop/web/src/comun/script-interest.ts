/** Shareable, qualitative notes on one passage. A participant never supplies an editorial grade. */
import { alternateClosingNumber } from "./script-review.ts";
import type { ReadingObservation } from "./script-verdicts.ts";

export const CHANGES = {
  clue: "Pista",
  discard: "Descarte",
  recognition: "Reconocimiento",
  data: "Dato",
  emotion: "Emoción propuesta",
  decision: "Decisión",
  proof: "Prueba",
  reading: "Pausa de lectura",
  limit: "Condición",
  payoff: "Respuesta",
  none: "Sin avance",
} as const;
export const MODES = {
  free: "libre",
  interrupted: "interrumpida",
  forced: "obligatoria",
  informed: "con pausas",
  comparison: "comparación posterior",
} as const;

type Anchor = Pick<ReadingObservation, "at" | "field" | "quote" | "reason" | "opening">;
export type InterestPoint = Anchor &
  (
    | { source: "prediction" | "reported"; fix: string; effect: string }
    | { source: "progress"; change: keyof typeof CHANGES; question?: string; fix?: string }
    | {
        source: "participant";
        opening: number;
        mode: keyof typeof MODES;
        group: "target" | "outside";
        authorized: true;
        synthetic: boolean;
      }
  );

export function forOpening(points: readonly InterestPoint[], from: number, to = from): InterestPoint[] {
  return points.flatMap((point) =>
    point.opening === undefined ? [point] : point.opening === from ? [{ ...point, opening: to }] : [],
  );
}

/** Resolve the same field in the saved revision for validation and for the keyboard link. */
export function passageOf(
  content: Record<string, unknown>,
  { at, opening = 1, field }: Pick<InterestPoint, "at" | "opening" | "field">,
): string[] {
  const alternate = alternateClosingNumber(at);
  if (alternate !== undefined) {
    const index = alternate - 2;
    const text: unknown = Array.isArray(content.cierres_extra) ? content.cierres_extra[index] : undefined;
    if (field === "text") return typeof text === "string" ? [text] : [];
    const shots: unknown = Array.isArray(content.cierres_extra_tomas) ? content.cierres_extra_tomas[index] : undefined;
    return field === "shot" && Array.isArray(shots) ? shotActions(shots) : [];
  }
  const block =
    at === "G"
      ? opening === 1
        ? itemAt(content.ganchos, 0)
        : itemAt(content.variantes, opening - 2)
      : at === "C"
        ? { texto: content.cierre, tomas: content.cierre_tomas }
        : at === "D"
          ? { texto: content.descripcion }
          : itemAt(content.partes, Number(at.slice(1)) - 1);
  if (!block) return [];
  if (field === "shot")
    return Array.isArray(block.tomas) ? shotActions(block.tomas) : [];
  const value = block[field === "text" ? (at === "G" ? "dice" : "texto") : at === "G" ? "placa" : "pantalla"];
  return typeof value === "string" ? [value] : [];
}

function shotActions(shots: unknown[]): string[] {
  return shots.flatMap((shot) =>
    shot && typeof shot === "object" && "accion" in shot && typeof shot.accion === "string" ? [shot.accion] : [],
  );
}

function itemAt(items: unknown, index: number): Record<string, unknown> | undefined {
  const item: unknown = Array.isArray(items) ? items[index] : undefined;
  return item && typeof item === "object" ? (item as Record<string, unknown>) : undefined;
}
