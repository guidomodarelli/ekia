/** `/series`: the series the person plans (several reels connected by a topic, one per day), saved by Claude with `tools/series.py`. */
import { createRoute } from "@tanstack/react-router";
import { rootRoute } from "../root.tsx";
import { SeriesPage } from "./series-page.tsx";

export const seriesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/series",
  component: SeriesPage,
});
