/**
 * `/preproduction`: Guiones. The open script goes in the hash (`#/g/<id>`, as `preproduction.py open`); `#/all` is the list
 * with the composer, and with neither the page opens a script (`script-view.ts`).
 * `?idea=<id>` («Crear guion» on Ideas) loads the composer with that idea, and `?episode=<id>` («Crear guion» on a
 * Series episode) with that episode, its intention and its format: both read from the API (never their text in the
 * address).
 */
import { createRoute } from "@tanstack/react-router";
import { rootRoute } from "../root.tsx";
import { isRecordingSearch } from "../recording/recording-links.ts";
import { PreproductionPage } from "./preproduction-page.tsx";

export const preproductionRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/preproduction",
  component: PreproductionPage,
  validateSearch: (search: Record<string, unknown>): { idea?: string; episode?: string; record?: 1 } => ({
    ...(isRecordingSearch(search) ? { record: 1 } : {}),
    ...(typeof search.idea === "string" && search.idea ? { idea: search.idea } : {}),
    ...(typeof search.episode === "string" && search.episode ? { episode: search.episode } : {}),
  }),
});
