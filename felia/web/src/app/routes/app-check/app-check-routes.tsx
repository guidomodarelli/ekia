/**
 * `/prueba-app` and `/prueba-app/error`: the internal check that the Solid app mounts, reads the API, navigates without
 * reloading and shows an API error. No real page lives here; it is the reference for whoever migrates one.
 */
import { useQuery } from "@tanstack/solid-query";
import { Link, createRoute } from "@tanstack/solid-router";
import { Match, Switch, createSignal } from "solid-js";
import type { JSX } from "@solidjs/web";
import { useApi } from "../../api/api-context.tsx";
import { ApiErrorNotice } from "../../components/api-error-notice.tsx";
import { rootRoute } from "../root.tsx";
import styles from "./app-check.module.css";
import { OwnerLine } from "./owner-line.tsx";

/** A video that does not exist on purpose: Felia answers its 404 «no existe» (the typed client only reaches real routes). */
const MISSING_VIDEO_ID = "0000000000";

function AppCheckPage(): JSX.Element {
  const [count, setCount] = createSignal(0);
  return (
    <main class={styles.main}>
      <h1 class={`font-serif ${styles.heading}`}>La app de Felia anda</h1>
      <OwnerLine />
      <div class={styles.actions}>
        <button type="button" class={`btn-ink ${styles.action}`} onClick={() => setCount((value) => value + 1)}>
          Contar: {count()}
        </button>
        <Link to="/prueba-app/error" class={styles.link}>
          Probar un error de la API
        </Link>
      </div>
    </main>
  );
}

function AppCheckErrorPage(): JSX.Element {
  const api = useApi();
  const missing = useQuery(() => ({
    queryKey: ["app-check", "missing"],
    queryFn: () => api.call(api.rpc.api.meta[":vid"].$get({ param: { vid: MISSING_VIDEO_ID } })),
  }));
  return (
    <main class={styles.main}>
      <h1 class={`font-serif ${styles.heading}`}>Un error de la API</h1>
      <Switch>
        <Match when={missing.isPending}>
          <p class={styles.line}>Pidiéndole a Felia un video que no existe…</p>
        </Match>
        <Match when={missing.isError}>
          <ApiErrorNotice title="No se pudo cargar la prueba de error." error={missing.error} />
        </Match>
        <Match when={missing.isSuccess}>
          <p class={styles.line}>Felia contestó algo para un video que no debería existir.</p>
        </Match>
      </Switch>
      <Link to="/prueba-app" class={styles.link}>
        Volver a la prueba
      </Link>
    </main>
  );
}

export const appCheckRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/prueba-app",
  component: AppCheckPage,
});

export const appCheckErrorRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/prueba-app/error",
  component: AppCheckErrorPage,
});
