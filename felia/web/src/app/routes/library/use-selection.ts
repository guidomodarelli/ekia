/**
 * The library's selection: the videos chosen for a bulk action, in the order they were chosen, plus the last one
 * clicked (the start of a Shift range) and the list's cursor (↑↓).
 */
import { useState } from "react";

/** The selection and what changes it. */
export interface Selection {
  /** The chosen videos, in the order they were chosen. */
  ids: string[];
  has(vid: string): boolean;
  size: number;
  /** The list's cursor (where ↑↓ move from), or null. */
  cursor: string | null;
  /**
   * Adds or removes one video, or with `range` adds everything between the last one clicked and this one.
   *
   * @param vid the video.
   * @param options `range`: Shift; `order`: the videos in the order they are on the page.
   */
  toggle(vid: string, options?: { range?: boolean; order?: readonly string[] }): void;
  /** Leaves only this video chosen. */
  selectOnly(vid: string): void;
  /** Chooses exactly these (a Shift range in the list), keeping where the range started. */
  selectRange(from: string, to: string, order: readonly string[], keep?: boolean): void;
  /** The start of a Shift range: the last one clicked, if it is still on the page. */
  anchor(order: readonly string[]): string | null;
  setCursor(vid: string | null): void;
  clear(): void;
  /** Drops the chosen videos that are no longer in the library (deleted, moved out by someone else). */
  keepOnly(existing: ReadonlySet<string>): void;
}

/** What the selection keeps between renders. */
interface SelectionState {
  chosen: string[];
  cursor: string | null;
  lastClicked: string | null;
}

const EMPTY_SELECTION: SelectionState = { chosen: [], cursor: null, lastClicked: null };

/** The videos from one to the other (both included), in the page's order; just `to` if either is not there. */
function between(from: string, to: string, order: readonly string[]): string[] {
  const start = order.indexOf(from);
  const end = order.indexOf(to);
  return start < 0 || end < 0 ? [to] : order.slice(Math.min(start, end), Math.max(start, end) + 1);
}

/** `list` with the ones of `added` it does not have yet, at the end. */
const withAdded = (list: readonly string[], added: readonly string[]): string[] => [
  ...list,
  ...added.filter((item) => !list.includes(item)),
];

/**
 * The page's selection, empty at first.
 *
 * @returns the {@link Selection}.
 */
export function useSelection(): Selection {
  const [state, setState] = useState<SelectionState>(EMPTY_SELECTION);
  return {
    ids: state.chosen,
    has: (vid) => state.chosen.includes(vid),
    size: state.chosen.length,
    cursor: state.cursor,
    toggle(vid, { range = false, order = [] } = {}) {
      setState((current) => {
        const { lastClicked } = current;
        const chosen =
          range && lastClicked && order.includes(lastClicked) && order.includes(vid)
            ? withAdded(current.chosen, between(lastClicked, vid, order))
            : current.chosen.includes(vid)
              ? current.chosen.filter((item) => item !== vid)
              : [...current.chosen, vid];
        return { ...current, chosen, lastClicked: vid };
      });
    },
    selectOnly(vid) {
      setState({ chosen: [vid], cursor: vid, lastClicked: vid });
    },
    selectRange(from, to, order, keep = false) {
      setState((current) => {
        const added = between(from, to, order);
        return { ...current, chosen: keep ? withAdded(current.chosen, added) : added, lastClicked: from };
      });
    },
    anchor: (order) => (state.lastClicked && order.includes(state.lastClicked) ? state.lastClicked : null),
    setCursor(vid) {
      setState((current) => ({ ...current, cursor: vid }));
    },
    clear() {
      setState((current) => (current.chosen.length ? { ...current, chosen: [] } : current));
    },
    keepOnly(existing) {
      setState((current) =>
        current.chosen.some((vid) => !existing.has(vid))
          ? { ...current, chosen: current.chosen.filter((vid) => existing.has(vid)) }
          : current,
      );
    },
  };
}
