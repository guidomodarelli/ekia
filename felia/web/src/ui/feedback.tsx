/**
 * Small pieces that say how something is going, on ReUI's progress, spinner, kbd and separator:
 *
 * - {@link ProgressBar}: how much of an upload or a download is done (with its accessible name).
 * - {@link Spinner}: waiting, with nothing to measure.
 * - {@link Kbd}: a key in the shortcuts help («⌃», «Espacio»).
 * - {@link Separator}: the thin line that separates two groups (instead of a box around each one).
 */
import type { ComponentProps } from "react";
import { cn } from "cn";
import { Kbd as ReuiKbd } from "./reui/kbd.tsx";
import { Progress } from "./reui/progress.tsx";
import { Separator as ReuiSeparator } from "./reui/separator.tsx";
import { Spinner as ReuiSpinner } from "./reui/spinner.tsx";

/**
 * A progress bar from 0 to 100.
 *
 * @param props the value and what it measures (`label`).
 * @returns the bar.
 */
export function ProgressBar({ value, label, className }: { value: number; label: string; className?: string }) {
  return (
    <Progress
      value={Math.max(0, Math.min(100, value))}
      aria-label={label}
      className={cn("h-1.5 bg-line [&>[data-slot=progress-indicator]]:bg-brand", className)}
    />
  );
}

/**
 * The waiting wheel.
 *
 * @param props its size and what it waits for (`aria-label`, «Cargando» by default).
 * @returns the wheel.
 */
export function Spinner({ className, ...props }: ComponentProps<typeof ReuiSpinner>) {
  return <ReuiSpinner {...props} className={cn("text-ink-mute", className)} />;
}

/**
 * A key.
 *
 * @param props the key's text.
 * @returns the key.
 */
export function Kbd({ className, ...props }: ComponentProps<typeof ReuiKbd>) {
  return <ReuiKbd {...props} className={cn("border border-line bg-white text-ink", className)} />;
}

/**
 * The thin line between two groups.
 *
 * @param props Radix's separator props (`orientation`).
 * @returns the line.
 */
export function Separator({ className, ...props }: ComponentProps<typeof ReuiSeparator>) {
  return <ReuiSeparator {...props} className={cn("bg-line", className)} />;
}
