/**
 * The tooltip, on ReUI's (Radix). It floats on `--layer-tooltip`, above dialogs and menus, and moves to stay on screen.
 * `TooltipProvider` goes once around the app (`app-layout.tsx`).
 */
import type { ReactElement, ReactNode } from "react";
import { cn } from "cn";
import {
  Tooltip as ReuiTooltip,
  TooltipContent,
  TooltipProvider as ReuiTooltipProvider,
  TooltipTrigger,
} from "./reui/tooltip.tsx";

/** How long the pointer rests before the tooltip shows. */
const TOOLTIP_DELAY_MS = 400;

/**
 * Shares the tooltips' timing with the whole app.
 *
 * @param props the app.
 * @returns the provider.
 */
export function TooltipProvider({ children }: { children: ReactNode }) {
  return <ReuiTooltipProvider delayDuration={TOOLTIP_DELAY_MS}>{children}</ReuiTooltipProvider>;
}

/**
 * Shows `label` next to `children` on hover and on keyboard focus. The child must take a ref (a button, a link).
 *
 * @param props the text, the element it describes, where it goes (`side`) and, for a tip of several lines (what each
 *   piece of a video says), `className` for its panel.
 * @returns the element with its tooltip.
 */
export function Tooltip({
  label,
  side = "top",
  className,
  children,
}: {
  label: ReactNode;
  side?: "top" | "bottom" | "left" | "right";
  className?: string;
  children: ReactElement;
}) {
  return (
    <ReuiTooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side={side} className={cn("bg-ink text-paper", className)}>
        {label}
      </TooltipContent>
    </ReuiTooltip>
  );
}
