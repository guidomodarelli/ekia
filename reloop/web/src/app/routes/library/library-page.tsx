import { Layers3 } from "lucide-react";
/**
 * The library (`/biblioteca`): the videos and folders, with the status filter, the search, squares or list, the selection and
 * its bulk actions, the trash, Claude atento per video and «Nuevo video». The rules of what each view shows live in
 * `library-model.ts`; what changes Reloop, in `use-library-actions.ts`.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { Fragment, useEffect, useEffectEvent, useRef, useState, type DragEvent as ReactDragEvent } from "react";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "../../../ui/breadcrumb.tsx";
import { Button } from "../../../ui/button.tsx";
import { useConfirm } from "../../../ui/confirm-dialog.tsx";
import { EmptyState } from "../../../ui/empty-state.tsx";
import { SidebarItem } from "../../../ui/sidebar.tsx";
import { SegmentedControl } from "../../../ui/tabs.tsx";
import { describeVideoAttentive } from "../../../comun/attentive-status.ts";
import { ApiError } from "../../api/api-client.ts";
import { useApi } from "../../api/api-context.tsx";
import {
  applyPendingStatusChanges,
  isPendingChangesEvent,
  writeLocalCopyJson,
} from "../../api/queries/library-local-copy.ts";
import {
  LIBRARY_KEYS,
  foldersQuery,
  refreshUploadedVideos,
  videosQuery,
  type Folder,
  type LibraryVideo,
} from "../../api/queries/library.ts";
import { ownerQuery } from "../../api/queries/owner.ts";
import { ApiErrorNotice } from "../../components/api-error-notice.tsx";
import { DROP_FOLDER_ATTRIBUTE } from "../../components/app-sidebar.tsx";
import { useAttentiveResponse } from "../../components/claude-attentive-dock.tsx";
import { GridIcon, ListIcon, TrashIcon } from "../../components/icons.tsx";
import { useProjectDialogs } from "../../components/project-dialogs.tsx";
import { SidebarLayout } from "../../components/sidebar-layout.tsx";
import { PullToRefresh } from "../../components/pull-to-refresh.tsx";
import { OutcomeDialog } from "../../components/outcomes/outcome-dialog.tsx";
import { hasLocalWorkspace } from "../../lib/device.ts";
import { address as productionAddress, LocalLink } from "../production/links.tsx";
import { videoLink } from "../../lib/share.ts";
import { BulkBar } from "./bulk-bar.tsx";
import { useSaveVideos } from "../../components/save-videos.tsx";
import { FolderRows } from "./folder-rows.tsx";
import { LibraryProvider, type LibraryContextValue } from "./library-context.tsx";
import { LibraryHeader } from "./library-header.tsx";
import { libraryView, sortForList, type ListSort, type StatusFilter, type VideoSection } from "./library-model.ts";
import {
  readListSort,
  readViewMode,
  saveBrowseOrder,
  writeListSort,
  writeViewMode,
  type ViewMode,
} from "./library-storage.ts";
import { LoginSheet } from "./login-sheet.tsx";
import { useRecorder } from "./recorder/recorder.tsx";
import { SectionHeading } from "./section-heading.tsx";
import { StatusFilters } from "./status-filters.tsx";
import { TrashDialog } from "./trash-dialog.tsx";
import { useLibraryActions } from "./use-library-actions.ts";
import { useNamePrompt } from "../../../ui/prompt-dialog.tsx";
import { useSelection } from "./use-selection.ts";
import { VideoGrid } from "./video-grid.tsx";
import { VideoList } from "./video-list.tsx";
import { VideoPreview } from "./video-preview.tsx";

/** Videos per «Ver más» in squares, and the list's first rows (it shows more at once). */
const GRID_PAGE = 24;
const LIST_PAGE = 100;

/** The attribute a folder takes while videos are dragged over it, and the one the dragged videos take. */
const DROP_ACTIVE_ATTRIBUTE = "data-drop-active";
const DRAGGING_ATTRIBUTE = "data-dragging";

/** What marks an open dialog, panel or menu: the list's keys and Escape do not run under it. */
const OPEN_LAYER_SELECTOR = "[data-modal-open], [role=menu]";

/** «Ver más» opened in each view, kept while the person goes to a video and comes back (in the app). */
const openedMoreByView = new Map<string, Record<string, number>>();

const VIEW_OPTIONS = [
  { value: "cuadros", label: <GridIcon className="size-4" />, ariaLabel: "Ver en cuadrados" },
  { value: "lista", label: <ListIcon className="size-4" />, ariaLabel: "Ver en lista" },
] as const;

/** A breadcrumb that takes the videos dragged over it lights up like a hovered row. */
const CRUMB_DROP = "rounded-sm data-[drop-active]:bg-muted data-[drop-active]:text-foreground";

/** Where a dragged video would land: a folder of the sidebar, a folder row or a breadcrumb. */
const dropTargetOf = (event: DragEvent): Element | null =>
  (event.target as Element | null)?.closest?.(`[${DROP_FOLDER_ATTRIBUTE}]`) ?? null;

/** Leaving a folder while dragging takes its highlight off. */
const onDragLeave = (event: DragEvent): void => {
  const target = dropTargetOf(event);
  if (target && !target.contains(event.relatedTarget as Node | null)) target.removeAttribute(DROP_ACTIVE_ATTRIBUTE);
};

/** Clears the highlight of the folder a video was dragged over, and the mark of the dragged videos. */
const clearDragMarks = (): void => {
  for (const attribute of [DROP_ACTIVE_ATTRIBUTE, DRAGGING_ATTRIBUTE])
    document.querySelectorAll(`[${attribute}]`).forEach((element) => element.removeAttribute(attribute));
};

/** The videos of a section shown now: the list sorted and with more rows, the squares by pages. */
function shownItems(
  section: VideoSection,
  viewMode: ViewMode,
  listSort: ListSort,
  folders: readonly Folder[],
  opened: Record<string, number>,
): LibraryVideo[] {
  return viewMode === "lista"
    ? sortForList(section.items, listSort, folders).slice(0, Math.max(opened[section.key] ?? 0, LIST_PAGE))
    : section.items.slice(0, opened[section.key] ?? GRID_PAGE);
}

/**
 * The library page.
 *
 * @returns the page.
 */
export function LibraryPage() {
  const api = useApi();
  const queryClient = useQueryClient();
  const search = useSearch({ from: "/biblioteca" });
  const navigate = useNavigate();
  const confirm = useConfirm();
  const projectDialogs = useProjectDialogs();
  const videos = useQuery(videosQuery(api));
  const folders = useQuery(foldersQuery(api));
  const owner = useQuery(ownerQuery(api));
  const attentiveResponse = useAttentiveResponse();

  const folderId = search.carpeta ?? null;
  const statusFilter: StatusFilter = search.estado ?? "";
  const viewKey = `${folderId ?? ""}|${statusFilter}`;
  const [query, setQuery] = useState("");
  const [viewMode, setViewMode] = useState<ViewMode>(readViewMode);
  const [listSort, setListSort] = useState<ListSort>(readListSort);
  const [opened, setOpened] = useState<Record<string, number>>(() => openedMoreByView.get(viewKey) ?? {});
  const [trashOpen, setTrashOpen] = useState(false);
  const [resultsVid, setResultsVid] = useState<string | null>(null);
  const [previewVid, setPreviewVid] = useState<string | null>(null);
  const [shownFolderId, setShownFolderId] = useState(folderId);
  const selection = useSelection();
  const downloads = useSaveVideos(selection.clear);
  const { askName, nameDialog } = useNamePrompt();
  const dragging = useRef<string[] | null>(null);
  const previousAttentiveStates = useRef<Record<string, string> | null>(null);

  // A new folder starts from the top, with nothing selected and the «Ver más» it had.
  if (shownFolderId !== folderId) {
    setShownFolderId(folderId);
    setQuery("");
    selection.clear();
    setOpened(openedMoreByView.get(viewKey) ?? {});
  }

  // An errored query has no data: the page shows the notice instead. Nothing is laid out until the folders have
  // answered too (or failed): without them a video in a folder looks like a loose one and the page jumps on arrival.
  const loading = videos.isPending || folders.isPending;
  const videoList: LibraryVideo[] = videos.isSuccess && !folders.isPending ? videos.data : [];
  const folderList: Folder[] = folders.isSuccess ? folders.data : [];
  const ownerName = owner.isSuccess ? owner.data.name : null;
  const view = libraryView({ videos: videoList, folders: folderList, folderId, query, statusFilter });
  const itemsOf = (section: VideoSection) => shownItems(section, viewMode, listSort, folderList, opened);
  const visibleOrder = view.sections.flatMap((section) => itemsOf(section).map((video) => video.vid));
  const searching = !!query.trim();

  const recorder = useRecorder({
    folders: folderList,
    openAddress: (address) => {
      refreshUploadedVideos(queryClient);
      void navigate({ href: address });
    },
  });
  /** Opens an address of the app with the router (no reload); while recording, in another tab so it is not cut. */
  const openAddress = (address: string) => {
    if (recorder.isRecording) window.open(address, "_blank");
    else void navigate({ href: address });
  };
  const goToFolder = (id: string | null) => {
    void navigate({ to: "/biblioteca", search: id ? { carpeta: id } : {} });
    scrollTo(0, 0);
  };
  const actions = useLibraryActions({
    selection,
    videos: videoList,
    folders: folderList,
    goToFolder,
    askName,
    confirm,
  });

  const openVideo = (vid: string, items: readonly LibraryVideo[]) => {
    saveBrowseOrder(items);
    openAddress(`/v/${vid}`);
  };
  const endDrag = () => {
    dragging.current = null;
    clearDragMarks();
  };
  const context: LibraryContextValue = {
    videos: videoList,
    folders: folderList,
    selection,
    actions,
    attentiveFor: (vid) => describeVideoAttentive(attentiveResponse, vid),
    visibleOrder,
    openVideo,
    rememberOrder: saveBrowseOrder,
    openAddress,
    openResults: setResultsVid,
    openDownloads: downloads.open,
    canShareVideos: downloads.canShare,
    startDrag: (video: LibraryVideo, event: ReactDragEvent) => {
      const vids = selection.has(video.vid) ? selection.ids : [video.vid];
      dragging.current = vids;
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", videoLink(video.vid));
      for (const vid of vids)
        document.querySelector(`[data-vid="${CSS.escape(vid)}"]`)?.setAttribute(DRAGGING_ATTRIBUTE, "");
    },
    endDrag,
    listSort,
    setListSort: (sort) => {
      setListSort(sort);
      writeListSort(sort);
    },
  };

  const chooseFilter = (filter: StatusFilter) => {
    setOpened({});
    void navigate({
      to: "/biblioteca",
      search: { ...(folderId ? { carpeta: folderId } : {}), ...(filter ? { estado: filter } : {}) },
      replace: true,
    });
  };
  const chooseViewMode = (mode: ViewMode) => {
    setViewMode(mode);
    writeViewMode(mode);
  };
  const openProject = (folder?: Folder) =>
    projectDialogs.openProject({ origin: "biblioteca", ...(folder ? { folder } : {}) });

  // «Ver más» of this view, remembered for when the person comes back.
  useEffect(() => {
    openedMoreByView.set(viewKey, opened);
  }, [viewKey, opened]);
  // The tab's title says where you are (the recorder writes its own while recording).
  const tabTitle = `${view.folder?.name ?? "Biblioteca"} | Reloop`;
  useEffect(() => {
    if (!recorder.isRecording) document.title = tabTitle;
  }, [tabTitle, recorder.isRecording]);
  // An address with a folder that no longer exists goes to the library.
  const unknownFolder = folders.isSuccess && !!folderId && !view.folder;
  useEffect(() => {
    if (unknownFolder)
      void navigate({ to: "/biblioteca", search: statusFilter ? { estado: statusFilter } : {}, replace: true });
  }, [unknownFolder, statusFilter, navigate]);
  // The copy of this visit: the next one draws it at once; the video page reads it.
  const copyJson =
    videos.isSuccess && folders.isSuccess
      ? JSON.stringify({ me: owner.isSuccess ? owner.data : null, all: videos.data, folders: folders.data })
      : null;
  useEffect(() => {
    if (copyJson) writeLocalCopyJson(copyJson);
  }, [copyJson]);
  // Deleted or moved-away videos leave the selection.
  const keepExisting = useEffectEvent((existing: ReadonlySet<string>) => selection.keepOnly(existing));
  useEffect(() => {
    keepExisting(new Set(videoList.map((video) => video.vid)));
  }, [videoList]);
  // When Claude finishes a video, its new version shows in the list.
  useEffect(() => {
    const current: Record<string, string> = Object.fromEntries(
      Object.entries(attentiveResponse?.videos ?? {}).map(([vid, entry]) => [vid, entry.state]),
    );
    const previous = previousAttentiveStates.current;
    previousAttentiveStates.current = current;
    if (!previous) return;
    const finishedNow = Object.entries(current).some(([vid, state]) => state === "done" && previous[vid] !== "done");
    if (finishedNow) void queryClient.invalidateQueries({ queryKey: LIBRARY_KEYS.videos });
  }, [attentiveResponse, queryClient]);

  // The list's keys (like Finder) and Escape.
  const currentRow = () => {
    const { cursor } = selection;
    return cursor && selection.has(cursor) ? cursor : (visibleOrder.find((vid) => selection.has(vid)) ?? null);
  };
  /** Moves the list's cursor one row; returns where it went (the preview follows it). */
  const moveCursor = (step: 1 | -1, extend: boolean): string | null => {
    if (!visibleOrder.length) return null;
    let index = visibleOrder.indexOf(selection.cursor ?? "");
    if (index < 0 || !selection.size) index = step > 0 ? -1 : visibleOrder.length;
    const vid = visibleOrder[Math.max(0, Math.min(visibleOrder.length - 1, index + step))]!;
    const anchor = selection.anchor(visibleOrder);
    if (extend && selection.size && anchor) selection.selectRange(anchor, vid, visibleOrder);
    else selection.selectOnly(vid);
    selection.setCursor(vid);
    document.querySelector(`[role=row][data-vid="${CSS.escape(vid)}"]`)?.scrollIntoView?.({ block: "nearest" });
    return vid;
  };
  const sectionOf = (vid: string) => view.sections.find((section) => section.items.some((video) => video.vid === vid));
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    // A menu or dialog took the key (Radix closes it on Escape and marks it handled). In the browser the menu is
    // already off the page by now (React renders between listeners), so looking for it is not enough.
    if (event.defaultPrevented) return;
    const layerOpen = !!document.querySelector(OPEN_LAYER_SELECTOR);
    if (event.key === "Escape" && !layerOpen) {
      if (selection.size) selection.clear();
      return;
    }
    if (viewMode !== "lista" || event.metaKey || event.ctrlKey || event.altKey) return;
    const { key } = event;
    if (previewVid) {
      if (key === " " || key === "Escape") {
        event.preventDefault();
        setPreviewVid(null);
      } else if (key === "ArrowDown" || key === "ArrowUp") {
        event.preventDefault();
        setPreviewVid(moveCursor(key === "ArrowDown" ? 1 : -1, false));
      } else if (key === "Enter" && selection.cursor) {
        event.preventDefault();
        const vid = selection.cursor;
        openVideo(vid, sectionOf(vid)?.items ?? []);
      }
      return;
    }
    const target = event.target as Element | null;
    if (layerOpen || target?.closest?.("input,textarea,select,button,a,[contenteditable]")) return;
    const row = currentRow();
    if ((key === "ArrowDown" || key === "ArrowUp") && visibleOrder.length) {
      event.preventDefault();
      moveCursor(key === "ArrowDown" ? 1 : -1, event.shiftKey);
    } else if (key === " " && row) {
      event.preventDefault();
      selection.setCursor(row);
      setPreviewVid(row);
    } else if (key === "Enter" && row) {
      event.preventDefault();
      openVideo(row, sectionOf(row)?.items ?? []);
    }
  });
  // In the list, a click on an empty spot clears the selection (like Finder).
  const onClick = useEffectEvent((event: MouseEvent) => {
    const target = event.target as Element | null;
    if (viewMode !== "lista" || !selection.size || !target?.closest?.("main")) return;
    if (target.closest("[role=row],a,button,input,select,textarea,label")) return;
    selection.clear();
  });
  // A status changed on the video page in another tab shows here at once.
  const onStorage = useEffectEvent((event: StorageEvent) => {
    if (!isPendingChangesEvent(event)) return;
    queryClient.setQueryData<LibraryVideo[]>(LIBRARY_KEYS.videos, (list) =>
      list ? applyPendingStatusChanges(list, { fromServer: false }) : list,
    );
  });
  // Dragging videos onto a folder (the sidebar, the folder rows, the breadcrumbs), like in Drive.
  const onDragOver = useEffectEvent((event: DragEvent) => {
    const target = dropTargetOf(event);
    if (!target || !dragging.current) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
    document.querySelectorAll(`[${DROP_ACTIVE_ATTRIBUTE}]`).forEach((element) => {
      if (element !== target) element.removeAttribute(DROP_ACTIVE_ATTRIBUTE);
    });
    target.setAttribute(DROP_ACTIVE_ATTRIBUTE, "");
  });
  const onDrop = useEffectEvent((event: DragEvent) => {
    const target = dropTargetOf(event);
    const vids = dragging.current;
    if (!target || !vids) return;
    event.preventDefault();
    endDrag();
    void actions.move(vids, target.getAttribute(DROP_FOLDER_ATTRIBUTE) || null);
  });
  useEffect(() => {
    const listeners = {
      keydown: (event: KeyboardEvent) => onKeyDown(event),
      click: (event: MouseEvent) => onClick(event),
      dragover: (event: DragEvent) => onDragOver(event),
      dragleave: onDragLeave,
      drop: (event: DragEvent) => onDrop(event),
    };
    const listenStorage = (event: StorageEvent) => onStorage(event);
    for (const [type, listener] of Object.entries(listeners))
      document.addEventListener(type, listener as EventListener);
    addEventListener("storage", listenStorage);
    return () => {
      for (const [type, listener] of Object.entries(listeners))
        document.removeEventListener(type, listener as EventListener);
      removeEventListener("storage", listenStorage);
    };
  }, []);

  const previewVideo = videoList.find((video) => video.vid === previewVid) ?? null;
  const needsLogin = owner.isError && owner.error instanceof ApiError && owner.error.status === 401;
  const shownFolder = view.folder && !searching ? view.folder : null;

  return (
    <LibraryProvider value={context}>
      <SidebarLayout
        sidebar={{
          active: "library",
          currentFolderId: view.folder?.id ?? null,
          libraryActions: (
            <SidebarItem type="button" onClick={() => setTrashOpen(true)}>
              <TrashIcon />
              Papelera
            </SidebarItem>
          ),
        }}
        header={
          <LibraryHeader
            query={query}
            onQuery={(text) => {
              setOpened({});
              setQuery(text);
            }}
            onNewVideo={() => recorder.openSetup(folderId)}
            folderId={folderId}
            ownerName={ownerName}
          />
        }
      >
        <main className="px-4 pt-6 pb-32 md:px-10 md:pt-8">
          {!selection.ids.length && (
            <PullToRefresh onRefresh={() => Promise.all([videos.refetch(), folders.refetch()])} />
          )}
          {view.breadcrumbs.length && !searching ? (
            <Breadcrumb className="mb-3" aria-label="Ruta de la carpeta">
              <BreadcrumbList>
                <BreadcrumbItem>
                  <BreadcrumbLink asChild className={CRUMB_DROP}>
                    <Link
                      to="/biblioteca"
                      search={{}}
                      activeOptions={{ exact: true }}
                      {...{ [DROP_FOLDER_ATTRIBUTE]: "" }}
                    >
                      Biblioteca
                    </Link>
                  </BreadcrumbLink>
                </BreadcrumbItem>
                {view.breadcrumbs.map((folder, index) => (
                  <Fragment key={folder.id}>
                    <BreadcrumbSeparator />
                    <BreadcrumbItem className="min-w-0">
                      {index < view.breadcrumbs.length - 1 ? (
                        <BreadcrumbLink asChild className={CRUMB_DROP}>
                          <Link
                            to="/biblioteca"
                            search={{ carpeta: folder.id }}
                            activeOptions={{ exact: true }}
                            {...{ [DROP_FOLDER_ATTRIBUTE]: folder.id }}
                          >
                            {folder.name}
                          </Link>
                        </BreadcrumbLink>
                      ) : (
                        <BreadcrumbPage className="[overflow-wrap:anywhere]">{folder.name}</BreadcrumbPage>
                      )}
                    </BreadcrumbItem>
                  </Fragment>
                ))}
              </BreadcrumbList>
            </Breadcrumb>
          ) : null}
          <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-5">
            <div className="min-w-0">
              {view.kicker ? (
                <p className="m-0 text-[12.5px] font-medium text-muted-foreground">{view.kicker}</p>
              ) : null}
              <h1 className="mt-1 mb-0 display-title text-[clamp(36px,8vw,48px)] leading-none [overflow-wrap:anywhere]">
                {view.heading}
              </h1>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <p className="m-0 text-xs text-muted-foreground">{view.subtitle}</p>
              {shownFolder ? (
                <span className="flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    title="Los videos de esta carpeta pasan a ser los crudos de un proyecto: Claude los corta en muchos videos"
                    onClick={() => openProject(shownFolder)}
                  >
                    Crear variantes
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => void actions.createFolder(shownFolder.id)}>
                    Nueva subcarpeta
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => void actions.renameFolder(shownFolder)}>
                    Renombrar
                  </Button>
                  <Button variant="destructive" size="sm" onClick={() => void actions.deleteFolder(shownFolder)}>
                    Borrar carpeta
                  </Button>
                </span>
              ) : null}
              {!shownFolder && hasLocalWorkspace() ? (
                <Button variant="outline" size="sm" asChild>
                  <LocalLink href={productionAddress("projects")}>
                    <Layers3 aria-hidden="true" />
                    Tus piezas
                  </LocalLink>
                </Button>
              ) : null}
              {view.sections.length ? (
                // only where there are videos to lay out: folders always go in rows
                <SegmentedControl
                  label="Cómo ver los videos"
                  options={VIEW_OPTIONS}
                  value={viewMode}
                  onValueChange={chooseViewMode}
                />
              ) : null}
            </div>
          </div>

          {videos.isError ? (
            <ApiErrorNotice
              title="No se pudo cargar la biblioteca."
              error={videos.error}
              onRetry={() => void videos.refetch()}
            />
          ) : folders.isError ? (
            <ApiErrorNotice
              title="No se pudieron cargar las carpetas."
              error={folders.error}
              onRetry={() => void folders.refetch()}
            />
          ) : null}

          {loading ? <p className="mt-6 mb-0 text-[15px] text-muted-foreground">Cargando tus videos…</p> : null}
          {view.scope ? <StatusFilters scope={view.scope} current={statusFilter} onChoose={chooseFilter} /> : null}
          {!searching && folders.isSuccess && view.folderRows ? (
            <FolderRows
              parentId={view.folderRows.parentId}
              list={view.folderRows.folders}
              videos={videoList}
              folders={folderList}
              onNewFolder={() => void actions.createFolder(view.folderRows?.parentId ?? null)}
              onNewProject={() => openProject()}
            />
          ) : null}
          {view.sections.map((section) => {
            const items = itemsOf(section);
            const hidden = section.items.length - items.length;
            return (
              <section key={section.key} className="mt-8.5">
                {section.title ? <SectionHeading title={section.title} count={section.items.length} /> : null}
                {viewMode === "lista" ? (
                  <VideoList items={items} section={section.items} showFolder={section.showFolder} />
                ) : (
                  <VideoGrid items={items} section={section.items} showFolder={section.showFolder} />
                )}
                {hidden > 0 ? (
                  <div className="mt-5.5 flex justify-center">
                    <Button
                      variant="outline"
                      onClick={() =>
                        setOpened((current) => ({
                          ...current,
                          [section.key]: items.length + (viewMode === "lista" ? LIST_PAGE : GRID_PAGE),
                        }))
                      }
                    >
                      Ver más videos ({hidden})
                    </Button>
                  </div>
                ) : null}
              </section>
            );
          })}
          {!loading && !videos.isError && view.empty ? (
            <>
              <EmptyState
                className="py-16"
                title={<h2 className="m-0 display-title text-4xl leading-[1.1]">{view.empty.heading}</h2>}
              >
                {view.empty.text}
              </EmptyState>
            </>
          ) : null}
        </main>
      </SidebarLayout>
      {selection.size ? <BulkBar attentive={attentiveResponse} /> : null}
      {downloads.sheet}
      {resultsVid ? <OutcomeDialog vid={resultsVid} close={() => setResultsVid(null)} /> : null}
      <TrashDialog open={trashOpen} onClose={() => setTrashOpen(false)} />
      {previewVideo ? <VideoPreview video={previewVideo} onClose={() => setPreviewVid(null)} /> : null}
      {needsLogin ? <LoginSheet /> : null}
      {recorder.recorderHost}
      {nameDialog}
    </LibraryProvider>
  );
}
