/**
 * The app's router (TanStack Router, routes in code). Each page adds its route here and its URL to
 * `web/public/app-routes.json` (a Vitest test checks both lists match).
 */
import { createRouter, type RouterHistory } from "@tanstack/react-router";
import { appCheckErrorRoute, appCheckRoute } from "./routes/app-check/app-check-routes.tsx";
import { ideasRoute } from "./routes/ideas/ideas-routes.tsx";
import { libraryRoute } from "./routes/library/library-routes.tsx";
import { liteRouteTree } from "./routes/lite/lite-routes.tsx";
import { preproductionRoute } from "./routes/preproduction/preproduction-routes.tsx";
import { productionRoutes } from "./routes/production/production-routes.tsx";
import { PageError, rootRoute } from "./routes/root.tsx";
import { scaleRoute } from "./routes/scale/scale-routes.tsx";
import { seriesRoute } from "./routes/series/series-routes.tsx";
import { storiesRoute } from "./routes/stories/stories-routes.tsx";
import { studioRoute } from "./routes/studio/studio-routes.tsx";
import { videoRoute } from "./routes/video/video-routes.tsx";

const routeTree = rootRoute.addChildren([
  ...productionRoutes,
  libraryRoute,
  appCheckRoute,
  appCheckErrorRoute,
  liteRouteTree,
  preproductionRoute,
  ideasRoute,
  seriesRoute,
  storiesRoute,
  scaleRoute,
  studioRoute,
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
 * @returns the router {@link ReloopApp} renders.
 */
export function createAppRouter({ history }: AppRouterOptions) {
  return createRouter({
    routeTree,
    history,
    defaultPreload: "intent",
    scrollRestoration: true,
    // A page that fails while rendering shows what failed inside the layout (with «Claude atento» still there).
    defaultErrorComponent: PageError,
  });
}

/** The app's router type. */
export type AppRouter = ReturnType<typeof createAppRouter>;

declare module "@tanstack/react-router" {
  interface Register {
    router: AppRouter;
  }
}
