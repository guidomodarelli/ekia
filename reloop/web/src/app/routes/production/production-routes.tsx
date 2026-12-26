/** Local workspaces open Today. Hosted accounts start in the library. */
import { createRoute, redirect } from "@tanstack/react-router";
import { hasLocalWorkspace } from "../../lib/device.ts";
import { rootRoute } from "../root.tsx";
import { ProductionPage } from "./production-page.tsx";

export const productionRoutes = [
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    beforeLoad: () => {
      if (!hasLocalWorkspace()) throw redirect({ to: "/biblioteca", replace: true });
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
    path: "/memoria",
    component: () => <ProductionPage section="memory" />,
  }),
] as const;
