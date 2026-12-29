/** The versions of an idea or a script (`/api/history`, `server/routes/history.ts`). */
import { queryOptions } from "@tanstack/react-query";
import type {
  ApplyRequest,
  Candidate,
  DocumentHistory,
  DocumentKind,
  ProtectedPreview,
  Revision,
} from "../../comun/revisions.ts";
import type { VersionFigures } from "../../comun/version-figures.ts";
import type { ApiClient } from "../api/api-client.ts";
import type { VersionRef } from "./history-model.ts";

/** The document whose versions are open. */
export interface HistoryTarget {
  kind: DocumentKind;
  id: string;
}

export const historyKeys = {
  of: ({ kind, id }: HistoryTarget) => ["history", kind, id] as const,
  list: (target: HistoryTarget) => [...historyKeys.of(target), "list"] as const,
};

export function historyQuery(api: ApiClient, target: HistoryTarget) {
  return queryOptions({
    queryKey: historyKeys.list(target),
    queryFn: (): Promise<DocumentHistory> =>
      api.call(api.rpc.api.history[":kind"][":id"].$get({ param: { kind: target.kind, id: target.id } })),
  });
}

/** A confirmed version is never written again, so it is asked for once. */
export function revisionQuery(api: ApiClient, target: HistoryTarget, number: number) {
  return queryOptions({
    queryKey: [...historyKeys.of(target), "revision", number],
    staleTime: Infinity,
    queryFn: (): Promise<Revision> =>
      api.call(
        api.rpc.api.history[":kind"][":id"][":number"].$get({
          param: { kind: target.kind, id: target.id, number: String(number) },
        }),
      ),
  });
}

/** A version in numbers. Another reading or another pace changes them, so they are asked for again each time. */
export function figuresQuery(api: ApiClient, target: HistoryTarget, number: VersionRef, live: string) {
  return queryOptions({
    queryKey: [...historyKeys.of(target), "figures", number, live],
    staleTime: 0,
    queryFn: (): Promise<VersionFigures> =>
      api.call(
        api.rpc.api.history[":kind"][":id"][":number"].figures.$get({
          param: { kind: target.kind, id: target.id, number: String(number) },
        }),
      ),
  });
}

export function candidateQuery(api: ApiClient, target: HistoryTarget, candidate: string) {
  return queryOptions({
    queryKey: [...historyKeys.of(target), "candidate", candidate],
    queryFn: (): Promise<Candidate> =>
      api.call(
        api.rpc.api.history[":kind"][":id"].candidates[":candidate"].$get({
          param: { kind: target.kind, id: target.id, candidate },
        }),
      ),
  });
}

/** A preview decides nothing, so it does not need an id of its own. */
const PREVIEW_REQUEST = "000000000000";

/** How the document would be. It changes nothing. */
export function previewQuery(api: ApiClient, target: HistoryTarget, request: Omit<ApplyRequest, "request">) {
  return queryOptions({
    queryKey: [...historyKeys.of(target), "preview", request],
    staleTime: 0,
    retry: false,
    queryFn: async (): Promise<ProtectedPreview> =>
      (await api.call(
        api.rpc.api.history[":kind"][":id"].apply.$post({
          param: { kind: target.kind, id: target.id },
          json: { ...request, request: PREVIEW_REQUEST, preview: true },
        }),
      )) as ProtectedPreview,
  });
}
