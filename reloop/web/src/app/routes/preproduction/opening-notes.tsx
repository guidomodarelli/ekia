/** What the person noticed about an opening: with the voice alone, and what its first image adds. It saves by itself. */
import { useId, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MAX_OPENING_NOTE, type OpeningNoteChange } from "../../../comun/opening-notes.ts";
import { AutoGrowTextarea, Label } from "../../../ui/fields.tsx";
import { notify } from "../../../ui/toaster.tsx";
import { useApi } from "../../api/api-context.tsx";
import { openingNotesKey, openingNotesQuery } from "../../api/queries/opening-notes.ts";
import { ApiErrorNotice, reasonForPerson } from "../../components/api-error-notice.tsx";

const FIELDS = [
  { name: "voice", label: "Qué se entiende con la voz sola" },
  { name: "image", label: "Qué suma la primera imagen" },
] as const;

/** @param props `letter` tells apart the fields of two openings. Mount it again for another `opening`. */
export function OpeningNotes({ scriptId, letter, opening }: { scriptId: string; letter: string; opening: string }) {
  const id = useId();
  const api = useApi();
  const queryClient = useQueryClient();
  const queryKey = openingNotesKey(scriptId);
  const notes = useQuery(openingNotesQuery(api, scriptId));
  const [written, setWritten] = useState<Partial<Record<"voice" | "image", string>>>({});
  const save = useMutation({
    scope: { id: queryKey.join(":") },
    mutationFn: (change: OpeningNoteChange) =>
      api.call(
        api.rpc.api.preproduction.scripts[":id"]["opening-notes"].$put({ param: { id: scriptId }, json: change }),
      ),
    onSuccess: async ({ notes: saved }) => {
      await queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData(queryKey, saved);
    },
    onError: (error) => notify.error(`No se pudo guardar la nota: ${reasonForPerson(error)}`),
  });
  if (notes.isError)
    return (
      <ApiErrorNotice
        title="No se pudieron traer las notas."
        error={notes.error}
        onRetry={() => void notes.refetch()}
      />
    );
  const saved = notes.data?.find((note) => note.opening === opening);
  return (
    <div className="mt-1 grid gap-2 sm:row-span-2 sm:grid-rows-subgrid">
      {FIELDS.map(({ name, label }) => (
        <div key={name} className="grid content-start gap-1">
          <Label htmlFor={`${id}-${name}`} className="text-[13px] font-normal text-muted-foreground">
            {label}
          </Label>
          <AutoGrowTextarea
            id={`${id}-${name}`}
            rows={1}
            className="min-h-9"
            aria-label={`${label}, opción ${letter}`}
            maxLength={MAX_OPENING_NOTE}
            disabled={!notes.data || !opening.trim()}
            value={written[name] ?? saved?.[name] ?? ""}
            onChange={(event) => setWritten({ ...written, [name]: event.currentTarget.value })}
            onBlur={() => {
              const text = written[name];
              if (text !== undefined && text.trim() !== (saved?.[name] ?? "")) save.mutate({ opening, [name]: text });
            }}
          />
        </div>
      ))}
    </div>
  );
}
