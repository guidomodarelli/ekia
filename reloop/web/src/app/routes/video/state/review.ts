/**
 * The state the pieces of the video page share: the video's meta (TanStack Query's cache), the playback, the comment
 * being written (moment, range, drawings, pin, verdict), the tool, who is commenting, the people hidden from the legend,
 * the loop and the open windows. Created once per video by {@link ReviewProvider} (review-context.tsx) and read with
 * `useReview()`; it knows nothing of React, so the keyboard and the listeners read it at the moment they run.
 */
import type { QueryClient } from "@tanstack/react-query";
import { reasonForPerson } from "../../../components/api-error-notice.tsx";
import { videoMetaKey, type VideoApi } from "../../../api/queries/video.ts";
import { notify } from "../../../../ui/toaster.tsx";
import type { FullscreenController } from "../player/fullscreen/controller.ts";
import type { DrawingTool } from "../model/shortcuts.ts";
import {
  colorForName,
  framesPerSecond,
  shareSettings,
  type DrawShape,
  type Pin,
  type ShareSettings,
  type VideoComment,
  type VideoMeta,
  type Verdict,
} from "../model/video-meta.ts";
import { createPlayback, type Playback } from "./playback.ts";
import { createStore, type Store, type StoreChange } from "./store.ts";

/** Where the page reads the session (`auth_token`; in the local Reloop the server sets «local»). */
const TOKEN_STORAGE_KEY = "auth_token";
/** Where the commenter's name is remembered. */
export const NAME_STORAGE_KEY = "reviewer_name";
/** Where the drawing color is remembered (the same key as the Studio's marks). */
const DRAW_COLOR_STORAGE_KEY = "draw_color";
/**
 * The drawing colors: red by default, green optional. They are data, not the page's look (each stroke saves its color,
 * it is painted over the video and Claude reads it), so they are fixed hex values and not tokens.
 */
export const DRAW_COLORS = [
  { color: "#EF4444", name: "Rojo" },
  { color: "#22C55E", name: "Verde" },
] as const;
/** How long a notice stays, by default. */
const NOTICE_MS = 2500;

/** The comment being written: from when (`tin`) to when (`tout`), the drawings, the pin and good or bad. */
export interface Draft {
  draw: DrawShape[];
  tin: number | null;
  tout: number | null;
  pin: Pin | null;
  verdict: Verdict | null;
}

/** The panel's tabs. */
export type PanelTab = "comments" | "transcript" | "scenes" | "pauses" | "settings";

/** A range repeating in a loop. */
export interface LoopRange {
  from: number;
  to: number;
}

/** What the page shows besides the meta and the playback. */
export interface ReviewState {
  draft: Draft;
  /** The id of the comment being edited in the composer. */
  editing: string | null;
  /** The comment chosen in the list or on the bar. */
  selected: string | null;
  tool: DrawingTool | null;
  drawColor: string;
  name: string;
  composerText: string;
  hiddenPeople: ReadonlySet<string>;
  loop: LoopRange | null;
  tab: PanelTab;
  /** The scene someone asked to see from a phrase or a comment. A new object each time, also for the same one. */
  sceneAsked: { link: string } | null;
  pinOpen: boolean;
  pinText: string;
  /** The cover with the big play, before the first play or touch. */
  covered: boolean;
  shortcutsOpen: boolean;
  fullscreen: FullscreenController | null;
}

/** What the server puts on the page in the local Reloop (`localScript` in `server/routes/pages.ts`). */
interface LocalReloopWindow {
  RELOOP_LOCAL?: number;
  RELOOP_OWNER?: string;
}

function readStorage(key: string): string {
  try {
    return localStorage.getItem(key) ?? "";
  } catch (readError) {
    console.warn(`video-page:readStorage no pudo leer ${key}`, readError);
    return "";
  }
}

function writeStorage(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch (saveError) {
    console.warn(`video-page:writeStorage no pudo guardar ${key}`, saveError);
  }
}

/** A short notice at the bottom («Comentario guardado»), the app's shared one. */
const toast = (text: string, durationMs = NOTICE_MS): void => notify.info(text, durationMs);

/** Until the composer is on the page, focusing it does nothing. */
const noComposerYet = (): void => undefined;

/** A comment with nothing written yet. */
export const emptyDraft = (): Draft => ({ draw: [], tin: null, tout: null, pin: null, verdict: null });

/** What {@link createReview} needs. */
export interface ReviewOptions {
  vid: string;
  calls: VideoApi;
  queryClient: QueryClient;
  /**
   * Runs a change that answers with the whole meta (the page's `useMutation`, which leaves the answer in the query).
   * It rejects with what Reloop said.
   */
  runChange: (call: () => Promise<VideoMeta>) => Promise<VideoMeta>;
}

/**
 * Creates the page's state for one video.
 *
 * @param options the video, its calls, the query cache and how a change runs.
 * @returns the state.
 */
export function createReview({ vid, calls, queryClient, runChange }: ReviewOptions) {
  const localWindow = window as unknown as LocalReloopWindow;
  const isOwner = !!readStorage(TOKEN_STORAGE_KEY);
  const isLocal = !!localWindow.RELOOP_LOCAL;
  const ownerName = localWindow.RELOOP_OWNER ?? null;

  /** The meta in the cache (the page mounts only once it is there). */
  const meta = (): VideoMeta => {
    const cached = queryClient.getQueryData<VideoMeta>(videoMetaKey(vid));
    if (!cached) throw new Error(`video-page:meta no hay meta del video ${vid} en la caché (la página monta después)`);
    return cached;
  };
  const fps = (): number => framesPerSecond(meta());
  const settings = (): ShareSettings => shareSettings(meta());
  const canComment = (): boolean => isOwner || settings().com;
  const playback: Playback = createPlayback(() => meta().duration ?? 0);

  const store: Store<ReviewState> = createStore<ReviewState>({
    draft: emptyDraft(),
    editing: null,
    selected: null,
    sceneAsked: null,
    tool: null,
    drawColor: readStorage(DRAW_COLOR_STORAGE_KEY) || DRAW_COLORS[0].color,
    name: readStorage(NAME_STORAGE_KEY),
    composerText: "",
    hiddenPeople: new Set(),
    loop: null,
    tab: "comments",
    pinOpen: false,
    pinText: "",
    covered: true,
    shortcutsOpen: false,
    fullscreen: null,
  });
  const state = store.get;
  let inBeforePin: number | null = null;
  let focusComposer: () => void = noComposerYet;

  /**
   * Runs a change that answers with the whole meta and leaves it in the query. On failure it shows `failure` and what
   * Reloop said, and answers `null`.
   */
  const save = async (call: () => Promise<VideoMeta>, failure: string): Promise<VideoMeta | null> => {
    try {
      return await runChange(call);
    } catch (saveError) {
      console.error(`video-page:save falló para el video ${vid}: ${failure}`, saveError);
      notify.error(`${failure} ${reasonForPerson(saveError)}`);
      return null;
    }
  };

  const setMeta = (next: (current: VideoMeta) => VideoMeta): void => {
    queryClient.setQueryData<VideoMeta>(videoMetaKey(vid), (current) => (current ? next(current) : current));
  };

  const updateDraft = (change: StoreChange<Draft>): void =>
    store.set((current) => ({
      draft: { ...current.draft, ...(typeof change === "function" ? change(current.draft) : change) },
    }));

  const myColor = (): string => colorForName(meta(), state().name, ownerName);

  const chooseTool = (next: DrawingTool | null): void => {
    if (next && !canComment()) return;
    store.set({ tool: next });
    if (next) {
      playback.pause();
      store.set({ covered: false });
    }
  };

  return {
    vid,
    calls,
    meta,
    setMeta,
    save,
    isOwner,
    isLocal,
    ownerName,
    fps,
    settings,
    canComment,
    playback,
    store,
    state,
    updateDraft,
    resetDraft: () => store.set({ draft: emptyDraft(), editing: null, composerText: "" }),
    chooseTool,
    setDrawColor(color: string) {
      store.set({ drawColor: color });
      writeStorage(DRAW_COLOR_STORAGE_KEY, color);
    },
    setName: (name: string) => store.set({ name }),
    rememberName: (value: string) => writeStorage(NAME_STORAGE_KEY, value),
    setComposerText: (composerText: string) => store.set({ composerText }),
    togglePerson(person: string) {
      const next = new Set(state().hiddenPeople);
      if (next.has(person)) next.delete(person);
      else next.add(person);
      store.set({ hiddenPeople: next });
    },
    isVisible: (item: VideoComment): boolean => !state().hiddenPeople.has(item.name),
    startLoop(from: number, to: number) {
      store.set({ loop: { from, to } });
      playback.seek(from);
      playback.play();
    },
    stopLoop: () => store.set({ loop: null }),
    toast,
    setTab: (tab: PanelTab) => store.set({ tab }),
    showScene: (link: string) => store.set({ tab: "scenes", sceneAsked: { link } }),
    setPinText: (pinText: string) => store.set({ pinText }),
    openPin(previousIn: number | null) {
      inBeforePin = previousIn;
      store.set({ pinText: "", pinOpen: true });
    },
    /** Closes the pin popover; without `keep` the pin and its moment go back to how they were. */
    closePin(keep: boolean) {
      store.set({ pinOpen: false });
      if (!keep) updateDraft({ pin: null, tin: inBeforePin });
      inBeforePin = null;
    },
    uncover: () => store.set({ covered: false }),
    setShortcutsOpen: (shortcutsOpen: boolean) => store.set({ shortcutsOpen }),
    setFullscreen: (fullscreen: FullscreenController | null) => store.set({ fullscreen }),
    setEditing: (editing: string | null) => store.set({ editing }),
    myColor,
    goToComment(item: VideoComment) {
      store.set({ selected: item.id, covered: false });
      playback.pause();
      playback.seek(item.t);
      document.querySelector(`[data-comment-id="${CSS.escape(item.id)}"]`)?.scrollIntoView?.({
        block: "nearest",
        behavior: "smooth",
      });
    },
    registerComposerFocus(focus: (() => void) | null) {
      focusComposer = focus ?? noComposerYet;
    },
    focusComposer: () => focusComposer(),
  };
}

/** The video page's state. */
export type Review = ReturnType<typeof createReview>;
