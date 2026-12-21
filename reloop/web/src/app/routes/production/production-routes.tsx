/** Today is the local start. Folder and filter bookmarks keep their library semantics. */
import { createRoute, redirect } from "@tanstack/react-router";
import { hasLocalWorkspace } from "../../lib/device.ts";
import { rootRoute } from "../root.tsx";
import { ProductionPage } from "./production-page.tsx";
import { isStatusFilter } from "../library/library-model.ts";

export const productionRoutes = [
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    beforeLoad: ({ location }) => {
      const params = new URLSearchParams(location.searchStr);
      const folder = params.get("carpeta");
      const state = params.get("estado");
      if (!hasLocalWorkspace() || params.has("carpeta") || params.has("estado"))
        throw redirect({
          to: "/biblioteca",
          replace: true,
          search: {
            ...(folder ? { carpeta: folder } : {}),
            ...(state && isStatusFilter(state) ? { estado: state } : {}),
          },
        });
    },
    component: () => <ProductionPage section="today" />,
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/crear",
    component: () => <ProductionPage section="create" />,
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/proyectos",
    component: () => <ProductionPage section="projects" />,
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/aprendizajes",
    component: () => <ProductionPage section="lessons" />,
  }),
] as const;
