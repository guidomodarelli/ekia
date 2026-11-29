/**
 * Asking before something that cannot be undone, on ReUI's alert dialog (Radix): the focus starts on «Cancelar», Escape
 * cancels, and the confirming button says what it does («Borrar», «Vaciar la papelera»), red when it destroys. It
 * replaces the browser's `confirm()`, which Safari can block and which cannot be styled or tested.
 *
 * - {@link ConfirmDialog}: controlled, for a page that keeps its own state.
 * - {@link ConfirmProvider} (once, around the app) and {@link useConfirm}: `await confirm({ title, confirmLabel })`
 *   answers `true` or `false`, the drop-in for `window.confirm`.
 */
import { createContext, useContext, useState, type ReactNode } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "./reui/alert-dialog.tsx";
import { buttonVariants } from "./button.tsx";
import { cn } from "cn";

/** What the confirmation says. */
export interface ConfirmOptions {
  title: ReactNode;
  description?: ReactNode;
  /** The confirming button's text: what it does. */
  confirmLabel: string;
  cancelLabel?: string;
  /** Red when confirming destroys something (the default). `false` for a neutral question. */
  destructive?: boolean;
}

/**
 * A controlled confirmation.
 *
 * @param props whether it is open, its texts and what to do on each answer.
 * @returns the dialog.
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  onConfirm,
  title,
  description,
  confirmLabel,
  cancelLabel = "Cancelar",
  destructive = true,
}: ConfirmOptions & { open: boolean; onOpenChange: (open: boolean) => void; onConfirm: () => void }) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent
        data-modal-open=""
        {...(description ? {} : { "aria-describedby": undefined })}
        className="gap-4 rounded-2xl bg-white p-5 text-ink ring-line sm:max-w-[26rem]"
      >
        <AlertDialogHeader className="text-left">
          <AlertDialogTitle className="text-lg leading-snug font-semibold text-ink">{title}</AlertDialogTitle>
          {description ? (
            <AlertDialogDescription className="text-sm text-ink-soft">{description}</AlertDialogDescription>
          ) : null}
        </AlertDialogHeader>
        <AlertDialogFooter className="mx-0 mb-0 rounded-none border-0 bg-transparent p-0">
          <AlertDialogCancel className={cn(buttonVariants({ variant: "secondary" }))}>{cancelLabel}</AlertDialogCancel>
          <AlertDialogAction
            className={cn(buttonVariants({ variant: destructive ? "destructive" : "primary" }))}
            onClick={onConfirm}
          >
            {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

type Confirm = (options: ConfirmOptions) => Promise<boolean>;

const ConfirmContext = createContext<Confirm | null>(null);

interface PendingConfirmation {
  options: ConfirmOptions;
  answer: (confirmed: boolean) => void;
}

/**
 * Lets every page under it ask with {@link useConfirm}. One question at a time: asking again while one is open answers
 * the open one `false`.
 *
 * @param props the app.
 * @returns the provider and its dialog.
 */
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<PendingConfirmation | null>(null);
  const confirm: Confirm = (options) =>
    new Promise<boolean>((resolve) => {
      setPending((current) => {
        current?.answer(false);
        return { options, answer: resolve };
      });
    });
  const settle = (confirmed: boolean) => {
    pending?.answer(confirmed);
    setPending(null);
  };
  return (
    <ConfirmContext value={confirm}>
      {children}
      {pending ? (
        <ConfirmDialog
          {...pending.options}
          open
          onOpenChange={(open) => {
            if (!open) settle(false);
          }}
          onConfirm={() => settle(true)}
        />
      ) : null}
    </ConfirmContext>
  );
}

/**
 * The page's way to ask before acting.
 *
 * @returns `confirm(options)`, which answers whether the person confirmed.
 * @throws when used outside {@link ConfirmProvider}.
 */
export function useConfirm(): Confirm {
  const confirm = useContext(ConfirmContext);
  if (!confirm) throw new Error("useConfirm: falta <ConfirmProvider> alrededor de la app (app-layout.tsx)");
  return confirm;
}
