/** `/ideas`: the ideas the person keeps for later (written here or saved by Claude with `tools/ideas.py`). */
import { createRoute } from "@tanstack/react-router";
import { rootRoute } from "../root.tsx";
import { IdeasPage } from "./ideas-page.tsx";

export const ideasRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/ideas",
  component: IdeasPage,
});
