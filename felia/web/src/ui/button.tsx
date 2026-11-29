/**
 * Felia's button, on ReUI's (`reui/button.tsx`). Every button of the app is this one: a fix to how buttons look goes
 * here and reaches every page.
 *
 * - `variant`: `secondary` (the default: white with a thin line, the everyday action), `primary` (the brand's violet,
 *   the one main action of a screen), `ink` (black: the main action of one part of the screen, next to a `primary`
 *   elsewhere, or the round send button of a composer), `ghost` (no fill: toolbars and rows), `destructive`
 *   (deleting, rejecting), `record` (start recording) and `gold` (what asks Claude for something: «Renderizar con
 *   Claude»; a soft gold with a shine that passes now and then, still while disabled or with reduced motion).
 * - `size`: `default`, `compact` (dense rows and bars), `large` (the one big action at the foot of a list), `icon` and
 *   `icon-compact` (a square with only an icon: use {@link IconButton}, which asks for the accessible name).
 * - `asChild`: puts the look on the only child (a router `<Link>`, an `<a href>`), so a link that looks like a button is
 *   still a link.
 */
import type { ComponentProps, ReactNode } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";
import { Button as ReuiButton } from "./reui/button.tsx";
import { Tooltip } from "./tooltip.tsx";

/** Felia's look over ReUI's base (focus ring, disabled state, icon sizing). */
export const buttonVariants = cva("rounded-full font-medium shadow-none active:not-aria-[haspopup]:translate-y-0", {
  variants: {
    variant: {
      secondary: "border-line bg-white text-ink hover:border-ink hover:bg-white aria-expanded:border-ink",
      primary: "border-transparent bg-brand text-white hover:bg-brand-strong",
      ink: "border-transparent bg-ink text-paper hover:bg-black",
      ghost: "border-transparent bg-transparent text-ink hover:bg-ink/6 aria-expanded:bg-ink/6",
      destructive: "border-transparent bg-destructive text-white hover:bg-destructive/90",
      record: "border-transparent bg-record text-white hover:brightness-110",
      gold: "relative isolate overflow-hidden rounded-[9px] border-gold-line bg-gold-to bg-linear-to-b from-gold-from to-gold-to font-semibold text-gold-ink shadow-[0_0_0_3px_rgba(226,184,77,0.16),0_2px_10px_rgba(201,150,30,0.18)] hover:border-gold-strong hover:from-[#fff8e4] hover:to-[#fbe8b8] disabled:opacity-40 disabled:shadow-none [&_svg]:text-gold-icon after:pointer-events-none after:absolute after:-inset-y-0.5 after:-left-[45%] after:-z-10 after:w-[38%] after:skew-x-[-22deg] after:bg-linear-[100deg,transparent,rgba(255,255,255,0.95)_50%,transparent] after:content-[''] after:animate-gold-shine disabled:after:hidden motion-reduce:after:hidden",
    },
    size: {
      default: "h-10 gap-2 px-4 text-sm",
      compact: "h-8 gap-1.5 px-3 text-[13px]",
      large: "h-12 gap-2 rounded-xl px-6 text-[15px]",
      icon: "size-10 px-0",
      "icon-compact": "size-8 px-0",
    },
  },
  defaultVariants: { variant: "secondary", size: "default" },
});

/** The props of {@link Button}. */
export type ButtonProps = Omit<ComponentProps<"button">, "ref"> &
  VariantProps<typeof buttonVariants> & {
    /** Puts the look on the only child (a link). */
    asChild?: boolean;
    ref?: ComponentProps<"button">["ref"];
  };

/**
 * A Felia button. `type="button"` by default (a button inside a form never submits it by accident).
 *
 * @param props the button's props, `variant`, `size` and `asChild`.
 * @returns the button.
 */
export function Button({ variant, size, className, type, asChild = false, ...props }: ButtonProps) {
  return (
    <ReuiButton
      {...props}
      asChild={asChild}
      type={asChild ? undefined : (type ?? "button")}
      data-felia-variant={variant ?? "secondary"}
      className={cn(buttonVariants({ variant, size }), className)}
    />
  );
}

/** The props of {@link IconButton}. */
export type IconButtonProps = Omit<ButtonProps, "children" | "size" | "aria-label"> & {
  /** What it does, in words: the accessible name and the tooltip. */
  label: string;
  /** The icon (it is hidden from screen readers: the label says it). */
  icon: ReactNode;
  size?: "icon" | "icon-compact";
  /** Without a tooltip (when the label is already visible next to it). */
  noTooltip?: boolean;
  /** Where the tooltip goes (`top` by default; a column of tools wants it on the `right`). */
  tooltipSide?: "top" | "bottom" | "left" | "right";
};

/**
 * A button with only an icon. It always has a name (`label`), which also shows as a tooltip on hover and focus.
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
