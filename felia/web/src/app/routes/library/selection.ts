/**
 * The library's selection: the videos chosen for a bulk action, in the order they were chosen, plus the last one
 * clicked (the start of a Shift range) and the list's cursor (↑↓).
 */
import { createSignal } from "solid-js";

/** The selection and what changes it. */
export interface Selection {
  /** The chosen videos, in the order they were chosen. */
  ids(): string[];
  has(vid: string): boolean;
  size(): number;
  /** The list's cursor (where ↑↓ move from), or null. */
  cursor(): string | null;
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

/** The videos from one to the other (both included), in the page's order; just `to` if either is not there. */
function between(from: string, to: string, order: readonly string[]): string[] {
  const start = order.indexOf(from),
    end = order.indexOf(to);
  return start < 0 || end < 0 ? [to] : order.slice(Math.min(start, end), Math.max(start, end) + 1);
}

/**
 * Creates an empty selection.
 *
 * @returns the {@link Selection}.
 */
export function createSelection(): Selection {
  const [chosen, setChosen] = createSignal<string[]>([]);
  const [cursor, setCursor] = createSignal<string | null>(null);
  let lastClicked: string | null = null;
  return {
    ids: () => chosen(),
    has: (vid) => chosen().includes(vid),
    size: () => chosen().length,
    cursor: () => cursor(),
    toggle(vid, { range = false, order = [] } = {}) {
      if (range && lastClicked && order.includes(lastClicked) && order.includes(vid)) {
        const added = between(lastClicked, vid, order);
        setChosen((list) => [...list, ...added.filter((item) => !list.includes(item))]);
      } else setChosen((list) => (list.includes(vid) ? list.filter((item) => item !== vid) : [...list, vid]));
      lastClicked = vid;
    },
    selectOnly(vid) {
      setChosen([vid]);
      lastClicked = vid;
      setCursor(vid);
    },
    selectRange(from, to, order, keep = false) {
      const added = between(from, to, order);
      setChosen((list) => (keep ? [...list, ...added.filter((item) => !list.includes(item))] : added));
      lastClicked = from;
    },
    anchor: (order) => (lastClicked && order.includes(lastClicked) ? lastClicked : null),
    setCursor,
    clear() {
      setChosen([]);
    },
    keepOnly(existing) {
      setChosen((list) => (list.some((vid) => !existing.has(vid)) ? list.filter((vid) => existing.has(vid)) : list));
    },
  };
}
