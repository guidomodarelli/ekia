/** The status filter over what the view covers: Todos · Sin estado · Revisar · Hacer de nuevo · Rechazado · Aprobado. */
import { cn } from "cn";
import { Button } from "../../../ui/button.tsx";
import { StatusDot } from "../../../ui/status.tsx";
import type { LibraryVideo } from "../../api/queries/library.ts";
import { STATUS_FILTERS, statusCounts, type StatusFilter } from "./library-model.ts";

/**
 * The filter's buttons, each with its count (pressed: the current one).
 *
 * @param props the view's videos, the current filter and what choosing one does.
 * @returns the group of buttons.
 */
export function StatusFilters({
  scope,
  current,
  onChoose,
}: {
  scope: readonly LibraryVideo[];
  current: StatusFilter;
  onChoose: (filter: StatusFilter) => void;
}) {
  const counts = statusCounts(scope);
  return (
    <div className="mt-5.5 flex flex-wrap gap-1.5" role="group" aria-label="Filtrar por estado">
      {STATUS_FILTERS.map((filter) => {
        const pressed = current === filter.value;
        return (
          <Button
            key={filter.value}
            variant={pressed ? "default" : "outline"}
            size="sm"
            aria-pressed={pressed}
            onClick={() => onChoose(filter.value)}
          >
            {filter.value ? <StatusDot tone={filter.value === "sin" ? "none" : filter.value} /> : null}
            {filter.label}
            <span className={cn("tabular-nums", pressed ? "text-primary-foreground/75" : "text-muted-foreground")}>
              {counts[filter.value]}
            </span>
          </Button>
        );
      })}
    </div>
  );
}
