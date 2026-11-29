/**
 * The frame every page of the app shares: the paper background, the page width and the two boundaries a page needs,
 * one for what is still loading and one for an error nobody caught (so the page never goes blank), and the floating
 * «Claude atento» button every Felia page has.
 */
import { Errored, Loading } from "solid-js";
import type { JSX } from "@solidjs/web";
import { ApiErrorNotice } from "./api-error-notice.tsx";
import { ClaudeAttentiveProvider } from "./claude-attentive-dock.tsx";
import styles from "./app-layout.module.css";

/**
 * Wraps the current page (the router's `<Outlet />`).
 *
 * @param props the page.
 * @returns the layout.
 */
export function AppLayout(props: { children: JSX.Element }): JSX.Element {
  return (
    <div class={`min-h-screen bg-paper text-ink ${styles.layout}`}>
      <ClaudeAttentiveProvider>
        <Errored
          fallback={(error, reset) => (
            <main class={styles.main}>
              <ApiErrorNotice title="Esta parte de Felia falló." error={error()} onRetry={reset} />
            </main>
          )}
        >
          <Loading fallback={<p class={styles.loading}>Cargando…</p>}>{props.children}</Loading>
        </Errored>
      </ClaudeAttentiveProvider>
    </div>
  );
}
