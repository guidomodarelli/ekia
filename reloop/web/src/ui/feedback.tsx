/**
 * Small pieces that say how something is going: ReUI's progress, spinner, kbd and separator, with their look as it is:
 *
 * - {@link ProgressBar}: how much of an upload or a download is done (with its accessible name).
 * - {@link Spinner}: waiting, with nothing to measure.
 * - {@link Kbd}: a key in the shortcuts help («⌃», «Espacio»).
 * - {@link Separator}: the thin line that separates two groups (instead of a box around each one).
 */
import { Progress } from "./reui/progress.tsx";

export { Kbd } from "./reui/kbd.tsx";
export { Separator } from "./reui/separator.tsx";
export { Spinner } from "./reui/spinner.tsx";

/**
 * A progress bar from 0 to 100.
 *
 * @param props the value and what it measures (`label`).
 * @returns the bar.
 */
export function ProgressBar({ value, label, className }: { value: number; label: string; className?: string }) {
  return <Progress value={Math.max(0, Math.min(100, value))} aria-label={label} className={className} />;
}
