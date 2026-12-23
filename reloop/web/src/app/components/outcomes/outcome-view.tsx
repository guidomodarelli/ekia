import { outcomeDecimal } from "./outcome-number.ts";
import { RetentionCurve } from "./retention-curve.tsx";
import { useState } from "react";
import { SelectField } from "../../../ui/fields.tsx";
import {
  metrics,
  metricNames,
  type Metric,
  type Outcome,
  type Results,
  type Revision,
} from "../../../comun/outcomes.ts";

const show = (value: number | null | undefined) => (value == null ? "—" : outcomeDecimal(value, "display"));

const savedAt = new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeStyle: "short" });

const dateLabel = (day: string) => day.replace(/^(\d{4})-(\d{2})-(\d{2})$/, "$3/$2/$1");

function measurement(values: Outcome, key: Metric) {
  const text = show(values[key]);
  return key === "costPerCustomer" && values.currency ? text + " " + values.currency : text;
}

/** The campaign, the audience and the dates, only the ones that were filled in. */
function contextOf({ campaign, audience, from, to }: Outcome) {
  const dates = [from && "desde el " + dateLabel(from), to && "hasta el " + dateLabel(to)].filter(Boolean).join(" ");
  return [campaign, audience, dates].filter(Boolean).join(" · ");
}

/** Only the numbers somebody measured, in this video or in the one next to it. */
function Measurements({ values, peer }: { values: Outcome; peer: Results["comparable"][number] | undefined }) {
  const measured = metricNames.filter((key) => values[key] !== undefined || peer?.values[key] !== undefined);
  const length = Math.max(values.retentionBySecond?.length ?? 0, peer?.values.retentionBySecond?.length ?? 0);
  const context = contextOf(values);
  return (
    <>
      {context ? <p className="text-sm text-muted-foreground wrap-anywhere">{context}</p> : null}
      <table className="mt-4 w-full table-fixed text-right text-sm tabular-nums">
        <thead>
          <tr className="text-muted-foreground">
            <th scope="col" className="w-2/5 text-left">
              Medición
            </th>
            <th scope="col">Este video</th>
            {peer ? (
              <th scope="col" className="wrap-anywhere">
                {peer.title}
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody>
          {measured.map((key) => (
            <tr key={key} className="border-b">
              <th scope="row" className="py-2 text-left font-normal">
                {metrics[key]}
              </th>
              <td className="wrap-anywhere">{measurement(values, key)}</td>
              {peer ? (
                <td className="font-semibold text-primary wrap-anywhere">{measurement(peer.values, key)}</td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
      {length >= 2 ? (
        <RetentionCurve
          primary={values.retentionBySecond}
          other={peer ? { title: peer.title, points: peer.values.retentionBySecond } : undefined}
          length={length}
        />
      ) : null}
      {length ? (
        <details className="mt-3">
          <summary className="cursor-pointer text-sm font-medium">Retención por segundo (%)</summary>
          <table className="mt-2 w-full table-fixed text-right text-xs tabular-nums">
            <thead>
              <tr>
                <th scope="col" className="text-left">
                  Segundo
                </th>
                <th scope="col">Este video</th>
                {peer ? (
                  <th scope="col" className="wrap-anywhere">
                    {peer.title}
                  </th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {Array.from({ length }, (_, index) => (
                <tr key={index} className="border-b">
                  <th scope="row" className="py-1 text-left">
                    {index + 1} s
                  </th>
                  <td>{show(values.retentionBySecond?.[index])}</td>
                  {peer ? <td className="text-primary">{show(peer.values.retentionBySecond?.[index])}</td> : null}
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      ) : null}
    </>
  );
}

/** Only the latest revision can be paired with the current results of other videos. */
export function OutcomeView({ results, current }: { results: Results; current: Revision }) {
  const [selected, setSelected] = useState("");
  const [revision, setRevision] = useState("");
  const entry = results.history.find((item) => String(item.revision) === revision) ?? current;
  const peer = results.comparable.find((item) => item.vid === selected) ?? results.comparable[0];
  const latest = entry.revision === current.revision;
  return (
    <div className="min-w-0 space-y-2">
      <label className="grid gap-1 text-sm">
        Historial
        <SelectField
          value={String(entry.revision)}
          onValueChange={setRevision}
          options={results.history.map((item) => ({
            value: String(item.revision),
            label: "Revisión " + item.revision + " · " + savedAt.format(new Date(item.savedAt)),
          }))}
        />
      </label>
      {latest && peer ? (
        <label className="grid gap-1 text-sm">
          Comparar con
          <SelectField
            value={peer.vid}
            onValueChange={setSelected}
            options={results.comparable.map((item) => ({
              value: item.vid,
              label: [item.title, contextOf(item.values)].filter(Boolean).join(" · "),
            }))}
          />
        </label>
      ) : (
        <p className="text-sm text-muted-foreground">
          {latest
            ? "Cuando cargues los números de otro video, los vas a poder comparar."
            : "Esta revisión es anterior. Solo se compara la última."}
        </p>
      )}
      {latest && results.truncated ? (
        <p className="text-xs text-muted-foreground">
          Se muestran {results.comparable.length} de las versiones comparables.
        </p>
      ) : null}
      <Measurements values={entry.values} peer={latest ? peer : undefined} />
    </div>
  );
}
