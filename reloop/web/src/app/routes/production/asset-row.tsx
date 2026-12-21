/** Direct links for the current task. Approval and manual publication are separate decisions. */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChartColumn, Check, Columns2, MessageSquare, Undo2, Video } from "lucide-react";
import { assetLabels, stages, type Asset } from "../../../comun/production/catalog.ts";
import { Button } from "../../../ui/button.tsx";
import { useApi } from "../../api/api-context.tsx";
import { ApiErrorNotice } from "../../components/api-error-notice.tsx";
import { recordingHref } from "../recording/recording-links.ts";
import { address, assetHref, LocalLink } from "./links.tsx";
import { keys } from "./data.ts";

function PublicationMark({ asset }: { asset: Asset }) {
  const api = useApi();
  const cache = useQueryClient();
  const published = !!asset.publication?.published;
  const mark = useMutation({
    mutationFn: () =>
      api.call(
        api.rpc.api.production.publications[":id"].$put({
          param: { id: asset.key },
          json: { published: !published, revision: asset.publication?.revision ?? 0 },
        }),
      ),
    onSettled: () => cache.invalidateQueries({ queryKey: keys.catalog }),
  });
  return (
    <>
      <Button variant="outline" size="sm" disabled={mark.isPending} onClick={() => mark.mutate()}>
        {published ? <Undo2 /> : <Check />}
        {mark.isPending ? "Guardando…" : published ? "Deshacer marca" : "Marcar como publicado"}
      </Button>
      {mark.isError ? (
        <ApiErrorNotice title="No pude confirmar la marca. Revisá el estado." error={mark.error} />
      ) : null}
    </>
  );
}
export function AssetRow({
  asset,
  lite,
  project,
  alternate,
  measure,
  take = false,
  support = false,
}: {
  asset: Asset;
  lite: boolean;
  project: string;
  alternate?: string | undefined;
  measure: (id: string) => void;
  take?: boolean;
  support?: boolean;
}) {
  const video = asset.kind === "video";
  const id = asset.key.split(":")[1]!;
  const link = assetHref(asset, lite);
  const publishable = (video || asset.kind === "piece") && !take;
  const title = asset.title || assetLabels[asset.kind];
  return (
    <li className="grid items-center gap-3 py-4 sm:grid-cols-[minmax(12rem,1fr)_auto]">
      <div className="min-w-0">
        <p className="text-xs text-muted-foreground">
          {support ? "Apoyo visual" : take ? "Toma" : assetLabels[asset.kind]}
          {take ? "" : " · " + stages[asset.stage]}
          {asset.comments ? " · " + asset.comments + " por revisar" : ""}
          {asset.pauses ? " · Pausas por revisar" : ""}
        </p>
        <LocalLink href={link} className="mt-1 inline-block font-semibold hover:text-primary hover:underline">
          {title}
        </LocalLink>
        {asset.recording ? (
          <p className="text-sm text-muted-foreground">
            {asset.recording.completed} de {asset.recording.total} partes grabadas
            {asset.recording.pendingSupports ? " · " + asset.recording.pendingSupports + " apoyos pendientes" : ""}
          </p>
        ) : null}
      </div>
      <div className="flex max-w-md flex-wrap items-center gap-1 sm:justify-end">
        {asset.stage === "record" ? (
          <Button variant="outline" size="sm" asChild>
            <LocalLink href={recordingHref(id, lite)}>
              <Video />
              Grabar
            </LocalLink>
          </Button>
        ) : null}
        {video && !take ? (
          <Button variant="ghost" size="sm" asChild>
            <LocalLink href={link + "?compare=" + (alternate ?? "choose")}>
              <Columns2 />
              Comparar
            </LocalLink>
          </Button>
        ) : null}
        {video && !!asset.comments ? (
          <Button variant="ghost" size="sm" asChild>
            <LocalLink href={address("lessons", lite, { project, video: id })}>
              <MessageSquare />
              Devoluciones
            </LocalLink>
          </Button>
        ) : null}
        {video && !take ? (
          <Button variant="ghost" size="sm" onClick={() => measure(id)}>
            <ChartColumn />
            Resultados
          </Button>
        ) : null}
        {publishable && (asset.stage === "approved" || asset.stage === "published") ? (
          <PublicationMark asset={asset} />
        ) : null}
      </div>
    </li>
  );
}
