/**
 * What a piece says, on mouse hover: over a line of the sheet, a block of a strip or a builder chip, a dark tip
 * follows the pointer with each piece's id, kind, where it is in the raw video and its text. Elements say what they
 * show with {@link tipFor}; the page renders {@link PieceTooltipHost} once.
 */
import { For, Show, createSignal, onSettled } from "solid-js";
import type { JSX } from "@solidjs/web";
import { PIECE_TYPE_NAMES, mmss, type Piece } from "./scale-model.ts";
import styles from "./piece-tooltip.module.css";

/** The pieces each element shows on hover (an element that leaves the page is forgotten with it). */
const piecesByElement = new WeakMap<Element, () => readonly Piece[]>();

/**
 * Makes an element show `pieces` on hover.
 *
 * @param pieces what it shows (read when the pointer arrives).
 * @returns the `ref` for the element.
 */
export const tipFor =
  (pieces: () => readonly Piece[]) =>
  (element: Element): void => {
    piecesByElement.set(element, pieces);
  };

/** The element under the pointer that shows pieces (itself or an ancestor). */
function ownerOf(target: EventTarget | null): Element | null {
  let element = target instanceof Element ? target : null;
  while (element && !piecesByElement.has(element)) element = element.parentElement;
  return element;
}

/** Where a piece is, after its kind. */
function whereOf(piece: Piece): string {
  if (piece.donde) return ` · ${piece.donde}`;
  if (piece.t) return ` · ${mmss(piece.t[0])}–${mmss(piece.t[1])} del crudo`;
  if (piece.falta) return piece.grabada ? " · grabada, sin editar" : " · falta";
  return "";
}

/**
 * The tip.
 *
 * @returns the floating tip.
 */
export function PieceTooltipHost(): JSX.Element {
  const [shown, setShown] = createSignal<readonly Piece[] | null>(null);
  const [place, setPlace] = createSignal({ left: 0, top: 0 });
  let tipElement: HTMLDivElement | undefined;

  const onOver = (event: MouseEvent) => {
    const owner = ownerOf(event.target);
    if (!owner || document.body.dataset["dragging"] !== undefined) return setShown(null);
    const pieces = piecesByElement.get(owner)?.() ?? [];
    setShown(pieces.length ? pieces : null);
  };
  const onMove = (event: MouseEvent) => {
    if (!shown() || !tipElement) return;
    const width = tipElement.offsetWidth,
      height = tipElement.offsetHeight;
    setPlace({
      left: Math.min(innerWidth - width - 12, event.clientX + 14),
      top: event.clientY + 18 + height > innerHeight ? event.clientY - height - 12 : event.clientY + 18,
    });
  };
  const hide = () => setShown(null);
  onSettled(() => {
    document.addEventListener("mouseover", onOver);
    document.addEventListener("mousemove", onMove);
    addEventListener("scroll", hide, { passive: true });
    return () => {
      document.removeEventListener("mouseover", onOver);
      document.removeEventListener("mousemove", onMove);
      removeEventListener("scroll", hide);
    };
  });

  return (
    <div
      ref={(element) => (tipElement = element)}
      class={styles.tip}
      data-on={shown() ? "" : undefined}
      style={{ left: `${place().left}px`, top: `${place().top}px` }}
      aria-hidden="true"
    >
      <Show when={shown()}>
        {(pieces) => (
          <For each={pieces()}>
            {(piece) => (
              <div class={styles.piece}>
                <div class={styles.head}>
                  {piece.id} · {PIECE_TYPE_NAMES[piece.tipo]}
                  {whereOf(piece)}
                </div>
                <div>{piece.texto}</div>
                <Show when={piece.nota}>
                  <div class={styles.note}>{piece.nota}</div>
                </Show>
              </div>
            )}
          </For>
        )}
      </Show>
    </div>
  );
}
