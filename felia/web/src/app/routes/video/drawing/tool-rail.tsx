/**
 * The tools rail: pinned comment, rectangle, circle, arrow, pencil and text, the two drawing colors, undo, clear the
 * drawing and pin, and the keyboard help. A column on the computer, a row under the video on the phone.
 */
import type { ReactNode, Ref } from "react";
import { cn } from "cn";
import { IconButton } from "../../../../ui/button.tsx";
import type { Coach } from "../help/coach.tsx";
import { useCoach } from "../help/coach.tsx";
import type { DrawingTool } from "../model/shortcuts.ts";
import { DRAW_COLORS, type Review } from "../state/review.ts";
import { useReview, useReviewValue } from "../state/review-context.tsx";

/** The first-time tip about drawing, marked as seen when the person takes a tool. */
export const TOOLS_TIP_KEY = "tip_tools_seen";

const TOOLS: readonly { tool: DrawingTool; key: string; label: string; icon: ReactNode }[] = [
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

/** The rail's square buttons: white with Felia's line, black while the tool is in hand. */
const RAIL_BUTTON =
  "relative size-10 rounded-[10px] border-line bg-white text-ink hover:border-ink hover:bg-white aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:text-paper [&_svg]:size-[19px]";

function RailIcon({ children }: { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

/** A thin line between the rail's groups. */
function RailSeparator() {
  return <span className="mx-0.5 h-[26px] w-px bg-line lg:mx-0 lg:my-0.5 lg:h-px lg:w-[26px]" />;
}

/**
 * Takes a tool (or lets it go) and marks the drawing tip as seen.
 *
 * @param review the page's state.
 * @param coach the page's tips.
 * @param tool the tool, or `null` to let go.
 */
export function takeTool(review: Review, coach: Coach, tool: DrawingTool | null): void {
  if (tool) coach.markSeen(TOOLS_TIP_KEY);
  review.chooseTool(review.state().tool === tool ? null : tool);
}

/**
 * Undoes the last stroke of the comment being written, or its pin when there are no strokes (⌘Z and the rail).
 *
 * @param review the page's state.
 */
export function undoDraft(review: Review): void {
  if (review.state().draft.draw.length) review.updateDraft((draft) => ({ draw: draft.draw.slice(0, -1) }));
  else review.updateDraft({ pin: null });
}

/**
 * The rail.
 *
 * @param props how to open the keyboard help, and a ref for the first-time tip that points at it.
 * @returns the rail.
 */
export function ToolRail({ onHelp, ref }: { onHelp: () => void; ref?: Ref<HTMLElement> }) {
  const review = useReview();
  const coach = useCoach();
  const tool = useReviewValue((state) => state.tool);
  const drawColor = useReviewValue((state) => state.drawColor);
  // the label goes to the right of the column on the computer (the tooltip moves when it would leave the screen)
  const tooltipSide = "right";

  return (
    <nav
      ref={ref}
      aria-label="Herramientas"
      className="flex flex-wrap items-center gap-1.5 lg:flex-col lg:flex-nowrap lg:pt-0.5"
    >
      {TOOLS.map((item) => (
        <IconButton
          key={item.tool}
          variant="secondary"
          label={item.label}
          tooltipSide={tooltipSide}
          aria-pressed={tool === item.tool}
          className={RAIL_BUTTON}
          onClick={() => takeTool(review, coach, item.tool)}
          icon={
            <>
              <RailIcon>{item.icon}</RailIcon>
              <span className="absolute right-[3px] bottom-0.5 text-[8px] font-semibold opacity-55">{item.key}</span>
            </>
          }
        />
      ))}
      <RailSeparator />
      {DRAW_COLORS.map((swatch) => (
        <button
          key={swatch.color}
          type="button"
          title={swatch.name}
          aria-label={`Dibujar en ${swatch.name.toLowerCase()}`}
          aria-pressed={drawColor === swatch.color}
          style={{ background: swatch.color }}
          className={cn(
            "size-6 cursor-pointer rounded-full border-2 border-solid border-white p-0 shadow-[0_0_0_1px_var(--line)] transition-transform duration-100 hover:scale-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand motion-reduce:transition-none",
            drawColor === swatch.color && "shadow-[0_0_0_2px_var(--ink)]",
          )}
          onClick={() => review.setDrawColor(swatch.color)}
        />
      ))}
      <RailSeparator />
      <IconButton
        variant="secondary"
        label="Deshacer (⌘Z)"
        tooltipSide={tooltipSide}
        className={RAIL_BUTTON}
        onClick={() => undoDraft(review)}
        icon={
          <RailIcon>
            <path d="M9 14 4 9l5-5" />
            <path d="M4 9h10a6 6 0 0 1 0 12h-3" />
          </RailIcon>
        }
      />
      <IconButton
        variant="secondary"
        label="Borrar dibujo y ancla"
        tooltipSide={tooltipSide}
        className={RAIL_BUTTON}
        onClick={() => review.updateDraft({ draw: [], pin: null })}
        icon={
          <RailIcon>
            <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />
          </RailIcon>
        }
      />
      <IconButton
        variant="secondary"
        label="Atajos de teclado (?)"
        tooltipSide={tooltipSide}
        className={cn(RAIL_BUTTON, "text-[15px] font-semibold")}
        onClick={onHelp}
        icon="?"
      />
    </nav>
  );
}
