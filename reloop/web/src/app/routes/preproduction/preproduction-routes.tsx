/**
 * `/preproduction`: Guiones. The open script goes in the hash (`#/g/<id>`), as the old page and `preproduction.py open`.
 * `?idea=<id>` («Crear guion» on Ideas) loads the composer with that idea, read from the API (never its text in the
 * address).
 */
import { createRoute } from "@tanstack/react-router";
import { rootRoute } from "../root.tsx";
import { PreproductionPage } from "./preproduction-page.tsx";

export const preproductionRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/preproduction",
  component: PreproductionPage,
  validateSearch: (search: Record<string, unknown>): { idea?: string } =>
    typeof search.idea === "string" && search.idea ? { idea: search.idea } : {},
});
