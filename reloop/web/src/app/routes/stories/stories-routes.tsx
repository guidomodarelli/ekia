/** `/stories`: the Instagram story sequences the person arranges, saved by Claude with `tools/stories.py`. */
import { createRoute } from "@tanstack/react-router";
import { rootRoute } from "../root.tsx";
import { StoriesPage } from "./stories-page.tsx";

export const storiesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/stories",
  component: StoriesPage,
});
