/**
 * The tools rail: pinned comment, rectangle, circle, arrow, pencil and text, the two drawing colors, undo, clear the
 * drawing and pin, and the keyboard help. A column on the computer, a row under the video on the phone.
 */
import { For } from "solid-js";
import type { JSX } from "@solidjs/web";
import { useCoach } from "../help/coach.tsx";
import type { DrawingTool } from "../model/shortcuts.ts";
import { DRAW_COLORS, useReview } from "../state/review-context.ts";
import styles from "./drawing.module.css";
import { ariaFlag } from "../model/aria.ts";

/** The first-time tip about drawing, marked as seen when the person takes a tool. */
export const TOOLS_TIP_KEY = "felia_tip_tools";

const TOOLS: readonly { tool: DrawingTool; key: string; label: string; icon: JSX.Element }[] = [
  {
    tool: "pin",
    key: "C",
    label: "Comentario anclado (C)",
    icon: (
      <>
        <path d="M12 21s-6-5.6-6-11a6 6 0 0 1 12 0c0 5.4-6 11-6 11z" />
        <circle cx="12" cy="10" r="2.2" />
      </>
    ),
  },
  { tool: "rect", key: "R", label: "Rectángulo (R)", icon: <rect x="4" y="6" width="16" height="12" rx="1.5" /> },
  { tool: "ellipse", key: "O", label: "Círculo (O)", icon: <ellipse cx="12" cy="12" rx="8.5" ry="6.5" /> },
  { tool: "arrow", key: "F", label: "Flecha (F)", icon: <path d="M5 19 19 5M9 5h10v10" /> },
  { tool: "pen", key: "P", label: "Lápiz (P)", icon: <path d="M4 20h4L19 9l-4-4L4 16z" /> },
  { tool: "text", key: "T", label: "Texto (T)", icon: <path d="M5 6h14M12 6v13" /> },
];

const RailIcon = (props: { children: JSX.Element }): JSX.Element => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.9"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    {props.children}
  </svg>
);

/**
 * Takes a tool (or lets it go) and marks the drawing tip as seen.
 *
 * @param review the page's state.
 * @param coach the page's tips.
 * @param tool the tool, or `null` to let go.
 */
export function takeTool(
  review: ReturnType<typeof useReview>,
  coach: ReturnType<typeof useCoach>,
  tool: DrawingTool | null,
): void {
  if (tool) coach.markSeen(TOOLS_TIP_KEY);
  review.chooseTool(review.tool() === tool ? null : tool);
}

/**
 * The rail.
 *
 * @param props how to open the keyboard help, and a ref for the first-time tip that points at it.
 * @returns the rail.
 */
export function ToolRail(props: { onHelp: () => void; ref?: (element: HTMLElement) => void }): JSX.Element {
  const review = useReview();
  const coach = useCoach();

  return (
    <nav class={styles.rail} aria-label="Herramientas" ref={props.ref}>
      <For each={TOOLS}>
        {(item) => (
          <button
            type="button"
            class={[styles.railButton, { [styles.railOn ?? ""]: review.tool() === item.tool }]}
            aria-label={item.label}
            aria-pressed={ariaFlag(review.tool() === item.tool)}
            data-tip={item.label}
            onClick={() => takeTool(review, coach, item.tool)}
          >
            <RailIcon>{item.icon}</RailIcon>
            <span class={styles.railKey} aria-hidden="true">
              {item.key}
            </span>
          </button>
        )}
      </For>
      <span class={styles.railSeparator} />
      <For each={DRAW_COLORS}>
        {(swatch) => (
          <button
            type="button"
            class={[styles.swatch, { [styles.swatchOn ?? ""]: review.drawColor() === swatch.color }]}
            style={{ background: swatch.color }}
            title={swatch.name}
            aria-label={`Dibujar en ${swatch.name.toLowerCase()}`}
            aria-pressed={ariaFlag(review.drawColor() === swatch.color)}
            onClick={() => review.setDrawColor(swatch.color)}
          />
        )}
      </For>
      <span class={styles.railSeparator} />
      <button
        type="button"
        class={styles.railButton}
        aria-label="Deshacer (⌘Z)"
        data-tip="Deshacer (⌘Z)"
        onClick={() => undoDraft(review)}
      >
        <RailIcon>
          <path d="M9 14 4 9l5-5" />
          <path d="M4 9h10a6 6 0 0 1 0 12h-3" />
        </RailIcon>
      </button>
      <button
        type="button"
        class={styles.railButton}
        aria-label="Borrar dibujo y ancla"
        data-tip="Borrar dibujo y ancla"
        onClick={() => review.setDraft((draft) => ({ ...draft, draw: [], pin: null }))}
      >
        <RailIcon>
          <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />
        </RailIcon>
      </button>
      <button
        type="button"
        class={`${styles.railButton} ${styles.railHelp}`}
        aria-label="Atajos de teclado (?)"
        data-tip="Atajos de teclado (?)"
        onClick={() => props.onHelp()}
      >
        ?
      </button>
    </nav>
  );
}

/**
 * Undoes the last stroke of the comment being written, or its pin when there are no strokes (⌘Z and the rail).
 *
 * @param review the page's state.
 */
export function undoDraft(review: ReturnType<typeof useReview>): void {
  if (review.draft.draw.length) review.setDraft((draft) => void draft.draw.pop());
  else review.setDraft((draft) => void (draft.pin = null));
}
