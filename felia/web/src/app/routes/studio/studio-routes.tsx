/**
 * `/studio`: the Studio. A piece keeps the old page's address, `/studio#/pieza/<id>` (the hash, read by the page).
 */
import { createRoute } from "@tanstack/solid-router";
import { rootRoute } from "../root.tsx";
import { StudioPage } from "./studio-page.tsx";

export const studioRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/studio",
  component: StudioPage,
});
