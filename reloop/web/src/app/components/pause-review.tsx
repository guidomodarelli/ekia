/**
 * «Pausas» (03/12/2026): every pause `cut.py` measured between two words of the reel, to mark which ones are fine. The
 * video page shows it in its tab and Lite in a panel. On top, the ones that wait for the person (Claude asked, or the
 * measure was not sure and nobody marked them); the rest, folded. Each pause: the words around it, its moment in the
 * reel (to listen to it), its class, how long it was and how long it is now, who decided and why, and «Está bien»,
 * «Respetar» and «Achicar», which save the person's mark at once (and go back if Reloop cannot save it). A pause marked
 * here stays in its place until the panel closes. The marks
 * reach the cut with `reloop.py pauses sync`, which Claude runs before cutting again.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Play } from "lucide-react";
import { useState } from "react";
import { Badge } from "../../ui/badge.tsx";
import { Button } from "../../ui/button.tsx";
import { EmptyState } from "../../ui/empty-state.tsx";
import { Skeleton } from "../../ui/skeleton.tsx";
import { notify } from "../../ui/toaster.tsx";
import { Toggle } from "../../ui/toggle.tsx";
import { useApi } from "../api/api-context.tsx";
import { markPause, videoPausesKey, videoPausesQuery } from "../api/queries/pauses.ts";
import {
  DECISIONS,
  DECISION_LABELS,
  KIND_LABELS,
  LISTEN_MARGIN_SECONDS,
  pauseRows,
  secondsText,
  withPersonMark,
  type PauseDecision,
  type PauseRow,
  type VideoPauses,
} from "../lib/pause-review.ts";
import { ApiErrorNotice, reasonForPerson } from "./api-error-notice.tsx";

/** `M:SS`, the clock of the player. */
const clock = (seconds: number) =>
  `${Math.floor(Math.max(0, seconds) / 60)}:${String(Math.floor(Math.max(0, seconds) % 60)).padStart(2, "0")}`;

/** What a pause row can do: listen to it in the reel and mark it. */
interface RowActions {
  onListen: ((from: number, to: number) => void) | undefined;
  onMark: (id: string, decision: PauseDecision) => void;
}

/**
 * One pause.
 *
 * @param props the row and what it can do.
 * @returns the row.
 */
function PauseItem({ row, onListen, onMark }: { row: PauseRow } & RowActions) {
  const { pause, claude } = row;
  const reasons = [
    ...pause.reasons,
    ...(pause.confidence === "low" ? pause.confidence_reasons.map((reason) => `no está segura: ${reason}`) : []),
  ];
  const decisionText = row.decision ? DECISION_LABELS[row.decision] : "como dice la clase";
  return (
    <li className="border-b py-3 last:border-b-0" data-pause={pause.id}>
      <div className="flex items-start gap-2">
        <p className="m-0 min-w-0 flex-1 text-[15px] leading-snug [overflow-wrap:anywhere]">
          «{pause.before.word}{" "}
          <span className="font-semibold text-primary" aria-label="pausa">
            ‖
          </span>{" "}
          {pause.after.word}»
        </p>
        {pause.reelAt != null && onListen ? (
          <Button
            variant="ghost"
            size="xs"
            className="flex-none tabular-nums"
            aria-label={`Escuchar la pausa en ${clock(pause.reelAt)}`}
            onClick={() =>
              onListen(
                Math.max(0, pause.reelAt! - LISTEN_MARGIN_SECONDS),
                pause.reelAt! + pause.result_duration + LISTEN_MARGIN_SECONDS,
              )
            }
          >
            <Play aria-hidden="true" />
            {clock(pause.reelAt)}
          </Button>
        ) : null}
      </div>
      <p className="m-0 mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
        <Badge variant="secondary">{KIND_LABELS[pause.kind] ?? pause.kind}</Badge>
        <span className="tabular-nums">
          {secondsText(pause.duration)} → quedó en {secondsText(pause.result_duration)}
        </span>
        <span>
          Decidió {row.decidedBy}: {decisionText}
        </span>
      </p>
      {reasons.length ? (
        <p className="m-0 mt-1 text-xs leading-snug text-muted-foreground [overflow-wrap:anywhere]">
          {reasons.join(" · ")}
        </p>
      ) : null}
      {claude?.note ? (
        <p className="m-0 mt-1 border-l-2 border-primary pl-2 text-xs leading-snug [overflow-wrap:anywhere]">
          Claude: {claude.note}
        </p>
      ) : null}
      {pause.reelAt == null && pause.reelNote ? (
        <p className="m-0 mt-1 text-xs text-muted-foreground">No se puede escuchar: {pause.reelNote}</p>
      ) : null}
      <div
        role="group"
        aria-label={`Tu decisión sobre la pausa «${pause.before.word} ‖ ${pause.after.word}»`}
        className="mt-2 flex flex-wrap gap-1.5"
      >
        {DECISIONS.map((decision) => (
          <Toggle
            key={decision}
            variant="outline"
            size="sm"
            pressed={row.person?.decision === decision}
            onPressedChange={(pressed) => {
              if (pressed) onMark(pause.id, decision);
            }}
          >
            {DECISION_LABELS[decision]}
          </Toggle>
        ))}
      </div>
    </li>
  );
}

/**
 * The pauses of a video.
 *
 * @param props the video and, where the page has a player, how to listen to a moment of the reel.
 * @returns the list, or nothing while there are no pauses.
 */
export function PauseReview({ vid, onListen }: { vid: string; onListen?: (from: number, to: number) => void }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const pauses = useQuery(videoPausesQuery(api, vid, true));
  const key = videoPausesKey(vid);
  // a pause marked here stays where it was (pressed) until the panel closes: the row under the finger never jumps,
  // and a wrong tap is fixed right there
  const [markedHere, setMarkedHere] = useState<ReadonlySet<string>>(new Set());

  const mark = useMutation({
    mutationKey: ["pauses", vid, "mark"],
    mutationFn: ({ id, decision }: { id: string; decision: PauseDecision }) => markPause(api, vid, id, decision),
    onMutate: async ({ id, decision }) => {
      await queryClient.cancelQueries({ queryKey: key });
      const before = queryClient.getQueryData<VideoPauses | null>(key);
      if (before) queryClient.setQueryData(key, withPersonMark(before, id, decision));
      return { before };
    },
    onError: (markError, _variables, context) => {
      console.error(`pause-review:mark POST /api/pauses/${vid}/mark falló`, markError);
      if (context?.before) queryClient.setQueryData(key, context.before);
      notify.error(`No se guardó la marca de la pausa. ${reasonForPerson(markError)}`);
    },
    onSuccess: (saved) => queryClient.setQueryData(key, saved),
  });

  if (pauses.isPending)
    return (
      <div className="flex flex-col gap-3 py-3" aria-busy="true">
        <Skeleton className="h-4 w-2/3" />
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-16 w-full" />
      </div>
    );
  if (pauses.isError)
    return (
      <ApiErrorNotice
        title="No se pudieron leer las pausas."
        error={pauses.error}
        onRetry={() => void pauses.refetch()}
      />
    );
  if (!pauses.data) return null;

  const { rows, waiting, resolved } = pauseRows(pauses.data);
  const toDecide = rows.filter((row) => row.waitsForPerson || markedHere.has(row.pause.id));
  const decided = rows.filter((row) => !row.waitsForPerson && !markedHere.has(row.pause.id));
  const actions: RowActions = {
    onListen,
    onMark: (id, decision) => {
      setMarkedHere((before) => new Set(before).add(id));
      mark.mutate({ id, decision });
    },
  };
  const total = waiting.length + resolved.length;
  if (!total) return <EmptyState title="El corte no encontró pausas entre palabras." />;

  return (
    <div className="flex flex-col py-2">
      <p className="m-0 text-sm text-muted-foreground">
        {total} pausa{total === 1 ? "" : "s"} entre palabras.{" "}
        {waiting.length
          ? `${waiting.length} espera${waiting.length === 1 ? "" : "n"} tu decisión.`
          : "Ninguna espera tu decisión."}{" "}
        Lo que marques se aplica al volver a cortar.
      </p>
      {toDecide.length ? (
        <section aria-label="Para decidir" className="mt-3">
          <h3 className="m-0 display-title text-lg">Para decidir</h3>
          <ul className="m-0 list-none p-0">
            {toDecide.map((row) => (
              <PauseItem key={row.pause.id} row={row} {...actions} />
            ))}
          </ul>
        </section>
      ) : null}
      {decided.length ? (
        <details className="mt-3" open={!toDecide.length}>
          <summary className="w-fit cursor-pointer text-sm select-none hover:text-foreground">
            Resueltas ({decided.length})
          </summary>
          <ul className="m-0 list-none p-0">
            {decided.map((row) => (
              <PauseItem key={row.pause.id} row={row} {...actions} />
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}

/**
 * How many pauses of a video wait for the person (for the tab's badge), or null when it has no pauses.
 *
 * @param vid the video.
 * @param hasPauses the meta's `hasPauses` (without it, nothing is asked).
 * @returns the count.
 */
export function useWaitingPauses(vid: string, hasPauses: boolean): number | null {
  const pauses = useQuery(videoPausesQuery(useApi(), vid, hasPauses));
  return pauses.data ? pauseRows(pauses.data).waiting.length : null;
}
