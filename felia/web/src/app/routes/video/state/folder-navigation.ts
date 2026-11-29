/**
 * «Anterior · N de M · Siguiente» (owner only): the list the video was opened from or, after a direct link, the
 * videos of its folder in the library's order. Going to another video asks first if there is a comment not sent, and
 * it does not reload: the router changes the address and the page mounts the other video.
 */
import { useNavigate } from "@tanstack/solid-router";
import { createSignal, onSettled, type Accessor } from "solid-js";
import { hasUnsentDraft } from "../comments/draft-actions.ts";
import {
  LIBRARY_CACHE_KEY,
  SEQUENCE_STORAGE_KEY,
  folderSequence,
  savedSequence,
  type LibraryRow,
} from "../model/folder-sequence.ts";
import type { Review } from "./review-context.ts";

/** Where the video is in its list. */
export interface FolderPosition {
  list: string[];
  index: number;
  previousTitle: string;
  nextTitle: string;
}

/** The page's navigation between videos. */
export interface FolderNavigation {
  position: Accessor<FolderPosition | null>;
  /** Goes to the previous (-1) or next (1) video, or says it is the first or the last one. */
  go(direction: 1 | -1): void;
}

function cachedLibrary(): LibraryRow[] | null {
  try {
    const cached = JSON.parse(localStorage.getItem(LIBRARY_CACHE_KEY) ?? "null") as { all?: LibraryRow[] } | null;
    return Array.isArray(cached?.all) ? cached.all : null;
  } catch (readError) {
    console.warn(`video-page:cachedLibrary no pudo leer ${LIBRARY_CACHE_KEY}`, readError);
    return null;
  }
}

/**
 * Creates the navigation of the page's video. It finds the list once the page is on screen.
 *
 * @param review the page's state.
 * @returns the navigation.
 */
export function createFolderNavigation(review: Review): FolderNavigation {
  const navigate = useNavigate();
  const [position, setPosition] = createSignal<FolderPosition | null>(null);

  onSettled(() => {
    if (!review.isOwner) return;
    let cancelled = false;
    void (async () => {
      let rows = cachedLibrary();
      let list = savedSequence(review.vid, [sessionStorage, localStorage]);
      if (!list) {
        if (!rows?.some((row) => row.vid === review.vid))
          rows = await review.calls.library().catch((libraryError: unknown) => {
            console.warn("video-page:folderNavigation GET /api/videos falló", libraryError);
            return [];
          });
        list = folderSequence(rows ?? [], review.vid);
      }
      if (cancelled || !list) return;
      const index = list.indexOf(review.vid);
      if (index < 0 || list.length < 2) return;
      try {
        sessionStorage.setItem(SEQUENCE_STORAGE_KEY, JSON.stringify(list));
      } catch (saveError) {
        console.warn(`video-page:folderNavigation no pudo guardar ${SEQUENCE_STORAGE_KEY}`, saveError);
      }
      const titleOf = (vid: string | undefined): string =>
        (vid && (rows ?? cachedLibrary())?.find((row) => row.vid === vid)?.title) || "";
      setPosition({ list, index, previousTitle: titleOf(list[index - 1]), nextTitle: titleOf(list[index + 1]) });
      // the neighbors load ahead, so the next one opens at once
      for (const neighbor of [list[index - 1], list[index + 1]]) if (neighbor) new Image().src = `/thumb/${neighbor}`;
    })();
    return () => {
      cancelled = true;
    };
  });

  return {
    position,
    go(direction) {
      const current = position();
      if (!current) return;
      const target = current.list[current.index + direction];
      if (!target) {
        review.toast(direction > 0 ? "Es el último video de la carpeta" : "Es el primer video de la carpeta");
        return;
      }
      const where = direction > 0 ? "Pasar al siguiente" : "Ir al anterior";
      if (hasUnsentDraft(review) && !confirm(`Tenés un comentario sin enviar. ¿${where} igual?`)) return;
      void navigate({ to: "/v/$id", params: { id: target } });
    },
  };
}
