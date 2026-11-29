/**
 * The review status, the same everywhere (the library, the video, Lite, the Estudio, Contenido a escala): a dot, or a
 * chip with its name, on ReUI's badge and the `--status-*` tokens of `theme.css`. The page says the name (the Estudio
 * calls `rejected` «Descartado»); the color comes from the tone.
 */
import type { ReactNode } from "react";
import { cn } from "cn";
import { Badge } from "./reui/badge.tsx";

/** The status's color: the four review statuses, none, and «Claude trabajando». */
export type StatusTone = "review" | "redo" | "rejected" | "approved" | "none" | "working";

const DOT: Record<StatusTone, string> = {
  review: "bg-status-review",
  redo: "bg-status-redo",
  rejected: "bg-status-rejected",
  approved: "bg-status-approved",
  none: "bg-status-none",
  working: "bg-warning",
};

const CHIP: Record<StatusTone, string> = {
  review: "bg-status-review-soft text-status-review-foreground",
  redo: "bg-status-redo-soft text-status-redo-foreground",
  rejected: "bg-status-rejected-soft text-status-rejected-foreground",
  approved: "bg-status-approved-soft text-status-approved-foreground",
  none: "bg-line-soft text-ink-soft",
  working: "bg-status-redo-soft text-status-redo-foreground",
};

/**
 * The status's dot (decorative: say the status in text next to it, or pass `label`).
 *
 * @param props the tone and, when the dot is alone, its `label` for screen readers.
 * @returns the dot.
 */
export function StatusDot({ tone, label, className }: { tone: StatusTone; label?: string; className?: string }) {
  return (
    <i
      className={cn("inline-block size-2 shrink-0 rounded-full", DOT[tone], className)}
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
      data-status-tone={tone}
    />
  );
}

/**
 * The status's chip: its name on its soft color.
 *
 * @param props the tone and the name.
 * @returns the chip.
 */
export function StatusBadge({
  tone,
  children,
  className,
}: {
  tone: StatusTone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Badge
      variant="secondary"
      data-status-tone={tone}
      className={cn("h-5 rounded-full px-2 text-[11px] font-semibold", CHIP[tone], className)}
    >
      {children}
    </Badge>
  );
}
