/** How the page names what a reading found and where it is. */
import type { ObservationKind, ReadingObservation } from "../../../comun/script-verdicts.ts";

export interface PassagePlace {
  at: string;
  opening?: number;
}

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

/** «falta evaluar credibilidad e interacción», or nothing when every criterion has its score. */
export const missingText = (missing: readonly string[]) =>
  missing.length ? `sin nota: falta evaluar ${list.format(missing.map((name) => CRITERIA[name] ?? name))}` : "";

const nameOf = ({ at }: PassagePlace) =>
  at === "G" ? "Gancho" : at === "C" ? "Cierre" : at === "D" ? "Descripción" : `Línea ${at.slice(1)}`;
/** One entry for each phrase with something to see, in the order of the script. */
export function passagesOf(observations: readonly ReadingObservation[]) {
  const lines = Math.max(0, ...observations.map(({ at }) => (at.startsWith("B") ? Number(at.slice(1)) : 0)));
  const places = ["G", ...Array.from({ length: lines }, (_, index) => `B${index + 1}`), "C", "D"];
  return places
    .map((at) => ({ at, found: observations.filter((observation) => observation.at === at) }))
    .filter(({ found }) => found.length)
    .map(({ at, found }) => {
      const opening = found[0]?.opening;
      const place: PassagePlace = opening ? { at, opening } : { at };
      const counts = (["error", "editorial", "estimate"] as const).flatMap((kind) => {
        const { length } = found.filter((observation) => observation.kind === kind);
        return length ? [`${length} ${length === 1 ? KIND_LABELS[kind].one : KIND_LABELS[kind].many}`] : [];
      });
      return { place, label: `${nameOf(place)}: ${counts.join(", ")}` };
    });
}
