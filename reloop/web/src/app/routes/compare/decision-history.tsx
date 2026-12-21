/** Audit trail in the player's coordinate system, in the order received from the server. */
import { Locate } from "lucide-react";
import { describeChoices, type SavedSelection } from "../../../comun/comparison.ts";
import { Button } from "../../../ui/button.tsx";
import { Collapsible } from "../../../ui/collapsible.tsx";

const savedAt = new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeStyle: "short" });

/** Show the author, time, reason and all chosen dimensions, with a shortcut back to the range. */
export function DecisionHistory({
  history,
  open,
  setOpen,
  jump,
  locked,
}: {
  history: SavedSelection[];
  open: boolean;
  locked: boolean;
  setOpen: (open: boolean) => void;
  jump: (start: number, end: number) => void;
}) {
  return (
    <Collapsible label={`Historial (${history.length})`} open={open} onOpenChange={setOpen}>
      <ol className="m-0 max-h-[32svh] list-none divide-y overflow-y-auto p-0 text-sm lg:max-h-[24svh]">
        {history.map((decision) => (
          <li
            key={decision.revision}
            className="flex flex-wrap items-center justify-between gap-2 py-2 [overflow-wrap:anywhere]"
          >
            <div className="grid min-w-0 flex-1 gap-1">
              <span className="text-xs text-muted-foreground">
                Revisión {decision.revision} · {decision.savedBy} ·{" "}
                <time dateTime={decision.savedAt}>{savedAt.format(new Date(decision.savedAt))}</time>
              </span>
              <strong className="font-medium">{describeChoices(decision.choices).join(" · ")}</strong>
              <span className="whitespace-pre-wrap">{decision.reason}</span>
            </div>
            <Button
              disabled={locked}
              variant="outline"
              className="min-h-10 tabular-nums max-sm:w-full"
              onClick={() => jump(decision.start, decision.end)}
            >
              <Locate aria-hidden="true" /> Revisar tramo {decision.start}–{decision.end} s
            </Button>
          </li>
        ))}
      </ol>
    </Collapsible>
  );
}
