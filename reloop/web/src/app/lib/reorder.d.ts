/** A list has its own drag type, even when several lists share a screen. */
interface ReorderTarget {
  kind: string;
  axis: "vertical" | "horizontal";
}
interface MoveOptions {
  getIds: () => readonly number[];
  onMove: (from: number, to: number) => void;
}
export function bindReorderItem(
  options: ReorderTarget & { element: HTMLElement; handle?: HTMLElement; id: number },
): () => void;
export function bindReorderList(options: ReorderTarget & MoveOptions): () => void;
export function moveItemBy(options: MoveOptions & { id: number; offset: -1 | 1 }): void;
