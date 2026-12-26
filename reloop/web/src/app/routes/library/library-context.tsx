/**
 * What the library page shares with its parts (the squares, the list, the menus, the bulk bar): the data, the
 * selection and the actions, so each part reads what it needs without passing it through every level.
 */
import { createContext, useContext, type DragEvent } from "react";
import type { VideoAttentiveDescription } from "../../../comun/attentive-status.ts";
import type { Folder, LibraryVideo } from "../../api/queries/library.ts";
import type { ListSort } from "./library-model.ts";
import type { LibraryActions } from "./use-library-actions.ts";
import type { Selection } from "./use-selection.ts";

/** What the page's parts read and call. */
export interface LibraryContextValue {
  videos: readonly LibraryVideo[];
  folders: readonly Folder[];
  selection: Selection;
  actions: LibraryActions;
  /** Each video's state with Claude atento, or null. */
  attentiveFor: (vid: string) => VideoAttentiveDescription | null;
  /** The videos in the order they are on the page now (for Shift ranges and ↑↓). */
  visibleOrder: readonly string[];
  /** Opens a video's page, remembering the list it came from for «Siguiente». */
  openVideo: (vid: string, items: readonly LibraryVideo[]) => void;
  /** Remembers the list a video is about to be opened from (a tap on its link), for «Siguiente». */
  rememberOrder: (items: readonly LibraryVideo[]) => void;
  /** Goes to an address (the new version Claude made); in a new tab while recording. */
  openAddress: (address: string) => void;
  /** Opens the numbers the network shows for a video, to see them or fill them in. */
  openResults: (vid: string) => void;
  openDownloads: (items: readonly LibraryVideo[]) => void;
  canShareVideos: boolean;
  /** Starts dragging videos (the selected ones if this one is selected) toward a folder. */
  startDrag: (video: LibraryVideo, event: DragEvent) => void;
  endDrag: () => void;
  listSort: ListSort;
  setListSort: (sort: ListSort) => void;
}

const LibraryContext = createContext<LibraryContextValue | null>(null);

/** Provides the context to the page's parts. */
export const LibraryProvider = LibraryContext;

/**
 * The library page's context.
 *
 * @returns the context.
 * @throws outside the library page.
 */
export function useLibrary(): LibraryContextValue {
  const library = useContext(LibraryContext);
  if (!library) throw new Error("useLibrary: falta <LibraryProvider> (lo pone LibraryPage)");
  return library;
}
