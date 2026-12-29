/**
 * The options of one request, one at a time: its number never changes, the arrows go through the ones that wait for a
 * decision, and the star keeps one at hand. Choosing parts of several makes a new option and changes nothing else.
 */
import type { ProposalDecisions } from "./proposal-review.tsx";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Combine, Sparkles } from "lucide-react";
import { setOf, type Candidate, type DocumentHistory, type NumberedCandidate } from "../../comun/revisions.ts";
import type { Pick } from "../../comun/document-pieces.ts";
import { Button } from "../../ui/button.tsx";
import { notify } from "../../ui/toaster.tsx";
import { useApi } from "../api/api-context.tsx";
import { reasonForPerson } from "../components/api-error-notice.tsx";
import { optionTitle } from "./history-model.ts";
import { historyKeys, type HistoryTarget } from "./history-queries.ts";
import { useShortcuts } from "../shortcuts/use-shortcuts.ts";
import { FavoriteToggle } from "./version-marks.tsx";

/** What the person takes from each option, by its id. */
export interface Combination {
  /** New with each choice: the same one sent again never makes two options. */
  id: string;
  parts: Readonly<Record<string, ProposalDecisions & { picks: Pick[] | null }>>;
}

/** The parts of the combination that are still there, in the order of the options. */
export const partsOf = (combination: Combination, options: readonly NumberedCandidate[]) =>
  options.flatMap((option) => {
    const picks = combination.parts[option.id]?.picks ?? [];
    return picks.length ? [{ option, picks }] : [];
  });

/** Marks an option at once and takes it back when it could not be saved. */
export function useFavoriteOption(target: HistoryTarget) {
  const api = useApi();
  const queryClient = useQueryClient();
  const queryKey = historyKeys.list(target);
  const mutationKey = ["history", "favorite", target.kind, target.id];
  const put = (id: string, favorite: boolean) =>
    queryClient.setQueryData<DocumentHistory>(
      queryKey,
      (history) =>
        history && {
          ...history,
          candidates: history.candidates.map((one) => (one.id === id ? { ...one, favorite } : one)),
        },
    );
  return useMutation({
    mutationKey,
    scope: { id: mutationKey.join(":") },
    mutationFn: ({ id, favorite }: { id: string; favorite: boolean }) =>
      api.call(
        api.rpc.api.history[":kind"][":id"].candidates[":candidate"].favorite.$put({
          param: { kind: target.kind, id: target.id, candidate: id },
          json: { favorite },
        }),
      ),
    onMutate: async ({ id, favorite }) => {
      await queryClient.cancelQueries({ queryKey });
      put(id, favorite);
    },
    onError: (error, { id, favorite }) => {
      put(id, !favorite);
      notify.error(`No se pudo guardar la favorita: ${reasonForPerson(error)}`);
    },
    onSettled: () => {
      if (queryClient.isMutating({ mutationKey }) === 1) void queryClient.invalidateQueries({ queryKey });
    },
  });
}

export function useCombineOptions(target: HistoryTarget, onCombined: (candidate: Candidate) => Promise<void>) {
  const api = useApi();
  return useMutation({
    mutationKey: ["history", "combine"],
    mutationFn: ({ id, parts }: { id: string; parts: { candidate: string; picks: Pick[] }[] }) =>
      api.call(
        api.rpc.api.history[":kind"][":id"].candidates.combine.$post({
          param: { kind: target.kind, id: target.id },
          json: { id, parts },
        }),
      ),
    onSuccess: onCombined,
    onError: (error) => notify.error(`No se pudo combinar: ${reasonForPerson(error)}`),
  });
}

/** The options of the same request that wait for a decision, in their order. */
export const optionsWith = (history: DocumentHistory, candidate: string): NumberedCandidate[] => {
  const one = history.candidates.find(({ id }) => id === candidate);
  return one ? history.candidates.filter((other) => setOf(other) === setOf(one)) : [];
};

/** `onVariant` is absent where nobody can be asked. */
export function OptionBar({
  option,
  options,
  combining,
  asking,
  onShow,
  onFavorite,
  onVariant,
  onCombining,
}: {
  option: NumberedCandidate;
  options: readonly NumberedCandidate[];
  combining: boolean;
  asking: boolean;
  onShow: (candidate: string) => void;
  onFavorite: (favorite: boolean) => void;
  onVariant?: (() => void) | undefined;
  onCombining: () => void;
}) {
  const several = options.length > 1;
  const place = options.indexOf(option);
  const go = (step: number) => () => onShow(options[(place + step + options.length) % options.length]!.id);
  const title = optionTitle(option);
  useShortcuts(several ? { next: go(1), previous: go(-1) } : {}, true);
  return (
    <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2">
      <div className="flex items-center gap-1">
        {several ? (
          <Button variant="ghost" size="icon-sm" aria-label="Opción anterior" onClick={go(-1)}>
            <ChevronLeft aria-hidden="true" />
          </Button>
        ) : null}
        <p role="status" aria-label={title} className={option.of > 1 ? "m-0 text-sm tabular-nums" : "sr-only"}>
          {option.of > 1 ? `Pendientes · ${place + 1} de ${options.length}` : "Una opción"}
        </p>
        {several ? (
          <Button variant="ghost" size="icon-sm" aria-label="Opción siguiente" onClick={go(1)}>
            <ChevronRight aria-hidden="true" />
          </Button>
        ) : null}
        <FavoriteToggle
          name={option.of > 1 ? `la opción ${option.number}` : "esta opción"}
          favorite={!!option.favorite}
          onChange={onFavorite}
        />
      </div>
      {combining ? null : (
        <div className="flex flex-wrap gap-2">
          {several ? (
            <Button variant="outline" size="sm" onClick={onCombining}>
              <Combine aria-hidden="true" />
              Combinar opciones
            </Button>
          ) : null}
          {onVariant ? (
            <Button variant="outline" size="sm" disabled={asking} onClick={onVariant}>
              <Sparkles aria-hidden="true" />
              {asking ? "Pidiendo…" : "Otra variante"}
            </Button>
          ) : null}
        </div>
      )}
    </div>
  );
}

/** What was taken from each option so far, and the way to see it together. */
export function CombinationFooter({
  combination,
  options,
  pending,
  onCombine,
  onCancel,
}: {
  combination: Combination;
  options: readonly NumberedCandidate[];
  pending: boolean;
  onCombine: () => void;
  onCancel: () => void;
}) {
  const parts = partsOf(combination, options);
  const waiting = options.find(({ id }) => combination.parts[id]?.picks === null);
  const taken = parts.map(({ option }) => {
    const count = Object.values(combination.parts[option.id]!.choices).filter(Boolean).length;
    return `${count} de la ${option.number}`;
  });
  return (
    <>
      <Button disabled={!!waiting || !parts.length || pending} onClick={onCombine}>
        {pending ? "Armando…" : "Ver la combinación"}
      </Button>
      <Button variant="outline" disabled={pending} onClick={onCancel}>
        Cancelar
      </Button>
      <p role="status" className="m-0 text-sm text-muted-foreground">
        {waiting
          ? `Elegí dónde va el cambio de la opción ${waiting.number}.`
          : taken.length
            ? `Cambios elegidos: ${taken.join(", ")}`
            : "Marcá qué sumar de cada opción. Podés pasar a otra."}
      </p>
    </>
  );
}
