/**
 * What the library page shares with its parts (the squares, the list, the folder rows): the data, the selection, the
 * actions and the menus, so each part reads what it needs without passing it through every level.
 */
import { createContext, useContext } from "solid-js";
import type { VideoAttentiveDescription } from "../../../comun/attentive-status.ts";
import type { Folder, LibraryVideo } from "../../api/queries/library.ts";
import type { LibraryActions } from "./library-actions.ts";
import type { ListSort } from "./library-model.ts";
import type { MenuEntry, PopupMenu } from "./popup-menu.tsx";
import type { Selection } from "./selection.ts";

/** What the page's parts read and call. */
export interface LibraryContextValue {
  folders: () => Folder[];
  selection: Selection;
  actions: LibraryActions;
  menu: PopupMenu;
  /** Each video's state with Claude atento, or null. */
  attentiveFor: (vid: string) => VideoAttentiveDescription | null;
  /** The videos in the order they are on the page now (for Shift ranges and ↑↓). */
  visibleOrder: () => string[];
  /** Opens a video's page, remembering the list it came from for «Siguiente». */
  openVideo: (vid: string, items: readonly LibraryVideo[]) => void;
  /** Remembers the list a video is about to be opened from (a tap on its link), for «Siguiente». */
  rememberOrder: (items: readonly LibraryVideo[]) => void;
  /** Goes to an address (the new version Claude made); in a new tab while recording. */
  openAddress: (address: string) => void;
  /** A video's «⋯» menu. */
  videoMenu: (video: LibraryVideo, anchor: HTMLElement) => MenuEntry[];
  /** Starts dragging videos (the selected ones if this one is selected) toward a folder. */
  startDrag: (video: LibraryVideo, event: DragEvent) => void;
  endDrag: () => void;
  listSort: () => ListSort;
  setListSort: (sort: ListSort) => void;
}

const LibraryContext = createContext<LibraryContextValue>();

/** Provides the context to the page's parts. */
export const LibraryProvider = LibraryContext;

/**
 * The library page's context. Throws outside the page.
 *
 * @returns the context.
 */
export function useLibrary(): LibraryContextValue {
  return useContext(LibraryContext);
}
