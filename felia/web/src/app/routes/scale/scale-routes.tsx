/**
 * `/scale`: Contenido a escala. Its address keeps the old page's parameters: `?p=<tablero>` (the project to open) and
 * `?elegir=1` (arrived from «Nuevo proyecto» or Guiones with the raw video loaded: ask how Claude works it).
 */
import { createRoute } from "@tanstack/solid-router";
import { rootRoute } from "../root.tsx";
import { ScalePage } from "./scale-page.tsx";

/** The page's search params, already checked: anything unknown is dropped. */
export interface ScaleSearch {
  p?: string;
  elegir?: boolean;
}

export const scaleRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/scale",
  validateSearch: (search: Record<string, unknown>): ScaleSearch => {
    const project = typeof search["p"] === "string" && /^[a-z0-9-]{2,40}$/.test(search["p"]) ? search["p"] : undefined;
    const choose = search["elegir"] === 1 || search["elegir"] === "1" || search["elegir"] === true;
    return { ...(project ? { p: project } : {}), ...(project && choose ? { elegir: true } : {}) };
  },
  component: ScalePage,
});
