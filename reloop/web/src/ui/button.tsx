/**
 * Reloop's button: ReUI's (`reui/button.tsx`) as it is, with its variants and sizes. Every button of the app is this one:
 * a fix to how buttons look goes in ReUI's and reaches every page.
 *
 * - `variant`: `default` (the violet: the one main action of a screen), `outline` (a thin line: the everyday action),
 *   `secondary` (a soft grey fill), `ghost` (no fill: toolbars and rows), `destructive` (deleting, rejecting,
 *   recording) and `link`.
 * - `size`: `default`, `xs`, `sm` (dense rows and bars), `lg` (the one big action), and the squares with only an icon
 *   `icon`, `icon-xs`, `icon-sm`, `icon-lg` (use {@link IconButton}, which asks for the accessible name).
 * - `asChild`: puts the look on the only child (a router `<Link>`, an `<a href>`), so a link that looks like a button is
 *   still a link.
 *
 * What Reloop adds is not look: `type="button"` by default, and {@link IconButton} with its name and tooltip.
 */
import type { ComponentProps, ReactNode } from "react";
import { Button as ReuiButton, buttonVariants } from "./reui/button.tsx";
import { Tooltip } from "./tooltip.tsx";

export { buttonVariants };

/** The props of {@link Button}: ReUI's (`variant`, `size`, `asChild`). */
export type ButtonProps = ComponentProps<typeof ReuiButton>;

/** The sizes of a button with only an icon. */
export type IconButtonSize = "icon" | "icon-xs" | "icon-sm" | "icon-lg";

/**
 * A Reloop button. `type="button"` by default (a button inside a form never submits it by accident).
 *
 * @param props ReUI's button props: `variant`, `size` and `asChild`.
 * @returns the button.
 */
export function Button({ type, asChild = false, ...props }: ButtonProps) {
  return <ReuiButton {...props} asChild={asChild} type={asChild ? undefined : (type ?? "button")} />;
}

/** The props of {@link IconButton}. */
export type IconButtonProps = Omit<ButtonProps, "children" | "size" | "aria-label"> & {
  /** What it does, in words: the accessible name and the tooltip. */
  label: string;
  /** The icon (it is hidden from screen readers: the label says it). */
  icon: ReactNode;
  size?: IconButtonSize;
  /** Without a tooltip (when the label is already visible next to it). */
  noTooltip?: boolean;
  /** Where the tooltip goes (`top` by default; a column of tools wants it on the `right`). */
  tooltipSide?: "top" | "bottom" | "left" | "right";
};

/**
 * A button with only an icon. It always has a name (`label`), which also shows as a tooltip on hover and focus.
 * `ghost` unless told otherwise (an icon in a toolbar or a row).
 *
 * @param props the button's props, the `label` and the `icon`.
 * @returns the button.
 */
export function IconButton({
  label,
  icon,
  size = "icon",
  variant = "ghost",
  noTooltip = false,
  tooltipSide = "top",
  ...props
}: IconButtonProps) {
  const button = (
    <Button {...props} variant={variant} size={size} aria-label={label}>
      <span aria-hidden="true" className="contents">
        {icon}
      </span>
    </Button>
  );
  return noTooltip ? (
    button
  ) : (
    <Tooltip label={label} side={tooltipSide}>
      {button}
    </Tooltip>
  );
}
