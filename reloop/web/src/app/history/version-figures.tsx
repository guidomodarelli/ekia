/** Two versions in numbers, side by side. What was measured with different rules is shown and never subtracted. */
import { useQuery } from "@tanstack/react-query";
import type { DocumentKind } from "../../comun/revisions.ts";
import { compareScores, type ScoreComparison, type VersionFigures } from "../../comun/version-figures.ts";
import { useApi } from "../api/api-context.tsx";
import { ApiErrorNotice } from "../components/api-error-notice.tsx";
import { DECISION_LABELS } from "../routes/preproduction/version-verdict.tsx";
import { versionName, type VersionRef } from "./history-model.ts";
import { figuresQuery, type HistoryTarget } from "./history-queries.ts";

const number = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 1 });
const score = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2 });
/** «+3», «−2,2 s» or «Igual», also when the difference is too small to be read. */
const signed = (value: number, format = number, unit = "") => {
  const size = format.format(Math.abs(value));
  return size === "0" ? "Igual" : `${value > 0 ? "+" : "−"}${size}${unit}`;
};

const NOT_COMPARABLE: Record<Extract<ScoreComparison, { comparable: false }>["reason"], string> = {
  unread: "Falta leer una",
  unscored: "Falta una nota",
  rubric: "No se comparan: usaron rúbricas distintas",
  audience: "No se comparan: se leyeron para públicos distintos",
  pace: "Ritmos de lectura distintos",
  unknownPace: "Falta el ritmo de lectura",
};

interface FigureRow {
  name: string;
  values: [string, string];
  difference: string;
}

function rowsOf(kind: DocumentKind, first: VersionFigures, second: VersionFigures): FigureRow[] {
  const both = [first, second] as const;
  const show = (read: (figures: VersionFigures) => string): [string, string] => [read(both[0]), read(both[1])];
  const words = {
    name: "Palabras",
    values: show((figures) => number.format(figures.words)),
    difference: signed(second.words - first.words),
  };
  if (kind === "ideas") return [words];
  const scores = compareScores(first.reading, second.reading);
  const duration = {
    name: "Duración estimada",
    values: show(({ seconds }) => (seconds === null ? "—" : `${number.format(seconds)} s`)),
    difference:
      first.seconds === null || second.seconds === null ? "—" : signed(second.seconds - first.seconds, number, " s"),
  };
  const evaluation = {
    name: "Evaluación",
    values: show(({ reading }) =>
      reading
        ? [
            reading.score === null ? "sin nota" : `${score.format(reading.score)} de 10`,
            DECISION_LABELS[reading.decision],
          ].join(" · ")
        : "Sin leer",
    ),
    difference: scores.comparable ? signed(scores.difference, score) : NOT_COMPARABLE[scores.reason],
  };
  const notices = {
    name: "Avisos",
    values: show(({ signals }) => (signals === null ? "Sin revisar" : number.format(signals))),
    difference:
      first.signals === null || second.signals === null ? "Falta revisar una" : signed(second.signals - first.signals),
  };
  // what neither of them has says nothing about the two
  return [
    words,
    duration,
    ...(first.reading || second.reading ? [evaluation] : []),
    ...(first.signals === null && second.signals === null ? [] : [notices]),
  ];
}

export function VersionFiguresTable({
  target,
  version,
  from,
  to,
}: {
  target: HistoryTarget;
  /** The live document: the numbers of «Ahora» belong to it. */
  version: string;
  from: VersionRef;
  to: VersionRef;
}) {
  const api = useApi();
  const first = useQuery(figuresQuery(api, target, from, version));
  const second = useQuery(figuresQuery(api, target, to, version));
  const failed = [first, second].find(({ error }) => error);
  if (failed)
    return (
      <ApiErrorNotice
        title="No se pudieron traer los números de estas versiones."
        error={failed.error}
        onRetry={() => void failed.refetch()}
      />
    );
  if (!first.data || !second.data) return null;
  const cell = "py-1.5 pr-2 last:pr-0 align-top";
  const valueCell = `${cell} tabular-nums [overflow-wrap:anywhere]`;
  return (
    <>
      <table className="mt-3 w-full text-left text-[13px]">
        <caption className="sr-only">Las dos versiones en números</caption>
        <thead className="text-xs text-muted-foreground">
          <tr>
            <td className={cell} />
            {[versionName(from), versionName(to), "Diferencia"].map((name) => (
              <th key={name} scope="col" className={`${cell} font-normal`}>
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rowsOf(target.kind, first.data, second.data).map(({ name, values, difference }) => (
            <tr key={name}>
              <th scope="row" className={`${cell} font-normal text-muted-foreground`}>
                {name}
              </th>
              <td className={valueCell}>{values[0]}</td>
              <td className={valueCell}>{values[1]}</td>
              <td className={valueCell}>{difference}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {target.kind === "scripts" ? (
        <p className="mt-1 mb-0 text-xs text-muted-foreground">
          La duración usa la primera apertura. Para voz se usa tu ritmo actual y para texto corto, el tiempo en
          pantalla.
        </p>
      ) : null}
    </>
  );
}
