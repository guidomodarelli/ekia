/**
 * Something that is not always needed, folded behind a button that says what is inside, on shadcn's collapsible
 * (`reui/collapsible.tsx`, the `radix-nova` style ReUI builds on). The button carries `aria-expanded` and a chevron that
 * turns; the content sits right under it, with no box around it.
 *
 * ```tsx
 * <Collapsible label="Otros 2 ganchos" open={open} onOpenChange={setOpen} keepMounted>…</Collapsible>
 * ```
 */
import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "cn";
import { Button } from "./button.tsx";
import { Tooltip } from "./tooltip.tsx";
import { Collapsible as ReuiCollapsible, CollapsibleContent, CollapsibleTrigger } from "./reui/collapsible.tsx";

/**
 * The button and what it folds.
 *
 * @param props the button's text (`label`: say what is inside and how much), whether it is open, what to do when it
 *   changes, and `keepMounted` for content that has to stay in the page while closed (lines read from the DOM, a field
 *   half written): closed, it is `hidden` (from sight, the keyboard and screen readers) instead of removed. A label with
 *   icons and no text in sight brings its `tooltip`.
 * @returns the button with its content under it.
 */
export function Collapsible({
  label,
  open,
  onOpenChange,
  keepMounted = false,
  indented = false,
  className,
  triggerClassName,
  tooltip,
  children,
}: {
  label: ReactNode;
  tooltip?: string | undefined;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  keepMounted?: boolean;
  /** Align the body with the label after the chevron in a stack of sections. */
  indented?: boolean;
  className?: string;
  triggerClassName?: string;
  children: ReactNode;
}) {
  const trigger = (
    <CollapsibleTrigger asChild>
      <Button variant="ghost" size="sm" className={cn("text-muted-foreground", !indented && "-ml-2", triggerClassName)}>
        <ChevronRight aria-hidden="true" className={cn("transition-transform", open && "rotate-90")} />
        {label}
      </Button>
    </CollapsibleTrigger>
  );
  return (
    <ReuiCollapsible open={open} onOpenChange={onOpenChange} className={className}>
      {tooltip ? <Tooltip label={tooltip}>{trigger}</Tooltip> : trigger}
      <CollapsibleContent
        className={indented ? "pl-7 pt-2 pb-1" : ""}
        {...(keepMounted ? { forceMount: true, hidden: !open } : {})}
      >
        {children}
      </CollapsibleContent>
    </ReuiCollapsible>
  );
}
