/**
 * The app's router (TanStack Router, routes in code). Each page adds its route here and its URL to
 * `web/public/app-routes.json` (a Vitest test checks both lists match).
 */
import { createRouter, defaultParseSearch, stringifySearchWith, type RouterHistory } from "@tanstack/react-router";
import { appCheckErrorRoute, appCheckRoute } from "./routes/app-check/app-check-routes.tsx";
import { ideasRoute } from "./routes/ideas/ideas-routes.tsx";
import { libraryRoute } from "./routes/library/library-routes.tsx";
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
  preproductionRoute,
  ideasRoute,
  seriesRoute,
  storiesRoute,
  scaleRoute,
  studioRoute,
  videoRoute,
]);

// Only these controls use the router's number or boolean conversion. Resource identifiers are text.
const typedOptions = new Set(["elegir", "nuevo", "record", "revision"]);

/**
 * A code like 1234e00006 is also a JSON number. Keep its spelling across routes and leave repeated
 * parameters, structured values and old JSON-quoted links to the router.
 *
 * @param search - Query string from the incoming link.
 * @returns Route parameters with literal identifiers and typed controls.
 */
function parseSearch(search: string) {
  const parsed: Record<string, unknown> = defaultParseSearch(search);
  for (const [key, value] of new URLSearchParams(search)) {
    const current = parsed[key];
    if (typedOptions.has(key)) continue;
    if (typeof current === "number" || typeof current === "boolean" || current === null) parsed[key] = value;
  }
  return parsed;
}

// The default serializer adds JSON quotes to numeric-looking strings. Shared links also have
// consumers that use URLSearchParams directly, so only structured values need serialization.
const stringifySearch = stringifySearchWith(JSON.stringify);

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
    parseSearch,
    stringifySearch,
    defaultPreload: "intent",
    // Ideas goes back to where the person was reading, unless the address names one of them
    scrollRestoration: ({ location }) => location.pathname !== "/ideas" || !!location.hash,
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
