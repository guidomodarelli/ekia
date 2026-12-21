/** The library picker and the comparison share one dialog and keep the existing page underneath. */
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Film, ListRestart, Search, X } from "lucide-react";
import { useState } from "react";
import { EDITS, sharedDuration, validInterval, type Comparison, type EditSource } from "../../../comun/comparison.ts";
import { isVideoId } from "../../../comun/video-id.ts";
import { Button } from "../../../ui/button.tsx";
import { EmptyState } from "../../../ui/empty-state.tsx";
import { TextInput } from "../../../ui/fields.tsx";
import { Skeleton } from "../../../ui/skeleton.tsx";
import { ApiError } from "../../api/api-client.ts";
import { useApi } from "../../api/api-context.tsx";
import { videosQuery } from "../../api/queries/library.ts";
import { ApiErrorNotice } from "../../components/api-error-notice.tsx";
import type { PlaybackStart } from "./compare-button.tsx";
import { comparisonQuery } from "./compare-queries.ts";
import { ComparisonPlayer } from "./comparison-player.tsx";
import { DecisionEditor } from "./decision-editor.tsx";
import { useDecision, type DraftStorage } from "./use-decision.ts";

interface CompareProps extends DraftStorage {
  baseId: string;
  alternativeId: string;
  select: (alternative: string) => void;
  choose: () => void;
  initial: PlaybackStart | null;
  lite: boolean;
}

const normalize = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
const displayDate = new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeStyle: "short" });

function LibraryPicker({ baseId, select }: Pick<CompareProps, "baseId" | "select">) {
  const videos = useQuery(videosQuery(useApi()));
  const [search, setSearch] = useState("");
  const all = videos.data ?? [];
  const current = all.find((video) => video.vid === baseId);
  const alternatives = all.filter((video) => video.vid !== baseId);
  const term = normalize(search);
  const matching = alternatives.filter((video) => normalize(video.title ?? "").includes(term));
  matching.sort(
    (first, second) => Number(second.folder === current?.folder) - Number(first.folder === current?.folder),
  );
  return (
    <section className="mx-auto grid w-full max-w-2xl gap-4 py-2">
      <h2 className="display-title text-xl [overflow-wrap:anywhere]">Elegí otra edición de la biblioteca</h2>
      {current ? (
        <p className="m-0 text-sm text-muted-foreground [overflow-wrap:anywhere]">A · {current.title}</p>
      ) : null}
      {videos.isPending ? (
        <div role="status" aria-busy="true">
          <span className="sr-only">Cargando la biblioteca…</span>
          <Skeleton className="h-10 w-full" />
          <Skeleton className="mt-4 h-32 w-full" />
        </div>
      ) : null}
      {videos.isError ? (
        <ApiErrorNotice
          title="No pude cargar la biblioteca."
          error={videos.error}
          onRetry={() => void videos.refetch()}
        />
      ) : null}
      {videos.isSuccess && !alternatives.length ? (
        <EmptyState title="Todavía no hay otra edición" icon={<Film />}>
          Subí otra versión a la biblioteca para comparar los dos videos.
        </EmptyState>
      ) : null}
      {alternatives.length ? (
        <>
          <div className="relative">
            <Search
              aria-hidden="true"
              className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <TextInput
              type="search"
              className="pl-9"
              aria-label="Buscar en la biblioteca"
              placeholder="Buscar en la biblioteca"
              value={search}
              onChange={(event) => setSearch(event.currentTarget.value)}
            />
          </div>
          {matching.length ? (
            <ul className="m-0 list-none divide-y p-0">
              {matching.map((video) => (
                <li key={video.vid}>
                  <Button
                    variant="ghost"
                    className="h-auto w-full justify-start gap-3 py-3 text-left whitespace-normal"
                    onClick={() => select(video.vid)}
                  >
                    <Film aria-hidden="true" className="text-muted-foreground" />
                    <span className="grid min-w-0 flex-1 gap-1 [overflow-wrap:anywhere]">
                      <span>{video.title || "Video"}</span>
                      <span className="text-xs font-normal text-muted-foreground">
                        {displayDate.format(new Date(video.created))}
                        {video.duration ? ` · ${video.duration.toFixed(1)} s` : ""}
                      </span>
                    </span>
                    <ChevronRight aria-hidden="true" />
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              title="No encontré esa edición"
              action={
                <Button variant="outline" onClick={() => setSearch("")}>
                  <X aria-hidden="true" />
                  Limpiar búsqueda
                </Button>
              }
            >
              Probá con otra parte del título.
            </EmptyState>
          )}
        </>
      ) : null}
    </section>
  );
}

function Workspace({ pair, initial, choose, lite, drafts, setDrafts }: CompareProps & { pair: Comparison }) {
  const [measured, setMeasured] = useState<Partial<Record<EditSource, number>>>({});
  const [missing, setMissing] = useState<Partial<Record<EditSource, boolean>>>({});
  const failed = EDITS.find((source) => missing[source]);
  // A known length is an upper bound, not proof that the other edition reaches that point.
  const bothKnown = EDITS.every((source) => pair[source].duration != null || measured[source] !== undefined);
  const duration = bothKnown
    ? Math.min(sharedDuration(pair), measured.base ?? Infinity, measured.alternative ?? Infinity)
    : Infinity;
  const decision = useDecision(pair, { drafts, setDrafts });
  const displayed = decision.draft.range ?? { start: "0", end: Number.isFinite(duration) ? String(duration) : "" };
  const valid =
    bothKnown &&
    !!displayed.start &&
    !!displayed.end &&
    validInterval(Number(displayed.start), Number(displayed.end), duration);
  return (
    <div className="grid gap-5 lg:h-full lg:grid-cols-[minmax(0,1fr)_22rem] lg:grid-rows-[minmax(0,1fr)]">
      <ComparisonPlayer
        pair={pair}
        initial={initial}
        duration={duration}
        range={displayed}
        valid={valid}
        failed={failed}
        report={(source, unavailable) => setMissing((previous) => ({ ...previous, [source]: unavailable }))}
        locked={decision.locked}
        choose={choose}
        update={(range) => decision.edit({ range })}
        measure={(source, seconds) =>
          setMeasured((previous) => (previous[source] === seconds ? previous : { ...previous, [source]: seconds }))
        }
      />
      <DecisionEditor pair={pair} range={displayed} valid={valid && !failed} lite={lite} decision={decision} />
    </div>
  );
}

function OpenComparison(props: CompareProps) {
  const { baseId, alternativeId, choose } = props;
  const pair = useQuery(comparisonQuery(useApi(), baseId, alternativeId));
  const unavailable = pair.error instanceof ApiError && [401, 403, 404, 409].includes(pair.error.status);
  if (pair.data && !unavailable) return <Workspace {...props} pair={pair.data} />;
  return (
    <>
      <Button variant="outline" onClick={choose}>
        <ListRestart aria-hidden="true" />
        Elegir otra edición
      </Button>
      {pair.isPending ? (
        <div role="status" aria-busy="true">
          <span className="sr-only">Cargando las ediciones…</span>
          <Skeleton className="mt-4 h-[50svh] w-full" />
        </div>
      ) : null}
      {pair.isError ? (
        <ApiErrorNotice title="No pude abrir la comparación." error={pair.error} onRetry={() => void pair.refetch()} />
      ) : null}
    </>
  );
}

export default function CompareContent(props: CompareProps) {
  return isVideoId(props.alternativeId) ? (
    <OpenComparison key={props.alternativeId} {...props} />
  ) : (
    <LibraryPicker baseId={props.baseId} select={props.select} />
  );
}
