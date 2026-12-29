import { outcomeDecimal } from "./outcome-number.ts";
import { RetentionCurve } from "./retention-curve.tsx";
import { useState, type ReactNode } from "react";
import { SelectField } from "../../../ui/fields.tsx";
import {
  basedMetrics,
  bases,
  daysLive,
  distributions,
  metrics,
  metricNames,
  missingReasons,
  platforms,
  replaces,
  sources,
  type Metric,
  type Outcome,
  type Results,
  type Revision,
} from "../../../comun/outcomes.ts";

const show = (value: number | null | undefined, empty = "—") =>
  value == null ? empty : outcomeDecimal(value, "display");

const savedAt = new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeStyle: "short" });

const dateLabel = (day: string) => day.replace(/^(\d{4})-(\d{2})-(\d{2})$/, "$3/$2/$1");

function measurement(values: Outcome, key: Metric) {
  const reason = values.unavailable?.[key];
  if (reason) return missingReasons[reason];
  const text = show(values[key], "Sin dato");
  const based = values[key] === undefined ? undefined : basedMetrics.find((name) => name === key);
  if (based) {
    const base = values.bases?.[based];
    return text + (base ? " sobre " + bases[base] : " sin base indicada");
  }
  return key === "costPerCustomer" && values.currency ? text + " " + values.currency : text;
}

/** Which days the numbers cover: the ones written down, or since it was published. */
function windowOf(values: Outcome) {
  const { from, to, capturedAt } = values;
  if (from || to)
    return [from && "desde el " + dateLabel(from), to && "hasta el " + dateLabel(to)].filter(Boolean).join(" ");
  const days = daysLive(values);
  if (days === 0) return "el día que se publicó";
  if (days !== undefined) return days === 1 ? "1 día publicado" : days + " días publicado";
  return capturedAt ? "al " + dateLabel(capturedAt) : "";
}

/** Where the numbers come from and what they cover, only what was filled in. */
function contextOf(values: Outcome) {
  const { platform, account, distribution, campaign, audience } = values;
  const spread = distribution && distributions[distribution];
  return [platform && platforms[platform], account, spread, campaign, audience, windowOf(values)]
    .filter(Boolean)
    .join(" · ");
}

/** Who gave the numbers and when, and the publication itself when it is a link. */
function Origin({ values }: { values: Outcome }) {
  const { source, capturedAt, publication } = values;
  const text = [source && sources[source], capturedAt && "leído el " + dateLabel(capturedAt)]
    .filter(Boolean)
    .join(", ");
  if (!text && !publication) return null;
  return (
    <p className="text-xs text-muted-foreground wrap-anywhere">
      {text}
      {text && publication ? " · " : null}
      {publication && /^https:\/\/\S+$/.test(publication) ? (
        <a href={publication} target="_blank" rel="noreferrer" className="underline">
          Ver la publicación
        </a>
      ) : (
        publication
      )}
    </p>
  );
}

/** A measurement in the list, and whether a later save tells the same one again. */
function entryLabel(item: Revision, history: Revision[]) {
  const corrected = history.some((other) => replaces(other, item));
  const covers = windowOf(item.values) || "sin fechas";
  return [
    covers[0]!.toUpperCase() + covers.slice(1),
    "guardada el " + savedAt.format(new Date(item.savedAt)),
    ...(corrected ? ["corregida después"] : []),
  ].join(" · ");
}

/** A number, or the reason why it is not there. */
const told = (data: Outcome | undefined, key: Metric) =>
  data?.[key] !== undefined || data?.unavailable?.[key] !== undefined;

/** Only the numbers somebody measured, in this video or in the one next to it. */
function Measurements({ values, peer }: { values: Outcome; peer: Results["comparable"][number] | undefined }) {
  const measured = metricNames.filter((key) => told(values, key) || told(peer?.values, key));
  const length = Math.max(values.retentionBySecond?.length ?? 0, peer?.values.retentionBySecond?.length ?? 0);
  const context = contextOf(values);
  return (
    <>
      {context ? <p className="text-sm text-muted-foreground wrap-anywhere">{context}</p> : null}
      <Origin values={values} />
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
export function OutcomeView({
  results,
  current,
  children,
}: {
  results: Results;
  current: Revision;
  /** What is said of the latest measurement. Another one in sight has other numbers. */
  children?: ReactNode;
}) {
  const [selected, setSelected] = useState("");
  const [revision, setRevision] = useState("");
  const entry = results.history.find((item) => String(item.revision) === revision) ?? current;
  const peer = results.comparable.find((item) => item.vid === selected) ?? results.comparable[0];
  const latest = entry.revision === current.revision;
  return (
    <>
      <div className="min-w-0 space-y-2">
        <label className="grid gap-1 text-sm">
          Historial
          <SelectField
            value={String(entry.revision)}
            onValueChange={setRevision}
            options={results.history.map((item) => ({
              value: String(item.revision),
              label: entryLabel(item, results.history),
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
              : "Esta medición es anterior. Solo se compara la última."}
          </p>
        )}
        {latest && results.truncated ? (
          <p className="text-xs text-muted-foreground">
            Se muestran {results.comparable.length} de las versiones comparables.
          </p>
        ) : null}
        <Measurements values={entry.values} peer={latest ? peer : undefined} />
      </div>
      {latest ? children : null}
    </>
  );
}
