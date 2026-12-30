/**
 * Reloop's toggles: the shared toggle (`reui/toggle.tsx`, Vercel UI SDK) as it is, a button that stays pressed (`aria-pressed`;
 * pressed, ReUI's soft fill). For an on/off with its words next to it use {@link Switch}; for one choice among a few,
 * `SegmentedControl` (`tabs.tsx`).
 *
 * - {@link Toggle}: with text («✓ Bien», «Entrada (Q)»).
 * - {@link IconToggle}: with only an icon (a drawing tool, a color), named by its `label`, which also shows as a tooltip.
 *
 * `variant`: `default` (no line) or `outline`; `size`: `default`, `sm`, `lg`. What Reloop adds is not look: it never
 * submits a form and {@link IconToggle} always has a name.
 */
import type { ComponentProps, ReactNode } from "react";
import { cn } from "cn";
import { Toggle as ReuiToggle } from "./reui/toggle.tsx";
import { Tooltip } from "./tooltip.tsx";

/**
 * How a pressed toggle (or the chosen option of a `SegmentedControl`) looks: ReUI marks it only with `bg-muted`, a grey
 * that on Reloop's white background cannot be told from the others (the drawing colors, squares/list, 29/11/2026). Reloop
 * marks it with its violet: a soft background, the text and a line inside the edge. It reads `aria-pressed` (a toggle)
 * and `aria-checked` (an option of a group), not `data-state`: a `Tooltip` around the toggle puts its own `data-state`
 * («closed») on it.
 */
export const PRESSED_STATE =
  "aria-pressed:bg-primary/10 aria-pressed:text-primary aria-pressed:inset-ring aria-pressed:inset-ring-primary/60 " +
  "aria-checked:bg-primary/10 aria-checked:text-primary aria-checked:inset-ring aria-checked:inset-ring-primary/60";

/** The props of {@link Toggle}: ReUI's (`variant`, `size`, `pressed`, `onPressedChange`). */
export type ToggleProps = Omit<ComponentProps<typeof ReuiToggle>, "onPressedChange"> & {
  onPressedChange?: (pressed: boolean) => void;
};

/**
 * A button that stays pressed.
 *
 * @param props ReUI's toggle props: `pressed`, `onPressedChange`, `variant` and `size`.
 * @returns the toggle.
 */
export function Toggle({ className, onPressedChange, ...props }: ToggleProps) {
  return (
    <ReuiToggle
      {...props}
      className={cn(PRESSED_STATE, className)}
      onPressedChange={(pressed) => onPressedChange?.(pressed)}
    />
  );
}

/** The props of {@link IconToggle}. */
export type IconToggleProps = Omit<ToggleProps, "children" | "aria-label"> & {
  /** What it does, in words: the accessible name and the tooltip. */
  label: string;
  /** The icon (hidden from screen readers: the label says it). */
  icon: ReactNode;
  /** Where the tooltip goes (`top` by default; a column of tools wants it on the `right`). */
  tooltipSide?: "top" | "bottom" | "left" | "right";
};

/**
 * A toggle with only an icon. It always has a name (`label`), which also shows as a tooltip on hover and focus.
 *
 * @param props the toggle's props, the `label` and the `icon`.
 * @returns the toggle with its tooltip.
 */
export function IconToggle({ label, icon, tooltipSide = "top", className, ...props }: IconToggleProps) {
  return (
    <Tooltip label={label} side={tooltipSide}>
      <Toggle {...props} aria-label={label} className={className ?? ""}>
        <span aria-hidden="true" className="contents">
          {icon}
        </span>
      </Toggle>
    </Tooltip>
  );
}
