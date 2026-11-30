/**
 * The ideas' API (`/api/ideas`, `web/src/server/routes/ideas.ts`): the ideas the person keeps for later, written on the
 * page or saved by Claude with `tools/ideas.py`. Plain text: the page shows them as text.
 */
import { queryOptions } from "@tanstack/react-query";
import type { ApiClient } from "../api-client.ts";

// only types: the server's module (with Hono inside) never reaches the page's bundle
export type { Idea, IdeaChanges, IdeaDraft, IdeaStatus } from "../../../server/storage/ideas.ts";

export const ideaKeys = {
  list: ["ideas", "list"] as const,
};

/** Every idea, newest first. */
export function ideaListQuery(api: ApiClient) {
  return queryOptions({
    queryKey: ideaKeys.list,
    queryFn: async () => (await api.call(api.rpc.api.ideas.$get())).ideas,
  });
}
