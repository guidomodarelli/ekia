/** The status filter over what the view covers: Todos · Sin estado · Revisar · Hacer de nuevo · Rechazado · Aprobado. */
import { For } from "solid-js";
import type { JSX } from "@solidjs/web";
import type { LibraryVideo } from "../../api/queries/library.ts";
import { STATUSES, STATUS_FILTERS, statusCounts, type StatusFilter } from "./library-model.ts";
import styles from "./library.module.css";

/** The dot's color of a filter: gray for «Sin estado», the status's own for the rest. */
const dotColor = (filter: StatusFilter) =>
  filter === "sin" ? "#9d9caa" : STATUSES.find((status) => status.value === filter)?.color;

/**
 * The filter's buttons, each with its count.
 *
 * @param props the view's videos, the current filter and what choosing one does.
 * @returns the group of buttons.
 */
export function StatusFilters(props: {
  scope: readonly LibraryVideo[];
  current: StatusFilter;
  onChoose: (filter: StatusFilter) => void;
}): JSX.Element {
  const counts = () => statusCounts(props.scope);
  return (
    <div class={styles.filters} role="group" aria-label="Filtrar por estado">
      <For each={STATUS_FILTERS}>
        {(filter) => (
          <button
            type="button"
            class={styles.filter}
            aria-pressed={props.current === filter.value ? "true" : "false"}
            onClick={() => props.onChoose(filter.value)}
          >
            {filter.value ? <i class={styles.filterDot} style={{ background: dotColor(filter.value) }} /> : null}
            {filter.label}
            <span class={styles.filterCount}>{counts()[filter.value]}</span>
          </button>
        )}
      </For>
    </div>
  );
}
