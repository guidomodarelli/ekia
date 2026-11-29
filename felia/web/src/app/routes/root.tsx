/** The root route: the shared layout around every page, and the not-found page for addresses the app does not have. */
import { Outlet, createRootRoute } from "@tanstack/solid-router";
import { AppLayout } from "../components/app-layout.tsx";
import { NotFoundPage } from "../components/not-found-page.tsx";

export const rootRoute = createRootRoute({
  component: () => (
    <AppLayout>
      <Outlet />
    </AppLayout>
  ),
  notFoundComponent: NotFoundPage,
});
