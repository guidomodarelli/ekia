/**
 * The app's router (TanStack Router, routes in code). Each migrated page adds its route here and its URL to
 * `web/public/app-routes.json` (a Vitest test checks both lists match).
 */
import { createRouter, type RouterHistory } from "@tanstack/solid-router";
import { appCheckErrorRoute, appCheckRoute } from "./routes/app-check/app-check-routes.tsx";
import { libraryRoute } from "./routes/library/library-routes.tsx";
import { liteRouteTree } from "./routes/lite/lite-routes.tsx";
import { preproductionRoute } from "./routes/preproduction/preproduction-routes.tsx";
import { rootRoute } from "./routes/root.tsx";
import { scaleRoute } from "./routes/scale/scale-routes.tsx";
import { studioRoute } from "./routes/studio/studio-routes.tsx";
import { videoRoute } from "./routes/video/video-routes.tsx";

const routeTree = rootRoute.addChildren([
  appCheckRoute,
  appCheckErrorRoute,
  libraryRoute,
  liteRouteTree,
  scaleRoute,
  studioRoute,
  preproductionRoute,
  videoRoute,
]);

/** `createAppRouter` options. */
export interface AppRouterOptions {
  /** The browser's history in the page (main.tsx); a memory one in the tests. */
  history: RouterHistory;
}

/**
 * Creates the app's router.
 *
 * @param options the history it follows.
 * @returns the router {@link FeliaApp} renders.
 */
export function createAppRouter({ history }: AppRouterOptions) {
  return createRouter({ routeTree, history, defaultPreload: "intent", scrollRestoration: true });
}

/** The app's router type. */
export type AppRouter = ReturnType<typeof createAppRouter>;

declare module "@tanstack/solid-router" {
  interface Register {
    router: AppRouter;
  }
}
