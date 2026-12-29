/**
 * «Claude atento»: your Claude keeps listening and starts on its own when you press Hacer de nuevo, Aprobado,
 * «Renderizar con Claude» or build a new project. Reloop cannot wake Claude up: `tools/watcher.py` asks every few seconds
 * without spending tokens and, when there is a change, opens Claude without a window to do it.
 *
 * `watch/state.json` = {enabled, heartbeatAt (ms), claude, startingAt (ms), workingAt, progress, changes: [{ms, kind, …}],
 * videos: {<vid>: {state, title, requestedAt, takenAt, finishedAt, reason, newVersion}}, reveals, revealed, paths, fastPollAt,
 * pauseMarkedAt (ms)}.
 *
 * 03/12/2026 · `pauseMarkedAt` is the last time someone marked a pause (the page or `reloop.py pauses mark`): the
 * listener's line carries it as `pauses:<ms>` and the watcher brings the marks to the `<raw>.pause_marks.json` files by
 * itself (a file sync, never a job for Claude). It is saved with the switch off too.
 *
 * Each video with Claude atento is the single source the review (`/v/<id>`) and the library read in `GET /api/watch`:
 *   requested → notifyWatch got that video (Hacer de nuevo or Aprobado, from the review, its status menu or the library)
 *   working   → the listener took it, or progress says Claude is on it
 *   done | failed → progress with finishedAt (ok false = failed, with its reason)
 * Turning the switch off drops the «requested» ones. Finished ones show for a day; at most 100.
 */
import type { ExecutionContext } from "@cloudflare/workers-types/index.ts";
import { providerOf, type AssistantProvider } from "../../comun/assistant-provider.ts";
import { awaitedProvider } from "../../comun/document-chat.ts";
import type { Bindings } from "../env.ts";
import { ApiFailure } from "../http.ts";
import { scriptChatsWaiting } from "./document-chat.ts";
import { isRawIdea, readIdeas } from "./ideas.ts";
import { SCALE_QUEUES, needsClaude, scaleHelperAlive, type RenderQueue } from "./render-queue.ts";
import { getMeta } from "./video-meta.ts";

const WATCH_KEY = "watch/state.json";
const MAX_CHANGES = 40;
const MAX_VIDEOS = 100;
const VIDEO_DONE_MS = 24 * 3600e3;
const UPDATE_ATTEMPTS = 4;
const VIDEO_ID = /^[a-f0-9]{10}$/;

/** The kinds of change the listener gets, with the label it reads. */
export const CHANGE_LABELS = {
  redo: "Hacer de nuevo",
  approved: "Aprobado",
  render: "Renderizar",
  project: "Proyecto nuevo",
  idea: "Ordenar ideas",
  chat: "Editar ideas",
  scriptChat: "Conversar guiones",
} as const;
export type ChangeKind = keyof typeof CHANGE_LABELS;
/** A video status → the change kind for the listener. */
export const STATUS_CHANGES: Partial<Record<string, ChangeKind>> = { redo: "redo", approved: "approved" };

/** One change for the listener. */
export interface WatchChange {
  kind: ChangeKind;
  ms: number;
  title: string;
  vid?: string;
  skill?: string | null;
  board?: string;
  n?: number;
}

/** A change before it gets its instant. */
export type WatchNotice = Omit<WatchChange, "ms" | "title"> & { title?: string | null };

/** A video's state with Claude atento. Instants in UTC ISO; `newVersion` = the id of the version Claude uploaded. */
export interface VideoAttentiveState {
  state: "requested" | "working" | "done" | "failed";
  title?: string | null;
  requestedAt: string | null;
  takenAt: string | null;
  finishedAt: string | null;
  reason: string | null;
  newVersion: string | null;
}

/** What the computer's helper reports Claude is doing. */
export interface WatchProgress {
  task: string;
  steps: string[];
  startedAt: number;
  finishedAt: number | null;
  ok: boolean | null;
  reason: string | null;
  file: string | null;
  video: string | null;
  videos: string[];
}

/** A «Mostrar en Finder» waiting for the background program. */
export interface RevealRequestEntry {
  id: string;
  vid: string;
  size: number;
  title: string;
  path: string;
  ms: number;
  takenAt?: number;
}

/** The saved state. */
export interface WatchState {
  enabled: boolean;
  heartbeatAt?: number;
  provider?: AssistantProvider;
  codex?: string;
  claude?: string;
  startingAt?: number;
  workingAt?: number;
  workingProvider?: AssistantProvider;
  fastPollAt?: number;
  progress?: WatchProgress;
  changes: WatchChange[];
  /** Último aviso que el programa confirmó en su siguiente consulta. */
  acknowledgedThrough?: number;
  videos?: Record<string, VideoAttentiveState>;
  reveals?: RevealRequestEntry[];
  revealed?: Record<string, { path: string; ms: number }>;
  paths?: Record<string, string>;
  /** 03/12/2026 · the last pause mark (ms): the listener's `pauses:<ms>` token. */
  pauseMarkedAt?: number;
}

/** The token of the listener's first line that says when a pause was marked last (`pauses:<ms>`). */
export const PAUSES_TOKEN = "pauses:";

/** The state and its etag (null when it was never saved). */
export async function readWatchState(env: Bindings): Promise<{ state: WatchState; etag: string | null }> {
  const stored = await env.VIDEOS.get(WATCH_KEY);
  let state: WatchState | null = null;
  if (stored) {
    try {
      state = await stored.json<WatchState>();
    } catch (parseError) {
      console.warn(`watch-state:readWatchState ${WATCH_KEY} no es JSON: arranca apagado`, parseError);
    }
  }
  return {
    state: state && typeof state === "object" ? state : { enabled: false, changes: [] },
    etag: stored ? stored.etag : null,
  };
}

/**
 * Reads, changes and saves only if nobody touched it in between.
 *
 * @param change false = nothing to save.
 * @returns the saved state, or null when every attempt crossed with another change.
 */
export async function updateWatchState(
  env: Bindings,
  change: (state: WatchState) => false | void,
): Promise<WatchState | null> {
  for (let attempt = 0; attempt < UPDATE_ATTEMPTS; attempt++) {
    const { state, etag } = await readWatchState(env);
    if (change(state) === false) return state;
    // Se limita el historial leído. Un video en cola no puede quedar sin aviso mientras se recupera una sesión.
    const changes = state.changes ?? [];
    const acknowledged = state.acknowledgedThrough ?? 0;
    state.changes = changes.filter((entry, index) => index >= changes.length - MAX_CHANGES || entry.ms > acknowledged);
    const condition = etag ? { etagMatches: etag } : { etagDoesNotMatch: "*" };
    if (
      await env.VIDEOS.put(WATCH_KEY, JSON.stringify(state), {
        httpMetadata: { contentType: "application/json" },
        onlyIf: condition,
      })
    )
      return state;
  }
  return null;
}

/**
 * Tells the listener a pause was just marked, so the watcher writes it in its marks file without waiting. A failure is
 * logged and swallowed: the mark is already saved and the watcher's periodic sync brings it anyway.
 *
 * @param vid the video whose pause was marked (only for the log).
 */
export async function notePauseMark(env: Bindings, vid: string): Promise<void> {
  const nowMs = Date.now();
  try {
    const saved = await updateWatchState(env, (state) => {
      state.pauseMarkedAt = Math.max(nowMs, (state.pauseMarkedAt || 0) + 1);
    });
    if (!saved)
      console.warn(`watch-state:notePauseMark no pude anotar la marca de pausa de ${vid}: se cruzaron otros cambios`);
  } catch (saveError) {
    console.error(`watch-state:notePauseMark no pude anotar la marca de pausa de ${vid} para Faro`, saveError);
  }
}

/** When a video's entry was touched last (to keep the newest). */
const lastTouched = (entry: VideoAttentiveState) =>
  String(entry.finishedAt || entry.takenAt || entry.requestedAt || "");

/** True while Claude has the video (requested or working). */
export const isClaudeBusyWith = (entry: VideoAttentiveState | null | undefined) =>
  !!entry && (entry.state === "requested" || entry.state === "working");

/**
 * Changes the state of `vids` (ids that are not a video are skipped), keeping the {@link MAX_VIDEOS} touched last.
 *
 * @param change (previous entry or null, instant ISO, vid) → the new entry.
 */
export function setVideoStates(
  state: WatchState,
  vids: string[],
  change: (previous: VideoAttentiveState | null, at: string, vid: string) => VideoAttentiveState,
): void {
  const at = new Date().toISOString();
  const videos = { ...state.videos };
  for (const vid of vids) if (VIDEO_ID.test(vid)) videos[vid] = change(videos[vid] || null, at, vid);
  state.videos = Object.fromEntries(
    Object.entries(videos)
      .sort((first, second) => lastTouched(second[1]).localeCompare(lastTouched(first[1])))
      .slice(0, MAX_VIDEOS),
  );
}

/** The videos the pages see: the busy ones and the ones finished less than a day ago. */
export function visibleVideoStates(state: WatchState, nowMs: number): Record<string, VideoAttentiveState> {
  return Object.fromEntries(
    Object.entries(state.videos || {}).filter(
      ([, entry]) => isClaudeBusyWith(entry) || nowMs - Date.parse(entry.finishedAt || "") < VIDEO_DONE_MS,
    ),
  );
}

/**
 * One change (or several) for the listener; with the switch off nothing is recorded. With `ctx`, the request does not
 * wait for it (`waitUntil`); without it, await the result.
 *
 * @returns the saved state, or null (off, nothing valid, or crossed).
 */
export function notifyWatch(
  env: Bindings,
  ctx: ExecutionContext | null,
  notices: WatchNotice | WatchNotice[],
): Promise<WatchState | null> {
  const valid = (Array.isArray(notices) ? notices : [notices]).filter((notice) => notice && CHANGE_LABELS[notice.kind]);
  if (!valid.length) return Promise.resolve(null);
  const ms = Date.now();
  const changes: WatchChange[] = valid.map((notice, index) => ({
    ...notice,
    ms: ms + index,
    title: String(notice.title || "")
      .replace(/\s+/g, " ")
      .slice(0, 120),
  }));
  const titleOf = Object.fromEntries(changes.map((change) => [String(change.vid || ""), change.title || null]));
  const saving = updateWatchState(env, (state) => {
    if (!state.enabled) return false;
    // El cursor es exclusivo. Dos selecciones seguidas no pueden compartir un instante en el corte entre lotes.
    const previous = state.changes ?? [];
    const first = Math.max(ms, (previous.at(-1)?.ms ?? 0) + 1);
    state.changes = [...previous, ...changes.map((entry, index) => ({ ...entry, ms: first + index }))];
    setVideoStates(state, Object.keys(titleOf), (_, at, vid) => ({
      state: "requested",
      title: titleOf[vid] ?? null,
      requestedAt: at,
      takenAt: null,
      finishedAt: null,
      reason: null,
      newVersion: null,
    }));
  }).catch((saveError: unknown) => {
    console.error(`watch-state:notifyWatch no pude guardar ${changes.length} cambio(s) para Faro`, saveError);
    return null;
  });
  if (ctx) ctx.waitUntil(saving);
  return saving;
}

/** The assistant Faro uses now. */
export const currentProvider = async (env: Bindings) => providerOf((await readWatchState(env)).state);

/** What waits for Faro on the pages where the person writes, by kind of change: how many and the name of the first one. */
export type PendingTexts = Partial<Record<ChangeKind, { n: number; title: string }>>;

/**
 * The raw ideas and the conversations about ideas and scripts that wait for this assistant. A message sent to the other
 * one is not here: it waits until the person chooses.
 */
export async function pendingTexts(env: Bindings, provider: AssistantProvider): Promise<PendingTexts> {
  const [ideas, scripts] = await Promise.all([readIdeas(env), scriptChatsWaiting(env, provider)]);
  const raw = ideas.filter(isRawIdea);
  const talking = ideas.filter(({ messages }) => awaitedProvider(messages, provider) === provider);
  return {
    ...(raw[0] ? { idea: { n: raw.length, title: raw[0].raw } } : {}),
    ...(talking[0] ? { chat: { n: talking.length, title: talking[0].title } } : {}),
    ...(scripts.length ? { scriptChat: { n: scripts.length, title: "" } } : {}),
  };
}
const TEXT_KINDS: readonly ChangeKind[] = ["idea", "chat", "scriptChat"];
export const isTextKind = (kind: ChangeKind) => TEXT_KINDS.includes(kind);

/**
 * The changes for the listener with those jobs as they are now: each kind as one change with how many still need it, or
 * none when a run of Claude already did them (ideas saved or messages sent in a burst while it worked would otherwise
 * open another run that finds nothing to do).
 *
 * @param changes the new changes, oldest first.
 * @returns the changes, oldest first, with at most one change of each of those kinds (at the instant of its last one).
 */
export function withTextJobsStillPending(changes: WatchChange[], pending: PendingTexts): WatchChange[] {
  const result = changes.filter(({ kind }) => !isTextKind(kind));
  for (const kind of TEXT_KINDS) {
    const last = changes.filter((change) => change.kind === kind).at(-1);
    const job = pending[kind];
    if (last && job) result.push({ ...last, n: job.n, title: job.title.replace(/\s+/g, " ").slice(0, 120) });
  }
  return result.sort((first, second) => first.ms - second.ms);
}

/** One notice per kind, for when the switch is turned on or another assistant is chosen. */
export const noticesOf = (pending: PendingTexts): WatchNotice[] =>
  TEXT_KINDS.flatMap((kind) => (pending[kind] ? [{ kind, ...pending[kind] }] : []));

/**
 * What was already waiting for Claude when the switch is turned on: «Espera a Claude» in each board's queue, the
 * ideas of the page still raw and the conversations waiting for Claude (one change for each kind; Claude lists them with
 * `ideas.py list --unorganized` and `ideas.py pending-chats`).
 */
export async function watchPendingJobs(env: Bindings): Promise<WatchNotice[]> {
  const pending: WatchNotice[] = noticesOf(await pendingTexts(env, await currentProvider(env)));
  const forClaude = needsClaude(await scaleHelperAlive(env));
  let cursor: string | undefined;
  do {
    const page = await env.VIDEOS.list({ prefix: SCALE_QUEUES, ...(cursor ? { cursor } : {}) });
    for (const object of page.objects) {
      if (!object.key.endsWith(".json")) continue;
      const board = object.key.slice(SCALE_QUEUES.length, -5);
      const stored = await env.VIDEOS.get(object.key);
      const queue = stored ? await stored.json<RenderQueue>().catch(() => null) : null;
      const waiting = (queue && Array.isArray(queue.trabajos) ? queue.trabajos : []).filter(forClaude);
      const first = waiting[0];
      if (first)
        pending.push({ kind: "render", board, n: waiting.length, title: String(first.nombre || "").slice(0, 120) });
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor && pending.length < 30);
  return pending;
}

/** The message of the 409 while Claude has a video. */
const STATUS_LOCKED = "Faro está corrigiendo este video: esperá a que termine para cambiarle el estado.";

/**
 * While Claude has a video (requested or working) its status does not change by any path: the review's status menu,
 * the Estudio (`PATCH /api/meta`) and the library's bulk action (`POST /api/videos/bulk`). Done or failed unlock it.
 *
 * @param vids the videos whose status would change.
 * @throws a 409 {@link ApiFailure} with `busy`: for one video the plain message; for several, which ones, and that none changed.
 */
export async function refuseWhileClaudeHas(env: Bindings, vids: string[]): Promise<void> {
  const videos = (await readWatchState(env)).state.videos || {};
  const busy = vids.filter((vid) => isClaudeBusyWith(videos[vid]));
  if (!busy.length) return;
  if (vids.length === 1) throw new ApiFailure(409, { error: STATUS_LOCKED, busy });
  const titles = (await Promise.all(busy.slice(0, 3).map((vid) => getMeta(env, vid).catch(() => null)))).map(
    (meta, index) => `«${String(meta?.title || busy[index]).slice(0, 60)}»`,
  );
  const more = busy.length > 3 ? ` y ${busy.length - 3} más` : "";
  throw new ApiFailure(409, {
    error: `Faro está corrigiendo ${titles.join(", ")}${more}: esperá a que termine para cambiarles el estado. No cambié ninguno.`,
    busy,
  });
}
