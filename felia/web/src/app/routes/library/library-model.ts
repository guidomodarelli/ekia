/**
 * The library's rules, without the screen: the folder tree, what each view covers (the home, a folder, a search, a
 * status filter), its sections and texts, the order of pinned videos and of the list's columns, and the texts of the
 * folder actions. The page (`library-page.tsx`) only draws what these functions return.
 */
import type { Folder, LibraryVideo, VideoStatus } from "../../api/queries/library.ts";
import { plural } from "./library-format.ts";

/** The status filter: `""` is «Todos», `"sin"` is «Sin estado», the rest are the statuses. */
export type StatusFilter = "" | "sin" | VideoStatus;

/** The statuses in their order, with the label and the color of their dot. */
export const STATUSES: readonly { value: VideoStatus; label: string; color: string }[] = [
  { value: "revisar", label: "Revisar", color: "#F59E0B" },
  { value: "hacer de nuevo", label: "Hacer de nuevo", color: "#F97316" },
  { value: "rechazado", label: "Rechazado", color: "#EF4444" },
  { value: "aprobado", label: "Aprobado", color: "#22C55E" },
];

/** The filter's options, in the order the page shows them. */
export const STATUS_FILTERS: readonly { value: StatusFilter; label: string }[] = [
  { value: "", label: "Todos" },
  { value: "sin", label: "Sin estado" },
  ...STATUSES.map(({ value, label }) => ({ value, label })),
];

/** Whether a search param is one of the filters (anything else is «Todos»). */
export function isStatusFilter(value: unknown): value is StatusFilter {
  return STATUS_FILTERS.some((filter) => filter.value === value);
}

/** The label of a status (or «Sin estado»). */
export function statusLabel(status: VideoStatus | null | undefined): string {
  return STATUSES.find((item) => item.value === status)?.label ?? "Sin estado";
}

/** The newest first, by creation date. */
const byNewest = (first: LibraryVideo, second: LibraryVideo): number =>
  String(second.created).localeCompare(String(first.created));
/** The most recently pinned first. */
const byPinned = (first: LibraryVideo, second: LibraryVideo): number =>
  String(second.pinnedAt).localeCompare(String(first.pinnedAt));

/**
 * Pinned videos first (the most recently pinned on top), then the rest, newest first.
 *
 * @param videos the videos to order (not changed).
 * @returns a new list.
 */
export function sortPinnedFirst(videos: readonly LibraryVideo[]): LibraryVideo[] {
  return [
    ...sortedCopy(
      videos.filter((item) => item.pinnedAt),
      byPinned,
    ),
    ...sortedCopy(
      videos.filter((item) => !item.pinnedAt),
      byNewest,
    ),
  ];
}

/** Sorts a list that was just made (a `filter`'s result), and returns it. */
function sortedCopy<T>(fresh: T[], compare: (first: T, second: T) => number): T[] {
  fresh.sort(compare);
  return fresh;
}

/**
 * The videos, newest first (a new list).
 *
 * @param videos the videos (not changed).
 * @returns the sorted copy.
 */
export function newestFirst(videos: readonly LibraryVideo[]): LibraryVideo[] {
  return sortedCopy([...videos], byNewest);
}

/** A video's folder, or `null` if it has none or its folder no longer exists (then it is loose in the library). */
export function folderOf(video: LibraryVideo, folders: readonly Folder[]): string | null {
  return video.folder && folders.some((folder) => folder.id === video.folder) ? video.folder : null;
}

/** A folder's parent, or `null` if it is at the root (or its parent no longer exists). */
export function parentOf(folder: Folder | undefined, folders: readonly Folder[]): string | null {
  return folder?.parent && folders.some((item) => item.id === folder.parent) ? folder.parent : null;
}

/** The folders right under `parentId` (`null`: the root), in the order Felia keeps them. */
export function childFolders(parentId: string | null, folders: readonly Folder[]): Folder[] {
  return folders.filter((folder) => parentOf(folder, folders) === parentId);
}

/** The most levels a folder chain can have (a loop in the data stops here). */
const MAX_FOLDER_DEPTH = 20;

/**
 * From the root down to the folder (the breadcrumbs).
 *
 * @param folderId the folder.
 * @param folders all the folders.
 * @returns the chain, empty if the folder does not exist.
 */
export function folderChain(folderId: string | null, folders: readonly Folder[]): Folder[] {
  const chain: Folder[] = [];
  let folder = folders.find((item) => item.id === folderId);
  while (folder && chain.length < MAX_FOLDER_DEPTH) {
    chain.unshift(folder);
    const parentId = parentOf(folder, folders);
    folder = folders.find((item) => item.id === parentId);
  }
  return chain;
}

/** The folder and all its subfolders. */
function folderSubtree(folderId: string, folders: readonly Folder[]): Set<string> {
  const subtree = new Set([folderId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const folder of folders) {
      const parentId = parentOf(folder, folders);
      if (!subtree.has(folder.id) && parentId && subtree.has(parentId)) {
        subtree.add(folder.id);
        grew = true;
      }
    }
  }
  return subtree;
}

/** Whether a folder is «Anteriores» or inside one. */
function isOldFolder(folderId: string | null, folders: readonly Folder[]): boolean {
  return !!folderId && folderChain(folderId, folders).some((folder) => folder.old);
}

/**
 * The videos in a folder and its subfolders. «Anteriores» counts only when you are inside it.
 *
 * @param folderId the folder.
 * @param videos all the videos.
 * @param folders all the folders.
 * @returns the videos, in the order they came.
 */
export function videosInside(folderId: string, videos: readonly LibraryVideo[], folders: readonly Folder[]) {
  const subtree = folderSubtree(folderId, folders);
  const includeOld = isOldFolder(folderId, folders);
  return videos.filter((video) => {
    const videoFolder = folderOf(video, folders);
    return !!videoFolder && subtree.has(videoFolder) && (includeOld || !isOldFolder(videoFolder, folders));
  });
}

/** Whether a video passes the status filter. */
export function passesStatusFilter(video: LibraryVideo, filter: StatusFilter): boolean {
  if (!filter) return true;
  return filter === "sin" ? !video.status : video.status === filter;
}

/**
 * How many videos each filter would show over what the view covers.
 *
 * @param scope the view's videos.
 * @returns the count by filter.
 */
export function statusCounts(scope: readonly LibraryVideo[]): Record<StatusFilter, number> {
  return Object.fromEntries(
    STATUS_FILTERS.map((filter) => [
      filter.value,
      scope.filter((video) => passesStatusFilter(video, filter.value)).length,
    ]),
  ) as Record<StatusFilter, number>;
}

/** A group of videos on the page. `key` is stable (its «Ver más» is remembered by it). */
export interface VideoSection {
  key: string;
  title: string | null;
  items: LibraryVideo[];
  /** Whether each video says its folder (a search or a filter mixes folders). */
  showFolder: boolean;
}

/** What the page shows for the current address. */
export interface LibraryView {
  /** The open folder, or `null` (the home, or a folder that no longer exists). */
  folder: Folder | null;
  breadcrumbs: Folder[];
  kicker: string;
  heading: string;
  subtitle: string;
  /** The folders section: the home's folders or a folder's subfolders. `null` if there is none here. */
  folderRows: { parentId: string | null; folders: Folder[] } | null;
  sections: VideoSection[];
  /** What the status filter counts over (`null` hides the filter: nothing to filter). */
  scope: LibraryVideo[] | null;
  empty: { heading: string; text: string } | null;
}

/** What the page is asked to show: the URL's folder and filter, and the search box. */
export interface LibraryViewRequest {
  videos: readonly LibraryVideo[];
  folders: readonly Folder[];
  folderId: string | null;
  query: string;
  statusFilter: StatusFilter;
}

const EMPTY_TEXTS = {
  status: {
    heading: "No hay videos con ese estado acá",
    text: "Probá con otro estado o tocá “Todos”.",
  },
  search: {
    heading: "No hay videos con ese nombre",
    text: "Probá con otra palabra: se busca en todas las carpetas.",
  },
  folder: {
    heading: "Esta carpeta está vacía",
    text: "Tocá “Nuevo video” y se guarda acá, o arrastrá videos a esta carpeta.",
  },
  home: { heading: "Grabá tu primer video", text: "Tocá “Nuevo video”, elegí qué mostrar y listo." },
} as const;

/**
 * Everything the library shows for a folder, a search and a status filter: the same rules as the old page.
 *
 * @param request the data and what is asked for.
 * @returns the view.
 */
export function libraryView({ videos, folders, folderId, query, statusFilter }: LibraryViewRequest): LibraryView {
  const rawQuery = query.trim();
  const search = rawQuery.toLowerCase();
  const folder = folders.find((item) => item.id === folderId) ?? null;
  const filterLabel = STATUS_FILTERS.find((filter) => filter.value === statusFilter)?.label ?? null;
  // what this view covers: with a filter on, videos in subfolders show too (except Anteriores)
  const scope = search
    ? videos.filter((video) => (video.title || "").toLowerCase().includes(search))
    : folder
      ? videosInside(folder.id, videos, folders)
      : videos.filter((video) => !isOldFolder(folderOf(video, folders), folders));
  const folderRowsFor = (parentId: string | null): LibraryView["folderRows"] => {
    const list = childFolders(parentId, folders);
    return parentId && !list.length ? null : { parentId, folders: list };
  };

  let sections: VideoSection[] = [];
  let folderRows: LibraryView["folderRows"] = null;
  let subtitle: string;
  let count: number;
  if (statusFilter) {
    if (!search) folderRows = folderRowsFor(folder?.id ?? null);
    const items = sortPinnedFirst(scope.filter((video) => passesStatusFilter(video, statusFilter)));
    count = items.length;
    sections = [{ key: `e:${statusFilter}${folder?.id ?? search}`, title: filterLabel, items, showFolder: true }];
    subtitle = plural(count, "VIDEO", "VIDEOS");
  } else if (search) {
    const items = sortPinnedFirst(scope);
    count = items.length;
    sections = [{ key: "q", title: null, items, showFolder: true }];
    subtitle = plural(count, "RESULTADO", "RESULTADOS");
  } else if (folder) {
    folderRows = folderRowsFor(folder.id);
    const subfolderCount = childFolders(folder.id, folders).length;
    const items = sortPinnedFirst(videos.filter((video) => folderOf(video, folders) === folder.id));
    count = items.length + subfolderCount;
    sections = [{ key: `f:${folder.id}`, title: subfolderCount ? "Videos" : null, items, showFolder: false }];
    subtitle = plural(items.length, "VIDEO", "VIDEOS");
  } else {
    const pinned = sortedCopy(
      videos.filter((video) => video.pinnedAt),
      byPinned,
    );
    const loose = newestFirst(videos.filter((video) => !folderOf(video, folders) && !video.pinnedAt));
    folderRows = folderRowsFor(null);
    sections = [
      { key: "pin", title: "Fijados", items: pinned, showFolder: true },
      { key: "loose", title: folders.length ? "Sin carpeta" : "Videos", items: loose, showFolder: false },
    ];
    count = videos.length;
    subtitle = plural(count, "VIDEO", "VIDEOS");
  }

  const isEmpty = statusFilter || search || folder ? !count : !videos.length && !folders.length;
  const emptyTexts = statusFilter
    ? EMPTY_TEXTS.status
    : search
      ? EMPTY_TEXTS.search
      : folder
        ? EMPTY_TEXTS.folder
        : EMPTY_TEXTS.home;
  return {
    folder,
    breadcrumbs: folder ? folderChain(folder.id, folders) : [],
    kicker: search ? "Búsqueda" : folder ? (parentOf(folder, folders) ? "Subcarpeta" : "Carpeta") : "Biblioteca",
    heading: search ? `“${rawQuery}”` : folder ? folder.name : "Tus videos",
    subtitle,
    folderRows,
    sections: sections.filter((section) => section.items.length),
    scope: scope.length || statusFilter ? scope : null,
    empty: isEmpty ? { ...emptyTexts } : null,
  };
}

/** The list's sortable columns. */
export type ListColumn = "nom" | "est" | "fec" | "dur" | "car" | "com" | "vis";

/** The list's order: a column and its direction (1 ascending, -1 descending). */
export interface ListSort {
  column: ListColumn;
  direction: 1 | -1;
}

/** The list's columns, with the direction a first click sorts by. */
export const LIST_COLUMNS: readonly { column: ListColumn; label: string; firstDirection: 1 | -1 }[] = [
  { column: "nom", label: "Nombre", firstDirection: 1 },
  { column: "est", label: "Estado", firstDirection: 1 },
  { column: "fec", label: "Fecha", firstDirection: -1 },
  { column: "dur", label: "Duración", firstDirection: -1 },
  { column: "car", label: "Carpeta", firstDirection: 1 },
  { column: "com", label: "Comentarios", firstDirection: -1 },
  { column: "vis", label: "Vistas", firstDirection: -1 },
];

/** The usual order: by date, newest first. */
export const DEFAULT_LIST_SORT: ListSort = { column: "fec", direction: -1 };

const STATUS_ORDER: Record<VideoStatus, number> = { revisar: 1, "hacer de nuevo": 2, rechazado: 3, aprobado: 4 };

/** A folder's name, or «Biblioteca» for none. */
export function folderName(folderId: string | null | undefined, folders: readonly Folder[]): string {
  return folders.find((folder) => folder.id === folderId)?.name ?? "Biblioteca";
}

/**
 * The list's rows in the chosen order, pinned videos on top. The usual order (date, newest first) is the one they came
 * in, so it returns them as they are.
 *
 * @param items the section's videos (already pinned first and newest first).
 * @param sort the chosen column and direction.
 * @param folders all the folders (for the «Carpeta» column).
 * @returns the rows.
 */
export function sortForList(items: LibraryVideo[], sort: ListSort, folders: readonly Folder[]): LibraryVideo[] {
  if (sort.column === "fec" && sort.direction < 0) return items;
  const keyOf: Record<ListColumn, (video: LibraryVideo) => string | number> = {
    nom: (video) => (video.title || "").toLowerCase(),
    est: (video) => (video.status ? STATUS_ORDER[video.status] : 0),
    fec: (video) => Date.parse(video.created) || 0,
    dur: (video) => Number(video.duration) || 0,
    car: (video) => (folderOf(video, folders) ? folderName(video.folder, folders).toLowerCase() : ""),
    com: (video) => Number(video.comments) || 0,
    vis: (video) => Number(video.views) || 0,
  };
  const key = keyOf[sort.column];
  const compare = (first: LibraryVideo, second: LibraryVideo): number => {
    const firstKey = key(first),
      secondKey = key(second);
    const difference =
      typeof firstKey === "string"
        ? firstKey.localeCompare(String(secondKey), "es", { numeric: true })
        : firstKey - Number(secondKey);
    return difference * sort.direction || byNewest(first, second);
  };
  return [
    ...sortedCopy(
      items.filter((video) => video.pinnedAt),
      compare,
    ),
    ...sortedCopy(
      items.filter((video) => !video.pinnedAt),
      compare,
    ),
  ];
}

/** A place to move videos to, in the «Mover a» menu. */
export interface MoveTarget {
  folderId: string | null;
  name: string;
  depth: number;
  /** All the videos are already there. */
  current: boolean;
}

/**
 * The «Mover a» menu: the library and every folder with its subfolders, indented.
 *
 * @param vids the videos to move.
 * @param videos all the videos.
 * @param folders all the folders.
 * @returns the targets, in the tree's order.
 */
export function moveTargets(vids: readonly string[], videos: readonly LibraryVideo[], folders: readonly Folder[]) {
  const isHere = (folderId: string | null): boolean =>
    vids.every((vid) => {
      const video = videos.find((item) => item.vid === vid);
      return (video ? folderOf(video, folders) : null) === folderId;
    });
  const tree = (parentId: string | null, depth: number): MoveTarget[] =>
    childFolders(parentId, folders).flatMap((folder) => [
      { folderId: folder.id, name: folder.name, depth, current: isHere(folder.id) },
      ...tree(folder.id, depth + 1),
    ]);
  return [{ folderId: null, name: "Biblioteca (sin carpeta)", depth: 0, current: isHere(null) }, ...tree(null, 0)];
}

/**
 * What «Borrar carpeta» warns: its videos and subfolders are not deleted, they go up a level.
 *
 * @param folder the folder to delete.
 * @param videos all the videos.
 * @param folders all the folders.
 * @returns the dialog's text.
 */
export function folderDeleteText(folder: Folder, videos: readonly LibraryVideo[], folders: readonly Folder[]): string {
  const videoCount = videos.filter((video) => folderOf(video, folders) === folder.id).length;
  const subfolderCount = childFolders(folder.id, folders).length;
  if (!videoCount && !subfolderCount) return "Está vacía.";
  const parentId = parentOf(folder, folders);
  const destination = parentId ? `a “${folderName(parentId, folders)}”` : "a la Biblioteca, sin carpeta";
  const what = videoCount
    ? videoCount === 1
      ? "El video de adentro no se borra: vuelve"
      : `Los ${videoCount} videos de adentro no se borran: vuelven`
    : "Sus subcarpetas no se borran: suben";
  return `${what} ${destination}.`;
}
