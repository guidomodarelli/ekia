/**
 * What the person does not want to lose in the open document: protecting what is selected, the list with a way to take
 * each one off, and the warning that a time limit cannot be met without touching it.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Lock, LockOpen } from "lucide-react";
import { newContentId } from "../../comun/content-id.ts";
import {
  MAX_CONDITION_LENGTH,
  partName,
  protectedText,
  protectedWordCount,
  timesThere,
  type Protection,
  type ProtectionDraft,
} from "../../comun/protections.ts";
import type { DocumentHistory, RevisionContent } from "../../comun/revisions.ts";
import { countDialogueWords } from "../../comun/spoken-text.ts";
import { Button } from "../../ui/button.tsx";
import { Label, TextInput } from "../../ui/fields.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "../../ui/popover.tsx";
import { notify } from "../../ui/toaster.tsx";
import { scriptKeys } from "../api/queries/scripts.ts";
import { useApi } from "../api/api-context.tsx";
import { reasonForPerson } from "../components/api-error-notice.tsx";
import { historyKeys, historyQuery, type HistoryTarget } from "../history/history-queries.ts";

/** The time a script has to fit in, at the pace of whoever says it. */
export interface TimeLimit {
  seconds: number;
  wordsPerSecond: number;
}

/** The protections of a document and how to change them. Each change answers with the whole list. */
export function useProtections(target: HistoryTarget) {
  const api = useApi();
  const queryClient = useQueryClient();
  const history = useQuery(historyQuery(api, target));
  const route = api.rpc.api.history[":kind"][":id"].protections;
  const param = { kind: target.kind, id: target.id };
  const settled = async ({ protections }: { protections: Protection[] }) => {
    const queryKey = historyKeys.list(target);
    await queryClient.cancelQueries({ queryKey });
    queryClient.setQueryData<DocumentHistory>(queryKey, (known) => known && { ...known, protections });
    // a preview says what is locked
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: historyKeys.of(target) }),
      // a script says which protected ideas nobody checked
      ...(target.kind === "scripts"
        ? [queryClient.invalidateQueries({ queryKey: scriptKeys.verdictsOf(target.id) })]
        : []),
    ]);
  };
  const add = useMutation({
    mutationFn: (json: ProtectionDraft) => api.call(route.$post({ param, json })),
    onSuccess: settled,
  });
  const remove = useMutation({
    mutationFn: (protection: string) => api.call(route[":protection"].$delete({ param: { ...param, protection } })),
    onSuccess: settled,
  });
  return { protections: history.data?.protections ?? [], add, remove };
}

type Protections = ReturnType<typeof useProtections>;

/** «Protegido (2)», with what is protected and «Quitar» in each one. */
export function ProtectedTexts({
  kind,
  protections: { protections, add, remove },
  content,
}: {
  kind: HistoryTarget["kind"];
  protections: Protections;
  /** The text on screen, to say which words are not there any more. */
  content: RevisionContent;
}) {
  if (!protections.length) return null;
  const takeOff = (protection: Protection) => {
    const { mode, part, quote, condition } = protection;
    remove.mutate(protection.id, {
      onSuccess: () =>
        notify.undoable("Quitaste la protección.", async () => {
          const again = { id: newContentId(), mode, field: part, quote, ...(condition ? { condition } : {}) };
          await add
            .mutateAsync(again)
            .catch((error: unknown) => notify.error(`No se pudo volver a proteger: ${reasonForPerson(error)}`));
        }),
      onError: (error) => notify.error(`No se pudo quitar la protección: ${reasonForPerson(error)}`),
    });
  };
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm" className="shrink-0 text-xs">
          <Lock aria-hidden />
          <span>
            <span className="max-[420px]:sr-only">Protegido</span> ({protections.length})
          </span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 max-w-[calc(100vw-1.5rem)]">
        <h3 className="m-0 text-sm font-medium">Protegido</h3>
        <p className="m-0 text-xs text-muted-foreground">
          Vale para lo que propone Faro y para las versiones que recuperás. Vos podés seguir escribiendo.
        </p>
        <ul aria-label="Lo que protegiste" className="m-0 grid list-none gap-3 p-0">
          {protections.map((protection) => (
            <li key={protection.id} className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <p className="m-0 text-sm [overflow-wrap:anywhere]">{protectedText(protection)}</p>
                <p className="m-0 text-xs text-muted-foreground">
                  {partName(kind, protection.part)} ·{" "}
                  {protection.mode === "words" ? "palabra por palabra" : "la idea, con otras palabras si hace falta"}
                  {protection.mode === "words" && !timesThere(kind, content, protection)
                    ? " · ya no está en el texto"
                    : ""}
                </p>
              </div>
              <Button
                variant="outline"
                size="xs"
                disabled={remove.isPending}
                aria-label={`Quitar la protección de ${protectedText(protection)}`}
                onClick={() => takeOff(protection)}
              >
                <LockOpen aria-hidden />
                Quitar
              </Button>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

/** Says that the protected words alone take longer than the time the person chose. Nothing is cut for it. */
export function ProtectedTimeNotice({
  protections,
  content,
  limit,
}: {
  protections: readonly Protection[];
  content: RevisionContent;
  limit: TimeLimit;
}) {
  // to the tenth, as `preproduction.py protected` tells it
  const seconds =
    Math.round((10 * protectedWordCount(content, protections, countDialogueWords)) / limit.wordsPerSecond) / 10;
  if (!limit.seconds || seconds <= limit.seconds) return null;
  return (
    <p className="mb-1.5">
      Lo protegido solo ya lleva unos {Math.ceil(seconds)} s y elegiste hasta {limit.seconds} s. Para que entre, quitá
      una protección o elegí más tiempo.
    </p>
  );
}

/** What has to go on being said, over the words that say it now. */
export function MeaningForm({
  saving,
  onSave,
  onCancel,
}: {
  saving: boolean;
  onSave: (condition: string) => void;
  onCancel: () => void;
}) {
  const [condition, setCondition] = useState("");
  return (
    <form
      aria-label="Proteger la idea"
      className="mb-2 grid gap-1.5"
      onSubmit={(event) => {
        event.preventDefault();
        if (condition.trim()) onSave(condition.trim());
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        onCancel();
      }}
    >
      <Label htmlFor="protected-meaning">¿Qué tiene que seguir diciendo?</Label>
      <TextInput
        id="protected-meaning"
        autoFocus
        value={condition}
        maxLength={MAX_CONDITION_LENGTH}
        placeholder="Por ejemplo, que son tres ejemplos"
        onChange={(event) => setCondition(event.target.value)}
      />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" disabled={!condition.trim() || saving}>
          <Lock aria-hidden />
          {saving ? "Protegiendo…" : "Proteger"}
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={onCancel}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}
