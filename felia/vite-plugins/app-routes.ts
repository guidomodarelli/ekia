import { readFileSync } from "node:fs";
import path from "node:path";

/** One migrated route of `web/public/app-routes.json`. */
export interface AppRoute {
  /** The public URL with TanStack Router's syntax: `/prueba-app`, `/v/$id`. */
  path: string;
  /** The page's `<title>`, without « | Felia». */
  title: string;
}

/** The suffix every Felia page title carries (as in the old pages: «Estudio | Felia»). */
export const TITLE_SUFFIX = " | Felia";

/**
 * Reads the migrated routes. It is read on every call, so editing the list shows at once in `felia.py dev`.
 *
 * @param webDir the sources folder (`felia/web` or a copy).
 * @returns the routes.
 */
export function readAppRoutes(webDir: string): AppRoute[] {
  const file = path.join(webDir, "public", "app-routes.json");
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(file, "utf8"));
  } catch (readError) {
    throw new Error(`readAppRoutes: no pude leer la lista de rutas migradas ${file}`, { cause: readError });
  }
  const routes = (parsed as { routes?: unknown }).routes;
  if (!Array.isArray(routes)) throw new Error(`readAppRoutes: ${file} no tiene una lista "routes"`);
  return routes as AppRoute[];
}

/**
 * The route `pathname` belongs to, or null. A `$name` segment matches any non-empty segment; the rest, exactly.
 * It is the same rule `appRouteFor` uses in `_worker.js`.
 *
 * @param routes the migrated routes.
 * @param pathname the request's path, without query.
 * @returns the route, or null when the address keeps its old page.
 */
export function matchAppRoute(routes: AppRoute[], pathname: string): AppRoute | null {
  const wanted = pathname.split("/");
  return (
    routes.find((route) => {
      const pattern = route.path.split("/");
      return (
        pattern.length === wanted.length &&
        pattern.every((segment, index) => (segment.startsWith("$") ? wanted[index] !== "" : segment === wanted[index]))
      );
    }) ?? null
  );
}
