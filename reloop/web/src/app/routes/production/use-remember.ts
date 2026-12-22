/** Save something for Claude to apply in every request. Repeating the same words does not duplicate it. */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { PreferenceDraft } from "../../../comun/production/workspace.ts";
import { useApi } from "../../api/api-context.tsx";
import { keys } from "./data.ts";

export function useRemember() {
  const api = useApi();
  const cache = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...json }: PreferenceDraft & { id: string }) =>
      api.call(api.rpc.api.production.preferences[":id"].$put({ param: { id }, json })),
    onSuccess: () => cache.invalidateQueries({ queryKey: keys.workspace }),
  });
}
