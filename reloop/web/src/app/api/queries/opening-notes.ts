/** What the person noticed about the openings of a script (`server/routes/opening-notes.ts`). */
import { queryOptions } from "@tanstack/react-query";
import type { OpeningNote } from "../../../comun/opening-notes.ts";
import type { ApiClient } from "../api-client.ts";

export const openingNotesKey = (id: string) => ["scripts", "opening-notes", id] as const;

export const openingNotesQuery = (api: ApiClient, id: string) =>
  queryOptions({
    queryKey: openingNotesKey(id),
    queryFn: async (): Promise<OpeningNote[]> =>
      (await api.call(api.rpc.api.preproduction.scripts[":id"]["opening-notes"].$get({ param: { id } }))).notes,
  });
