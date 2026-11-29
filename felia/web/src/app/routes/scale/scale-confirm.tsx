/**
 * The page's confirmation, on the shared {@link Dialog}: «Esta combinación ya existe», «Esta variante la arma Claude»
 * and «¿Seguro que querés renderizar N videos?». It answers yes or no; after a yes it can stay open showing the mascot
 * while the request goes to Claude (`sending`), and then the page closes it. While it sends, Escape and a tap outside
 * do nothing. The shared `useConfirm` covers the plain questions («¿Eliminar …?»); this one has a body of its own, a
 * gold confirming button and the sending state.
 */
import { useState, type ReactNode } from "react";
import { Button } from "../../../ui/button.tsx";
import { Dialog } from "../../../ui/dialog.tsx";
import { EYEBROW } from "./scale-classes.ts";
import { SendingOverlay } from "./sending-overlay.tsx";
import { SparkIcon } from "./scale-icons.tsx";

/** What a confirmation shows. */
export interface ConfirmContent {
  /** The small line above the title. */
  label: string;
  title: string;
  /** Drawn inside the dialog. */
  body: ReactNode;
  /** The confirming button (none: only «Entendido»). */
  yes?: string;
  /** A large gold button with the spark. */
  yesSpark?: boolean;
  no?: string;
  /** Focus the confirming button (instead of cancelling). */
  focusYes?: boolean;
}

/** What the page calls. */
export interface ScaleConfirm {
  /** Opens it; resolves `true` on yes (it stays open) or `false` on no (it closes). */
  ask(content: ConfirmContent): Promise<boolean>;
  /** Shows the mascot with `text` and blocks closing. */
  sending(text: string): void;
  close(): void;
}

interface OpenConfirm {
  content: ConfirmContent;
  answer: (yes: boolean) => void;
}

/**
 * The confirmation's state and its dialog. The page renders `host` once and passes `confirm` to the controller.
 *
 * @returns the {@link ScaleConfirm} and the element that shows it.
 */
export function useScaleConfirm(): { confirm: ScaleConfirm; host: ReactNode } {
  const [open, setOpen] = useState<OpenConfirm | null>(null);
  const [sendingText, setSendingText] = useState<string | null>(null);

  const confirm: ScaleConfirm = {
    ask: (content) =>
      new Promise<boolean>((resolve) => {
        setSendingText(null);
        setOpen((current) => {
          current?.answer(false);
          return { content, answer: resolve };
        });
      }),
    sending: (text) => setSendingText(text),
    close: () => {
      setOpen((current) => {
        current?.answer(false);
        return null;
      });
      setSendingText(null);
    },
  };

  const answer = (yes: boolean) => {
    if (!open) return;
    open.answer(yes);
    // a yes keeps it open (the page shows «Mandando…» or closes it); a no closes it here
    if (!yes) {
      setOpen(null);
      setSendingText(null);
    } else setOpen({ ...open, answer: () => undefined });
  };

  const content = open?.content;
  const host = content ? (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next && !sendingText) answer(false);
      }}
      title={
        <>
          <span className={`${EYEBROW} block`}>{content.label}</span>
          <span className="mt-1 block font-serif text-[28px] leading-[1.08] font-normal sm:text-[31px]">
            {content.title}
          </span>
        </>
      }
      hideCloseButton
      onOpenAutoFocus={(event) => {
        event.preventDefault();
        const target = (event.target as HTMLElement | null)?.querySelector<HTMLElement>(
          content.focusYes && content.yes ? "[data-confirm-yes]" : "[data-confirm-no]",
        );
        target?.focus();
      }}
      className="bg-paper p-6 pt-[22px] sm:max-w-[560px]"
      footer={
        <div className="flex w-full items-center justify-between gap-3 pt-2">
          <Button variant="ghost" data-confirm-no="" className="text-ink-mute" onClick={() => answer(false)}>
            {content.no ?? "Cancelar"}
          </Button>
          {content.yes ? (
            <Button
              variant="default"
              size={content.yesSpark ? "lg" : "default"}
              data-confirm-yes=""
              onClick={() => answer(true)}
            >
              {content.yesSpark ? <SparkIcon size={15} /> : null}
              {content.yes}
            </Button>
          ) : null}
        </div>
      }
    >
      <div className="-mt-2">{content.body}</div>
      {sendingText ? <SendingOverlay text={sendingText} className="rounded-2xl" /> : null}
    </Dialog>
  ) : null;

  return { confirm, host };
}
