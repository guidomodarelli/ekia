/**
 * Reads, for a `?idea=` or `?episode=` that just arrived in Guiones' address, the list it points into (Ideas, Series): a
 * list asked for now, never the cached one, because the idea or the episode may have been added or corrected a moment
 * ago and the cache would hand back the list from before.
 */
import { useEffect, useEffectEvent } from "react";
import { useQueryClient, type QueryKey } from "@tanstack/react-query";

/**
 * Reads the list again each time `id` changes to a value.
 *
 * A read of the list that is already going (the Ideas or Series page asks for it) may have left before the idea or the
 * episode existed: `fetchQuery` would hand its answer back, so it is cancelled first and its answer never reaches the
 * cache.
 *
 * @param id the idea or episode id from the address, or null when there is none.
 * @param queryKey the key of the list in the cache.
 * @param readList asks Reloop for the list (the query options with `staleTime: 0`).
 * @param onRead called with the fresh list.
 * @param onUnreadable called with the error when the list could not be read.
 */
export function useFreshListRead<List>(
  id: string | null,
  queryKey: QueryKey,
  readList: () => Promise<List>,
  onRead: (id: string, list: List) => void,
  onUnreadable: (id: string, readError: unknown) => void,
): void {
  const queryClient = useQueryClient();
  const read = useEffectEvent(readList);
  const handleRead = useEffectEvent(onRead);
  const handleUnreadable = useEffectEvent(onUnreadable);
  useEffect(() => {
    if (!id) return;
    let stale = false;
    queryClient
      .cancelQueries({ queryKey })
      .then(() => read())
      .then(
        (list) => {
          if (!stale) handleRead(id, list);
        },
        (readError: unknown) => {
          if (!stale) handleUnreadable(id, readError);
        },
      );
    return () => {
      stale = true;
    };
  }, [id, queryKey, queryClient]);
}
