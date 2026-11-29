/**
 * The state the pieces of the video page share: the video's meta (TanStack Query), the playback, the comment being
 * written (moment, range, drawings, pin, verdict), the tool, who is commenting, the people hidden from the legend, the
 * loop and the toasts. Created once per video by {@link VideoPage} and read with {@link useReview}.
 */
import { useMutation, useQueryClient } from "@tanstack/solid-query";
import { createContext, createMemo, createSignal, createStore, useContext, type Accessor } from "solid-js";
import { ApiError, type ApiClient } from "../../../api/api-client.ts";
import { messageForPerson } from "../../../components/api-error-notice.tsx";
import { videoApi, videoMetaKey, type VideoApi } from "../../../api/queries/video.ts";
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

/** Where the page reads the session (`felia_token`; in the local Felia the server sets «local»). */
const TOKEN_STORAGE_KEY = "felia_token";
/** Where the commenter's name is remembered. */
export const NAME_STORAGE_KEY = "felia_name";
/** Where the drawing color is remembered (the same key as the Studio's marks). */
const DRAW_COLOR_STORAGE_KEY = "felia_draw_color";
/** The drawing colors: red by default, green optional. */
export const DRAW_COLORS = [
  { color: "#EF4444", name: "Rojo" },
  { color: "#22C55E", name: "Verde" },
] as const;
/** How long a toast stays, by default. */
const TOAST_MS = 2500;

/** The comment being written: from when (`tin`) to when (`tout`), the drawings, the pin and good or bad. */
export interface Draft {
  draw: DrawShape[];
  tin: number | null;
  tout: number | null;
  pin: Pin | null;
  verdict: Verdict | null;
}

/** A toast on screen. */
export interface Toast {
  id: number;
  text: string;
}

/** The panel's tabs. */
export type PanelTab = "comments" | "transcript" | "settings";

/** What the server puts on the page in the local Felia (`localJs` in `_worker.js`). */
interface LocalFeliaWindow {
  FELIA_LOCAL?: number;
  FELIA_OWNER?: string;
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

/** Until the composer is on the page, focusing it does nothing. */
const noComposerYet = (): void => undefined;

const emptyDraft = (): Draft => ({ draw: [], tin: null, tout: null, pin: null, verdict: null });

/**
 * Creates the page's state for one video.
 *
 * @param vid the video id.
 * @param meta the video's meta (already loaded).
 * @param api the app's client.
 * @returns the state.
 */
function createReview(vid: string, meta: Accessor<VideoMeta>, api: ApiClient) {
  const queryClient = useQueryClient();
  const calls: VideoApi = videoApi(api, vid);
  const localWindow = window as unknown as LocalFeliaWindow;
  const isOwner = !!readStorage(TOKEN_STORAGE_KEY);
  const isLocal = !!localWindow.FELIA_LOCAL;
  const ownerName = localWindow.FELIA_OWNER ?? null;

  const fps = createMemo(() => framesPerSecond(meta()));
  const settings = createMemo<ShareSettings>(() => shareSettings(meta()));
  const canComment = createMemo(() => isOwner || settings().com);
  const playback: Playback = createPlayback(() => meta().duration ?? 0);

  const [draft, setDraft] = createStore<Draft>(emptyDraft());
  const [editing, setEditing] = createSignal<string | null>(null);
  const [selected, setSelected] = createSignal<string | null>(null);
  const [tool, setToolSignal] = createSignal<DrawingTool | null>(null);
  const [drawColor, setDrawColorSignal] = createSignal(readStorage(DRAW_COLOR_STORAGE_KEY) || "#EF4444");
  const [name, setName] = createSignal(readStorage(NAME_STORAGE_KEY));
  const [composerText, setComposerText] = createSignal("");
  const [hiddenPeople, setHiddenPeople] = createSignal<ReadonlySet<string>>(new Set());
  const [loop, setLoop] = createSignal<{ from: number; to: number } | null>(null);
  const [toasts, setToasts] = createSignal<Toast[]>([]);
  const [tab, setTab] = createSignal<PanelTab>("comments");
  const [pinOpen, setPinOpen] = createSignal(false);
  const [pinText, setPinText] = createSignal("");
  const [covered, setCovered] = createSignal(true);
  const [shortcutsOpen, setShortcutsOpen] = createSignal(false);
  const [fullscreen, setFullscreen] = createSignal<FullscreenController | null>(null);
  let toastCount = 0;
  let inBeforePin: number | null = null;
  let focusComposer: () => void = noComposerYet;

  const toast = (text: string, durationMs = TOAST_MS): void => {
    const id = ++toastCount;
    setToasts((current) => [...current, { id, text }]);
    setTimeout(() => setToasts((current) => current.filter((item) => item.id !== id)), durationMs);
  };

  const change = useMutation(() => ({
    mutationKey: ["video", vid, "change"],
    mutationFn: (call: () => Promise<VideoMeta>) => call(),
    onSuccess: (saved: VideoMeta) => queryClient.setQueryData(videoMetaKey(vid), saved),
  }));

  /**
   * Runs a change that answers with the whole meta and leaves it in the query. On failure it shows `failure` and what
   * Felia said, and answers `null`.
   */
  const save = async (call: () => Promise<VideoMeta>, failure: string): Promise<VideoMeta | null> => {
    try {
      return await change.mutate(call);
    } catch (saveError) {
      toast(`${failure} ${personMessage(saveError)}`, 6000);
      return null;
    }
  };

  const setMeta = (next: VideoMeta | ((current: VideoMeta) => VideoMeta)): void => {
    queryClient.setQueryData<VideoMeta>(videoMetaKey(vid), (current) =>
      typeof next === "function" ? (current ? next(current) : current) : next,
    );
  };

  const myColor = (): string => colorForName(meta(), name(), ownerName);

  const chooseTool = (next: DrawingTool | null): void => {
    if (next && !canComment()) return;
    setToolSignal(next);
    if (next) {
      playback.pause();
      setCovered(false);
    }
  };

  const setDrawColor = (color: string): void => {
    setDrawColorSignal(color);
    writeStorage(DRAW_COLOR_STORAGE_KEY, color);
  };

  const resetDraft = (): void => {
    setDraft(() => emptyDraft());
    setEditing(null);
    setComposerText("");
  };

  const togglePerson = (person: string): void => {
    setHiddenPeople((current) => {
      const next = new Set(current);
      if (next.has(person)) next.delete(person);
      else next.add(person);
      return next;
    });
  };

  const isVisible = (item: VideoComment): boolean => !hiddenPeople().has(item.name);

  const goToComment = (item: VideoComment): void => {
    setSelected(item.id);
    setCovered(false);
    playback.pause();
    playback.seek(item.t);
    document.querySelector(`[data-comment-id="${CSS.escape(item.id)}"]`)?.scrollIntoView?.({
      block: "nearest",
      behavior: "smooth",
    });
  };

  const startLoop = (from: number, to: number): void => {
    setLoop({ from, to });
    playback.seek(from);
    playback.play();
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
    draft,
    setDraft,
    resetDraft,
    editing,
    setEditing,
    selected,
    setSelected,
    tool,
    chooseTool,
    drawColor,
    setDrawColor,
    name,
    setName,
    rememberName: (value: string) => writeStorage(NAME_STORAGE_KEY, value),
    composerText,
    setComposerText,
    hiddenPeople,
    togglePerson,
    isVisible,
    loop,
    startLoop,
    stopLoop: () => setLoop(null),
    toasts,
    toast,
    tab,
    setTab,
    pinOpen,
    pinText,
    setPinText,
    openPin: (previousIn: number | null) => {
      inBeforePin = previousIn;
      setPinText("");
      setPinOpen(true);
    },
    /** Closes the pin popover; without `keep` the pin and its moment go back to how they were. */
    closePin: (keep: boolean) => {
      setPinOpen(false);
      if (!keep) setDraft((current) => ({ ...current, pin: null, tin: inBeforePin }));
      inBeforePin = null;
    },
    covered,
    uncover: () => setCovered(false),
    shortcutsOpen,
    setShortcutsOpen,
    fullscreen,
    setFullscreen,
    myColor,
    goToComment,
    registerComposerFocus: (focus: () => void) => {
      focusComposer = focus;
    },
    focusComposer: () => focusComposer(),
  };
}

/**
 * What the person reads when a call fails: Felia's own words when it sent them, or the client's message.
 *
 * @param error what the call threw.
 * @returns a short text.
 */
export function personMessage(error: unknown): string {
  if (error instanceof ApiError) return error.serverMessage ?? error.userMessage;
  return messageForPerson(error);
}

/** The video page's state. */
export type Review = ReturnType<typeof createReview>;

/** Shares the state of one video with the page's pieces: `<ReviewContext value={createReview(…)}>`. */
export const ReviewContext = createContext<Review>();

export { createReview };

/**
 * The state of the video on the page.
 *
 * @returns the state {@link ReviewProvider} created.
 */
export function useReview(): Review {
  return useContext(ReviewContext);
}
