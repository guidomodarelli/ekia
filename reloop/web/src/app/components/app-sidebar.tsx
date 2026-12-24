/**
 * The left sidebar the library, Guiones, Ideas, Estudio and Variantes de video share (and the video page, as a panel): the
 * library with its folders (and how many videos each has), the other sections, and the storage used. The folders come
 * from the same queries the library uses, so the counts are the same everywhere. Its frame (column on the computer,
 * panel on the phone) is the shared `ui/sidebar.tsx`.
 */
import { SCALE_TITLE } from "../../comun/scale-labels.ts";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { CalendarRange, Layers3, Lightbulb, Smartphone, Sun, Search, Plus, SquarePlay } from "lucide-react";
import type { MouseEvent, ReactNode } from "react";
import { SidebarColumn, SidebarHeading, SidebarItem, useSidebarPanel } from "../../ui/sidebar.tsx";
import { ProgressBar } from "../../ui/feedback.tsx";
import { Tooltip } from "../../ui/tooltip.tsx";
import { SidebarMenuSub } from "../../ui/sidebar-menu.tsx";
import { hasLocalWorkspace } from "../lib/device.ts";
import { address, LocalLink, sections, type Section } from "../routes/production/links.tsx";
import { openQuickRequest } from "../routes/production/quick-request.tsx";
import { useApi } from "../api/api-context.tsx";
import { foldersQuery, storageQuery, videosQuery, type Folder, type StorageUsage } from "../api/queries/library.ts";
import { childFolders, folderChain, videosInside } from "../routes/library/library-model.ts";
import { formatBytes } from "../routes/library/library-format.ts";
import { ALL_SCRIPTS_HASH } from "../routes/preproduction/script-view.ts";
import { FolderIcon, LibraryIcon, ScaleIcon, ScriptsIcon, StudioIcon } from "./icons.tsx";

/** The sections of the sidebar; the page says which one it is. */
export type SidebarSection =
  Section | "review" | "library" | "preproduction" | "ideas" | "series" | "stories" | "studio" | "scale";

/** What a page tells the sidebar. */
export interface AppSidebarProps {
  /** The page's section, marked as current. */
  active: SidebarSection;
  /** Keep production links in the version the person is using. */
  lite?: boolean;
  /** The library's open folder (only the library passes it): marked, with its branch unfolded. */
  currentFolderId?: string | null;
  /** What goes under the sections (the library puts «Papelera»). */
  libraryActions?: ReactNode;
}

/** The attribute that marks where videos can be dropped: the folder's id, or empty for the library itself. */
export const DROP_FOLDER_ATTRIBUTE = "data-drop-folder";

/** The free plan's limit, as the old page wrote it. */
const CLOUD_LIMIT_TEXT = "10 GB";
/** From these shares of the limit the bar turns amber and then red. */
const STORAGE_WARNING_PERCENT = 75;
const STORAGE_FULL_PERCENT = 90;

/** Whether this is the Reloop on the person's computer (the server sets it in the page). */
function isLocalReloop(): boolean {
  return !!(window as { RELOOP_LOCAL?: unknown }).RELOOP_LOCAL;
}

function StorageMeter({ usage }: { usage: StorageUsage }) {
  if (isLocalReloop()) {
    return (
      <p className="mt-2 text-xs text-muted-foreground" title="Lo que ocupan tus videos en esta compu">
        {formatBytes(usage.bytes)} en tu compu
      </p>
    );
  }
  const percent = (usage.bytes / usage.limit) * 100;
  const barColor =
    percent < STORAGE_WARNING_PERCENT
      ? "" // ReUI's own (the violet)
      : percent < STORAGE_FULL_PERCENT
        ? "[&>[data-slot=progress-indicator]]:bg-warning"
        : "[&>[data-slot=progress-indicator]]:bg-destructive";
  return (
    <>
      <div
        title={`Almacenamiento: ${(usage.bytes / 1024 ** 3).toFixed(2)} GB de ${CLOUD_LIMIT_TEXT} gratis (${percent.toFixed(1)}%)`}
      >
        <ProgressBar value={Math.max(1, percent)} label="Almacenamiento usado" className={barColor} />
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        {formatBytes(usage.bytes)} de {CLOUD_LIMIT_TEXT}
      </p>
    </>
  );
}

/**
 * A row's count at its end (nothing when it is 0), with the text of ReUI's `SidebarMenuBadge`. It stays inside the
 * row's link, so the count is part of its name («Reels 3»).
 */
function Count({ value }: { value: number }) {
  return <span className="ml-auto shrink-0 text-xs font-medium tabular-nums">{value || ""}</span>;
}

/**
 * The sidebar. It reads the videos and folders itself, so every page that has it shows the same counts.
 *
 * @param props the current section and, in the library, the open folder and its actions.
 * @returns the navigation.
 */
export function AppSidebar(props: AppSidebarProps) {
  return (
    <SidebarColumn label="Reloop">
      <SidebarLinks {...props} />
    </SidebarColumn>
  );
}

const PRODUCTION_LINKS = [
  { section: "today", icon: Sun },
  { section: "create", icon: Plus },
  { section: "projects", icon: Layers3 },
] as const;

/** The panel mounts its contents only when opened, so a closed menu never fetches library data. */
function SidebarLinks({ active, lite = false, currentFolderId = null, libraryActions }: AppSidebarProps) {
  const api = useApi();
  const videos = useQuery(videosQuery(api));
  const folders = useQuery(foldersQuery(api));
  const storage = useQuery(storageQuery(api));
  const { isPanel, closePanel } = useSidebarPanel();
  const navigate = useNavigate();
  const folderList: Folder[] = folders.isSuccess ? folders.data : [];
  const videoCount = videos.isSuccess ? videos.data.length : 0;
  const openBranch = new Set(folderChain(currentFolderId, folderList).map((folder) => folder.id));
  /** The visible folder rows: the root ones, and the subfolders of each folder on the open branch. */
  const walk = (parentId: string | null, depth: number): { folder: Folder; depth: number }[] =>
    childFolders(parentId, folderList).flatMap((folder) => [
      { folder, depth },
      ...(openBranch.has(folder.id) ? walk(folder.id, depth + 1) : []),
    ]);
  const rows = walk(null, 0);
  const countIn = (folderId: string): number =>
    videos.isSuccess ? videosInside(folderId, videos.data, folderList).length : 0;
  const libraryIsCurrent = active === "library" && !currentFolderId;
  /**
   * «Biblioteca» goes to the library's start as a plain link the router follows. Not `<Link>`: TanStack
   * forces `aria-current="page"` on an active `<Link>` and "/biblioteca" matches every /biblioteca?carpeta=…, so «Biblioteca» stayed marked
   * above the open folder and the logo was always marked. Here the page's own rule decides (`libraryIsCurrent`).
   */
  const goToLibrary = (event: MouseEvent<HTMLAnchorElement>) => {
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
    closePanel();
    void navigate({ to: "/biblioteca", search: {} });
  };

  // Keep all destinations in reach when a long folder list arrives in an open phone menu.
  const folderLinks = rows.length ? (
    <>
      <SidebarHeading>Carpetas</SidebarHeading>
      <SidebarMenuSub>
        {rows.map(({ folder, depth }) => (
          <li key={folder.id}>
            <SidebarItem
              asChild
              compact
              className={isPanel ? "h-auto min-h-8" : undefined}
              depth={depth}
              current={active === "library" && currentFolderId === folder.id}
            >
              <Link
                to="/biblioteca"
                search={{ carpeta: folder.id }}
                {...{ [DROP_FOLDER_ATTRIBUTE]: folder.id }}
                onClick={closePanel}
              >
                <FolderIcon />
                <span className={isPanel ? "min-w-0 wrap-anywhere" : "min-w-0 truncate"}>{folder.name}</span>
                <Count value={countIn(folder.id)} />
              </Link>
            </SidebarItem>
          </li>
        ))}
      </SidebarMenuSub>
    </>
  ) : null;

  return (
    <>
      <Tooltip label="Ir a la biblioteca" side="right">
        <a href="/biblioteca" className="mb-6 block self-start" onClick={goToLibrary}>
          <img src="/logo.svg" alt="Reloop, ir a la biblioteca" className="block h-7" />
        </a>
      </Tooltip>
      {hasLocalWorkspace() ? (
        <>
          <SidebarHeading>Espacio</SidebarHeading>
          <SidebarItem
            onClick={() => {
              closePanel();
              openQuickRequest();
            }}
          >
            <Search aria-hidden="true" /> Pedir o buscar{" "}
            <span className="ml-auto text-xs text-muted-foreground max-md:hidden" aria-hidden="true">
              Ctrl K
            </span>
          </SidebarItem>
          {PRODUCTION_LINKS.map(({ section, icon: Icon }) => (
            <SidebarItem key={section} asChild current={active === section}>
              <LocalLink href={address(section, lite)} onClick={closePanel}>
                <Icon aria-hidden="true" />
                {sections[section]}
              </LocalLink>
            </SidebarItem>
          ))}
          {isPanel ? (
            <SidebarItem asChild current={active === "review"}>
              <Link to="/lite" activeOptions={{ exact: true }} onClick={closePanel}>
                <SquarePlay aria-hidden="true" />
                Revisar en Lite
              </Link>
            </SidebarItem>
          ) : null}
        </>
      ) : null}
      <SidebarItem asChild current={libraryIsCurrent}>
        <a href="/biblioteca" {...{ [DROP_FOLDER_ATTRIBUTE]: "" }} onClick={goToLibrary}>
          <LibraryIcon />
          Biblioteca
          <Count value={videoCount} />
        </a>
      </SidebarItem>
      {isPanel ? null : folderLinks}
      <SidebarHeading>Herramientas</SidebarHeading>
      <SidebarItem asChild current={active === "preproduction"}>
        <Link to="/preproduction" hash={ALL_SCRIPTS_HASH} onClick={closePanel}>
          <ScriptsIcon />
          Guiones
        </Link>
      </SidebarItem>
      <SidebarItem asChild current={active === "ideas"}>
        <Link to="/ideas" onClick={closePanel}>
          <Lightbulb className="size-[18px] shrink-0" strokeWidth={1.7} aria-hidden="true" />
          Ideas
        </Link>
      </SidebarItem>
      <SidebarItem asChild current={active === "series"}>
        <Link to="/series" onClick={closePanel}>
          <CalendarRange className="size-[18px] shrink-0" strokeWidth={1.7} aria-hidden="true" />
          Series
        </Link>
      </SidebarItem>
      <SidebarItem asChild current={active === "stories"}>
        <Link to="/stories" onClick={closePanel}>
          <Smartphone className="size-[18px] shrink-0" strokeWidth={1.7} aria-hidden="true" />
          Historias
        </Link>
      </SidebarItem>
      <SidebarItem asChild current={active === "studio"}>
        <Link to="/studio" onClick={closePanel}>
          <StudioIcon />
          Estudio
        </Link>
      </SidebarItem>
      <SidebarItem asChild current={active === "scale"} className="mt-3">
        <Link to="/scale" search={{}} onClick={closePanel}>
          <ScaleIcon />
          {SCALE_TITLE}
        </Link>
      </SidebarItem>
      {isPanel ? folderLinks : null}
      {/* last, so it does not move the sections: only the library has it */}
      {libraryActions}
      {/* The storage sits at the very bottom («Claude atento» floats at the bottom right, not over the sidebar). */}
      <section className="mt-auto pt-8" aria-label="Almacenamiento">
        <SidebarHeading>Almacenamiento</SidebarHeading>
        {storage.isSuccess && storage.data ? (
          <StorageMeter usage={storage.data} />
        ) : storage.isError ? (
          <p className="mt-2 text-xs text-muted-foreground" title={String(storage.error)}>
            No se pudo medir
          </p>
        ) : (
          <p className="mt-2 text-xs text-muted-foreground">–</p>
        )}
      </section>
    </>
  );
}
