/**
 * The tools rail: pinned comment, rectangle, circle, arrow, pencil and text, the two drawing colors, undo, clear the
 * drawing and pin, and the keyboard help. A column beside the video while the page's stage (`@container/stage`, in
 * video-page.tsx) is at least 28rem wide, so both fit without shrinking the video; a row under it otherwise (a narrow
 * phone).
 */
import type { ReactNode, Ref } from "react";
import { IconButton } from "../../../../ui/button.tsx";
import { Separator } from "../../../../ui/feedback.tsx";
import { IconToggle } from "../../../../ui/toggle.tsx";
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

/** A thin line between the rail's groups: across the row under the video, under the column beside it. */
function RailSeparator() {
  return (
    <>
      <Separator orientation="vertical" className="mx-0.5 @md/stage:hidden" />
      <Separator className="my-0.5 hidden @md/stage:block" />
    </>
  );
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
  // the label goes to the right of the column beside the video (the tooltip moves when it would leave the screen)
  const tooltipSide = "right";

  return (
    <nav
      ref={ref}
      aria-label="Herramientas"
      className="flex flex-wrap items-center gap-1.5 @md/stage:flex-col @md/stage:flex-nowrap @md/stage:pt-0.5"
    >
      {TOOLS.map((item) => (
        <IconToggle
          key={item.tool}
          variant="outline"
          size="lg"
          label={item.label}
          tooltipSide={tooltipSide}
          pressed={tool === item.tool}
          onPressedChange={() => takeTool(review, coach, item.tool)}
          className="relative"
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
        <IconToggle
          key={swatch.color}
          size="lg"
          label={`Dibujar en ${swatch.name.toLowerCase()}`}
          tooltipSide={tooltipSide}
          pressed={drawColor === swatch.color}
          onPressedChange={() => review.setDrawColor(swatch.color)}
          // the drawing's color is data (it is saved in the stroke and painted over the video)
          icon={<span className="block size-5 rounded-full" style={{ background: swatch.color }} />}
        />
      ))}
      <RailSeparator />
      <IconButton
        variant="outline"
        size="icon-lg"
        label="Deshacer (⌘Z)"
        tooltipSide={tooltipSide}
        onClick={() => undoDraft(review)}
        icon={
          <RailIcon>
            <path d="M9 14 4 9l5-5" />
            <path d="M4 9h10a6 6 0 0 1 0 12h-3" />
          </RailIcon>
        }
      />
      <IconButton
        variant="outline"
        size="icon-lg"
        label="Borrar dibujo y ancla"
        tooltipSide={tooltipSide}
        onClick={() => review.updateDraft({ draw: [], pin: null })}
        icon={
          <RailIcon>
            <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />
          </RailIcon>
        }
      />
      <IconButton
        variant="outline"
        size="icon-lg"
        label="Atajos de teclado (?)"
        tooltipSide={tooltipSide}
        onClick={onHelp}
        icon="?"
      />
    </nav>
  );
}
