/**
 * The tooltip: ReUI's (Radix), with its look as it is. It floats on `--layer-tooltip`, above dialogs and menus, and moves to stay on screen.
 * `TooltipProvider` goes once around the app (`app-layout.tsx`).
 */
import { useState, type ReactElement, type ReactNode } from "react";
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

/** The element showing in full screen (the player's), where a tooltip has to be drawn to be seen; `null` outside it. */
function fullscreenElement(): HTMLElement | null {
  const standard = document.fullscreenElement;
  const webkit = (document as Document & { webkitFullscreenElement?: Element | null }).webkitFullscreenElement;
  return (standard ?? webkit ?? null) as HTMLElement | null;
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
  // a tooltip drawn in the body is hidden by the browser while an element is in full screen: it goes inside that element
  const [container, setContainer] = useState<HTMLElement | null>(null);
  return (
    <ReuiTooltip onOpenChange={(open) => (open ? setContainer(fullscreenElement()) : undefined)}>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side={side} className={className} container={container}>
        {label}
      </TooltipContent>
    </ReuiTooltip>
  );
}
