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

describe("Reloop links with numeric-looking identifiers", () => {
  it.each([
    ["/stories", "open", "123456789012", "123456e00006"],
    ["/preproduction", "idea", "123456789012", "123456e00006"],
    ["/preproduction", "episode", "123456789012", "123456e00006"],
    ["/biblioteca", "carpeta", "1234", "1234e00006"],
    ["/scale", "p", "1234", "1234e00006"],
    ["/proyectos", "project", "1234567890", "1234e00006"],
    ["/aprendizajes", "comment", "12345678", "1234e006"],
    ["/lite/aprendizajes", "comment", "12345678", "1234e006"],
  ] as const)("resolves %s bookmarks and generates unquoted %s links", async (pathname, key, numeric, exponent) => {
    for (const id of [numeric, exponent]) {
      const href = `${pathname}?${key}=${id}`;
      const router = createAppRouter({ history: createMemoryHistory({ initialEntries: [href] }) });
      await router.load();
      expect(
        router.state.matches.at(-1)?.search,
        "ERROR: Se perdió el destino de un favorito. POR QUÉ: una serie de dígitos puede identificar un recurso. CÓMO: conservá el valor literal al interpretar la dirección en router.tsx.",
      ).toMatchObject({ [key]: id });
      expect(
        router.buildLocation({ to: pathname, search: { [key]: id } }).href,
        "ERROR: La dirección generada cambió de código. POR QUÉ: los enlaces deben abrirse también al pegarlos. CÓMO: escribí cada identificador sin comillas JSON.",
      ).toBe(href);
    }
  });

  it("preserves a project name that looks like a boolean and parses the chooser flag", async () => {
    const router = createAppRouter({ history: createMemoryHistory({ initialEntries: ["/scale?p=false&elegir=1"] }) });
    await router.load();
    expect(
      router.state.matches.at(-1)?.search,
      "ERROR: No se abre el proyecto o se perdió el selector. POR QUÉ: solo elegir es una opción. CÓMO: interpretá p como texto en router.tsx.",
    ).toMatchObject({ p: "false", elegir: true });
  });
});
