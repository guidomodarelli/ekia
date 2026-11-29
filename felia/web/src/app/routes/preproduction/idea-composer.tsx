/**
 * The box fixed at the bottom, like WhatsApp's: the length («30 s», opens the sheet), the idea (typed or dictated) and
 * the round button: microphone with the box empty, arrow to copy the request with text, square while dictating. On the
 * computer Enter copies the request (Shift+Enter adds a line); on the phone Enter adds a line and the arrow copies it.
 */
import { useEffect, useRef, type RefObject } from "react";
import { cn } from "cn";
import { Button } from "../../../ui/button.tsx";
import { AutoGrowTextarea } from "../../../ui/fields.tsx";
import { notify } from "../../../ui/toaster.tsx";
import { useApi } from "../../api/api-context.tsx";
import type { DictationHint } from "../../lib/dictation.ts";
import { useDictation } from "../../lib/use-dictation.ts";
import { MicrophoneIcon, SendIcon, StopIcon } from "./preproduction-icons.tsx";

/** Phones (Enter adds a line there). */
const IS_PHONE = /iphone|ipad|android/i.test(navigator.userAgent);
/** How long a dictation notice (no microphone, not understood) stays. */
const DICTATION_TOAST_MS = 6000;
/** What the notice above the box says while the dictation listens, transcribes and after it. */
const DICTATION_NOTICES = {
  listening: "Contá tu idea. Cuando termines, tocá el cuadrado.",
  transcribing: "Pasando a texto…",
  review: "Revisá la idea y tocá la flecha para copiar el pedido.",
} as const;

/** A round control of the composer (50 px, a light shadow), like the old page. */
const ROUND = "h-[50px] shrink-0 rounded-[25px] shadow-[0_2px_12px_rgba(18,18,21,0.07)]";

/**
 * The composer.
 *
 * @param props the idea and how to change it, the length, whether Felia is on, the notice above, what to do and the
 *   box's ref (the page focuses it).
 * @returns the zone.
 */
export function IdeaComposer({
  idea,
  onIdeaChange,
  seconds,
  online,
  notice,
  onNotice,
  onOpenLength,
  onSubmit,
  textareaRef,
}: {
  idea: string;
  onIdeaChange: (idea: string) => void;
  seconds: number;
  online: boolean;
  notice: string;
  onNotice: (text: string) => void;
  onOpenLength: () => void;
  onSubmit: () => void;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
}) {
  const api = useApi();
  const dictation = useDictation({
    target: () => ({
      read: () => textareaRef.current?.value ?? idea,
      write: onIdeaChange,
      focus: () => textareaRef.current?.focus(),
    }),
    // the notice follows what the dictation is really doing (below): without a microphone it never starts
    onStart: () => undefined,
    transcribe: async (audio) =>
      (await api.call(api.rpc.api.dictate.$post(undefined, { init: { body: audio } }))).text ?? "",
    notify: (text) => notify.info(text, DICTATION_TOAST_MS),
  });

  const previousHint = useRef<DictationHint>(null);
  useEffect(() => {
    const previous = previousHint.current;
    previousHint.current = dictation.hint;
    if (dictation.hint === "listening" || dictation.hint === "holding") onNotice(DICTATION_NOTICES.listening);
    else if (dictation.hint === "transcribing") onNotice(DICTATION_NOTICES.transcribing);
    else if (previous) onNotice(textareaRef.current?.value.trim() ? DICTATION_NOTICES.review : "");
  }, [dictation.hint, onNotice, textareaRef]);

  const hasText = !!idea.trim();
  const buttonLabel = dictation.recording ? "Terminar" : hasText ? "Copiar el pedido para Claude" : "Dictar tu idea";

  return (
    <div className="sticky bottom-0 z-(--layer-page-raised) mt-auto bg-[linear-gradient(rgb(241_240_247/0),var(--paper)_28px)] pt-6 pb-[calc(16px+env(safe-area-inset-bottom))] sm:pt-8 group-data-selecting/page:invisible">
      {notice ? (
        <p className="mb-3 ml-1.5 text-[13.5px] leading-snug text-muted-foreground" role="status">
          {notice}
        </p>
      ) : null}
      <div className="flex items-end gap-2">
        <Button
          variant="outline"
          className={cn(ROUND, "min-w-[50px] px-3.5 text-sm")}
          title="Cuánto dura el video"
          aria-label="Cuánto dura el video"
          onClick={onOpenLength}
        >
          {seconds} s
        </Button>
        <div className="flex min-h-[50px] min-w-0 flex-1 items-center rounded-[25px] border border-line bg-white px-[18px] shadow-[0_2px_12px_rgba(18,18,21,0.07)] focus-within:border-ink-mute">
          <AutoGrowTextarea
            ref={textareaRef}
            rows={1}
            placeholder="Contá tu idea…"
            aria-label="Tu idea"
            value={idea}
            onChange={(event) => {
              onIdeaChange(event.currentTarget.value);
              onNotice("");
            }}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.shiftKey || IS_PHONE || event.nativeEvent.isComposing) return;
              event.preventDefault();
              if (!dictation.recording && event.currentTarget.value.trim()) onSubmit();
            }}
            className="max-h-[38svh] min-h-12 rounded-none border-0 bg-transparent px-0 py-[13px] text-base leading-normal shadow-none focus-visible:ring-0 md:text-base"
          />
        </div>
        <Button
          variant="outline"
          disabled={!online}
          aria-label={buttonLabel}
          title={buttonLabel}
          className={cn(
            ROUND,
            "w-[50px] border-0 px-0 text-white shadow-[0_2px_12px_rgba(18,18,21,0.18)] active:not-disabled:scale-95 disabled:shadow-none",
            dictation.recording ? "bg-record hover:bg-record" : "bg-ink hover:bg-ink/90",
          )}
          onClick={() => {
            if (dictation.recording) return dictation.stop();
            if (textareaRef.current?.value.trim()) return onSubmit();
            void dictation.toggle();
          }}
        >
          {dictation.recording ? (
            <StopIcon className="size-[23px]" />
          ) : hasText ? (
            <SendIcon className="size-[23px]" />
          ) : (
            <MicrophoneIcon className="size-[23px]" />
          )}
        </Button>
      </div>
    </div>
  );
}
