/**
 * The left sidebar the library, Guiones, Estudio and Contenido a escala share: the library with its folders (and how
 * many videos each has), the other sections, and the storage used. The folders come from the same queries the library
 * uses, so the counts are the same everywhere.
 *
 * Links: `<Link>` to the routes already in the app (the library and its folders, Guiones) and `<a href>` to the pages not
 * migrated yet (they reload and the server serves the old page). When a section moves to the app, change its link here.
 */
import { useQuery } from "@tanstack/solid-query";
import { Link, useNavigate } from "@tanstack/solid-router";
import { For, Match, Show, Switch, createMemo } from "solid-js";
import type { JSX } from "@solidjs/web";
import { useApi } from "../api/api-context.tsx";
import { foldersQuery, storageQuery, videosQuery, type Folder, type StorageUsage } from "../api/queries/library.ts";
import { childFolders, folderChain, videosInside } from "../routes/library/library-model.ts";
import { formatBytes } from "../routes/library/library-format.ts";
import { FolderIcon, LibraryIcon, ScaleIcon, ScriptsIcon, StudioIcon } from "./icons.tsx";
import styles from "./app-sidebar.module.css";

/** The sections of the sidebar; the page says which one it is. */
export type SidebarSection = "library" | "preproduction" | "studio" | "scale";

/** What a page tells the sidebar. */
export interface AppSidebarProps {
  /** The page's section, marked as current. */
  active: SidebarSection;
  /** The library's open folder (only the library passes it): marked, with its branch unfolded. */
  currentFolderId?: string | null;
  /** What goes under the folders (the library puts «Nueva carpeta» and «Papelera»). */
  libraryActions?: JSX.Element;
  /** Called after following a link (the layout closes the panel on a narrow screen). */
  onNavigate?: () => void;
}

/** The attribute that marks where videos can be dropped: the folder's id, or empty for the library itself. */
export const DROP_FOLDER_ATTRIBUTE = "data-drop-folder";

/** The free plan's limit, as the old page wrote it. */
const CLOUD_LIMIT_TEXT = "10 GB";

/** Whether this is the Felia on the person's computer (the server sets it in the page). */
function isLocalFelia(): boolean {
  return !!(window as { FELIA_LOCAL?: unknown }).FELIA_LOCAL;
}

function StorageMeter(props: { usage: StorageUsage }): JSX.Element {
  const percent = () => (props.usage.bytes / props.usage.limit) * 100;
  const barColor = () => (percent() < 75 ? undefined : percent() < 90 ? "#d97706" : "#e5484d");
  return (
    <Show
      when={!isLocalFelia()}
      fallback={
        <p class={styles.storageText} title="Lo que ocupan tus videos en esta compu">
          {formatBytes(props.usage.bytes)} en tu compu
        </p>
      }
    >
      <div
        class={styles.storageTrack}
        title={`Almacenamiento: ${(props.usage.bytes / 1024 ** 3).toFixed(2)} GB de ${CLOUD_LIMIT_TEXT} gratis (${percent().toFixed(1)}%)`}
      >
        <div
          class={styles.storageBar}
          style={{ width: `${Math.max(1, percent())}%`, ...(barColor() ? { background: barColor() } : {}) }}
        />
      </div>
      <p class={styles.storageText}>
        {formatBytes(props.usage.bytes)} de {CLOUD_LIMIT_TEXT}
      </p>
    </Show>
  );
}

/**
 * The sidebar. It reads the videos and folders itself, so every page that has it shows the same counts.
 *
 * @param props the current section and, in the library, the open folder and its actions.
 * @returns the navigation.
 */
export function AppSidebar(props: AppSidebarProps): JSX.Element {
  const api = useApi();
  const videos = useQuery(() => videosQuery(api));
  const folders = useQuery(() => foldersQuery(api));
  const storage = useQuery(() => storageQuery(api));
  const folderList = (): Folder[] => (folders.isSuccess ? folders.data : []);
  const videoCount = () => (videos.isSuccess ? videos.data.length : 0);
  const openBranch = createMemo(
    () => new Set(folderChain(props.currentFolderId ?? null, folderList()).map((f) => f.id)),
  );
  /** The visible folder rows: the root ones, and the subfolders of each folder on the open branch. */
  const rows = createMemo(() => {
    const list = folderList();
    const walk = (parentId: string | null, depth: number): { folder: Folder; depth: number }[] =>
      childFolders(parentId, list).flatMap((folder) => [
        { folder, depth },
        ...(openBranch().has(folder.id) ? walk(folder.id, depth + 1) : []),
      ]);
    return walk(null, 0);
  });
  const countIn = (folderId: string): number =>
    videos.isSuccess ? videosInside(folderId, videos.data, folderList()).length : 0;
  const isCurrent = (section: SidebarSection) => props.active === section;
  const libraryIsCurrent = () => isCurrent("library") && !props.currentFolderId;
  const navigated = () => props.onNavigate?.();
  const navigate = useNavigate();
  /** The logo and «Biblioteca» go to the library's start as plain links the router follows. Not `<Link>`: TanStack forces
   * `aria-current="page"` on an active `<Link>` (link.js, `STATIC_ACTIVE_ATTRIBUTES`) and "/" matches every
   * /?carpeta=…, so «Biblioteca» stayed marked above the open folder and the logo was always marked. Here the page's
   * own rule decides (`libraryIsCurrent`). */
  const goToLibrary = (event: MouseEvent) => {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    event.preventDefault();
    navigated();
    void navigate({ to: "/", search: {} });
  };

  return (
    <nav class={styles.sidebar} aria-label="Felia">
      <a href="/" class={styles.logo} onClick={goToLibrary}>
        <img src="/logo.svg" alt="Felia, ir a la biblioteca" class={styles.logoImage} />
      </a>
      <p class={`label ${styles.sectionLabel}`}>Espacio</p>
      <a
        href="/"
        class={styles.item}
        aria-current={libraryIsCurrent() ? "page" : undefined}
        {...{ [DROP_FOLDER_ATTRIBUTE]: "" }}
        onClick={goToLibrary}
      >
        <LibraryIcon />
        Biblioteca
        <span class={styles.count}>{videoCount() || ""}</span>
      </a>
      <Show when={rows().length}>
        <ul class={styles.folders}>
          <For each={rows()} keyed={(row) => row.folder.id}>
            {(row) => (
              <li>
                <Link
                  to="/"
                  search={{ carpeta: row().folder.id }}
                  class={`${styles.item} ${styles.folderItem}`}
                  style={{ "padding-left": `${10 + row().depth * 14}px` }}
                  aria-current={isCurrent("library") && props.currentFolderId === row().folder.id ? "page" : undefined}
                  {...{ [DROP_FOLDER_ATTRIBUTE]: row().folder.id }}
                  onClick={navigated}
                >
                  <FolderIcon />
                  <span class={styles.folderName}>{row().folder.name}</span>
                  <span class={styles.count}>{countIn(row().folder.id) || ""}</span>
                </Link>
              </li>
            )}
          </For>
        </ul>
      </Show>
      {props.libraryActions}
      <Link
        to="/preproduction"
        class={`${styles.item} ${styles.sectionGap}`}
        aria-current={isCurrent("preproduction") ? "page" : undefined}
        onClick={navigated}
      >
        <ScriptsIcon />
        Guiones<span class={styles.badge}>Nuevo</span>
      </Link>
      <Link
        to="/studio"
        class={styles.item}
        aria-current={isCurrent("studio") ? "page" : undefined}
        onClick={navigated}
      >
        <StudioIcon />
        Estudio<span class={styles.badge}>Nuevo</span>
      </Link>
      <Link
        to="/scale"
        search={{}}
        class={`${styles.item} ${styles.sectionGap}`}
        aria-current={isCurrent("scale") ? "page" : undefined}
        onClick={navigated}
      >
        <ScaleIcon />
        Contenido a escala
      </Link>
      <section class={styles.storage} aria-label="Almacenamiento">
        <p class={`label ${styles.sectionLabel}`}>Almacenamiento</p>
        <Switch fallback={<p class={styles.storageText}>–</p>}>
          <Match when={storage.isSuccess && storage.data}>{(usage) => <StorageMeter usage={usage()} />}</Match>
          <Match when={storage.isError}>
            <p class={styles.storageText} title={String(storage.error)}>
              No se pudo medir
            </p>
          </Match>
        </Switch>
      </section>
    </nav>
  );
}
