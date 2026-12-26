/** Cache the requested decision revision independently from the editable comparison. */
import { queryOptions } from "@tanstack/react-query";
import type { ApiClient } from "../../api/api-client.ts";

/** The player's editable pair, independent of the pinned integration requests. */
export function comparisonQuery(api: ApiClient, baseId: string, alternativeId: string) {
  return queryOptions({
    queryKey: ["comparison", baseId, alternativeId],
    queryFn: ({ signal }) =>
      api.call(
        api.rpc.api.compare[":baseId"][":alternativeId"].$get(
          { param: { baseId, alternativeId } },
          { init: { signal } },
        ),
      ),
  });
}

/**
 * Fetches the pinned edit request used by Crear on all screen sizes.
 * @param api - The signed-in API client.
 * @param baseId - Video retained outside the chosen intervals.
 * @param alternativeId - Second edit of the same material.
 * @param revision - Exact saved decision to reproduce.
 * @returns TanStack Query options for the brief and render manifest.
 */
export function comparisonRevisionQuery(api: ApiClient, baseId: string, alternativeId: string, revision: number) {
  return queryOptions({
    queryKey: ["comparison", baseId, alternativeId, revision],
    queryFn: ({ signal }) =>
      api.call(
        api.rpc.api.compare[":baseId"][":alternativeId"].revisions[":revision"].$get(
          {
            param: { baseId, alternativeId, revision: String(revision) },
          },
          { init: { signal } },
        ),
      ),
  });
}
