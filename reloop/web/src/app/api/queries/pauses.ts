/**
 * The pauses of a video (`GET /api/pauses/<vid>`) and the person's mark on one (`POST /api/pauses/<vid>/mark`). The page
 * asks only when the meta says `hasPauses`; a 404 (the pauses are gone) gives `null`, and the page shows no «Pausas».
 */
import { queryOptions } from "@tanstack/react-query";
import type { PauseDecision, VideoPauses } from "../../lib/pause-review.ts";
import { ApiError, type ApiClient } from "../api-client.ts";

/** The query key of a video's pauses. */
export const videoPausesKey = (vid: string) => ["video", vid, "pauses"] as const;

/**
 * The query of a video's pauses (`null` when it has none). It runs only for a video whose meta says it has pauses.
 *
 * @param api the app's client.
 * @param vid the video id.
 * @param hasPauses the meta's `hasPauses`.
 * @returns the query options.
 */
export function videoPausesQuery(api: ApiClient, vid: string, hasPauses: boolean) {
  return queryOptions({
    queryKey: videoPausesKey(vid),
    enabled: hasPauses,
    queryFn: async (): Promise<VideoPauses | null> => {
      try {
        return await api.call(api.rpc.api.pauses[":vid"].$get({ param: { vid } }));
      } catch (readError) {
        if (readError instanceof ApiError && readError.status === 404) return null;
        throw readError;
      }
    },
  });
}

/**
 * The person's mark on a pause (the author is the person of the video's pauses). Answers the pauses as saved.
 *
 * @param api the app's client.
 * @param vid the video id.
 * @param id the pause.
 * @param decision what the person chose.
 * @returns the pauses.
 */
export function markPause(api: ApiClient, vid: string, id: string, decision: PauseDecision): Promise<VideoPauses> {
  return api.call(api.rpc.api.pauses[":vid"].mark.$post({ param: { vid }, json: { id, decision } }));
}
