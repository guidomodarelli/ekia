/** Pending decisions are kept in the open video page, scoped to the two exact files. */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef, type Dispatch, type SetStateAction } from "react";
import { DIMENSIONS, type Comparison, type EditChoices, type SelectionRequest } from "../../../comun/comparison.ts";
import { ApiError } from "../../api/api-client.ts";
import { useApi } from "../../api/api-context.tsx";
import { comparisonQuery } from "./compare-queries.ts";

export interface DraftRange {
  start: string;
  end: string;
}

interface Draft {
  range: DraftRange | null;
  choices: EditChoices;
  reason: string;
  revision: number | null;
  pending: "save" | "check" | null;
  unconfirmed: SelectionRequest | null;
  error: unknown;
}

const empty: Draft = {
  range: null,
  choices: {},
  reason: "",
  revision: null,
  pending: null,
  unconfirmed: null,
  error: null,
};

export type Drafts = Record<string, Draft>;
export interface DraftStorage {
  drafts: Drafts;
  setDrafts: Dispatch<SetStateAction<Drafts>>;
}

/** A dropped response can hide a successful conditional save. Only its next revision could match. */
function recovered(pair: Comparison, sent: SelectionRequest) {
  return pair.history.some(
    (saved) =>
      saved.revision === sent.revision + 1 &&
      saved.start === sent.start &&
      saved.end === sent.end &&
      saved.reason === sent.reason &&
      DIMENSIONS.every((dimension) => saved.choices[dimension] === sent.choices[dimension]),
  );
}

/**
 * A decision must be attributed by the server before the integrated edit can be requested.
 * @param pair - Loaded pair and current server revision.
 * @param storage - State above the dialog, including other pairs' unsaved drafts.
 * @returns The draft and actions for changing, saving and reconciling it.
 */
export function useDecision(pair: Comparison, { drafts, setDrafts }: DraftStorage) {
  const api = useApi();
  const client = useQueryClient();
  const baseId = pair.base.id;
  const alternativeId = pair.alternative.id;
  const query = comparisonQuery(api, baseId, alternativeId);
  const key = JSON.stringify([baseId, pair.base.etag, alternativeId, pair.alternative.etag]);
  const draft = drafts[key] ?? empty;
  const busy = useRef(false);

  function patch(partial: Partial<Draft>) {
    setDrafts((previous) => ({ ...previous, [key]: { ...(previous[key] ?? empty), ...partial } }));
  }
  function clear() {
    patch({ ...empty, range: draft.range });
  }
  const save = useMutation({
    mutationKey: ["save-selection", baseId, alternativeId],
    onMutate: () => client.cancelQueries({ queryKey: query.queryKey, exact: true }),
    mutationFn: (json: SelectionRequest) =>
      api.call(api.rpc.api.compare[":baseId"][":alternativeId"].$put({ param: { baseId, alternativeId }, json })),
    onSuccess: (saved) => {
      client.setQueryData(query.queryKey, saved);
      clear();
    },
    onError: (error, request) => {
      const rejected = error instanceof ApiError && error.status >= 400 && error.status < 500 && error.status !== 409;
      patch({ pending: null, error, unconfirmed: rejected ? null : request });
    },
    onSettled: () => {
      busy.current = false;
    },
  });
  const check = useMutation({
    mutationKey: ["check-selection", baseId, alternativeId],
    mutationFn: () => client.fetchQuery({ ...query, staleTime: 0 }),
    onSuccess: (fresh) => {
      if (draft.unconfirmed && recovered(fresh, draft.unconfirmed)) clear();
      else patch({ revision: fresh.revision, pending: null, error: null, unconfirmed: null });
    },
    onError: (error) => patch({ pending: null, error }),
    onSettled: () => {
      busy.current = false;
    },
  });
  const needsCheck = !!draft.unconfirmed || (draft.revision !== null && draft.revision !== pair.revision);

  function edit(change: Partial<Pick<Draft, "range" | "choices" | "reason">>) {
    if (draft.pending || needsCheck) return;
    patch({ ...change, error: null, revision: draft.revision ?? pair.revision });
  }
  function submit(range: DraftRange) {
    if (busy.current || draft.pending || needsCheck) return;
    busy.current = true;
    patch({ pending: "save", error: null });
    save.mutate({
      revision: pair.revision,
      baseEtag: pair.base.etag,
      alternativeEtag: pair.alternative.etag,
      start: Number(range.start),
      end: Number(range.end),
      choices: draft.choices,
      reason: draft.reason.trim(),
    });
  }
  function refresh() {
    if (busy.current || draft.pending) return;
    busy.current = true;
    patch({ pending: "check", error: null });
    check.mutate();
  }
  return { draft, locked: !!draft.pending || needsCheck, needsCheck, edit, submit, refresh, clear };
}

export type Decision = ReturnType<typeof useDecision>;
