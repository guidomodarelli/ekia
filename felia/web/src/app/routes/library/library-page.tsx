/**
 * The library (`/`): the videos and folders, with the status filter, the search, squares or list, the selection and
 * its bulk actions, the trash, Claude atento per video and «Nuevo video». The rules of what each view shows live in
 * `library-model.ts`; what changes Felia, in `library-actions.ts`.
 */
import { useQuery, useQueryClient } from "@tanstack/solid-query";
import { Link, useNavigate, useSearch } from "@tanstack/solid-router";
import { For, Match, Show, Switch, createEffect, createMemo, createSignal, onSettled, untrack } from "solid-js";
import type { JSX } from "@solidjs/web";
import { describeVideoAttentive } from "../../../comun/attentive-status.ts";
import { useApi } from "../../api/api-context.tsx";
import { ApiError } from "../../api/api-client.ts";
import {
  applyPendingStatusChanges,
  isPendingChangesEvent,
  writeLocalCopyJson,
} from "../../api/queries/library-local-copy.ts";
import { LIBRARY_KEYS, foldersQuery, videosQuery, type Folder, type LibraryVideo } from "../../api/queries/library.ts";
import { ownerQuery } from "../../api/queries/owner.ts";
import { ApiErrorNotice, messageForPerson } from "../../components/api-error-notice.tsx";
import { DROP_FOLDER_ATTRIBUTE } from "../../components/app-sidebar.tsx";
import { useAttentiveResponse } from "../../components/claude-attentive-dock.tsx";
import {
  FolderIcon,
  GridIcon,
  LibraryIcon,
  LinkIcon,
  ListIcon,
  PinIcon,
  PlusIcon,
  SelectIcon,
  TrashIcon,
} from "../../components/icons.tsx";
import { SidebarLayout } from "../../components/sidebar-layout.tsx";
import { BulkBar } from "./bulk-bar.tsx";
import { createDialogs } from "./dialogs.tsx";
import { FolderRows } from "./folder-rows.tsx";
import { videoLink } from "../../lib/share.ts";
import { useLibraryActions } from "./library-actions.ts";
import { LibraryProvider, type LibraryContextValue } from "./library-context.tsx";
import { LibraryHeader } from "./library-header.tsx";
import {
  libraryView,
  moveTargets,
  sortForList,
  type ListSort,
  type StatusFilter,
  type VideoSection,
} from "./library-model.ts";
import {
  readListSort,
  readViewMode,
  saveBrowseOrder,
  writeListSort,
  writeViewMode,
  type ViewMode,
} from "./library-storage.ts";
import { LoginSheet } from "./login-sheet.tsx";
import { createPopupMenu, type MenuEntry } from "./popup-menu.tsx";
import { openProjectDialog } from "./project-dialog.ts";
import { createRecorder } from "./recorder/recorder.tsx";
import { SectionHeading } from "./section-heading.tsx";
import { createSelection } from "./selection.ts";
import { StatusFilters } from "./status-filters.tsx";
import { createToaster } from "./toaster.tsx";
import { TrashDialog } from "./trash-dialog.tsx";
import { VideoGrid } from "./video-grid.tsx";
import { VideoList } from "./video-list.tsx";
import { VideoPreview } from "./video-preview.tsx";
import styles from "./library.module.css";

/** Videos per «Ver más» in squares, and the list's first rows (it shows more at once). */
const GRID_PAGE = 24;
const LIST_PAGE = 100;

/** «Ver más» opened in each view, kept while the person goes to a video and comes back (in the app). */
const openedMoreByView = new Map<string, Record<string, number>>();

/** Where a dragged video would land: a folder of the sidebar, a folder row or a breadcrumb. */
const dropTargetOf = (event: DragEvent): Element | null =>
  (event.target as Element | null)?.closest?.(`[${DROP_FOLDER_ATTRIBUTE}]`) ?? null;

/** Leaving a folder while dragging takes its highlight off. */
const onDragLeave = (event: DragEvent): void => {
  const target = dropTargetOf(event);
  if (target && !target.contains(event.relatedTarget as Node | null)) target.removeAttribute("data-drop-active");
};

/** Clears the highlight of the folder a video was dragged over. */
const clearDropMarks = (): void =>
  document.querySelectorAll("[data-drop-active]").forEach((element) => element.removeAttribute("data-drop-active"));

/**
 * The library page.
 *
 * @returns the page.
 */
export function LibraryPage(): JSX.Element {
  const api = useApi();
  const queryClient = useQueryClient();
  const search = useSearch({ from: "/" });
  const navigate = useNavigate();
  const videos = useQuery(() => videosQuery(api));
  const folders = useQuery(() => foldersQuery(api));
  const owner = useQuery(() => ownerQuery(api));
  const attentiveResponse = useAttentiveResponse();

  const folderId = () => search().carpeta ?? null;
  const statusFilter = (): StatusFilter => search().estado ?? "";
  const viewKey = () => `${folderId() ?? ""}|${statusFilter()}`;
  const [query, setQuery] = createSignal("");
  const [viewMode, setViewMode] = createSignal<ViewMode>(readViewMode());
  const [listSort, setListSortSignal] = createSignal<ListSort>(readListSort());
  const [shown, setShown] = createSignal<Record<string, number>>(untrack(() => openedMoreByView.get(viewKey()) ?? {}));
  const [trashOpen, setTrashOpen] = createSignal(false);
  const [previewVid, setPreviewVid] = createSignal<string | null>(null);
  const selection = createSelection();
  const { toaster, ToastHost } = createToaster();
  const { dialogs, DialogHost } = createDialogs();
  const { menu, MenuHost } = createPopupMenu();

  // Reading `data` of a pending query suspends the page: ask first (README, «Solid 2»).
  // Memos: the event handlers (menus, actions) read them outside a tracking scope, where the query's own fields do
  // not give the current value. An errored query throws when its data is read: the page shows the notice instead.
  const videoList = createMemo((): LibraryVideo[] => (videos.isSuccess ? videos.data : []));
  const folderList = createMemo((): Folder[] => (folders.isSuccess ? folders.data : []));
  const ownerName = createMemo(() => (owner.isSuccess ? owner.data.name : null));
  const view = createMemo(() =>
    libraryView({
      videos: videoList(),
      folders: folderList(),
      folderId: folderId(),
      query: query(),
      statusFilter: statusFilter(),
    }),
  );
  const shownItems = (section: VideoSection): LibraryVideo[] =>
    viewMode() === "lista"
      ? sortForList(section.items, listSort(), folderList()).slice(0, Math.max(shown()[section.key] ?? 0, LIST_PAGE))
      : section.items.slice(0, shown()[section.key] ?? GRID_PAGE);
  const visibleOrder = createMemo(() =>
    view().sections.flatMap((section) => shownItems(section).map((video) => video.vid)),
  );

  const goToFolder = (id: string | null) => {
    void navigate({ to: "/", search: id ? { carpeta: id } : {} });
    scrollTo(0, 0);
  };
  /** Opens an address of the app with the router (no reload); while recording, in another tab so it is not cut. */
  const openAddress = (address: string) => {
    if (recorder.isRecording()) window.open(address, "_blank");
    else void navigate({ href: address });
  };
  const recorder = createRecorder({ api, toaster, dialogs, folders: folderList, openAddress });
  const actions = useLibraryActions({
    toaster,
    dialogs,
    selection,
    videos: videoList,
    folders: folderList,
    goToFolder,
  });

  const moveEntries = (vids: string[]): MenuEntry[] => [
    { kind: "title", text: "Mover a" },
    ...moveTargets(vids, videoList(), folderList()).map((target): MenuEntry => ({
      kind: "item",
      label: target.name,
      icon: target.folderId ? <FolderIcon /> : <LibraryIcon />,
      current: target.current,
      depth: target.depth,
      run: () => void actions.move(vids, target.folderId),
    })),
    { kind: "separator" },
    {
      kind: "item",
      label: "Nueva carpeta…",
      icon: <PlusIcon />,
      run: async () => {
        const made = await actions.createFolder();
        if (made) await actions.move(vids, made.id);
      },
    },
  ];
  const videoMenu = (video: LibraryVideo, anchor: HTMLElement): MenuEntry[] => [
    {
      kind: "item",
      label: video.pinnedAt ? "Desfijar" : "Fijar arriba",
      icon: <PinIcon />,
      run: () => void actions.setPinned([video.vid], !video.pinnedAt),
    },
    {
      kind: "item",
      label: "Mover a una carpeta…",
      icon: <FolderIcon />,
      run: () => menu.open(anchor, moveEntries([video.vid])),
    },
    { kind: "item", label: "Copiar link", icon: <LinkIcon />, run: () => void actions.copyLink(video.vid) },
    { kind: "item", label: "Seleccionar", icon: <SelectIcon />, run: () => selection.toggle(video.vid) },
    { kind: "separator" },
    {
      kind: "item",
      label: "Borrar",
      icon: <TrashIcon />,
      danger: true,
      run: () => void actions.deleteVideos([video.vid]),
    },
  ];

  let dragging: string[] | null = null;
  const context: LibraryContextValue = {
    folders: folderList,
    selection,
    actions,
    menu,
    attentiveFor: (vid) => describeVideoAttentive(attentiveResponse(), vid),
    visibleOrder,
    openVideo: (vid, items) => {
      saveBrowseOrder(items);
      openAddress(`/v/${vid}`);
    },
    rememberOrder: (items) => saveBrowseOrder(items),
    openAddress,
    videoMenu,
    startDrag: (video, event) => {
      dragging = selection.has(video.vid) ? selection.ids() : [video.vid];
      if (event.dataTransfer) {
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", videoLink(video.vid));
      }
      for (const vid of dragging)
        document.querySelector(`[data-vid="${CSS.escape(vid)}"]`)?.setAttribute("data-dragging", "");
    },
    endDrag: () => {
      dragging = null;
      clearDropMarks();
      document.querySelectorAll("[data-dragging]").forEach((element) => element.removeAttribute("data-dragging"));
    },
    listSort,
    setListSort: (sort) => {
      setListSortSignal(sort);
      writeListSort(sort);
    },
  };

  const chooseFilter = (filter: StatusFilter) => {
    setShown({});
    void navigate({
      to: "/",
      search: { ...(folderId() ? { carpeta: folderId()! } : {}), ...(filter ? { estado: filter } : {}) },
      replace: true,
    });
  };
  const chooseViewMode = (mode: ViewMode) => {
    setViewMode(mode);
    writeViewMode(mode);
  };
  const openAccountMenu = (anchor: HTMLElement) =>
    menu.open(anchor, [
      { kind: "title", text: ownerName() ?? "Vos" },
      {
        kind: "item",
        label: "Actualizar",
        icon: <LibraryIcon />,
        run: () => void queryClient.invalidateQueries(),
      },
    ]);
  const openProject = (folder?: Folder) =>
    openProjectDialog(folder).catch((projectError: unknown) => {
      console.error("LibraryPage:openProject failed", projectError);
      toaster.error(`No se pudo abrir Contenido a escala: ${messageForPerson(projectError)}`);
    });

  // A new folder, filter or search starts from the top, with nothing selected.
  createEffect(
    () => ({ folder: folderId(), key: untrack(viewKey) }),
    ({ key }) => {
      setQuery("");
      selection.clear();
      setShown(openedMoreByView.get(key) ?? {});
    },
  );
  createEffect(
    () => ({ key: untrack(viewKey), opened: shown() }),
    ({ key, opened }) => {
      openedMoreByView.set(key, opened);
    },
  );
  // The tab's title says where you are (the recorder writes its own while recording).
  createEffect(
    () => (recorder.isRecording() ? null : `${view().folder?.name ?? "Videos"} | Felia`),
    (title) => {
      if (title) document.title = title;
    },
  );
  // An address with a folder that no longer exists goes to the library.
  createEffect(
    () => (folders.isSuccess && !!folderId() && !view().folder ? { filter: statusFilter() } : null),
    (unknownFolder) => {
      if (!unknownFolder) return;
      const { filter } = unknownFolder;
      void navigate({ to: "/", search: filter ? { estado: filter } : {}, replace: true });
    },
  );
  // The copy of this visit: the next one draws it at once; the video page reads it. Serialized in the tracked part,
  // so a change in any field writes it again.
  createEffect(
    () =>
      videos.isSuccess && folders.isSuccess
        ? JSON.stringify({ me: owner.isSuccess ? owner.data : null, all: videos.data, folders: folders.data })
        : null,
    (copyJson) => {
      if (copyJson) writeLocalCopyJson(copyJson);
    },
  );
  // Deleted or moved-away videos leave the selection.
  createEffect(
    () => new Set(videoList().map((video) => video.vid)),
    (existing) => untrack(() => selection.keepOnly(existing)),
  );
  // When Claude finishes a video, its new version shows in the list.
  createEffect(
    (): Record<string, string> =>
      Object.fromEntries(Object.entries(attentiveResponse()?.videos ?? {}).map(([vid, entry]) => [vid, entry.estado])),
    (current, previous) => {
      if (!previous) return;
      const finishedNow = Object.entries(current).some(
        ([vid, state]) => state === "listo" && previous[vid] !== "listo",
      );
      if (finishedNow) void queryClient.invalidateQueries({ queryKey: LIBRARY_KEYS.videos });
    },
  );

  // A status changed on the video page in another tab shows here at once.
  const onStorage = (event: StorageEvent) => {
    if (!isPendingChangesEvent(event)) return;
    queryClient.setQueryData<LibraryVideo[]>(LIBRARY_KEYS.videos, (list) =>
      list ? applyPendingStatusChanges(list, { fromServer: false }) : list,
    );
  };
  // Dragging videos onto a folder (the sidebar, the folder rows, the breadcrumbs), like in Drive.
  const onDragOver = (event: DragEvent) => {
    const target = dropTargetOf(event);
    if (!target || !dragging) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
    document.querySelectorAll("[data-drop-active]").forEach((element) => {
      if (element !== target) element.removeAttribute("data-drop-active");
    });
    target.setAttribute("data-drop-active", "");
  };
  const onDrop = (event: DragEvent) => {
    const target = dropTargetOf(event);
    if (!target || !dragging) return;
    event.preventDefault();
    const vids = dragging;
    context.endDrag();
    void actions.move(vids, target.getAttribute(DROP_FOLDER_ATTRIBUTE) || null);
  };
  // The list's keys (like Finder) and Escape.
  const currentRow = () => {
    const cursor = selection.cursor();
    return cursor && selection.has(cursor) ? cursor : (visibleOrder().find((vid) => selection.has(vid)) ?? null);
  };
  const moveCursor = (step: 1 | -1, extend: boolean) => {
    const order = visibleOrder();
    if (!order.length) return;
    let index = order.indexOf(selection.cursor() ?? "");
    if (index < 0 || !selection.size()) index = step > 0 ? -1 : order.length;
    const vid = order[Math.max(0, Math.min(order.length - 1, index + step))]!;
    const anchor = selection.anchor(order);
    if (extend && selection.size() && anchor) selection.selectRange(anchor, vid, order);
    else selection.selectOnly(vid);
    selection.setCursor(vid);
    document.querySelector(`[role=row][data-vid="${CSS.escape(vid)}"]`)?.scrollIntoView?.({ block: "nearest" });
  };
  const sectionOf = (vid: string) =>
    view().sections.find((section) => section.items.some((video) => video.vid === vid));
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape" && !document.querySelector(".modal") && !menu.isOpen()) {
      if (selection.size()) selection.clear();
      return;
    }
    if (viewMode() !== "lista" || event.metaKey || event.ctrlKey || event.altKey) return;
    const key = event.key;
    if (previewVid()) {
      if (key === " " || key === "Escape") {
        event.preventDefault();
        setPreviewVid(null);
      } else if (key === "ArrowDown" || key === "ArrowUp") {
        event.preventDefault();
        moveCursor(key === "ArrowDown" ? 1 : -1, false);
        setPreviewVid(selection.cursor());
      } else if (key === "Enter" && selection.cursor()) {
        event.preventDefault();
        const vid = selection.cursor()!;
        context.openVideo(vid, sectionOf(vid)?.items ?? []);
      }
      return;
    }
    const target = event.target as Element | null;
    if (
      document.querySelector(".modal") ||
      menu.isOpen() ||
      target?.closest?.("input,textarea,select,button,a,[contenteditable]")
    )
      return;
    if ((key === "ArrowDown" || key === "ArrowUp") && visibleOrder().length) {
      event.preventDefault();
      moveCursor(key === "ArrowDown" ? 1 : -1, event.shiftKey);
    } else if (key === " " && currentRow()) {
      event.preventDefault();
      selection.setCursor(currentRow());
      setPreviewVid(currentRow());
    } else if (key === "Enter" && currentRow()) {
      event.preventDefault();
      const vid = currentRow()!;
      context.openVideo(vid, sectionOf(vid)?.items ?? []);
    }
  };
  // In the list, a click on an empty spot clears the selection (like Finder).
  const onClick = (event: MouseEvent) => {
    const target = event.target as Element | null;
    if (viewMode() !== "lista" || !selection.size() || !target?.closest?.("main")) return;
    if (target.closest("[role=row],a,button,input,select,textarea,label")) return;
    selection.clear();
  };
  onSettled(() => {
    addEventListener("storage", onStorage);
    document.addEventListener("dragover", onDragOver);
    document.addEventListener("dragleave", onDragLeave);
    document.addEventListener("drop", onDrop);
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("click", onClick);
    return () => {
      removeEventListener("storage", onStorage);
      document.removeEventListener("dragover", onDragOver);
      document.removeEventListener("dragleave", onDragLeave);
      document.removeEventListener("drop", onDrop);
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("click", onClick);
    };
  });

  const previewVideo = () => videoList().find((video) => video.vid === previewVid()) ?? null;
  const needsLogin = () => owner.isError && owner.error instanceof ApiError && owner.error.status === 401;

  return (
    <LibraryProvider value={context}>
      <SidebarLayout
        sidebar={{
          active: "library",
          currentFolderId: view().folder?.id ?? null,
          libraryActions: (
            <div class={styles.sidebarActions}>
              <button type="button" class={styles.sidebarAction} onClick={() => void actions.createFolder()}>
                <PlusIcon class={styles.smallIcon} />
                Nueva carpeta
              </button>
              <button type="button" class={styles.sidebarAction} onClick={() => setTrashOpen(true)}>
                <TrashIcon class={styles.smallIcon} />
                Papelera
              </button>
            </div>
          ),
        }}
        header={
          <LibraryHeader
            query={query()}
            onQuery={(text) => {
              setShown({});
              setQuery(text);
            }}
            onNewVideo={() => recorder.openSetup(folderId())}
            ownerName={ownerName()}
            onAccount={openAccountMenu}
          />
        }
      >
        <main class={styles.main}>
          <Show when={view().breadcrumbs.length && !query().trim()}>
            <nav class={styles.crumbs} aria-label="Ruta de la carpeta">
              <Link to="/" search={{}} class={styles.crumb} {...{ [DROP_FOLDER_ATTRIBUTE]: "" }}>
                Biblioteca
              </Link>
              <For each={view().breadcrumbs}>
                {(folder, index) => (
                  <>
                    <span aria-hidden="true">/</span>
                    {index() < view().breadcrumbs.length - 1 ? (
                      <Link
                        to="/"
                        search={{ carpeta: folder.id }}
                        class={styles.crumb}
                        {...{ [DROP_FOLDER_ATTRIBUTE]: folder.id }}
                      >
                        {folder.name}
                      </Link>
                    ) : (
                      <span class={styles.crumbCurrent} aria-current="page">
                        {folder.name}
                      </span>
                    )}
                  </>
                )}
              </For>
            </nav>
          </Show>
          <div class={styles.titleRow}>
            <div class={styles.titleBlock}>
              <p class="label">{view().kicker}</p>
              <h1 class={`font-serif ${styles.heading}`}>{view().heading}</h1>
            </div>
            <div class={styles.titleTools}>
              <p class={styles.subtitle}>{view().subtitle}</p>
              <Show when={view().folder && !query().trim() ? view().folder : null}>
                {(folder) => (
                  <span class={styles.folderTools}>
                    <button
                      type="button"
                      class={`btn-line ${styles.smallButton}`}
                      title="Los videos de esta carpeta pasan a ser los crudos de un proyecto: Claude los corta en muchos videos"
                      onClick={() => void openProject(folder())}
                    >
                      Llevar a Contenido a escala
                    </button>
                    <button
                      type="button"
                      class={`btn-line ${styles.smallButton}`}
                      onClick={() => void actions.createFolder(folder().id)}
                    >
                      Nueva subcarpeta
                    </button>
                    <button
                      type="button"
                      class={`btn-line ${styles.smallButton}`}
                      onClick={() => void actions.renameFolder(folder())}
                    >
                      Renombrar
                    </button>
                    <button
                      type="button"
                      class={`btn ${styles.smallButton} ${styles.deleteFolder}`}
                      onClick={() => void actions.deleteFolder(folder())}
                    >
                      Borrar carpeta
                    </button>
                  </span>
                )}
              </Show>
              <span class={styles.viewSwitch} role="group" aria-label="Cómo ver los videos">
                <button
                  type="button"
                  title="Cuadrados"
                  aria-label="Ver en cuadrados"
                  aria-pressed={viewMode() === "cuadros" ? "true" : "false"}
                  onClick={() => chooseViewMode("cuadros")}
                >
                  <GridIcon />
                </button>
                <button
                  type="button"
                  title="Lista"
                  aria-label="Ver en lista"
                  aria-pressed={viewMode() === "lista" ? "true" : "false"}
                  onClick={() => chooseViewMode("lista")}
                >
                  <ListIcon />
                </button>
              </span>
            </div>
          </div>

          <Switch>
            <Match when={videos.isError}>
              <ApiErrorNotice
                title="No se pudo cargar la biblioteca."
                error={videos.error}
                onRetry={() => void videos.refetch()}
              />
            </Match>
            <Match when={folders.isError}>
              <ApiErrorNotice
                title="No se pudieron cargar las carpetas."
                error={folders.error}
                onRetry={() => void folders.refetch()}
              />
            </Match>
          </Switch>

          <Show when={videos.isPending}>
            <p class={styles.loadingLine}>Cargando tus videos…</p>
          </Show>
          <Show when={view().scope}>
            {(scope) => <StatusFilters scope={scope()} current={statusFilter()} onChoose={chooseFilter} />}
          </Show>
          <Show when={!query().trim() && folders.isSuccess && view().folderRows}>
            {(rows) => (
              <FolderRows
                parentId={rows().parentId}
                list={rows().folders}
                videos={videoList()}
                folders={folderList()}
                onNewFolder={() => void actions.createFolder(rows().parentId)}
                onNewProject={() => void openProject()}
              />
            )}
          </Show>
          <For each={view().sections} keyed={(section) => section.key}>
            {(section) => {
              const items = () => shownItems(section());
              const hidden = () => section().items.length - items().length;
              return (
                <section class={styles.section}>
                  <Show when={section().title}>
                    {(title) => <SectionHeading title={title()} count={section().items.length} />}
                  </Show>
                  <Show
                    when={viewMode() === "lista"}
                    fallback={<VideoGrid items={items()} section={section().items} showFolder={section().showFolder} />}
                  >
                    <VideoList items={items()} section={section().items} showFolder={section().showFolder} />
                  </Show>
                  <Show when={hidden() > 0}>
                    <div class={styles.moreRow}>
                      <button
                        type="button"
                        class="btn-line"
                        onClick={() =>
                          setShown((opened) => ({
                            ...opened,
                            [section().key]: items().length + (viewMode() === "lista" ? LIST_PAGE : GRID_PAGE),
                          }))
                        }
                      >
                        Ver más videos ({hidden()})
                      </button>
                    </div>
                  </Show>
                </section>
              );
            }}
          </For>
          <Show when={!videos.isPending && !videos.isError && view().empty}>
            {(empty) => (
              <div class={styles.empty}>
                <h2 class={`font-serif ${styles.emptyHeading}`}>{empty().heading}</h2>
                <p class={styles.emptyText}>{empty().text}</p>
              </div>
            )}
          </Show>
        </main>
      </SidebarLayout>
      <Show when={selection.size()}>
        <BulkBar videos={videoList()} attentive={attentiveResponse()} moveEntries={moveEntries} />
      </Show>
      <Show when={trashOpen()}>
        <TrashDialog onClose={() => setTrashOpen(false)} />
      </Show>
      <Show when={previewVideo()} keyed>
        {(video) => <VideoPreview video={video} onClose={() => setPreviewVid(null)} />}
      </Show>
      <Show when={needsLogin()}>
        <LoginSheet />
      </Show>
      <recorder.RecorderHost />
      <MenuHost />
      <DialogHost />
      <ToastHost raised={selection.size() > 0} />
    </LibraryProvider>
  );
}
