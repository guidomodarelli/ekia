/**
 * Series (`/series`): the person plans several reels connected by a topic, one per day (an objection of the clients per
 * episode, a question, a mistake, a step of a process). Above, «Pedile una serie a Claude»: the topic and how many
 * episodes; the request is copied for Claude's chat, Claude saves the series with `tools/series.py` and it shows up here
 * by itself. Below, each series as a section with its episodes as rows: day, topic, what it is for, format and whether it
 * already has a script (with its state, the one Guiones keeps), all corrected right there, and «Crear guion» on each
 * episode (Guiones with the composer loaded, `?episode=<id>`).
 *
 * A series Claude saves shows up when the person comes back to the tab, and every few seconds while a request waits. A
 * deleted series goes to the trash for 7 days, with «Deshacer». The saving of each series is `useSeriesEditor`.
 */
import { useEffect, useEffectEvent, useState } from "react";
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
import { copyText } from "../../lib/share.ts";
import { SeriesRequestBox, type SeriesAsk } from "./series-request-box.tsx";
import { SeriesSection } from "./series-section.tsx";
import { mergeSeries, seriesRequest } from "./series-model.ts";

const PAGE_TITLE = "Series | Reloop";
/** While a request waits for Claude, the list is asked again this often. */
const WAITING_POLL_MS = 5000;
/** A series saved up to this long before the request still counts as the answer (clocks differ a little). */
const REQUEST_CLOCK_SLACK_MS = 2000;
const WAITING_NOTICE = "Pegalo en el chat de Claude. La serie aparece acá sola cuando la guarde.";
const COPIED_FOR_CLAUDE = "Copiado: pegalo en el chat de Claude. La serie aparece acá sola.";
const COPY_REFUSED = "No se pudo copiar el pedido: el navegador no dejó usar el portapapeles. Probá de nuevo.";
const NOTICE_MS = 5000;
const DELETED_NOTICE = "Borraste la serie. Se elimina del todo en 7 días.";

/**
 * The page.
 *
 * @returns Series with the shared sidebar.
 */
export function SeriesPage() {
  const api = useApi();
  const queryClient = useQueryClient();
  const [requestedAt, setRequestedAt] = useState(0);
  const waiting = requestedAt > 0;
  const list = useQuery({
    ...seriesListQuery(api),
    refetchInterval: waiting ? WAITING_POLL_MS : false,
  });
  // the scripts made from each episode: until they arrive nothing says «Sin guion» (null), and the series show anyway
  const scriptList = useQuery(scriptListQuery(api));
  const scripts = scriptList.data?.guiones ?? null;
  const online = !list.isError;
  const series = list.data ?? [];

  useEffect(() => {
    document.title = PAGE_TITLE;
  }, []);

  // the series Claude saved after the request: the wait is over
  const onListData = useEffectEvent((all: Series[]) => {
    if (!requestedAt) return;
    const fresh = all.find((one) => Date.parse(one.createdAt) > requestedAt - REQUEST_CLOCK_SLACK_MS);
    if (!fresh) return;
    setRequestedAt(0);
    notify.info(`Claude guardó «${fresh.title}».`, NOTICE_MS);
  });
  useEffect(() => {
    if (list.data) onListData(list.data);
  }, [list.data]);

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

  async function ask(input: SeriesAsk): Promise<boolean> {
    if (!(await copyText(seriesRequest(input)))) {
      notify.error(COPY_REFUSED);
      return false;
    }
    notify.info(COPIED_FOR_CLAUDE, NOTICE_MS);
    setRequestedAt(Date.now());
    return true;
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
      sidebar={{ active: "series" }}
      header={<span className="text-xs font-medium text-muted-foreground">Series</span>}
    >
      <main className="mx-auto flex min-h-[calc(100svh-61px)] max-w-[760px] flex-col px-4 pt-[30px] pb-16 sm:px-6 sm:pt-11">
        <h1 className="mt-1 font-serif text-[40px] leading-none tracking-[-0.01em] sm:text-5xl">Tus series</h1>
        <p className="mt-2.5 text-[15px] leading-[1.55] text-muted-foreground">
          Varios reels conectados por un tema, uno por día. Cada episodio se entiende solo: pedile la serie a Claude,
          corregí acá lo que quieras y de cada episodio pasá a escribir su guion.
        </p>

        <SeriesRequestBox online={online} notice={waiting ? WAITING_NOTICE : ""} onAsk={ask} />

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
                onDelete={() => void deleteSeries(one)}
              />
            ))
          )}
        </div>
      </main>
    </SidebarLayout>
  );
}
