/**
 * The series' API (`/api/series`, `web/src/server/routes/series.ts`): several reels connected by a topic, one per day.
 * Claude saves them with `tools/series.py`; the page corrects them with a `PATCH` that carries the `updatedAt` it had.
 * Plain text: the page shows it as text.
 */
import { queryOptions } from "@tanstack/react-query";
import type { ApiClient } from "../api-client.ts";

// only types: the server's module (with Hono inside) never reaches the page's bundle
export type { Episode, Series, SeriesChanges } from "../../../server/storage/series.ts";

export const seriesKeys = {
  list: ["series", "list"] as const,
  one: (id: string) => ["series", "one", id] as const,
};

/** Every series, newest first. */
export function seriesListQuery(api: ApiClient) {
  return queryOptions({
    queryKey: seriesKeys.list,
    queryFn: async () => (await api.call(api.rpc.api.series.$get())).series,
  });
}

/** One series as it is now (what the page asks for when a save is refused because it changed). */
export function seriesQuery(api: ApiClient, id: string) {
  return queryOptions({
    queryKey: seriesKeys.one(id),
    queryFn: () => api.call(api.rpc.api.series[":id"].$get({ param: { id } })),
  });
}
