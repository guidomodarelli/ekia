/** The status filter over what the view covers: Todos · Sin estado · Revisar · Hacer de nuevo · Rechazado · Aprobado. */
import { cn } from "cn";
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
          <button
            key={filter.value}
            type="button"
            aria-pressed={pressed}
            onClick={() => onChoose(filter.value)}
            className={cn(
              "inline-flex min-h-8 cursor-pointer items-center gap-[7px] rounded-full border px-3 text-[13px] font-medium",
              pressed
                ? "border-brand bg-brand text-white"
                : "border-line bg-white text-ink-soft hover:border-ink hover:text-ink",
            )}
          >
            {filter.value ? (
              <StatusDot tone={filter.value === "sin" ? "none" : filter.value} className="size-[9px]" />
            ) : null}
            {filter.label}
            <span className={cn("text-[11px]", pressed ? "text-white/75" : "text-ink-mute")}>
              {counts[filter.value]}
            </span>
          </button>
        );
      })}
    </div>
  );
}
