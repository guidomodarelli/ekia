/**
 * The floating «Claude atento» button inside the Solid app: the same one the old pages get from `/claude-atento.js`
 * (web/src/attentive-dock), mounted once by the shared layout. The migrated pages do not load `/claude-atento.js`.
 */
import { onSettled } from "solid-js";
import { createPageAttentiveStore, mountDockOnPage } from "../../attentive-dock/install.ts";

/**
 * Mounts the button when the layout is on the page and takes it out (stops asking `/api/atento`) when it leaves.
 *
 * @returns nothing visible of its own: the button lives at the end of `<body>`, like on the old pages.
 */
export function ClaudeAttentiveDock(): null {
  onSettled(() => {
    const store = createPageAttentiveStore(window);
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
  return null;
}
