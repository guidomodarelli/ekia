/**
 * «Editar con Claude»: the conversation with Claude about one organized idea, in a panel (from the side on the
 * computer, from below on the phone). Above, the idea as it is now (its detail in Markdown), which changes by itself
 * when Claude edits it; below, the conversation as rows (the person's and Claude's told apart by a label and a line, no
 * bubbles); at the foot, the shared box to write or dictate (⌃ Control) what to change, answer Claude's questions or ask
 * for another round.
 *
 * While the last message is the person's, it says «Claude está editando…» (Claude atento can work) or that Claude
 * atento is off. The page keeps asking Reloop for the ideas meanwhile, so Claude's answer shows up by itself. A message
 * Reloop refused stays in the box.
 */
import { useEffect, useId, useRef, useState } from "react";
import { Sparkles } from "lucide-react";
import { cn } from "cn";
import { Badge } from "../../../ui/badge.tsx";
import { Sheet } from "../../../ui/dialog.tsx";
import { Markdown } from "../../../ui/markdown.tsx";
import type { Idea } from "../../api/queries/ideas.ts";
import { useAttentiveResponse } from "../../components/claude-attentive-dock.tsx";
import { IS_PHONE } from "../../lib/device.ts";
import { DictatedBox, type DictatedBoxTexts } from "./dictated-box.tsx";
import { awaitsClaude, chatWaitText, formatIdeaDate } from "./ideas-model.ts";

/** Below this width the panel comes from below, as on the phone. */
const NARROW_SCREEN = "(max-width: 767px)";
/** Who wrote each message, as the person reads it. */
const AUTHOR_LABELS = { person: "Vos", claude: "Claude" } as const;

const MESSAGE_TEXTS: DictatedBoxTexts = {
  form: "Mensaje para Claude",
  box: "Tu mensaje para Claude",
  placeholder: {
    phone: "Qué querés cambiar, o tocá el micrófono",
    computer: "Qué querés cambiar, o mantené ⌃ Control y decilo",
  },
  dictate: "Dictar el mensaje",
  send: "Mandar",
  enter: "manda",
  sending: "Mandando…",
  notices: {
    listening: "Decile a Claude qué cambiar. Cuando termines, tocá el cuadrado.",
    holding: "Decile a Claude qué cambiar. Soltá ⌃ Control cuando termines.",
    transcribing: "Pasando a texto…",
    review: "Revisá el mensaje y mandalo.",
  },
};

/** From the side on a wide screen, from below on the phone or a narrow window. */
const panelSide = (): "right" | "bottom" =>
  IS_PHONE || (typeof window.matchMedia === "function" && window.matchMedia(NARROW_SCREEN).matches)
    ? "bottom"
    : "right";

/**
 * The panel.
 *
 * @param props the idea (null closes it), how to close it, and how to send a message (it answers whether Reloop took
 *   it; the box empties only then).
 * @returns the sheet.
 */
export function IdeaChatSheet({
  idea,
  onClose,
  onSend,
}: {
  idea: Idea | null;
  onClose: () => void;
  onSend: (idea: Idea, text: string) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const boxId = useId();
  const waitText = chatWaitText(useAttentiveResponse());
  const scroller = useRef<HTMLDivElement | null>(null);
  const messageCount = idea?.messages.length ?? 0;
  const waiting = !!idea && awaitsClaude(idea);

  // the newest message (and what it is waiting for) in view when it arrives: one of the person's, or Claude's answer
  useEffect(() => {
    const element = scroller.current;
    if (element && messageCount) element.scrollTop = element.scrollHeight;
  }, [messageCount, waiting]);

  async function send(): Promise<void> {
    if (!idea) return;
    setSending(true);
    const sent = await onSend(idea, draft);
    setSending(false);
    if (sent) setDraft("");
  }

  return (
    <Sheet
      open={!!idea}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      side={panelSide()}
      title="Editar con Claude"
      description="Pedile cambios, contestale sus preguntas o pedile otra vuelta: Claude edita la idea y te cuenta qué cambió."
      onOpenAutoFocus={(event) => {
        // on the phone the keyboard would cover the idea: the person taps the box when they want to write
        event.preventDefault();
        if (!IS_PHONE) document.getElementById(boxId)?.focus();
      }}
      className="gap-0 overflow-hidden p-0 data-[side=bottom]:p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-xl [&>[data-slot=sheet-header]]:px-4 [&>[data-slot=sheet-header]]:pt-4 sm:[&>[data-slot=sheet-header]]:px-6"
    >
      {idea ? (
        <>
          <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-5 pb-4 sm:px-6">
            <section aria-label="La idea ahora">
              <h3 className="text-[17px] leading-snug font-medium [overflow-wrap:anywhere]">{idea.title}</h3>
              {idea.body ? (
                <Markdown className="mt-2 text-[14.5px] leading-[1.6] text-foreground/85">{idea.body}</Markdown>
              ) : null}
              {idea.tags.length ? (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {idea.tags.map((tag) => (
                    <Badge key={tag} variant="secondary" className="max-w-full truncate">
                      {tag}
                    </Badge>
                  ))}
                </div>
              ) : null}
            </section>
            {idea.messages.length ? (
              <ol aria-label="Conversación con Claude" className="mt-6 flex flex-col gap-4 border-t border-border pt-5">
                {idea.messages.map((message) => (
                  <li key={message.id} className={cn(message.author === "claude" && "border-l-2 border-primary pl-3")}>
                    <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      {message.author === "claude" ? <Sparkles aria-hidden className="size-3.5 text-primary" /> : null}
                      <span
                        className={cn("font-medium", message.author === "claude" ? "text-primary" : "text-foreground")}
                      >
                        {AUTHOR_LABELS[message.author]}
                      </span>
                      <time dateTime={message.at}>{formatIdeaDate(message.at)}</time>
                    </p>
                    <p className="mt-1 text-[14.5px] leading-[1.55] whitespace-pre-wrap [overflow-wrap:anywhere]">
                      {message.text}
                    </p>
                  </li>
                ))}
              </ol>
            ) : null}
            {waiting ? (
              <p role="status" className="mt-4 text-[13.5px] text-muted-foreground">
                {waitText}
              </p>
            ) : null}
          </div>
          <DictatedBox
            value={draft}
            onChange={setDraft}
            sending={sending}
            onSend={() => void send()}
            texts={MESSAGE_TEXTS}
            controlKey
            boxId={boxId}
            className="shrink-0 border-t border-border bg-popover px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6"
            boxClassName="max-h-[30svh] min-h-[3rem]"
          />
        </>
      ) : null}
    </Sheet>
  );
}
