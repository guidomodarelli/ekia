/**
 * Revisar: the search, the status filters with their counts and the videos, newest first (pinned on top). Each row
 * slides to rename or delete, a long press offers the link actions, and a tap opens the reel (or chooses it while
 * selecting several). A video that appears when asking again gets «Nuevo» and a toast says how many arrived.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Check, ChevronRight, Pencil, Search, Trash2 } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { cn } from "cn";
import { Button } from "../../../ui/button.tsx";
import { StatusDot } from "../../../ui/status.tsx";
import { useApi } from "../../api/api-context.tsx";
import { ApiErrorNotice, reasonForPerson } from "../../components/api-error-notice.tsx";
import { videoLink } from "../../lib/share.ts";
import { EMPTY_TEXT, FILTER_CHIP, FILTER_CHIPS } from "./lite-classes.ts";
import { LIST_PAGE_SIZE, STATUSES, STORAGE_KEYS, VIDEO_FILTERS, statusOf, type VideoFilter } from "./lite-constants.ts";
import { minutesSeconds, shortDate } from "./lite-format.ts";
import { liteKeys, videosQuery, type LiteVideo } from "./lite-queries.ts";
import { readPreference, savePreference } from "./lite-storage.ts";
import { useLiteUi } from "./lite-ui.tsx";
import { LoadingMascot } from "./loading-mascot.tsx";
import { installRowGestures, type RowAction } from "./row-gestures.ts";
import { copyAndSay, shareOrCopyLink } from "./share.ts";

function savedFilter(): VideoFilter {
  const saved = readPreference(STORAGE_KEYS.videoFilter);
  return VIDEO_FILTERS.some((filter) => filter.value === saved) ? (saved as VideoFilter) : "review";
}

/** Pinned first, then the newest. */
const byPinnedThenNewest = (first: LiteVideo, second: LiteVideo): number =>
  (second.pinnedAt ? 1 : 0) - (first.pinnedAt ? 1 : 0) || String(second.created).localeCompare(String(first.created));

/** The action behind a row (it shows when the row slides). */
const SWIPE_ACTION =
  "absolute inset-y-0 flex w-24 flex-col items-center justify-center gap-1 text-[13px] font-semibold text-white [&_svg]:size-[22px]";

/**
 * The review panel.
 *
 * @param props the selection, owned by the home screen (its bar and its toggle live there).
 * @returns the panel.
 */
export function VideoPanel({
  selecting,
  selected,
  onToggle,
  onStartSelecting,
}: {
  selecting: boolean;
  selected: readonly string[];
  onToggle: (vid: string) => void;
  onStartSelecting: (vid: string) => void;
}) {
  const api = useApi();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const ui = useLiteUi();
  const videos = useQuery(videosQuery(api));
  const [filter, setFilter] = useState<VideoFilter>(savedFilter);
  const [search, setSearch] = useState("");
  const [shown, setShown] = useState(LIST_PAGE_SIZE);
  const [newVids, setNewVids] = useState<ReadonlySet<string>>(() => new Set());

  // a video that was not there the last time Felia answered is new
  const knownVids = useRef<readonly string[] | null>(null);
  const vidList = videos.isSuccess ? videos.data.map((video) => video.vid).join(",") : null;
  const announceArrivals = useEffectEvent((vids: string[]) => {
    const previous = knownVids.current;
    knownVids.current = vids;
    if (!previous) return;
    const known = new Set(previous);
    const arrived = vids.filter((vid) => !known.has(vid));
    if (!arrived.length) return;
    setNewVids(new Set(arrived));
    ui.toast(arrived.length === 1 ? "1 video nuevo" : `${arrived.length} videos nuevos`);
  });
  useEffect(() => {
    if (vidList !== null) announceArrivals(vidList ? vidList.split(",") : []);
  }, [vidList]);

  const all = videos.isSuccess ? videos.data : [];
  const countFor = (value: VideoFilter) =>
    all.filter((video) => value === "todos" || statusOf(video.status) === value).length;
  const query = search.trim().toLowerCase();
  const matching = query
    ? all.filter((video) => (video.title || "").toLowerCase().includes(query))
    : all.filter((video) => filter === "todos" || statusOf(video.status) === filter);
  // oxlint-disable-next-line unicorn/no-array-sort -- sorts a copy; toSorted needs the ES2023 lib (tsconfig: ES2022)
  const listed = [...matching].sort(byPinnedThenNewest);

  const setVideos = (change: (current: LiteVideo[]) => LiteVideo[]) =>
    queryClient.setQueryData<LiteVideo[]>(liteKeys.videos, (current) => change(current ?? []));

  const rename = useMutation({
    mutationKey: ["lite", "rename"],
    mutationFn: (change: { vid: string; title: string }) =>
      api.call(api.rpc.api.meta[":vid"].$patch({ param: { vid: change.vid }, json: { title: change.title } })),
  });
  const remove = useMutation({
    mutationKey: ["lite", "delete"],
    mutationFn: (vid: string) => api.call(api.rpc.api.videos[":vid"].$delete({ param: { vid } })),
  });
  const restore = useMutation({
    mutationKey: ["lite", "restore"],
    mutationFn: (vid: string) => api.call(api.rpc.api.videos.bulk.$post({ json: { vids: [vid], action: "restore" } })),
  });

  async function runAction(action: RowAction | "hold", vid: string): Promise<void> {
    const video = all.find((one) => one.vid === vid);
    if (!video) return;
    if (action === "rename") {
      const answer = await ui.ask({
        title: "Cambiar el nombre",
        fieldValue: video.title || "",
        options: [{ label: "Guardar" }],
      });
      const title = answer?.value?.trim();
      if (!title || title === video.title) return;
      try {
        await rename.mutateAsync({ vid, title });
        setVideos((current) => current.map((one) => (one.vid === vid ? { ...one, title } : one)));
        void queryClient.invalidateQueries({ queryKey: liteKeys.meta(vid) });
        ui.toast("Nombre cambiado");
      } catch (renameError) {
        ui.fail(reasonForPerson(renameError));
      }
    } else if (action === "delete") {
      const answer = await ui.ask({
        title: `¿Eliminar «${video.title || "este video"}»?`,
        text: "Va a la papelera, con sus comentarios: lo podés recuperar durante 30 días (en la compu, «Papelera» de la biblioteca).",
        options: [{ label: "Eliminar video", danger: true }],
      });
      if (!answer) return;
      try {
        await remove.mutateAsync(vid);
        setVideos((current) => current.filter((one) => one.vid !== vid));
        ui.toastWithUndo("Video en la papelera", async () => {
          try {
            await restore.mutateAsync(vid);
            // back in the list before asking again: it is not «nuevo»
            setVideos((current) => [...current, video]);
            await queryClient.refetchQueries({ queryKey: liteKeys.videos });
            ui.toast("Video recuperado");
          } catch (restoreError) {
            ui.fail(`No se pudo recuperar: ${reasonForPerson(restoreError)}`);
          }
        });
      } catch (deleteError) {
        ui.fail(reasonForPerson(deleteError));
      }
    } else {
      const answer = await ui.ask({
        title: video.title || "Video",
        options: [
          { label: "Copiar link" },
          { label: "Compartir…" },
          { label: "Descargar" },
          { label: "Seleccionar varios" },
        ],
      });
      if (!answer) return;
      if (answer.index === 0) await copyAndSay(videoLink(vid), ui, "Link copiado");
      else if (answer.index === 1) await shareOrCopyLink(videoLink(vid), video.title ?? "", ui);
      else if (answer.index === 2) ui.download([video]);
      else onStartSelecting(vid);
    }
  }

  const list = useRef<HTMLDivElement | null>(null);
  const onTap = useEffectEvent((vid: string) => {
    if (selecting) onToggle(vid);
    else void navigate({ to: "/lite/v/$id", params: { id: vid } });
  });
  const onRowAction = useEffectEvent((action: RowAction | "hold", vid: string) => void runAction(action, vid));
  const isFrozen = useEffectEvent(() => selecting);
  useEffect(() => {
    if (!list.current) return;
    return installRowGestures(list.current, {
      onTap: (vid) => onTap(vid),
      onHold: (vid) => onRowAction("hold", vid),
      onAction: (action, vid) => onRowAction(action, vid),
      isFrozen: () => isFrozen(),
    });
  }, []);

  const chooseFilter = (value: VideoFilter): void => {
    setFilter(value);
    savePreference(STORAGE_KEYS.videoFilter, value);
    setShown(LIST_PAGE_SIZE);
    setSearch("");
    void window.scrollTo(0, 0);
  };

  const hasRows = videos.isSuccess && listed.length > 0;
  return (
    <div>
      <label className="mx-4 flex h-10 items-center gap-2 rounded-xl bg-line-soft px-3">
        <Search className="size-[17px] flex-none text-ink-mute" strokeWidth={2.2} aria-hidden="true" />
        <input
          type="search"
          placeholder="Buscar"
          aria-label="Buscar"
          autoCapitalize="off"
          autoCorrect="off"
          className="h-full min-w-0 flex-1 appearance-none border-0 bg-transparent text-base outline-none select-text [-webkit-appearance:none] placeholder:text-ink-mute"
          value={search}
          onChange={(event) => setSearch(event.currentTarget.value)}
        />
      </label>
      <div className={FILTER_CHIPS}>
        {VIDEO_FILTERS.map((option) => (
          <Button
            variant="outline"
            key={option.value}
            className={FILTER_CHIP}
            aria-pressed={filter === option.value}
            onClick={() => chooseFilter(option.value)}
          >
            {option.label} <b>{countFor(option.value)}</b>
          </Button>
        ))}
      </div>
      <div
        ref={list}
        data-selecting={selecting ? "" : undefined}
        className={cn("group/list overflow-hidden", hasRows && "border-y border-line-soft")}
      >
        {videos.isPending ? (
          <LoadingMascot text="Cargando tus videos…" />
        ) : videos.isError ? (
          <div className="px-4">
            <ApiErrorNotice
              title="No se pudieron cargar tus videos."
              error={videos.error}
              onRetry={() => void videos.refetch()}
            />
          </div>
        ) : !listed.length ? (
          <p className={EMPTY_TEXT}>{query ? "No hay videos con ese nombre." : "No hay videos en esta lista."}</p>
        ) : (
          <>
            {listed.slice(0, shown).map((video) => (
              <VideoRow
                key={video.vid}
                video={video}
                isNew={newVids.has(video.vid)}
                selected={selected.includes(video.vid)}
              />
            ))}
            {listed.length > shown ? (
              <Button
                variant="ghost"
                className="h-auto w-full rounded-none border-t border-line-soft px-4 py-3.5 text-[15px] font-semibold text-brand"
                onClick={() => setShown((value) => value + LIST_PAGE_SIZE)}
              >
                Ver más ({listed.length - shown})
              </Button>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}

function VideoRow({ video, isNew, selected }: { video: LiteVideo; isNew: boolean; selected: boolean }) {
  const status = STATUSES[statusOf(video.status)];
  const [thumbFailed, setThumbFailed] = useState(false);
  return (
    <div
      className="relative overflow-hidden not-first:before:absolute not-first:before:inset-x-0 not-first:before:top-0 not-first:before:left-[82px] not-first:before:z-2 not-first:before:h-px not-first:before:bg-line-soft"
      data-vid={video.vid}
    >
      <button type="button" className={cn(SWIPE_ACTION, "left-0 bg-record")} data-action="delete">
        <Trash2 strokeWidth={2} aria-hidden="true" />
        Eliminar
      </button>
      <button type="button" className={cn(SWIPE_ACTION, "right-0 bg-brand")} data-action="rename">
        <Pencil strokeWidth={2} aria-hidden="true" />
        Renombrar
      </button>
      <div
        className={cn(
          "group/row relative z-1 flex cursor-pointer touch-pan-y items-center gap-3 bg-paper px-4 py-2.5 select-none [-webkit-touch-callout:none]",
          "transition-[transform,background-color] duration-[280ms] ease-[cubic-bezier(0.2,0.8,0.2,1)]",
          "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand",
          "data-dragging:transition-none data-pressed:bg-line-soft aria-pressed:bg-brand-soft",
          isNew && "animate-arrival",
        )}
        data-row=""
        role="button"
        tabIndex={0}
        aria-pressed={selected}
      >
        <span className="hidden size-[25px] flex-none items-center justify-center rounded-full border-2 border-line-strong bg-white group-data-selecting/list:flex group-aria-pressed/row:border-brand group-aria-pressed/row:bg-brand">
          <Check
            className="hidden size-[15px] text-white group-aria-pressed/row:block"
            strokeWidth={3.2}
            aria-hidden="true"
          />
        </span>
        <span className="h-[72px] w-[54px] flex-none overflow-hidden rounded-[10px] bg-stage">
          <img
            loading="lazy"
            src={`/thumb/${video.vid}`}
            alt=""
            draggable={false}
            className="block size-full object-cover"
            style={{ visibility: thumbFailed ? "hidden" : "visible" }}
            onError={() => setThumbFailed(true)}
          />
        </span>
        <span className="min-w-0 flex-1">
          <b className="line-clamp-2 text-[15.5px] leading-[1.3] font-semibold [overflow-wrap:anywhere]">
            {video.title || "Video"}
          </b>
          <small className="mt-1 flex items-center gap-1.5 overflow-hidden text-[12.5px] text-ellipsis whitespace-nowrap text-ink-mute">
            {isNew ? <NewBadge>Nuevo</NewBadge> : null}
            <StatusDot tone={status.tone} />
            {status.label}
            {video.comments ? ` · ${video.comments} 💬` : ""} · {shortDate(video.created)}
            {video.duration ? ` · ${minutesSeconds(video.duration)}` : ""}
          </small>
        </span>
        <ChevronRight
          className="size-4 flex-none text-line-strong group-data-selecting/list:hidden"
          strokeWidth={2.4}
          aria-hidden="true"
        />
      </div>
    </div>
  );
}

/**
 * The violet «Nuevo» tag of a row.
 *
 * @param props the text.
 * @returns the tag.
 */
export function NewBadge({ children }: { children: string }) {
  return (
    <span className="mr-1 rounded-[5px] bg-brand px-1.5 py-px text-[10px] font-semibold text-white">{children}</span>
  );
}
