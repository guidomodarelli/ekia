/** The name, the star and the notes of a version: what a person writes to find it again. The version never changes. */
import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Star } from "lucide-react";
import type { DocumentHistory } from "../../comun/revisions.ts";
import {
  markWith,
  MAX_VERSION_NAME,
  MAX_VERSION_NOTE,
  type VersionMark,
  type VersionMarkChange,
} from "../../comun/version-marks.ts";
import { Collapsible } from "../../ui/collapsible.tsx";
import { AutoGrowTextarea, TextInput } from "../../ui/fields.tsx";
import { IconToggle } from "../../ui/toggle.tsx";
import { notify } from "../../ui/toaster.tsx";
import { useApi } from "../api/api-context.tsx";
import { reasonForPerson } from "../components/api-error-notice.tsx";
import { historyKeys, type HistoryTarget } from "./history-queries.ts";

interface MarkRequest {
  number: number;
  change: VersionMarkChange;
}

const withMark = (history: DocumentHistory, number: number, mark: VersionMark): DocumentHistory => ({
  ...history,
  revisions: history.revisions.map((revision) => (revision.number === number ? { ...revision, mark } : revision)),
});

/** Changes a mark at once and takes it back when it could not be saved. The changes of a document go one by one. */
export function useChangeMark(target: HistoryTarget) {
  const api = useApi();
  const queryClient = useQueryClient();
  const queryKey = historyKeys.list(target);
  const mutationKey = ["history", "mark", target.kind, target.id];
  const put = (number: number, change: VersionMarkChange) =>
    queryClient.setQueryData<DocumentHistory>(queryKey, (history) => {
      const known = history?.revisions.find((revision) => revision.number === number);
      return history && known ? withMark(history, number, markWith(known.mark, change)) : history;
    });
  return useMutation({
    mutationKey,
    scope: { id: mutationKey.join(":") },
    mutationFn: ({ number, change }: MarkRequest) =>
      api.call(
        api.rpc.api.history[":kind"][":id"][":number"].mark.$put({
          param: { kind: target.kind, id: target.id, number: String(number) },
          json: change,
        }),
      ),
    onMutate: async ({ number, change }) => {
      await queryClient.cancelQueries({ queryKey });
      const before = queryClient
        .getQueryData<DocumentHistory>(queryKey)
        ?.revisions.find((revision) => revision.number === number)?.mark;
      put(number, change);
      return before;
    },
    onError: (error, { number, change }, before) => {
      // only what this change touched goes back
      put(number, {
        ...(change.name === undefined ? {} : { name: before?.name ?? "" }),
        ...(change.note === undefined ? {} : { note: before?.note ?? "" }),
        ...(change.favorite === undefined ? {} : { favorite: before?.favorite ?? false }),
      });
      notify.error(`No se pudo guardar en la V${number}: ${reasonForPerson(error)}`);
    },
    onSettled: () => {
      if (queryClient.isMutating({ mutationKey }) === 1) void queryClient.invalidateQueries({ queryKey });
    },
  });
}

/** @param props `name` with its article: «la V3», «la opción 2». */
export function FavoriteToggle({
  name,
  favorite,
  onChange,
}: {
  name: string;
  favorite: boolean;
  onChange: (favorite: boolean) => void;
}) {
  return (
    <IconToggle
      label={favorite ? `Sacar ${name} de favoritas` : `Marcar ${name} como favorita`}
      icon={<Star aria-hidden="true" className={favorite ? "fill-current" : undefined} />}
      size="sm"
      pressed={favorite}
      onPressedChange={onChange}
    />
  );
}

/** Saved when the person leaves each field, or with Enter in the name. What could not be saved stays written. */
export function VersionNotes({
  number,
  mark,
  onChange,
}: {
  number: number;
  mark: VersionMark | undefined;
  onChange: (change: VersionMarkChange) => Promise<unknown>;
}) {
  const [open, setOpen] = useState(false);
  // Untouched fields follow the query, even when it refreshes after opening.
  const [name, setName] = useState<string>();
  const [note, setNote] = useState<string>();
  const pending = useRef<{ name?: string; note?: string }>({});
  async function save(field: "name" | "note", value: string | undefined) {
    // Tab after Enter can see the optimistic mark before the server confirms it.
    if (value === undefined || pending.current[field] === value) return;
    if (value.trim() !== (mark?.[field] ?? "")) {
      pending.current[field] = value;
      // The mutation reports failures. Leave the text available for a retry.
      const saved = await onChange({ [field]: value }).then(
        () => true,
        () => false,
      );
      if (pending.current[field] !== value) return;
      delete pending.current[field];
      if (!saved) return;
    }
    const clear = field === "name" ? setName : setNote;
    clear((current) => (current === value ? undefined : current));
  }
  const saveName = () => void save("name", name);
  return (
    <Collapsible label={`Nombre y notas de la V${number}`} open={open} onOpenChange={setOpen} className="mt-2">
      <div className="grid max-w-md gap-3 pt-1 pb-2">
        <label className="grid gap-1.5 text-sm">
          Nombre
          <TextInput
            value={name ?? mark?.name ?? ""}
            data-version-mark=""
            maxLength={MAX_VERSION_NAME}
            placeholder="Por ejemplo, «La del ejemplo corto»"
            onChange={(event) => setName(event.target.value)}
            onBlur={saveName}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing) saveName();
            }}
          />
        </label>
        <label className="grid gap-1.5 text-sm">
          Notas
          <AutoGrowTextarea
            value={note ?? mark?.note ?? ""}
            data-version-mark=""
            maxLength={MAX_VERSION_NOTE}
            className="min-h-16"
            onChange={(event) => setNote(event.target.value)}
            onBlur={() => void save("note", note)}
          />
        </label>
      </div>
    </Collapsible>
  );
}
