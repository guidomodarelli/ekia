/**
 * `/stories`: the Instagram story sequences the person arranges, saved by Claude with `tools/stories.py`.
 * `?open=<id>` opens that story (the editor can link to it): the id comes from the
 * link, never the story's text.
 */
import { createRoute } from "@tanstack/react-router";
import { rootRoute } from "../root.tsx";
import { StoriesPage } from "./stories-page.tsx";

export const storiesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/stories",
  component: StoriesPage,
  validateSearch: (search: Record<string, unknown>): { open?: string } =>
    typeof search.open === "string" && search.open ? { open: search.open } : {},
});
