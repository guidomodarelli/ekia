/**
 * The video next to the median of the person's own comparable ones. Without enough of them it says what is missing: a
 * number over or under two videos would only look like a result.
 */
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import {
  attributedTo,
  originMetrics,
  distributions,
  metrics,
  percentages,
  platforms,
  type OriginMetric,
  type Outcome,
} from "../../../comun/outcomes.ts";
import {
  MIN_COMPARABLE,
  requirements,
  type LeftOut,
  type Reference,
  type ReferenceMetric,
  type Requirement,
  type SalesState,
} from "../../../comun/references.ts";
import { Collapsible } from "../../../ui/collapsible.tsx";
import { useApi } from "../../api/api-context.tsx";
import { intentLabel, shapeLabel } from "../../routes/preproduction/script-intent-model.ts";
import { ApiErrorNotice } from "../api-error-notice.tsx";
import { outcomeDecimal } from "./outcome-number.ts";

const show = (value: number) => outcomeDecimal(value, "display");
const listed = new Intl.ListFormat("es", { type: "conjunction" });
const videosText = (count: number) => (count === 1 ? "1 video" : `${count} videos`);

/** How far it is from the median. A percentage moves in points, and nothing is a percentage of zero. */
function distance({ metric, value, median }: ReferenceMetric): string {
  const difference = value - median;
  if (!difference) return "Igual";
  const sign = difference > 0 ? "+" : "−";
  if (percentages.includes(metric)) return `${sign}${show(Math.abs(difference))} puntos`;
  if (!median) return `${sign}${show(Math.abs(difference))}`;
  return `${sign}${show(Math.round((Math.abs(difference) / median) * 100))} %`;
}

const OTHER: Record<LeftOut["field"], string> = {
  platform: "de otra red",
  account: "de otra cuenta",
  distribution: "con otra distribución",
  intent: "hechos para otra cosa",
  format: "con otro formato",
  days: "medidos con otra cantidad de días publicados",
  audience: "para otra audiencia",
  publication: "de una publicación que ya está contada",
};
const UNTOLD: Record<Requirement, string> = {
  platform: "sin red",
  account: "sin cuenta",
  distribution: "sin distribución",
  intent: "sin previsión que diga para qué son",
  format: "sin previsión que diga el formato",
  days: "sin fechas que alcancen para saber cuántos días llevaban",
};
const leftText = ({ field, told, count }: LeftOut) =>
  `${videosText(count)} ${told ? OTHER[field] : UNTOLD[field as Requirement]}`;

const namesOf = (fields: readonly Requirement[]) => listed.format(fields.map((field) => `«${requirements[field]}»`));

/** Where the person fills in what this video does not say. */
function MissingNote({ missing }: { missing: readonly Requirement[] }) {
  const ofScript = missing.filter((field) => field === "intent" || field === "format");
  const ofReading = missing.filter((field) => field !== "intent" && field !== "format");
  const days = ofReading.includes("days")
    ? " Los días salen de la fecha en que se publicó y la fecha en que leíste los números."
    : "";
  return (
    <p className="text-sm">
      Para compararlo con tus otros videos falta saber más de este.{" "}
      {ofReading.length ? `Con «Corregir la última» completá ${namesOf(ofReading)}.${days} ` : null}
      {ofScript.length
        ? `${namesOf(ofScript)} sale del guion: elegilo en la previsión, acá arriba, y completá en el guion lo que falte.`
        : null}
    </p>
  );
}

/** Whether a video made to sell brought somebody, whatever its views. */
function Sales({ state, values }: { state: SalesState; values: Outcome }) {
  const counted = (of: (metric: OriginMetric) => number | undefined) =>
    listed.format(
      originMetrics.flatMap((metric) => {
        const count = of(metric);
        return count ? [`${show(count)} ${metrics[metric].toLowerCase()}`] : [];
      }),
    );
  const views = values.views === undefined ? "" : ` Tuvo ${show(values.views)} reproducciones.`;
  const texts: Record<SalesState, string> = {
    met: `Cumplió lo que buscaba, vender: ${counted((metric) => attributedTo(values, metric))} con origen comprobable.${views}`,
    unattributed: `No se sabe si vendió: ${counted((metric) => values[metric])} sin atribución. Que hayan llegado después de publicar no prueba que vinieran de este video.`,
    none: "Es para vender y todavía no trajo consultas ni conversiones.",
    unmeasured: "Es para vender y falta anotar si trajo consultas o conversiones.",
  };
  return <p className="m-0 text-sm">{texts[state]}</p>;
}

function Differences({ reference: { differences, unmatched, unattributed } }: { reference: Reference }) {
  const { seconds, untold, field } = differences;
  const notes = [
    seconds && `Duran entre ${seconds[0]} y ${seconds[1]} s.`,
    untold && `${videosText(untold)} sin duración.`,
    field.campaign &&
      `No son todos de la misma campaña${field.campaign.length ? `: ${field.campaign.join(", ")}` : ""}.`,
    field.audience && `Hay videos sin audiencia anotada, junto a ${listed.format(field.audience)}.`,
    ...unattributed.map((metric) => `${metrics[metric]} no se compara: falta decir de dónde vinieron.`),
    ...unmatched.map(({ metric, videos }) => {
      const having = videos === 1 ? "1 lo tiene" : `${videos} lo tienen`;
      return `${metrics[metric]} sin referencia: ${having} en las mismas condiciones y hacen falta ${MIN_COMPARABLE}.`;
    }),
  ].filter(Boolean);
  if (!notes.length) return null;
  return (
    <ul className="m-0 list-none space-y-1 p-0 text-sm text-muted-foreground">
      {notes.map((note) => (
        <li key={String(note)}>{note}</li>
      ))}
    </ul>
  );
}

/** What the compared videos have in common, in one line. */
function commonText({ intent, format, videos }: Reference, { platform, account, distribution }: Outcome) {
  const days = videos.map((video) => video.days);
  const [fewest, most] = [Math.min(...days), Math.max(...days)];
  const age = fewest === most ? `a los ${most} días` : `entre ${fewest} y ${most} días después de publicar`;
  return [
    platform && platforms[platform],
    account,
    distribution && distributions[distribution],
    intentLabel(intent),
    shapeLabel(format),
    `medidos ${age}`,
  ]
    .filter(Boolean)
    .join(" · ");
}

const rangeOf = ({ lowest, highest }: ReferenceMetric) => `De ${show(lowest)} a ${show(highest)}`;

function Compared({ reference }: { reference: Reference }) {
  return (
    <table className="w-full table-fixed text-right text-sm tabular-nums">
      <thead>
        <tr className="text-muted-foreground">
          <th scope="col" className="w-[34%] text-left">
            Medición
          </th>
          <th scope="col">Este</th>
          <th scope="col">Mediana</th>
          <th scope="col" className="pl-2">
            Diferencia
          </th>
        </tr>
      </thead>
      <tbody>
        {reference.metrics.map((entry) => (
          <tr key={entry.metric} className="border-b align-top">
            <th scope="row" className="py-2 text-left font-normal">
              {metrics[entry.metric]}
              <span className="block text-xs text-muted-foreground">
                {rangeOf(entry)}, en {videosText(entry.videos)}
              </span>
            </th>
            <td className="py-2">{show(entry.value)}</td>
            <td className="py-2">{show(entry.median)}</td>
            <td className="py-2 font-medium wrap-anywhere">{distance(entry)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * The reference of the last measurement.
 *
 * @param props the video, the revision that was measured last (another one asks again) and its values.
 */
export function ReferenceSection({ vid, revision, values }: { vid: string; revision: number; values: Outcome }) {
  const api = useApi();
  const [open, setOpen] = useState(false);
  const query = useQuery({
    queryKey: ["video", vid, "reference", revision],
    queryFn: (): Promise<Reference | null> => api.call(api.rpc.api.outcomes[":vid"].reference.$get({ param: { vid } })),
    gcTime: 0,
  });
  const reference = query.data;
  const left = reference?.leftOut ?? [];
  const found = reference?.videos.length ?? 0;
  return (
    <section aria-labelledby="reference-title" className="mt-6 grid gap-3">
      <h3 id="reference-title" className="m-0 text-base font-medium">
        Contra tus propios videos
      </h3>
      {query.isPending ? <p role="status">Buscando videos comparables…</p> : null}
      {query.isError ? (
        <ApiErrorNotice
          title="No pude comparar este video con los demás."
          error={query.error}
          onRetry={() => void query.refetch()}
        />
      ) : null}
      {reference?.sales ? <Sales state={reference.sales} values={values} /> : null}
      {reference?.missing.length ? <MissingNote missing={reference.missing} /> : null}
      {reference && !reference.missing.length && found < MIN_COMPARABLE ? (
        <p className="text-sm">
          Todavía no hay referencia: {found === 1 ? "hay 1 video comparable" : `hay ${found} videos comparables`} y
          hacen falta {MIN_COMPARABLE}.
        </p>
      ) : null}
      {reference && found >= MIN_COMPARABLE ? (
        <>
          <p className="m-0 text-sm text-muted-foreground wrap-anywhere">
            {videosText(found)} · {commonText(reference, values)}
          </p>
          {reference.metrics.length ? <Compared reference={reference} /> : null}
          <Differences reference={reference} />
        </>
      ) : null}
      {found || left.length ? (
        <Collapsible label="Qué videos se compararon" open={open} onOpenChange={setOpen}>
          <ul className="m-0 list-none space-y-1 p-0 pt-2 text-sm wrap-anywhere">
            {reference!.videos.map((video) => (
              <li key={video.vid}>
                <a href={`/v/${video.vid}`} className="underline">
                  {video.title}
                </a>
                , {video.days === 1 ? "1 día publicado" : `${video.days} días publicado`}
              </li>
            ))}
            {left.length ? (
              <li className="text-muted-foreground">Quedaron afuera {listed.format(left.map(leftText))}.</li>
            ) : null}
            {reference!.truncated ? (
              <li className="text-muted-foreground">Se leyeron solo los últimos que mediste.</li>
            ) : null}
          </ul>
        </Collapsible>
      ) : null}
    </section>
  );
}
