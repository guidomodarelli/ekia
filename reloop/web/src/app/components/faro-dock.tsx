import { useLayoutEffect } from "react";
import { mountDockOnPage } from "../../attentive-dock/install.ts";
import type { AttentiveStore } from "../../attentive-dock/store.ts";

/** Aísla el montaje de la barra para que Fast Refresh la actualice sin reiniciar la conexión ni la página. */
export function FaroDock({ store }: { store: AttentiveStore }) {
  useLayoutEffect(() => mountDockOnPage(window, store), [store]);
  return null;
}
