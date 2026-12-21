/** An observation is a starting point for the next controlled change, never a conclusion about its cause. */
import { useNavigate } from "@tanstack/react-router";
import { ChartColumn, FlaskConical } from "lucide-react";
import { useState } from "react";
import { newDraft } from "./draft.ts";
import { metrics, metricNames } from "../../../comun/outcomes.ts";
import type { Asset } from "../../../comun/production/catalog.ts";
import type { Metric } from "../../../comun/production/workspace.ts";
import { Button } from "../../../ui/button.tsx";
import { SelectField } from "../../../ui/fields.tsx";
import { address } from "./links.tsx";
import { contrast, experimentRequest, sharingProfile } from "./experiments.ts";
import { choiceTitle, type Project } from "./project-model.ts";

const format = (value: number) => value.toLocaleString("es-AR", { maximumFractionDigits: 4 });
const option = (asset: Asset) => ({ value: asset.key, label: choiceTitle(asset.title) });
export function ExperimentView({
  assets,
  projects,
  project,
  lite,
  measure,
}: {
  assets: Asset[];
  projects: Project[];
  project: Project | undefined;
  lite: boolean;
  measure: (id: string) => void;
}) {
  const navigate = useNavigate();
  const measured = assets.filter((asset) => asset.result);
  const [selected, setSelected] = useState("");
  const [comparison, setComparison] = useState("");
  const first = measured.find((asset) => asset.key === selected) ?? measured[0];
  const values = first?.result?.values;
  const [chosen, setChosen] = useState<Metric | "">("");
  const metric = chosen || project?.plan?.metric || metricNames.find((name) => values?.[name] != null) || "inquiries";
  const eligible = first && !project ? measured.filter(sharingProfile(first, projects)) : measured;
  const matches = first ? eligible.filter((asset) => contrast(first, asset, metric)) : [];
  const second = matches.find((asset) => asset.key === comparison) ?? matches[0];
  const difference = first && second ? contrast(first, second, metric) : null;
  const unit = metric === "costPerCustomer" && values?.currency ? " " + values.currency : "";
  const videos = assets.filter((asset) => asset.kind === "video");
  const [target, setTarget] = useState("");
  const targetVideo = videos.find((asset) => asset.key === target) ?? first ?? videos[0];
  function start() {
    if (!first || !second) return;
    void navigate({
      href: address("create", lite, { project: project?.id, kind: "experiment", attach: first.key + "," + second.key }),
      state: { productionDraft: newDraft(experimentRequest(first, second, metric)) },
    });
  }
  return (
    <section className="mt-8 space-y-4">
      <h2 className="display-title text-2xl">{project?.plan?.goal || "Resultados"}</h2>
      {!first ? (
        <p className="text-muted-foreground">
          {videos.length
            ? "Cargá lo que pasó después de publicar. Podés empezar por un solo dato."
            : "Cuando tengas un video, vas a poder registrar los resultados acá."}
        </p>
      ) : null}
      {videos.length ? (
        <div className="flex flex-wrap items-end gap-2">
          <label className="grid min-w-0 flex-1 basis-56 gap-1 text-sm">
            Video
            <SelectField
              value={targetVideo?.key ?? ""}
              options={videos.map(option)}
              onValueChange={(value) => {
                setTarget(value);
                setSelected(value);
                setComparison("");
              }}
            />
          </label>
          <Button variant="outline" onClick={() => targetVideo && measure(targetVideo.key.slice(6))}>
            <ChartColumn />
            {targetVideo?.result ? "Ver mediciones" : "Cargar resultados"}
          </Button>
        </div>
      ) : null}
      {first && values && targetVideo === first ? (
        <>
          <p className="text-sm text-muted-foreground">
            {values.campaign} · {values.audience} · {values.from} al {values.to}
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1 text-sm">
              Qué comparar
              <SelectField
                options={metricNames.map((name) => ({ value: name, label: metrics[name] }))}
                value={metric}
                onValueChange={(value) => {
                  setChosen(value as Metric);
                  setComparison("");
                }}
              />
            </label>
            {second ? (
              <label className="grid gap-1 text-sm">
                Comparar con
                <SelectField options={matches.map(option)} value={second.key} onValueChange={setComparison} />
              </label>
            ) : null}
          </div>
          <ul aria-label={metrics[metric]} className="divide-y border-y">
            {(second ? [first, second] : [first]).map((asset) => {
              const value = asset.result?.values[metric];
              return (
                <li key={asset.key} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-3">
                  <span className="min-w-0 flex-1 basis-48 text-sm">{choiceTitle(asset.title)}</span>
                  <strong className="display-title text-2xl tabular-nums">
                    {value != null ? format(value) + unit : "Sin dato"}
                  </strong>
                </li>
              );
            })}
          </ul>
          {difference ? (
            <div className="space-y-3">
              <p>
                {difference.delta === 0
                  ? "El valor fue igual en las dos piezas."
                  : "La segunda registró " +
                    format(Math.abs(difference.delta)) +
                    unit +
                    (difference.delta > 0 ? " más." : " menos.")}{" "}
                La diferencia no demuestra qué la causó.
              </p>
              <Button onClick={start}>
                <FlaskConical />
                Probar otro inicio
              </Button>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              Elegí un proyecto o dos piezas de la misma persona con el mismo indicador, audiencia, campaña y fechas.
              Los costos también tienen que estar en la misma moneda.
            </p>
          )}
        </>
      ) : null}
      {assets
        .filter((asset) => asset.kind === "story" && (asset.replies != null || asset.note))
        .map((asset) => (
          <p key={asset.key} className="border-t pt-3 text-sm">
            <strong>{asset.title}</strong>
            {asset.replies != null ? " · " + asset.replies + " respuestas" : ""}
            {asset.note ? " · " + asset.note : ""}
          </p>
        ))}
    </section>
  );
}
