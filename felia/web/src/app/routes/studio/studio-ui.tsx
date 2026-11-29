/** The Studio's small pieces: the status chip, the kind pill and the composer's icons. */
import type { JSX } from "@solidjs/web";
import { KIND_PILLS, STATUS_CHIPS, WORKING_CHIP, type PieceStatus, type StudioMode } from "./studio-model.ts";
import styles from "./studio.module.css";

export { MicIcon } from "../lite/lite-icons.tsx";

/**
 * A piece's status, or «Claude trabajando» while Claude has it.
 *
 * @param props the status (a piece without one reads as «Revisar») and whether Claude is working on it.
 * @returns the chip.
 */
export function StatusChip(props: { status: PieceStatus | null; working: boolean }): JSX.Element {
  const chip = () => (props.working ? WORKING_CHIP : (STATUS_CHIPS[props.status ?? "revisar"] ?? STATUS_CHIPS.revisar));
  return (
    <span class={styles.chip} style={{ background: chip().background, color: chip().color }}>
      {chip().label}
    </span>
  );
}

/**
 * The kind of piece, with its color across Felia.
 *
 * @param props the kind.
 * @returns the pill.
 */
export function KindPill(props: { kind: StudioMode }): JSX.Element {
  const pill = () => KIND_PILLS[props.kind] ?? KIND_PILLS.carrusel;
  return (
    <span class={styles.pill} style={{ "--pill": pill().color }}>
      {pill().label}
    </span>
  );
}

/** The arrow that sends (copies) the request. */
export const SendIcon = (): JSX.Element => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2.4"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path d="M12 19V5m0 0-6 6m6-6 6 6" />
  </svg>
);

/** The square that stops the dictation. */
export const StopIcon = (): JSX.Element => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <rect x="6" y="6" width="12" height="12" rx="2" />
  </svg>
);
