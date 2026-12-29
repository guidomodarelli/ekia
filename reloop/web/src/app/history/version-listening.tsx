/** «Escuchar y comparar» inside the versions of a script: two versions, or the options Faro left, with the same voice. */
import { useState } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import type { NumberedCandidate, RevisionContent } from "../../comun/revisions.ts";
import { Collapsible } from "../../ui/collapsible.tsx";
import { Skeleton } from "../../ui/skeleton.tsx";
import { useApi } from "../api/api-context.tsx";
import { scriptListQuery } from "../api/queries/scripts.ts";
import { ApiErrorNotice } from "../components/api-error-notice.tsx";
import { ListeningComparison } from "../listening/listening-comparison.tsx";
import { versionSide } from "../listening/listening-side.ts";
import { DEFAULT_SPEECH_RATE } from "../routes/preproduction/script-text.ts";
import { isShortText } from "../../server/storage/short-text.ts";
import { optionTitle } from "./history-model.ts";
import { candidateQuery, type HistoryTarget } from "./history-queries.ts";

export interface VersionToHear {
  id: string;
  name: string;
  content: RevisionContent;
}

const NO_OPTIONS: readonly NumberedCandidate[] = [];

/** @param props the `versions` that are open and the `options` of an answer, which are asked for when it unfolds. */
export function VersionListening({
  target,
  versions,
  options = NO_OPTIONS,
  first,
}: {
  target: HistoryTarget;
  versions: readonly VersionToHear[];
  options?: readonly NumberedCandidate[];
  first: readonly [string, string];
}) {
  const [open, setOpen] = useState(false);
  // an idea is not said, and neither is a script of only text
  if (target.kind !== "scripts" || versions.every(({ content }) => isShortText(String(content.forma ?? ""))))
    return null;
  return (
    <Collapsible className="mt-3" label="Escuchar y comparar" open={open} onOpenChange={setOpen}>
      <OpenListening target={target} versions={versions} options={options} first={first} />
    </Collapsible>
  );
}

function OpenListening({
  target,
  versions,
  options,
  first,
}: {
  target: HistoryTarget;
  versions: readonly VersionToHear[];
  options: readonly NumberedCandidate[];
  first: readonly [string, string];
}) {
  const api = useApi();
  const scripts = useQuery(scriptListQuery(api));
  const candidates = useQueries({ queries: options.map(({ id }) => candidateQuery(api, target, id)) });
  const failed = candidates.find(({ isError }) => isError);
  if (failed)
    return (
      <ApiErrorNotice
        title="No se pudieron traer las opciones."
        error={failed.error}
        onRetry={() => void failed.refetch()}
      />
    );
  if (scripts.isPending || candidates.some(({ data }) => !data))
    return (
      <div aria-busy="true" aria-label="Cargando los textos para escuchar" className="grid gap-3 pt-2">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-16 w-full" />
      </div>
    );
  const measured = scripts.data?.ritmo?.valor || scripts.data?.ritmoPorDefecto || DEFAULT_SPEECH_RATE;
  const pace = Number(versions[0]?.content.ritmo) || measured;
  const sides = [
    ...versions.map(({ id, name, content }) => versionSide(id, name, content, pace)),
    ...options.map((option, index) =>
      versionSide(option.id, optionTitle(option), candidates[index]!.data!.content, pace),
    ),
  ];
  return (
    <div className="pt-2 pb-6">
      <ListeningComparison sides={sides} first={first} pace={pace} whole scriptId={target.id} />
    </div>
  );
}
