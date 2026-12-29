/** A linked idea fetches the reading only on demand. Drafts have neither a time axis nor a retention series. */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { ScriptVersionStatus } from "../../../comun/script-verdicts.ts";
import { useApi } from "../../api/api-context.tsx";
import { scriptQuery, scriptVerdictsQuery, type Script } from "../../api/queries/scripts.ts";
import { ApiErrorNotice } from "../../components/api-error-notice.tsx";
import { Evidence, OriginalPassage } from "./interest-point.tsx";
import type { PassagePlace } from "./reading-notes.ts";

type Jump = (place: PassagePlace, quote: string) => void;

function Reading({
  version,
  script,
  onShow,
}: {
  version: ScriptVersionStatus;
  script: string;
  onShow?: Jump | undefined;
}) {
  const { opening, verdict } = version;
  if (!verdict) return <p>G{opening} · Lectura pendiente</p>;
  const { interest = [], noRisk, impression, blind, revision } = verdict;
  const risk = interest.find((p) => p.source === "prediction" || p.source === "reported");
  const passages = new Map<string, typeof interest>();
  for (const point of interest) {
    const key = JSON.stringify([point.at, point.field, point.quote]);
    const group = passages.get(key) ?? [];
    group.push(point);
    passages.set(key, group);
  }
  return (
    <section className="mt-2 grid min-w-0 gap-1">
      <strong>
        V{revision} · G{opening}
      </strong>
      {risk && !onShow ? (
        <p className="m-0">
          Para revisar la idea · {risk.at} · {risk.reason}
        </p>
      ) : noRisk ? (
        <p className="m-0">Sin riesgo señalado. {noRisk}</p>
      ) : null}
      {impression ? (
        <p className="m-0">
          {blind ? "Primera lectura independiente" : "Lectura informada"} · {impression.understood}
          <br />
          Expectativa · {impression.expects}
          <br />
          Motivo para irse · {impression.leave}
        </p>
      ) : null}
      {interest.length ? (
        <table
          aria-label={`Interés por frase de la V${revision} con G${opening}`}
          className="w-full table-fixed text-left"
        >
          <thead>
            <tr>
              <th scope="col" className="w-2/5">
                Frase
              </th>
              <th scope="col">Qué cambia y qué hacer</th>
            </tr>
          </thead>
          <tbody>
            {[...passages.values()].map((points, index) => {
              const { at, quote, field } = points[0]!;
              return (
                <tr key={index} className="border-t align-top">
                  <th scope="row" className="py-2 pr-2 font-normal">
                    {at} {field === "card" ? "· Placa" : field === "shot" ? "· Toma" : ""} · «{quote}»
                    {onShow ? (
                      <button
                        className="block cursor-pointer text-primary underline"
                        type="button"
                        onClick={() => onShow(at === "G" ? { at, opening } : { at }, quote)}
                      >
                        Ir a {at === "G" ? "G" + opening : at}
                      </button>
                    ) : null}
                    <OriginalPassage
                      script={script}
                      revision={revision}
                      opening={verdict.originalOpening ?? opening}
                      at={at}
                      field={field}
                    />
                  </th>
                  <td className="py-2">
                    {points.map((point, order) => (
                      <p className="mt-0 mb-2 last:mb-0" key={order}>
                        <Evidence point={point} />
                      </p>
                    ))}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : null}
    </section>
  );
}

export function InterestSummary({
  script,
  unsaved = false,
  onShow,
}: {
  script: Script;
  unsaved?: boolean;
  onShow?: Jump;
}) {
  const query = useQuery(scriptVerdictsQuery(useApi(), script.id, script.editado));
  const { data } = query;
  if (query.error)
    return onShow ? null : (
      <ApiErrorNotice title="No pude traer la lectura." error={query.error} onRetry={() => void query.refetch()} />
    );
  if (!data) return onShow ? null : <p role="status">Buscando la lectura…</p>;
  const available = data.versions.some((v) => v.verdict?.interest?.length || v.verdict?.noRisk);
  if (unsaved || data.editado !== script.editado || !available)
    return onShow && !available && !data.verdicts.some((v) => v.interest?.length || v.noRisk) ? null : (
      <p className="text-sm">Mapa de interés pendiente para esta versión.</p>
    );
  const views = data.versions.map((version) => (
    <Reading key={version.opening} version={version} script={script.id} onShow={onShow} />
  ));
  if (!onShow) return views;
  const first = data.versions
    .flatMap((v) => v.verdict?.interest ?? [])
    .find((p) => p.source === "prediction" || p.source === "reported");
  return (
    <details className="my-3 text-sm wrap-anywhere">
      <summary className="cursor-pointer font-medium">
        Interés por frase{first ? " · " + first.at + " · " + first.reason : ""}
      </summary>
      {views}
    </details>
  );
}

export function LinkedInterest({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  const script = useQuery({ ...scriptQuery(useApi(), id), enabled: open });
  return (
    <details className="mt-1 text-sm wrap-anywhere" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer text-primary">Interés del guion</summary>
      {open ? (
        script.error ? (
          <ApiErrorNotice title="No pude traer el guion." error={script.error} onRetry={() => void script.refetch()} />
        ) : script.data ? (
          <InterestSummary script={script.data} />
        ) : (
          <p role="status">Buscando el guion…</p>
        )
      ) : null}
    </details>
  );
}
