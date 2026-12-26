/**
 * The single reader of `GET /api/watch` on a page: it asks Reloop every few seconds (more often while Claude has
 * something), keeps the last answer and tells every listener (the floating button and the page's own lines, such as the
 * review's «Hacer de nuevo con Claude atento»). It also saves the switch (`PUT /api/watch`).
 */
import type { AttentiveResponse } from "../comun/attentive-status";
import type { AssistantProvider, WatchUpdate } from "../comun/assistant-provider";

/** How often it asks: while Claude has something (`ocupado`) and otherwise (`quieto`). */
export const ATTENTIVE_POLL_MS = { ocupado: 3000, quieto: 15000 } as const;

/** The store's port to Reloop: one call to `/api/watch` (GET, or PUT with the switch). */
export type AttentiveRequest = (
  method: "GET" | "PUT",
  body?: WatchUpdate,
) => Promise<{ status: number; body: unknown }>;

/** What the store needs from the page. */
export interface AttentiveStoreOptions {
  request: AttentiveRequest;
  /** Whether the tab is hidden: then it does not ask (it asks again when it becomes visible). */
  isHidden: () => boolean;
  /** Whether Claude has something, to ask more often (by default: a video asked for or in course, or a job). */
  isBusy?: (response: AttentiveResponse) => boolean;
}

/** A page's view of Claude atento. */
export interface AttentiveStore {
  /** The last answer, or `null` while there is none (or without a session). */
  get(): AttentiveResponse | null;
  /** Asks Reloop now; the listeners hear the answer. */
  refresh(): Promise<AttentiveResponse | null>;
  /** Turns the switch on or off; on failure it goes back and throws with Reloop's message. */
  setSwitch(on: boolean): Promise<AttentiveResponse>;
  setProvider(provider: AssistantProvider): Promise<AttentiveResponse>;
  /** Hears every new answer (and a switch change while it saves). Returns how to stop hearing. */
  subscribe(listener: (response: AttentiveResponse | null) => void): () => void;
  /** Starts asking on its own. */
  start(): Promise<void>;
  /** Stops asking. */
  stop(): void;
}

const defaultIsBusy = (response: AttentiveResponse): boolean =>
  !!response.working ||
  Object.values(response.videos || {}).some((entry) => entry.state === "requested" || entry.state === "working");

/** Reloop's message in an error answer, or a precise one when it did not send one. */
function errorMessage(method: string, status: number, body: unknown): string {
  const sent = body && typeof body === "object" && "error" in body ? String((body as { error: unknown }).error) : "";
  return sent || `attentive-dock:store ${method} /api/watch respondió ${status}`;
}

/**
 * Creates the page's store.
 *
 * @param options the port to Reloop and whether the tab is hidden.
 */
export function createAttentiveStore(options: AttentiveStoreOptions): AttentiveStore {
  const listeners = new Set<(response: AttentiveResponse | null) => void>();
  const isBusy = options.isBusy || defaultIsBusy;
  let revision = 0;
  let saving = false;
  let current: AttentiveResponse | null = null,
    timer: ReturnType<typeof setTimeout> | null = null,
    running = false;

  const publish = (): void => {
    for (const listener of listeners) listener(current);
  };
  const schedule = (): void => {
    if (timer) clearTimeout(timer);
    timer = null;
    if (!running) return;
    const wait = current && isBusy(current) ? ATTENTIVE_POLL_MS.ocupado : ATTENTIVE_POLL_MS.quieto;
    timer = setTimeout(() => {
      if (options.isHidden()) schedule();
      else void refresh();
    }, wait);
  };

  async function refresh(): Promise<AttentiveResponse | null> {
    if (saving) return current;
    const read = ++revision;
    try {
      const { status, body } = await options.request("GET");
      if (revision !== read) return current;
      if (status === 401 || status === 403) {
        // not the owner (a shared link) or signed out: nothing to show; it asks again slowly, in case the person signs in
        const wasShown = current !== null;
        current = null;
        if (wasShown) publish();
        return null;
      }
      if (status !== 200 || !body || typeof body !== "object") throw new Error(errorMessage("GET", status, body));
      current = body as AttentiveResponse;
      publish();
    } catch (readError) {
      console.warn("attentive-dock:store no pudo leer GET /api/watch", readError); // it shows the last answer and tries again
    } finally {
      schedule();
    }
    return current;
  }

  async function update(change: WatchUpdate): Promise<AttentiveResponse> {
    if (saving) throw new Error("Faro todavía está guardando el cambio anterior.");
    saving = true;
    revision++;
    const previous = current;
    current = "provider" in change ? { ...current, pendingProvider: change.provider } : { ...current, ...change };
    publish();
    try {
      const { status, body } = await options.request("PUT", change);
      if (status !== 200 || !body || typeof body !== "object") throw new Error(errorMessage("PUT", status, body));
      current = body as AttentiveResponse;
      return current;
    } catch (saveError) {
      current = previous;
      throw saveError;
    } finally {
      saving = false;
      publish();
      schedule();
    }
  }
  return {
    get: () => current,
    refresh,
    setSwitch: (enabled) => update({ enabled }),
    setProvider: (provider) => update({ provider }),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async start() {
      running = true;
      await refresh();
    },
    stop() {
      running = false;
      if (timer) clearTimeout(timer);
      timer = null;
    },
  };
}
