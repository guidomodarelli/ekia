/** Converts a fixed decision history to a human brief and a lossless plan for the local editor. */
import {
  describeChoices,
  PICTURE_DIMENSIONS,
  type ComparisonManifest,
  type ComparisonPair,
  type ComparisonSegment,
  type EditChoices,
  type SavedSelection,
} from "../../comun/comparison.ts";

/** Split at every boundary. A later choice overrides just the dimensions it names. */
function resolveSegments(history: SavedSelection[]) {
  const boundaries = [...new Set(history.flatMap(({ start, end }) => [start, end]))].sort(
    (left, right) => left - right,
  );
  const segments: ComparisonSegment[] = [];
  for (let index = 1; index < boundaries.length; index++) {
    const start = boundaries[index - 1]!;
    const end = boundaries[index]!;
    const choices: EditChoices = {};
    for (let i = history.length - 1; i >= 0; i--) {
      const decision = history[i]!;
      if (decision.start <= start && start < decision.end) Object.assign(choices, decision.choices);
    }
    if (!Object.keys(choices).length) continue;
    const sources = new Set(PICTURE_DIMENSIONS.map((dimension) => choices[dimension] ?? "base"));
    const picture = sources.size === 1 ? (choices.text ?? "base") : null;
    segments.push({ start, end, choices, picture, mix: choices.mix ?? "base" });
  }
  return segments;
}

function describeSegment({ start, end, choices }: ComparisonSegment) {
  return `${start}–${end} s · ${describeChoices(choices).join(", ")}.`;
}

/**
 * Builds the request for Crear without copying reviewer notes or user-supplied titles into agent instructions.
 * @param pair - Both pinned sources.
 * @param revision - The requested revision, already checked by the route.
 * @param history - All saved decisions, newest first.
 * @returns Human instructions and a machine-readable list of disjoint intervals.
 */
export function comparisonBrief(pair: ComparisonPair, revision: number, history: SavedSelection[]) {
  const segments = resolveSegments(history.filter((decision) => decision.revision <= revision));
  const baseId = pair.base.id;
  const alternativeId = pair.alternative.id;
  const manifest: ComparisonManifest = {
    baseId,
    alternativeId,
    baseEtag: pair.base.etag,
    alternativeEtag: pair.alternative.etag,
    revision,
    mode: segments.every((segment) => segment.picture) ? "streams" : "layers",
    segments,
  };
  const brief = [
    `Creá una versión integrada nueva de A (/v/${baseId}) y B (/v/${alternativeId}), revisión ${revision}. Conservá A en todo lo que no se indica.`,
    ...segments.map(describeSegment),
    `Usá el plan guardado en /api/compare/${baseId}/${alternativeId}/revisions/${revision}. No sobrescribas las fuentes ni las versiones anteriores.`,
    manifest.mode === "streams"
      ? `Con el Python del kit y su carpeta tools en la ruta de importación, usá from compare_edits import render_comparison y llamá a render_comparison("${baseId}", "${alternativeId}", ${revision}, salida_mp4_nueva). Si las pistas son incompatibles, usá el proyecto editable.`
      : "Usá el proyecto editable para combinar las capas de imagen. Si falta el material de origen, indicá cuál y dejá el pedido pendiente.",
    "Verificá los tramos, las uniones y la sincronía de la voz. Mirá y escuchá el resultado completo, aplicá los controles de entrega del proyecto y entregá la nueva versión en Reloop.",
  ].join("\n");
  return { manifest, brief };
}
