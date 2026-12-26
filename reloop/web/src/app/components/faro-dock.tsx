import { useLayoutEffect } from "react";
import { useRouter } from "@tanstack/react-router";
import { mountDockOnPage } from "../../attentive-dock/install.ts";
import type { AttentiveStore } from "../../attentive-dock/store.ts";

/** Aísla el montaje de la barra para que Fast Refresh la actualice sin reiniciar la conexión ni la página. */
export function FaroDock({ store }: { store: AttentiveStore }) {
  const router = useRouter({ warn: false });
  useLayoutEffect(
    () => mountDockOnPage(window, store, router ? (listener) => router.subscribe("onRendered", listener) : undefined),
    [store, router],
  );
  return null;
}
