/** The Studio's small pieces: the status chip, the kind pill and the dot of each kind. */
import { cn } from "cn";
import { Badge, type BadgeProps } from "../../../ui/badge.tsx";
import { StatusBadge, type StatusTone } from "../../../ui/status.tsx";
import { KIND_PILLS, STATUS_CHIPS, WORKING_CHIP, type PieceStatus, type StudioMode } from "./studio-model.ts";

/** Each status's color in Reloop's shared scale. */
const STATUS_TONES: Record<PieceStatus, StatusTone> = {
  revisar: "review",
  hacer_de_nuevo: "redo",
  aprobado: "approved",
  rechazado: "rejected",
};

/** Each kind's ReUI token: stories are `info`, carousels the `primary` violet (the dot and the pill's soft badge). */
const KIND_COLORS: Record<StudioMode, { dot: string; badge: NonNullable<BadgeProps["variant"]> }> = {
  historias: { dot: "bg-info", badge: "info-light" },
  carrusel: { dot: "bg-primary", badge: "primary-light" },
};

/**
 * A piece's status, or «Claude trabajando» while Claude has it.
 *
 * @param props the status (a piece without one reads as «Revisar») and whether Claude is working on it.
 * @returns the chip.
 */
export function StatusChip({ status, working }: { status: PieceStatus | null; working: boolean }) {
  if (working) return <StatusBadge tone="working">{WORKING_CHIP.label}</StatusBadge>;
  const known = status && status in STATUS_CHIPS ? status : "revisar";
  return <StatusBadge tone={STATUS_TONES[known]}>{STATUS_CHIPS[known].label}</StatusBadge>;
}

/**
 * The dot of a kind of piece (decorative: its name goes next to it).
 *
 * @param props the kind.
 * @returns the dot.
 */
export function KindDot({ kind, className }: { kind: StudioMode; className?: string }) {
  return (
    <i
      aria-hidden="true"
      className={cn("inline-block size-2 shrink-0 rounded-full", KIND_COLORS[kind].dot, className)}
    />
  );
}

/**
 * The kind of piece, with its color across Reloop: ReUI's soft badge of its token.
 *
 * @param props the kind.
 * @returns the pill.
 */
export function KindPill({ kind }: { kind: StudioMode }) {
  const known = kind in KIND_PILLS ? kind : "carrusel";
  return (
    <Badge variant={KIND_COLORS[known].badge}>
      <KindDot kind={known} className="size-1.5" />
      {KIND_PILLS[known].label}
    </Badge>
  );
}
