/** `/preproduction`: Guiones. The open script goes in the hash (`#/g/<id>`), as the old page and `preproduction.py open`. */
import { createRoute } from "@tanstack/solid-router";
import { rootRoute } from "../root.tsx";
import { PreproductionPage } from "./preproduction-page.tsx";

export const preproductionRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/preproduction",
  component: PreproductionPage,
});
