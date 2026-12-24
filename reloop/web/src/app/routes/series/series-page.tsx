/**
 * Series (`/series`): the person plans several reels connected by a topic, one per day (an objection of the clients per
 * episode, a question, a mistake, a step of a process). Above, «Pedile una serie a Claude»: the topic and how many
 * episodes; the request goes to Claude's queue (`useClaudeRequest`), its state and its questions stay under the form and
 * the series shows up here by itself. Below, each series as a section with its episodes as rows: day, topic, what it is for, format and whether it
 * already has a script (with its state, the one Guiones keeps), all corrected right there, and «Crear guion» on each
 * episode (Guiones with the composer loaded, `?episode=<id>`).
 *
 * A series Claude saves from its chat shows up when the person comes back to the tab. A
 * deleted series goes to the trash for 7 days, with «Deshacer». The saving of each series is `useSeriesEditor`.
 */
import { Link } from "@tanstack/react-router";
import { ALL_SCRIPTS_HASH } from "../preproduction/script-view.ts";
import { useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarRange } from "lucide-react";
import { EmptyState } from "../../../ui/empty-state.tsx";
import { Skeleton } from "../../../ui/skeleton.tsx";
import { notify } from "../../../ui/toaster.tsx";
import { useApi } from "../../api/api-context.tsx";
import { scriptListQuery } from "../../api/queries/scripts.ts";
import { seriesKeys, seriesListQuery, seriesQuery, type Series, type SeriesChanges } from "../../api/queries/series.ts";
import { ApiErrorNotice, reasonForPerson } from "../../components/api-error-notice.tsx";
import { SidebarLayout } from "../../components/sidebar-layout.tsx";
import { useClaudeRequest } from "../production/use-claude-request.tsx";
import { SeriesRequestBox } from "./series-request-box.tsx";
import { SeriesSection } from "./series-section.tsx";
import { mergeSeries, seriesRequest } from "./series-model.ts";

const PAGE_TITLE = "Series | Reloop";
const DELETED_NOTICE = "Borraste la serie. Se elimina del todo en 7 días.";

/**
 * The page.
 *
 * @returns Series with the shared sidebar.
 */
export function SeriesPage() {
  const api = useApi();
  const queryClient = useQueryClient();
  const list = useQuery(seriesListQuery(api));
  const claude = useClaudeRequest({
    kind: "series",
    onSaved: () => void queryClient.invalidateQueries({ queryKey: seriesKeys.list }),
  });
  // the scripts made from each episode: until they arrive nothing says «Sin guion» (null), and the series show anyway
  const scriptList = useQuery(scriptListQuery(api));
  const scripts = scriptList.data?.guiones ?? null;
  const online = !list.isError;
  const series = list.data ?? [];

  useEffect(() => {
    document.title = PAGE_TITLE;
  }, []);

  const save = useMutation({
    mutationKey: ["series", "save"],
    mutationFn: ({ id, changes }: { id: string; changes: SeriesChanges }) =>
      api.call(api.rpc.api.series[":id"].$patch({ param: { id }, json: changes })),
  });
  const remove = useMutation({
    mutationKey: ["series", "delete"],
    mutationFn: (id: string) => api.call(api.rpc.api.series[":id"].$delete({ param: { id } })),
  });
  const restore = useMutation({
    mutationKey: ["series", "restore"],
    mutationFn: (id: string) => api.call(api.rpc.api.series[":id"].restore.$post({ param: { id } })),
  });

  /** A series came from Reloop: the list takes it unless it already has a newer one. */
  function takeSeries(saved: Series): void {
    queryClient.setQueryData<Series[]>(seriesKeys.list, (current) => mergeSeries(current ?? [], saved));
  }

  async function deleteSeries(target: Series): Promise<void> {
    let deleted = false;
    try {
      await remove.mutateAsync(target.id);
      deleted = true;
    } catch (deleteError) {
      notify.error(`No se pudo borrar la serie: ${reasonForPerson(deleteError)}`);
    }
    await queryClient.invalidateQueries({ queryKey: seriesKeys.list });
    if (deleted) notify.undoable(DELETED_NOTICE, () => restoreSeries(target.id));
  }

  async function restoreSeries(id: string): Promise<void> {
    try {
      await restore.mutateAsync(id);
    } catch (restoreError) {
      notify.error(`No se pudo recuperar la serie: ${reasonForPerson(restoreError)}`);
    }
    await queryClient.invalidateQueries({ queryKey: seriesKeys.list });
  }

  return (
    <SidebarLayout
      sidebar={{ active: "preproduction" }}
      header={
        <div className="flex items-center gap-2 text-sm">
          <Link to="/preproduction" hash={ALL_SCRIPTS_HASH} className="font-medium hover:underline">
            Guiones
          </Link>
          <span aria-hidden="true">/</span>
          <span className="text-muted-foreground">Series</span>
        </div>
      }
    >
      <main className="mx-auto flex min-h-[calc(100svh-61px)] max-w-[760px] flex-col px-4 pt-[30px] pb-16 sm:px-6 sm:pt-11">
        <h1 className="mt-1 display-title text-[40px] leading-none sm:text-5xl">Tus series</h1>

        <SeriesRequestBox
          online={online}
          sending={claude.sending}
          onAsk={(input) => claude.send(seriesRequest(input))}
        />
        {claude.status}

        <div className="mt-10">
          {/* a failed refetch keeps the last list on screen, under the notice */}
          {list.isError ? (
            <div className="mb-6">
              <ApiErrorNotice
                title="No se pudieron traer tus series."
                error={list.error}
                onRetry={() => void list.refetch()}
              />
            </div>
          ) : null}
          {/* a failed refresh keeps the scripts it had, under the notice */}
          {scriptList.isError ? (
            <div className="mb-6">
              <ApiErrorNotice
                title="No se pudieron traer tus guiones."
                error={scriptList.error}
                onRetry={() => void scriptList.refetch()}
              />
            </div>
          ) : null}
          {list.data === undefined ? (
            list.isError ? null : (
              <div aria-busy="true" aria-label="Cargando tus series" className="flex flex-col gap-6">
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-16 w-full" />
              </div>
            )
          ) : !series.length ? (
            <EmptyState title="Todavía no tenés series" icon={<CalendarRange />} className="mx-auto max-w-[360px] py-6">
              Contale a Claude de qué va la primera arriba: él arma los episodios y los ves acá.
            </EmptyState>
          ) : (
            series.map((one) => (
              <SeriesSection
                key={one.id}
                series={one}
                scripts={scripts}
                online={online}
                send={(id, changes) => save.mutateAsync({ id, changes })}
                fetchCurrent={(id) => queryClient.fetchQuery({ ...seriesQuery(api, id), staleTime: 0 })}
                onSeries={takeSeries}
                onDelete={() => deleteSeries(one)}
              />
            ))
          )}
        </div>
      </main>
    </SidebarLayout>
  );
}
