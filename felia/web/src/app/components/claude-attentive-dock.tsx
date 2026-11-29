/**
 * «Claude atento» inside the Solid app: the same floating button the old pages get from `/claude-atento.js`
 * (web/src/attentive-dock), mounted once by the shared layout, and the store behind it shared with the pages (the video
 * page reads what Claude is doing with its video from it). It talks to Felia through the app's {@link ApiClient}, so it
 * reads the same Felia the pages read. The migrated pages do not load `/claude-atento.js`.
 */
import { createContext, createSignal, onSettled, useContext, type Accessor } from "solid-js";
import type { JSX } from "@solidjs/web";
import { mountDockOnPage } from "../../attentive-dock/install.ts";
import { createAttentiveStore, type AttentiveRequest, type AttentiveStore } from "../../attentive-dock/store.ts";
import type { AttentiveResponse } from "../../comun/attentive-status.ts";
import { ApiError, type ApiClient } from "../api/api-client.ts";
import { useApi } from "../api/api-context.tsx";

const AttentiveContext = createContext<AttentiveStore>();

/**
 * The store's port to Felia over the app's client: the store wants the status and the body, also for an error answer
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
      throw requestError; // Felia off: the store warns on the console and keeps the last answer
    }
  };
}

/**
 * Creates the page's store, mounts the floating button when the layout is on the page and takes both out (it stops
 * asking `/api/watch`) when it leaves.
 *
 * @param props the pages under it.
 * @returns the provider.
 */
export function ClaudeAttentiveProvider(props: { children: JSX.Element }): JSX.Element {
  const store = createAttentiveStore({ request: attentiveRequestThrough(useApi()), isHidden: () => document.hidden });
  onSettled(() => {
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
  });
  return <AttentiveContext value={store}>{props.children}</AttentiveContext>;
}

/**
 * The shared store of «Claude atento» (to ask it now with `refresh()` after a change on the page).
 *
 * @returns the store {@link ClaudeAttentiveProvider} created.
 */
export function useAttentiveStore(): AttentiveStore {
  return useContext(AttentiveContext);
}

/**
 * The last `GET /api/watch` answer, as a signal that follows the store.
 *
 * @returns the answer (`null` while there is none, or without a session).
 */
export function useAttentiveResponse(): Accessor<AttentiveResponse | null> {
  const store = useAttentiveStore();
  const [response, setResponse] = createSignal<AttentiveResponse | null>(store.get());
  onSettled(() => {
    setResponse(store.get());
    return store.subscribe((latest) => setResponse(latest));
  });
  return response;
}
