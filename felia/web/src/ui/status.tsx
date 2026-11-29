/**
 * The review status, the same everywhere (the library, the video, Lite, the Estudio, Contenido a escala): a dot, or a
 * chip with its name, on ReUI's badge and its tokens: review → `warning`, redo → `info`, rejected → `destructive`,
 * approved → `success`, none → `muted-foreground` (and «Claude trabajando», like asking Claude, `warning`). The page
 * says the name (the Estudio calls `rejected` «Descartado»); the color comes from the tone.
 */
import type { ReactNode } from "react";
import { cn } from "cn";
import { Badge, type BadgeProps } from "./reui/badge.tsx";

/** The status's color: the four review statuses, none, and «Claude trabajando». */
export type StatusTone = "review" | "redo" | "rejected" | "approved" | "none" | "working";

const DOT: Record<StatusTone, string> = {
  review: "bg-warning",
  redo: "bg-info",
  rejected: "bg-destructive",
  approved: "bg-success",
  none: "bg-muted-foreground",
  working: "bg-warning",
};

/** Each tone's ReUI badge: the soft (`-light`) variant of its token. */
const BADGE_VARIANT = {
  review: "warning-light",
  redo: "info-light",
  rejected: "destructive-light",
  approved: "success-light",
  none: "secondary",
  working: "warning-light",
} as const satisfies Record<StatusTone, BadgeProps["variant"]>;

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
 * The status's chip: its name on ReUI's soft badge of its tone.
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
    <Badge variant={BADGE_VARIANT[tone]} data-status-tone={tone} className={className}>
      {children}
    </Badge>
  );
}
