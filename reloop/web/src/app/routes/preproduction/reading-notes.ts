/** How the page names what a reading found and where it is. */
import { closingReviewId } from "../../../comun/script-review.ts";
import type { LocatedComment } from "../../../comun/document-comments.ts";
import { protectedText, type Protection } from "../../../comun/protections.ts";
import {
  checksAfter,
  type FoundObservation,
  type ObservationKind,
  type ReadingChange,
  type ReadingCheck,
} from "../../../comun/script-verdicts.ts";
import type { PassageNote } from "../../history/version-comparison.tsx";

export interface PassagePlace {
  at: string;
  opening?: number;
}

/** A version to open, and what a reading said about one of its phrases. */
export interface VersionAsk {
  revision: number;
  note?: PassageNote;
}

/** The text of the script a passage is, or null for the description: its words are not marked. */
export const fieldAt = ({ at, opening }: PassagePlace): string | null =>
  at === "G" ? `hook-${opening ?? 1}` : at === "C" ? closingReviewId(1) : at === "D" ? null : `body-${at.slice(1)}`;

/** What a reading found, to show it on the version it read. */
export function noteOn(revision: number, { at, opening, quote, reason, fix }: FoundObservation): VersionAsk {
  const text = `La lectura de la V${revision}: ${reason} Cambio: ${fix}`;
  const about = { quote, text };
  if (at === "D") return { revision, note: { list: "description", index: null, ...about } };
  if (at === "C") return { revision, note: { list: "closings", index: 0, ...about } };
  if (at === "G") return { revision, note: { list: "openings", index: (opening ?? 1) - 1, ...about } };
  return { revision, note: { list: "lines", index: Number(at.slice(1)) - 1, ...about } };
}

/** The comments that answer something a reading found. A comment that was deleted answers nothing. */
export const answersTo = (comments: readonly LocatedComment[], ids: readonly string[]) =>
  comments.filter(({ observation }) => observation && ids.includes(observation.id));

/** An error was checked, an objection is what the reader thinks and an estimate is a prediction nobody has measured. */
export const KIND_LABELS: Record<ObservationKind, { title: string; one: string; many: string }> = {
  error: { title: "Error comprobado", one: "error", many: "errores" },
  editorial: { title: "Objeción de quien leyó", one: "objeción", many: "objeciones" },
  estimate: { title: "Estimación sin medir", one: "estimación", many: "estimaciones" },
};

/** The rubric of the work folder. */
const CRITERIA: Record<string, string> = {
  hook: "gancho",
  idea: "idea",
  promise: "promesa",
  curiosity: "curiosidad",
  progression: "avance",
  relevance: "público",
  credibility: "credibilidad",
  interaction: "interacción",
};
const list = new Intl.ListFormat("es-AR", { type: "conjunction" });

const CHANGES: Record<ReadingChange, string> = {
  opening: "el gancho",
  body: "el desarrollo",
  closing: "el cierre",
  brief: "para qué es",
  audience: "el público",
  references: "las fuentes",
  pace: "tu ritmo",
};
const CHECKS: Record<ReadingCheck, string> = {
  opening: "si el gancho engancha y promete lo que sigue",
  body: "si el desarrollo cumple esa promesa",
  closing: "si el cierre responde a lo que se contó",
  claims: "si las fuentes sostienen lo que se dice",
  times: "los tiempos",
};

/** «cambió el gancho y tu ritmo». */
export const changedText = (changed: readonly ReadingChange[]) =>
  `${changed.length > 1 ? "cambiaron" : "cambió"} ${list.format(changed.map((change) => CHANGES[change]))}`;

/** «Hay que volver a mirar si el desarrollo cumple esa promesa y los tiempos.» */
export const checksText = (changed: readonly ReadingChange[]) =>
  `Hay que volver a mirar ${list.format(checksAfter(changed).map((check) => CHECKS[check]))}.`;

/** The protected ideas nobody checked in this text, or nothing. */
export const uncheckedText = (unchecked: readonly Protection[]) =>
  unchecked.length ? `Nadie comprobó que siga diciendo ${list.format(unchecked.map(protectedText))}.` : "";

/** «falta evaluar credibilidad e interacción», or nothing when every criterion has its score. */
export const missingText = (missing: readonly string[]) =>
  missing.length ? `sin nota: falta evaluar ${list.format(missing.map((name) => CRITERIA[name] ?? name))}` : "";

export const nameOf = ({ at }: PassagePlace) =>
  at === "G" ? "Gancho" : at === "C" ? "Cierre" : at === "D" ? "Descripción" : `Línea ${at.slice(1)}`;
/**
 * What a reading found, by what it asks of the person: every error, one objection to start with and the rest by phrase.
 * An objection that was answered leaves its place to the next one. An answer never takes an error away, and an estimate
 * is not advice: nobody has measured it.
 */
export function prioritized(observations: readonly FoundObservation[], comments: readonly LocatedComment[]) {
  const lines = Math.max(0, ...observations.map(({ at }) => (at.startsWith("B") ? Number(at.slice(1)) : 0)));
  const places = ["G", ...Array.from({ length: lines }, (_, index) => `B${index + 1}`), "C", "D"];
  const found = places.flatMap((place) => observations.filter(({ at }) => at === place));
  const errors = found.filter(({ kind }) => kind === "error");
  const advice = found.find(({ kind, id }) => kind === "editorial" && !answersTo(comments, [id]).length) ?? null;
  return { errors, advice, rest: passagesOf(found.filter((one) => one.kind !== "error" && one !== advice)) };
}

/** One entry for each phrase with something to see. */
function passagesOf(found: readonly FoundObservation[]) {
  const places = [...new Set(found.map(({ at }) => at))];
  return places.map((at) => {
    const here = found.filter((observation) => observation.at === at);
    const counts = (["editorial", "estimate"] as const).flatMap((kind) => {
      const { length } = here.filter((observation) => observation.kind === kind);
      return length ? [`${length} ${length === 1 ? KIND_LABELS[kind].one : KIND_LABELS[kind].many}`] : [];
    });
    return { observation: here[0]!, label: `${nameOf({ at })}: ${counts.join(", ")}` };
  });
}
