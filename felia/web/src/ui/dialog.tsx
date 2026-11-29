/**
 * Felia's dialogs, on ReUI's dialog and sheet (Radix): they float over the page on `--layer-modal`, trap the focus,
 * close with Escape and the ✕, and give the focus back to what opened them. A dialog is a floating surface, the one
 * place where a box with its own background is right (AGENTS.md, «Sin cards»): what goes inside is rows and text, not
 * more boxes.
 *
 * - {@link Dialog}: centered. `title` is required (it names the dialog for screen readers); `eyebrow` (a small label
 *   above the title: where it belongs), `description` and `footer` (the actions, right-aligned) are optional.
 * - {@link Sheet}: slides in from an edge (`side`): the phone's bottom sheets and side panels.
 *
 * While open, the dialog marks itself `data-modal-open`: the video page's keyboard shortcuts do not run under it.
 */
import type { ReactNode } from "react";
import { cn } from "cn";
import {
  Dialog as ReuiDialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./reui/dialog.tsx";
import { Sheet as ReuiSheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "./reui/sheet.tsx";

/** What {@link Dialog} and {@link Sheet} share. */
interface FloatingPanelProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The dialog's name, shown as its heading (or only for screen readers with `hideTitle`). */
  title: ReactNode;
  hideTitle?: boolean;
  description?: ReactNode;
  /** The actions, at the bottom. */
  footer?: ReactNode;
  /** Without the ✕ (the footer has a way out). */
  hideCloseButton?: boolean;
  /** Runs when it opens; `event.preventDefault()` keeps the focus from moving to the first control. */
  onOpenAutoFocus?: (event: Event) => void;
  /** Runs on Escape before it closes; `event.preventDefault()` keeps it open (the Escape closed something inside). */
  onEscapeKeyDown?: (event: KeyboardEvent) => void;
  className?: string;
  /** Extra classes for the title (a page's big title in Shrikhand: `font-serif text-3xl`). */
  titleClassName?: string;
  children?: ReactNode;
}

/**
 * A centered dialog.
 *
 * @param props whether it is open, its title (and the `eyebrow` above it), its content and its actions (`size`:
 *   `default` 28 rem, `wide` 40 rem).
 * @returns the dialog (nothing in the page while closed).
 */
export function Dialog({
  open,
  onOpenChange,
  title,
  hideTitle = false,
  description,
  footer,
  hideCloseButton = false,
  onOpenAutoFocus,
  onEscapeKeyDown,
  size = "default",
  eyebrow,
  className,
  titleClassName,
  children,
}: FloatingPanelProps & { size?: "default" | "wide"; eyebrow?: ReactNode }) {
  return (
    <ReuiDialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-modal-open=""
        showCloseButton={!hideCloseButton}
        onOpenAutoFocus={onOpenAutoFocus}
        onEscapeKeyDown={onEscapeKeyDown}
        {...(description ? {} : { "aria-describedby": undefined })}
        className={cn(
          "max-h-[calc(100svh-2rem)] gap-4 overflow-y-auto rounded-2xl bg-white p-5 text-ink shadow-[0_24px_60px_-12px_rgba(18,18,21,0.28)] ring-line",
          size === "wide" ? "sm:max-w-[40rem]" : "sm:max-w-[28rem]",
          className,
        )}
      >
        <DialogHeader className={cn("pr-8", hideTitle && "sr-only")}>
          {eyebrow ? (
            <p className="m-0 text-[11px] font-medium tracking-[0.06em] text-ink-mute uppercase">{eyebrow}</p>
          ) : null}
          <DialogTitle className={cn("text-lg leading-snug font-semibold text-ink", titleClassName)}>
            {title}
          </DialogTitle>
          {description ? <DialogDescription className="text-sm text-ink-soft">{description}</DialogDescription> : null}
        </DialogHeader>
        {children}
        {footer ? (
          <DialogFooter className="mx-0 mb-0 rounded-none border-0 bg-transparent p-0 pt-1">{footer}</DialogFooter>
        ) : null}
      </DialogContent>
    </ReuiDialog>
  );
}

/**
 * A panel that slides in from an edge.
 *
 * @param props whether it is open, its side, its title, its content and its actions.
 * @returns the sheet (nothing in the page while closed).
 */
export function Sheet({
  open,
  onOpenChange,
  side = "bottom",
  title,
  hideTitle = false,
  description,
  footer,
  hideCloseButton = false,
  onOpenAutoFocus,
  className,
  children,
}: FloatingPanelProps & { side?: "bottom" | "left" | "right" | "top" }) {
  return (
    <ReuiSheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side={side}
        data-modal-open=""
        showCloseButton={!hideCloseButton}
        onOpenAutoFocus={onOpenAutoFocus}
        {...(description ? {} : { "aria-describedby": undefined })}
        className={cn(
          "gap-3 overflow-y-auto overscroll-contain bg-white p-5 text-ink",
          side === "bottom" && "max-h-[85svh] rounded-t-2xl pb-[max(1.25rem,env(safe-area-inset-bottom))]",
          className,
        )}
      >
        <SheetHeader className={cn("p-0 pr-8", hideTitle && "sr-only")}>
          <SheetTitle className="text-lg leading-snug font-semibold text-ink">{title}</SheetTitle>
          {description ? <SheetDescription className="text-sm text-ink-soft">{description}</SheetDescription> : null}
        </SheetHeader>
        {children}
        {footer ? <div className="flex flex-wrap justify-end gap-2 pt-1">{footer}</div> : null}
      </SheetContent>
    </ReuiSheet>
  );
}
