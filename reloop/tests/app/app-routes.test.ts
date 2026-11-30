/**
 * The list of migrated routes (`web/public/app-routes.json`) is the only place that says which addresses Reloop serves
 * with the React app: the server (`_worker.js`) and `reloop.py dev` read it. These tests keep it and the router in step.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createMemoryHistory } from "@tanstack/react-router";
import { describe, expect, it } from "vitest";
import { createAppRouter } from "../../web/src/app/router.tsx";

const ROUTES_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../web/public/app-routes.json");

interface AppRoutesFile {
  routes: { path: string; title: string }[];
}

function listedRoutes(): AppRoutesFile["routes"] {
  return (JSON.parse(readFileSync(ROUTES_FILE, "utf8")) as AppRoutesFile).routes;
}

function routerPaths(): string[] {
  const router = createAppRouter({ history: createMemoryHistory({ initialEntries: ["/"] }) });
  return Object.values(router.routesById)
    .filter((route) => !route.isRoot && (route.options as { path?: string }).path !== undefined) // a frame without path (Lite's) has no URL
    .map((route) => route.fullPath);
}

/**
 * The routes that are in one list and not in the other, as messages for whoever fixes it.
 *
 * @param listed the paths of app-routes.json.
 * @param routed the paths of the router.
 * @returns one message per route out of step.
 */
export function routesOutOfStep(listed: string[], routed: string[]): string[] {
  const why =
    "POR QUÉ: el servidor sirve la app solo en las rutas de la lista; una ruta del router que no está nunca se ve, y " +
    "una de la lista sin ruta en el router muestra «Esta página no existe».";
  const how = "CÓMO: sumala o sacala en los dos lugares (web/src/app/router.tsx y web/public/app-routes.json).";
  return [
    ...routed
      .filter((route) => !listed.includes(route))
      .map((route) => `ERROR: ${route} está en el router y no en web/public/app-routes.json. ${why} ${how}`),
    ...listed
      .filter((route) => !routed.includes(route))
      .map((route) => `ERROR: ${route} está en web/public/app-routes.json y no en el router. ${why} ${how}`),
  ];
}

describe("app-routes.json", () => {
  it("lists exactly the routes the router has, with TanStack's syntax (/v/$id)", () => {
    expect(
      routesOutOfStep(
        listedRoutes().map((route) => route.path),
        routerPaths(),
      ),
    ).toEqual([]);
  });

  it("gives every route a public path and a title for the <head> the server builds", () => {
    const problems = listedRoutes().flatMap((route) => [
      ...(route.path.startsWith("/")
        ? []
        : [
            `ERROR: la ruta «${route.path}» de web/public/app-routes.json no empieza con /. CÓMO: escribila como la URL.`,
          ]),
      ...(typeof route.title === "string" && route.title.trim()
        ? []
        : [
            `ERROR: la ruta ${route.path} de web/public/app-routes.json no tiene "title". POR QUÉ: el servidor arma ` +
              `el <title> de la página con él. CÓMO: poné el nombre de la página, sin « | Reloop» (lo suma el servidor).`,
          ]),
    ]);

    expect(problems).toEqual([]);
  });
});
