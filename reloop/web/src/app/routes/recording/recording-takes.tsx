/**
 * Only voice takes enter the transcript comparison. Looking at a suggestion or a preview never
 * accepts it, advances the script or changes a library file.
 * @module recording-takes
 */
import { useQuery } from "@tanstack/react-query";
import { Bookmark, Check, Play, RefreshCw } from "lucide-react";
import { useState } from "react";
import { Button, IconButton } from "../../../ui/button.tsx";
import { Collapsible } from "../../../ui/collapsible.tsx";
import { ApiError } from "../../api/api-client.ts";
import { useApi } from "../../api/api-context.tsx";
import { ApiErrorNotice } from "../../components/api-error-notice.tsx";
import { newId } from "../production/data.ts";
import { useRemember } from "../production/use-remember.ts";
import { clockTime } from "../video/model/time.ts";
import { recordingTakesQuery, type RecordingEvidence, type RecordingSession } from "./recording-queries.ts";
import { RecordingVideoPicker, UnlinkVideo, useRecordingLibrary } from "./recording-videos.tsx";
import { RecordingPreview, type PreviewSource } from "./recording-preview.tsx";
import type { RecordingControls } from "./use-recording.ts";

type Video = RecordingEvidence["videos"][number];
type SpokenBlock = RecordingEvidence["blocks"][number];
type Take = SpokenBlock["takes"][number];
type TakeProps = RecordingControls & { session: RecordingSession; lite: boolean };
const transcriptLabels = {
  ready: "Con transcripción",
  error: "Falló la transcripción. Pedí que la vuelvan a hacer.",
  working: "Transcribiendo… Actualizá al terminar.",
  missing: "Sin transcripción. Pedí que transcriban el video para comparar las frases.",
  unavailable: "El video ya no está en la biblioteca.",
};

function LineEvidence({ block, onPlay }: { block: SpokenBlock; onPlay: (take: Take) => void }) {
  const count = block.takes.length;
  return (
    <li className="grid gap-2 py-4">
      <h4 className="flex flex-wrap items-center gap-2 font-semibold">
        {block.label}
        {count ? (
          <span className="text-xs font-normal text-muted-foreground">
            {" "}
            · {count === 1 ? "1 toma" : `${count} tomas`}
          </span>
        ) : null}
      </h4>
      <p>{block.scripted}</p>
      {block.status === "unknown" ? (
        <p className="text-muted-foreground">Todavía no puedo comparar este bloque.</p>
      ) : null}
      {block.status === "missing" ? (
        <p className="text-warning-foreground">No encontré esta frase en las tomas.</p>
      ) : null}
      {block.takes.map((take, index) => {
        const range = `${clockTime(take.start)} a ${clockTime(take.end)}`;
        return (
          <div key={`${take.videoId}/${index}`} className="border-l-2 pl-3">
            <Button
              variant="ghost"
              size="sm"
              className="-ml-2"
              aria-label={`Ver toma ${index + 1} de ${block.label}, ${range}`}
              onClick={() => onPlay(take)}
            >
              <Play aria-hidden="true" />
              Toma {index + 1} · {range}
            </Button>
            {take.difference ? (
              <p className="text-muted-foreground">
                Dijiste <span className="font-medium text-foreground">{take.spoken}</span>
              </p>
            ) : (
              <p className="text-muted-foreground">Coincide con el guion.</p>
            )}
          </div>
        );
      })}
    </li>
  );
}

/** Keep the person's own words for the next scripts, only when they ask for it. */
function RememberWording({ suggestion }: { suggestion: RecordingEvidence["suggestions"][number] }) {
  const [id] = useState(newId);
  const remember = useRemember();
  if (remember.isSuccess)
    return (
      <p role="status" className="flex items-center gap-1.5 text-sm">
        <Check className="size-4" aria-hidden="true" /> Claude lo va a recordar.
      </p>
    );
  return (
    <>
      <Button
        variant="link"
        className="px-0"
        disabled={remember.isPending}
        onClick={() =>
          remember.mutate({
            id,
            text: `Usar «${suggestion.spoken}» en lugar de «${suggestion.scripted}».`,
            source: `Lo dijiste así en ${suggestion.count} tomas`,
          })
        }
      >
        <Bookmark aria-hidden="true" /> Decirlo siempre así
      </Button>
      {remember.error ? <ApiErrorNotice title="No pude guardarlo." error={remember.error} /> : null}
    </>
  );
}

function TakeComparison({ session, disabled, send }: TakeProps) {
  const comparison = useQuery(recordingTakesQuery(useApi(), session.id));
  const [source, setSource] = useState<PreviewSource | null>(null);
  const retry = comparison.isError ? (
    <ApiErrorNotice
      title="No pude comparar las tomas."
      error={comparison.error}
      onRetry={() => void comparison.refetch()}
    />
  ) : null;
  const refreshable =
    comparison.data &&
    comparison.isFetchedAfterMount &&
    comparison.data.videos.length === session.videoIds.length &&
    comparison.data.videos.every((video, index) => session.videoIds[index] === video.id);
  const inaccessible = comparison.error instanceof ApiError && [401, 403, 404].includes(comparison.error.status);
  if (comparison.isError && (!refreshable || inaccessible)) return retry;
  if (!comparison.data || (comparison.isFetching && !refreshable))
    return <p role="status">Buscando las frases en las tomas…</p>;
  const { videos, blocks, suggestions } = comparison.data;
  const selected = source && videos.some((video) => video.id === source.video.id && video.transcript !== "unavailable");
  const byId = new Map(videos.map((video) => [video.id, video]));

  function viewTake(take: Take): void {
    const video = byId.get(take.videoId);
    if (video) setSource({ video, range: [take.start, take.end] });
  }

  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">Videos con voz</h3>
        <IconButton
          label="Actualizar comparación"
          icon={<RefreshCw />}
          disabled={comparison.isFetching}
          onClick={() => void comparison.refetch()}
        />
      </div>
      {retry}
      <ul className="divide-y">
        {videos.map((video: Video) => {
          const title = video.title || "Video sin título";
          return (
            <li key={video.id} className="flex min-w-0 items-center gap-2 py-2">
              <div className="min-w-0 flex-1">
                {video.transcript !== "unavailable" ? (
                  <Button
                    variant="ghost"
                    className="max-w-full px-0"
                    aria-label={`Revisar ${title}`}
                    onClick={() => setSource({ video })}
                  >
                    <Play aria-hidden="true" />
                    <span className="truncate">{title}</span>
                  </Button>
                ) : null}
                <p className="text-xs text-muted-foreground">{transcriptLabels[video.transcript]}</p>
              </div>
              <UnlinkVideo
                title={title}
                disabled={disabled}
                onRemove={() => send({ action: "video", videoId: video.id, linked: false })}
              />
            </li>
          );
        })}
      </ul>
      {selected ? (
        <RecordingPreview
          key={`${source.video.id}/${source.range?.join("-") ?? "all"}`}
          source={source}
          onClose={() => setSource(null)}
        />
      ) : null}
      {!comparison.isError && suggestions.length ? (
        <section className="grid gap-3">
          <h3 className="font-semibold">Tu forma de decirlo</h3>
          <p className="text-muted-foreground">
            Escuchá las tomas antes de decidir. Si lo preferís así, Claude lo usa en los próximos guiones.
          </p>
          {suggestions.map((suggestion) => (
            <div key={`${suggestion.blockId}/${suggestion.start}/${suggestion.videoId}`}>
              <p>
                Dijiste «{suggestion.spoken}» en lugar de «{suggestion.scripted}» en {suggestion.count} tomas.
              </p>
              <RememberWording suggestion={suggestion} />
            </div>
          ))}
        </section>
      ) : null}
      <section>
        <h3 className="font-semibold">Lo que se grabó</h3>
        <p className="mt-1 text-muted-foreground">
          {comparison.isError
            ? "Estás viendo la comparación anterior."
            : "Las coincidencias son aproximadas. Tocá una toma para escucharla en contexto."}
        </p>
        <ol className="divide-y">
          {blocks.map((block) => (
            <LineEvidence key={block.id} block={block} onPlay={viewTake} />
          ))}
        </ol>
      </section>
    </>
  );
}

/** Load the library and the comparison only when Tomas is open. */
export function RecordingTakes(props: TakeProps) {
  const { session, disabled, send } = props;
  const [adding, setAdding] = useState(false);
  const linked = session.videoIds.length > 0;
  const library = useRecordingLibrary(adding || !linked);
  const picker = (
    <RecordingVideoPicker
      library={library}
      selected={session.videoIds}
      disabled={disabled}
      onChoose={(videoId) => send({ action: "video", videoId, linked: true }, () => setAdding(false))}
    />
  );
  return (
    <div className="grid gap-4 text-sm leading-relaxed [overflow-wrap:anywhere]">
      <p>Elegí los videos donde dijiste este guion. Podés desvincularlos sin borrar los originales.</p>
      {linked ? (
        <>
          <Collapsible label="Vincular otro video" open={adding} onOpenChange={setAdding} keepMounted>
            {picker}
          </Collapsible>
          <TakeComparison {...props} />
        </>
      ) : (
        picker
      )}
    </div>
  );
}
