/**
 * Reloop's dialogs, on ReUI's dialog and sheet (Radix): they float over the page on `--layer-modal`, trap the focus,
 * close with Escape and the ✕, and give the focus back to what opened them. A dialog is a floating surface, the one
 * place where a box with its own background is right (AGENTS.md, «Sin cards»): what goes inside is rows and text, not
 * more boxes.
 *
 * Both keep ReUI's look as it is (its surface, radius, ring, footer band and title). Reloop only keeps them inside the
 * screen (their body scrolls) and gives the sheet its padding (ReUI's puts it on its header and footer).
 *
 * - {@link Dialog}: centered. `title` is required (it names the dialog for screen readers); `eyebrow` (a small label
 *   above the title: where it belongs), `description` and `footer` (the actions, right-aligned) are optional.
 * - {@link Sheet}: slides in from an edge (`side`): the phone's bottom sheets and side panels.
 *
 * While open, the dialog marks itself `data-modal-open`: the video page's keyboard shortcuts do not run under it.
 */
import { useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { cn } from "cn";
import { X } from "lucide-react";
import { Button, IconButton } from "./button.tsx";
import { TooltipProvider } from "./tooltip.tsx";
import {
  Dialog as ReuiDialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./reui/dialog.tsx";
import {
  Sheet as ReuiSheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "./reui/sheet.tsx";
import { useCompactLayout } from "./responsive.ts";

/** What the ✕ of a dialog and of a sheet is called: its accessible name and its tooltip (ReUI's own ✕ has no tooltip). */
const CLOSE_LABEL = "Cerrar";
// the ✕ brings its own TooltipProvider: a dialog can open where the app's (app-layout.tsx) is not above it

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
  /** The dialog's own keys (a player's space and arrows), for any key pressed inside it. */
  onKeyDown?: (event: ReactKeyboardEvent<HTMLDivElement>) => void;
  className?: string;
  /** Extra classes for the title (for example, `display-title text-3xl`). */
  titleClassName?: string;
  children?: ReactNode;
}

/**
 * Present the same controls within thumb reach on a phone and in the requested desktop layout.
 * Hold the component type while open. Switching between Sheet and Dialog on rotation would discard unsaved fields.
 */
export function ResponsivePanel({
  desktop = "default",
  ...panel
}: FloatingPanelProps & { desktop?: "default" | "wide" | "right" }) {
  const mobile = useCompactLayout();
  const [openedOnPhone, setOpenedOnPhone] = useState(mobile);
  if (!panel.open && mobile !== openedOnPhone) setOpenedOnPhone(mobile);
  if (openedOnPhone || desktop === "right") return <Sheet {...panel} side={openedOnPhone ? "bottom" : "right"} />;
  return <Dialog {...panel} size={desktop} />;
}

/**
 * What each size adds to ReUI's dialog: `wide` is 40 rem; `full` is the whole screen, edge to edge (a viewer that
 * needs the room, like the camera movement of Guiones): flat, its content right on the page's background, with no
 * surface, radius, ring, shadow nor margin around it (Guido, 30/11/2026: «que no esté sobre una carta»), a height of
 * the screen as it is now (`dvh`, a full-screen layer on the phone) and a body (the row after the header) that gets
 * the rest and handles its own scroll. It is still a dialog: it traps the focus and closes with ✕ and Escape.
 */
const DIALOG_SIZES = {
  default: "max-h-[calc(100svh-2rem)] overflow-y-auto",
  wide: "max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-[40rem]",
  // Only the body scrolls. Hidden lets keyboard focus scroll the header out of view.
  large:
    "grid-rows-[auto_minmax(0,1fr)] gap-3 h-[calc(100svh-1.5rem)] max-w-[calc(100%-1rem)] overflow-clip p-3 shadow-2xl sm:h-[92svh] sm:max-w-[min(94vw,92rem)] sm:gap-5 sm:p-6",
  full: "inset-0 top-0 left-0 h-dvh w-full max-w-none translate-x-0 translate-y-0 grid-rows-[auto_minmax(0,1fr)] gap-3 overflow-hidden rounded-none bg-background text-foreground ring-0 sm:max-w-none sm:p-6 data-open:zoom-in-100 data-closed:zoom-out-100",
} as const;

/**
 * Where the focus goes when a panel opens: its first control, as Radix does. When its only control is the ✕, the panel
 * itself, so the ✕'s tooltip does not open and take the first Escape.
 */
function focusFirstControl(event: Event): void {
  const panel = event.currentTarget as HTMLElement;
  if (
    panel.querySelector(`:is(a[href], button, input, select, textarea, [tabindex]):not([aria-label="${CLOSE_LABEL}"])`)
  )
    return;
  event.preventDefault();
  panel.focus();
}

/**
 * A centered dialog.
 *
 * @param props whether it is open, its title (and the `eyebrow` above it), its content and its actions (`size`:
 *   `default` is ReUI's width, `wide` 40 rem, `full` almost the whole screen).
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
  onOpenAutoFocus = focusFirstControl,
  onCloseAutoFocus,
  onEscapeKeyDown,
  onKeyDown,
  size = "default",
  eyebrow,
  className,
  titleClassName,
  children,
}: FloatingPanelProps & {
  size?: keyof typeof DIALOG_SIZES;
  eyebrow?: ReactNode;
  /** Restores focus after the exit animation when the original trigger has been replaced. */
  onCloseAutoFocus?: (event: Event) => void;
}) {
  return (
    <ReuiDialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-modal-open=""
        showCloseButton={false}
        onOpenAutoFocus={onOpenAutoFocus}
        onCloseAutoFocus={onCloseAutoFocus}
        onEscapeKeyDown={onEscapeKeyDown}
        onKeyDown={onKeyDown}
        {...(description ? {} : { "aria-describedby": undefined })}
        className={cn(DIALOG_SIZES[size], className)}
      >
        <DialogHeader
          className={cn(
            "pr-8",
            size === "large" && "min-w-0 border-b border-border pb-3 pr-24 sm:pb-4",
            hideTitle && "sr-only",
          )}
        >
          {eyebrow ? <p className="m-0 text-xs font-medium text-muted-foreground">{eyebrow}</p> : null}
          <DialogTitle className={titleClassName}>{title}</DialogTitle>
          {description ? (
            <DialogDescription className={size === "large" ? "line-clamp-2 [overflow-wrap:anywhere]" : undefined}>
              {description}
            </DialogDescription>
          ) : null}
        </DialogHeader>
        {children}
        {footer ? <DialogFooter>{footer}</DialogFooter> : null}
        {hideCloseButton ? null : size === "large" ? (
          <DialogClose asChild>
            <Button variant="outline" size="sm" className="absolute top-3 right-3 h-10 sm:top-6 sm:right-6 sm:h-8">
              {CLOSE_LABEL}
              <X aria-hidden />
            </Button>
          </DialogClose>
        ) : (
          <TooltipProvider>
            <DialogClose asChild>
              <IconButton label={CLOSE_LABEL} icon={<X />} size="icon-sm" className="absolute top-2 right-2" />
            </DialogClose>
          </TooltipProvider>
        )}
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
  onOpenAutoFocus = focusFirstControl,
  className,
  titleClassName,
  children,
}: FloatingPanelProps & { side?: "bottom" | "left" | "right" | "top" }) {
  return (
    <ReuiSheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side={side}
        data-modal-open=""
        showCloseButton={false}
        onOpenAutoFocus={onOpenAutoFocus}
        {...(description ? {} : { "aria-describedby": undefined })}
        className={cn(
          "overflow-y-auto overscroll-contain p-4",
          side === "bottom" && "max-h-[85svh] pb-[max(1rem,env(safe-area-inset-bottom))]",
          className,
        )}
      >
        <SheetHeader className={cn("p-0 pr-8", hideTitle && "sr-only")}>
          <SheetTitle className={titleClassName}>{title}</SheetTitle>
          {description ? <SheetDescription>{description}</SheetDescription> : null}
        </SheetHeader>
        {children}
        {footer ? <div className="flex flex-wrap justify-end gap-2">{footer}</div> : null}
        {hideCloseButton ? null : (
          <TooltipProvider>
            <SheetClose asChild>
              <IconButton
                label={CLOSE_LABEL}
                icon={<X />}
                size="icon-sm"
                className={cn(
                  "absolute right-3",
                  // the other sides reach the top of the screen: on an iPhone, the status bar is there
                  side === "bottom" ? "top-3" : "top-[calc(0.75rem+env(safe-area-inset-top,0px))]",
                )}
              />
            </SheetClose>
          </TooltipProvider>
        )}
      </SheetContent>
    </ReuiSheet>
  );
}
