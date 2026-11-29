/**
 * Revisar: the search, the status filters with their counts and the videos, newest first (pinned on top). Each row
 * slides to rename or delete, a long press offers the link actions, and a tap opens the reel (or chooses it while
 * selecting several). A video that appears when asking again gets «Nuevo» and a toast says how many arrived.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/solid-query";
import { useNavigate } from "@tanstack/solid-router";
import { For, Match, Show, Switch, createEffect, createMemo, createSignal, onSettled, useContext } from "solid-js";
import type { JSX } from "@solidjs/web";
import { useApi } from "../../api/api-context.tsx";
import { ApiErrorNotice } from "../../components/api-error-notice.tsx";
import { LIST_PAGE_SIZE, STATUSES, STORAGE_KEYS, VIDEO_FILTERS, statusOf, type VideoFilter } from "./lite-constants.ts";
import { minutesSeconds, shortDate } from "./lite-format.ts";
import { CheckIcon, ChevronRightIcon, PencilIcon, SearchIcon, TrashIcon } from "./lite-icons.tsx";
import { liteKeys, videosQuery, type LiteVideo } from "./lite-queries.ts";
import { readPreference, savePreference } from "./lite-storage.ts";
import { LiteUiContext } from "./lite-ui.tsx";
import { reasonForPerson } from "../../components/api-error-notice.tsx";
import { Mascot } from "./mascot.tsx";
import { installRowGestures, type RowAction } from "./row-gestures.ts";
import { videoLink } from "../../lib/share.ts";
import { copyAndSay, shareOrCopyLink } from "./share.ts";
import styles from "./lite.module.css";

function savedFilter(): VideoFilter {
  const saved = readPreference(STORAGE_KEYS.videoFilter);
  return VIDEO_FILTERS.some((filter) => filter.value === saved) ? (saved as VideoFilter) : "review";
}

/** A class of lite.module.css that the gestures add by hand: missing, it would add «undefined». */
function requiredClass(name: string): string {
  const className = styles[name];
  if (!className) throw new Error(`lite:video-panel falta la clase .${name} en lite.module.css`);
  return className;
}

/** Pinned first, then the newest. */
const byPinnedThenNewest = (first: LiteVideo, second: LiteVideo): number =>
  (second.pinnedAt ? 1 : 0) - (first.pinnedAt ? 1 : 0) || String(second.created).localeCompare(String(first.created));

/**
 * The review panel.
 *
 * @param props the selection, owned by the home screen (its bar and its toggle live there).
 * @returns the panel.
 */
export function VideoPanel(props: {
  selecting: boolean;
  selected: readonly string[];
  onToggle: (vid: string) => void;
  onStartSelecting: (vid: string) => void;
}): JSX.Element {
  const api = useApi();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const ui = useContext(LiteUiContext);
  const videos = useQuery(() => videosQuery(api));
  const [filter, setFilter] = createSignal<VideoFilter>(savedFilter());
  const [search, setSearch] = createSignal("");
  const [shown, setShown] = createSignal(LIST_PAGE_SIZE);
  const [newVids, setNewVids] = createSignal<ReadonlySet<string>>(new Set());

  // a video that was not there the last time Felia answered is new
  createEffect(
    () => (videos.isSuccess ? (videos.data ?? []).map((video) => video.vid) : null),
    (vids, previous) => {
      if (!vids || !previous) return;
      const known = new Set(previous);
      const arrived = vids.filter((vid) => !known.has(vid));
      if (!arrived.length) return;
      setNewVids(new Set(arrived));
      ui.toast(arrived.length === 1 ? "1 video nuevo" : `${arrived.length} videos nuevos`);
    },
  );

  const all = createMemo(() => (videos.isSuccess ? (videos.data ?? []) : []));
  const countFor = (value: VideoFilter) =>
    all().filter((video) => value === "todos" || statusOf(video.status) === value).length;
  const listed = createMemo(() => {
    const query = search().trim().toLowerCase();
    const matching = query
      ? all().filter((video) => (video.title || "").toLowerCase().includes(query))
      : all().filter((video) => filter() === "todos" || statusOf(video.status) === filter());
    // oxlint-disable-next-line unicorn/no-array-sort -- sorts a copy; toSorted needs the ES2023 lib (tsconfig: ES2022)
    return [...matching].sort(byPinnedThenNewest);
  });

  const setVideos = (change: (current: LiteVideo[]) => LiteVideo[]) =>
    queryClient.setQueryData<LiteVideo[]>(liteKeys.videos, (current) => change(current ?? []));

  const rename = useMutation(() => ({
    mutationKey: ["lite", "rename"],
    mutationFn: (change: { vid: string; title: string }) =>
      api.call(api.rpc.api.meta[":vid"].$patch({ param: { vid: change.vid }, json: { title: change.title } })),
  }));
  const remove = useMutation(() => ({
    mutationKey: ["lite", "delete"],
    mutationFn: (vid: string) => api.call(api.rpc.api.videos[":vid"].$delete({ param: { vid } })),
  }));
  const restore = useMutation(() => ({
    mutationKey: ["lite", "restore"],
    mutationFn: (vid: string) => api.call(api.rpc.api.videos.bulk.$post({ json: { vids: [vid], action: "restore" } })),
  }));

  const videoOf = (vid: string) => all().find((video) => video.vid === vid);

  async function runAction(action: RowAction | "hold", vid: string): Promise<void> {
    const video = videoOf(vid);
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
        await rename.mutate({ vid, title });
        setVideos((current) => current.map((one) => (one.vid === vid ? { ...one, title } : one)));
        void queryClient.invalidateQueries({ queryKey: liteKeys.meta(vid) });
        ui.toast("Nombre cambiado");
      } catch (renameError) {
        ui.toast(reasonForPerson(renameError), 4000);
      }
    } else if (action === "delete") {
      const answer = await ui.ask({
        title: `¿Eliminar «${video.title || "este video"}»?`,
        text: "Va a la papelera, con sus comentarios: lo podés recuperar durante 30 días (en la compu, «Papelera» de la biblioteca).",
        options: [{ label: "Eliminar video", danger: true }],
      });
      if (!answer) return;
      try {
        await remove.mutate(vid);
        setVideos((current) => current.filter((one) => one.vid !== vid));
        ui.toastWithUndo("Video en la papelera", async () => {
          try {
            await restore.mutate(vid);
            setVideos((current) => [...current, video]); // back in the list before asking again: it is not «nuevo»
            await queryClient.refetchQueries({ queryKey: liteKeys.videos });
            ui.toast("Video recuperado");
          } catch (restoreError) {
            ui.toast(`No se pudo recuperar: ${reasonForPerson(restoreError)}`, 4000);
          }
        });
      } catch (deleteError) {
        ui.toast(reasonForPerson(deleteError), 4000);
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
      else props.onStartSelecting(vid);
    }
  }

  let list!: HTMLDivElement;
  onSettled(() =>
    installRowGestures(
      list,
      {
        onTap: (vid) =>
          props.selecting ? props.onToggle(vid) : void navigate({ to: "/lite/v/$id", params: { id: vid } }),
        onHold: (vid) => void runAction("hold", vid),
        onAction: (action, vid) => void runAction(action, vid),
        isFrozen: () => props.selecting,
      },
      { dragging: requiredClass("rowDragging"), pressed: requiredClass("rowPressed") },
    ),
  );

  const chooseFilter = (value: VideoFilter): void => {
    setFilter(value);
    savePreference(STORAGE_KEYS.videoFilter, value);
    setShown(LIST_PAGE_SIZE);
    setSearch("");
    window.scrollTo(0, 0);
  };

  return (
    <div>
      <label class={styles.search}>
        <SearchIcon />
        <input
          type="search"
          placeholder="Buscar"
          aria-label="Buscar"
          autocapitalize="off"
          autocorrect="off"
          value={search()}
          onInput={(event) => setSearch(event.currentTarget.value)}
        />
      </label>
      <div class={styles.chips}>
        <For each={VIDEO_FILTERS}>
          {(option) => (
            <button
              type="button"
              class={[styles.chip, filter() === option.value && styles.chipOn]}
              aria-pressed={filter() === option.value ? "true" : "false"}
              onClick={() => chooseFilter(option.value)}
            >
              {option.label} <b>{countFor(option.value)}</b>
            </button>
          )}
        </For>
      </div>
      <div class={[styles.list, props.selecting && styles.listSelecting]} ref={(element) => (list = element)}>
        <Switch>
          <Match when={videos.isPending}>
            <div class={styles.loadingBox}>
              <Mascot walking class={styles.loadingMascot} />
              <span>Cargando tus videos…</span>
            </div>
          </Match>
          <Match when={videos.isError}>
            <div class={styles.noticeBox}>
              <ApiErrorNotice
                title="No se pudieron cargar tus videos."
                error={videos.error}
                onRetry={() => videos.refetch()}
              />
            </div>
          </Match>
          <Match when={videos.isSuccess && !listed().length}>
            <p class={styles.empty}>
              {search().trim() ? "No hay videos con ese nombre." : "No hay videos en esta lista."}
            </p>
          </Match>
          <Match when={videos.isSuccess}>
            <For each={listed().slice(0, shown())}>
              {(video) => (
                <VideoRow
                  video={video}
                  isNew={newVids().has(video.vid)}
                  selected={props.selected.includes(video.vid)}
                />
              )}
            </For>
            <Show when={listed().length > shown()}>
              <button
                type="button"
                class={styles.moreButton}
                onClick={() => setShown((value) => value + LIST_PAGE_SIZE)}
              >
                Ver más ({listed().length - shown()})
              </button>
            </Show>
          </Match>
        </Switch>
      </div>
    </div>
  );
}

function VideoRow(props: { video: LiteVideo; isNew: boolean; selected: boolean }): JSX.Element {
  const status = () => STATUSES[statusOf(props.video.status)];
  const [thumbFailed, setThumbFailed] = createSignal(false);
  return (
    <div class={styles.swipe} data-vid={props.video.vid}>
      <button type="button" class={[styles.swipeAction, styles.swipeDelete]} data-action="delete">
        <TrashIcon />
        Eliminar
      </button>
      <button type="button" class={[styles.swipeAction, styles.swipeRename]} data-action="rename">
        <PencilIcon />
        Renombrar
      </button>
      <div
        class={[styles.row, props.isNew && styles.rowNew, props.selected && styles.rowSelected]}
        data-row
        role="button"
        tabindex="0"
        aria-pressed={props.selected ? "true" : "false"}
      >
        <span class={styles.mark}>
          <CheckIcon />
        </span>
        <span class={styles.thumb}>
          <img
            loading="lazy"
            src={`/thumb/${props.video.vid}`}
            alt=""
            draggable={false}
            style={{ visibility: thumbFailed() ? "hidden" : "visible" }}
            onError={() => setThumbFailed(true)}
          />
        </span>
        <span class={styles.rowText}>
          <b>{props.video.title || "Video"}</b>
          <small>
            <Show when={props.isNew}>
              <span class={styles.newBadge}>Nuevo</span>
            </Show>
            <i class={styles.dot} style={{ background: status().color }} />
            {status().label}
            {props.video.comments ? ` · ${props.video.comments} 💬` : ""} · {shortDate(props.video.created)}
            {props.video.duration ? ` · ${minutesSeconds(props.video.duration)}` : ""}
          </small>
        </span>
        <ChevronRightIcon class={styles.chevron} />
      </div>
    </div>
  );
}
