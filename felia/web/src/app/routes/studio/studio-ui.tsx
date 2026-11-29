/** The Studio's small pieces: the status chip, the kind pill and the dot of each kind. */
import { cn } from "cn";
import { StatusBadge, type StatusTone } from "../../../ui/status.tsx";
import { KIND_PILLS, STATUS_CHIPS, WORKING_CHIP, type PieceStatus, type StudioMode } from "./studio-model.ts";

/** Each status's color in Felia's shared scale. */
const STATUS_TONES: Record<PieceStatus, StatusTone> = {
  revisar: "review",
  hacer_de_nuevo: "redo",
  aprobado: "approved",
  rechazado: "rejected",
};

/** Each kind's color (the `--kind-*` tokens): the dot and the pill's text and fill. */
const KIND_COLORS: Record<StudioMode, { dot: string; pill: string }> = {
  historias: {
    dot: "bg-kind-stories",
    pill: "bg-kind-stories/14 text-[color-mix(in_srgb,var(--kind-stories)_72%,var(--ink))]",
  },
  carrusel: {
    dot: "bg-kind-carousel",
    pill: "bg-kind-carousel/14 text-[color-mix(in_srgb,var(--kind-carousel)_72%,var(--ink))]",
  },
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
 * The kind of piece, with its color across Felia.
 *
 * @param props the kind.
 * @returns the pill.
 */
export function KindPill({ kind }: { kind: StudioMode }) {
  const known = kind in KIND_PILLS ? kind : "carrusel";
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full py-0.5 pr-2 pl-1.5 text-[11px] font-semibold whitespace-nowrap",
        KIND_COLORS[known].pill,
      )}
    >
      <KindDot kind={known} className="size-1.5" />
      {KIND_PILLS[known].label}
    </span>
  );
}
