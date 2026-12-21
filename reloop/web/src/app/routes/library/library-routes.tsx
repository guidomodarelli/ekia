/**
 * `/biblioteca`: the library. Its address keeps the old page's parameters: `?carpeta=<id>` (the open folder) and
 * `?estado=<filtro>` (`sin`, `review`, `redo`, `rejected`, `approved`; nothing is «Todos»).
 */
import { createRoute } from "@tanstack/react-router";
import { rootRoute } from "../root.tsx";
import { LibraryPage } from "./library-page.tsx";
import { isStatusFilter, type StatusFilter } from "./library-model.ts";

/** The library's search params, already checked: anything unknown is dropped. */
export interface LibrarySearch {
  carpeta?: string;
  estado?: Exclude<StatusFilter, "">;
}

export const libraryRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/biblioteca",
  validateSearch: (search: Record<string, unknown>): LibrarySearch => {
    const folderId = typeof search["carpeta"] === "string" && search["carpeta"] ? search["carpeta"] : undefined;
    const filter = isStatusFilter(search["estado"]) && search["estado"] ? search["estado"] : undefined;
    return { ...(folderId ? { carpeta: folderId } : {}), ...(filter ? { estado: filter } : {}) };
  },
  component: LibraryPage,
});
