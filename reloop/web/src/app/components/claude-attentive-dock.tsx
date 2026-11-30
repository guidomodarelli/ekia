/**
 * «Claude atento» inside the React app: the floating button (bottom right, a light with a switch; web/src/attentive-dock,
 * plain DOM that rises above the bars fixed at the bottom, goes beside a side panel the page marks with
 * `SIDE_PANEL_ATTRIBUTE` and never hides on pages that scroll), mounted once by the
 * shared layout, and the store behind it shared with the pages (the video page reads what Claude is doing with its
 * video from it). It talks to Reloop through the app's {@link ApiClient}, so it reads the same Reloop the pages read.
 */
import { createContext, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { mountDockOnPage } from "../../attentive-dock/install.ts";
import { createAttentiveStore, type AttentiveRequest, type AttentiveStore } from "../../attentive-dock/store.ts";
import type { AttentiveResponse } from "../../comun/attentive-status.ts";
import { ApiError, type ApiClient } from "../api/api-client.ts";
import { useApi } from "../api/api-context.tsx";

const AttentiveContext = createContext<AttentiveStore | null>(null);

/**
 * The store's port to Reloop over the app's client: the store wants the status and the body, also for an error answer
 * (a 401 on a shared link means «nothing to show»), so an {@link ApiError} comes back as its status and message.
 *
 * @param api the app's client.
 * @returns the port.
 */
export function attentiveRequestThrough(api: ApiClient): AttentiveRequest {
  return async (method, body) => {
    try {
      const answer =
        method === "GET" || !body
          ? await api.call(api.rpc.api.watch.$get())
          : await api.call(api.rpc.api.watch.$put({ json: body }));
      return { status: 200, body: answer };
    } catch (requestError) {
      if (requestError instanceof ApiError && requestError.status !== 0)
        return { status: requestError.status, body: { error: requestError.serverMessage ?? requestError.userMessage } };
      throw requestError; // Reloop off: the store warns on the console and keeps the last answer
    }
  };
}

/**
 * Creates the page's store, mounts the floating button while the layout is on the page and takes both out (it stops
 * asking `/api/watch`) when it leaves.
 *
 * @param props the pages under it.
 * @returns the provider.
 */
export function ClaudeAttentiveProvider({ children }: { children: ReactNode }) {
  const api = useApi();
  const [store] = useState(() =>
    createAttentiveStore({ request: attentiveRequestThrough(api), isHidden: () => document.hidden }),
  );
  useEffect(() => {
    const unmount = mountDockOnPage(window, store);
    const refreshWhenVisible = (): void => {
      if (!document.hidden) void store.refresh();
    };
    document.addEventListener("visibilitychange", refreshWhenVisible);
    void store.start();
    return () => {
      store.stop();
      unmount();
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [store]);
  return <AttentiveContext value={store}>{children}</AttentiveContext>;
}

/**
 * The shared store of «Claude atento» (to ask it now with `refresh()` after a change on the page).
 *
 * @returns the store {@link ClaudeAttentiveProvider} created.
 * @throws when used outside the provider.
 */
export function useAttentiveStore(): AttentiveStore {
  const store = useContext(AttentiveContext);
  if (!store) throw new Error("useAttentiveStore: falta <ClaudeAttentiveProvider> (lo pone AppLayout)");
  return store;
}

/**
 * The last `GET /api/watch` answer; the component re-renders with each new one.
 *
 * @returns the answer (`null` while there is none, or without a session).
 */
export function useAttentiveResponse(): AttentiveResponse | null {
  const store = useAttentiveStore();
  return useSyncExternalStore(store.subscribe, store.get);
}
