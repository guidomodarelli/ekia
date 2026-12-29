/**
 * A box to write or dictate a text and send it: a new idea, a request or a message about an open document. It is typed, or dictated with the microphone button (the
 * phone) or, on the computer, with ⌃ Control (a tap opens and closes the microphone; holding it dictates while it is
 * held), from anywhere on the page while `controlKey` is on. On the computer Enter sends (Shift+Enter adds a line); on
 * the phone Enter adds a line and the button sends.
 */
import { useRef, useState, type ReactNode } from "react";
import { ArrowUp, Mic, Square } from "lucide-react";
import { cn } from "cn";
import { Button, IconButton } from "../../ui/button.tsx";
import { Kbd } from "../../ui/feedback.tsx";
import { AutoGrowTextarea } from "../../ui/fields.tsx";
import { notify } from "../../ui/toaster.tsx";
import { useApi } from "../api/api-context.tsx";
import { IS_PHONE } from "../lib/device.ts";
import { useDictation, useDictationNotice, type DictationNotices } from "../lib/use-dictation.ts";

/** How long a dictation notice (no microphone, not understood) stays. */
const DICTATION_TOAST_MS = 6000;

/** What the box says: its form, its text box, its buttons and the notices of the dictation. */
export interface DictatedBoxTexts {
  form: string;
  box: string;
  placeholder: string;
  dictate: string;
  send: string;
  /** What Enter does, after «Enter» («guarda», «manda»). */
  enter: string;
  sending: string;
  notices: DictationNotices;
}

/**
 * The box.
 *
 * @param props what it has and how to change it, whether it is sending, what to do to send (the page sends it and
 *   empties the box when Reloop took it), its texts, whether ⌃ Control dictates into it (only one box on the page at a
 *   time) and extra classes for the form and the text box.
 * @returns the form.
 */
export function DictatedBox({
  value,
  onChange,
  sending,
  onSend,
  cancelAction,
  texts,
  controlKey,
  boxId,
  autoFocus = false,
  blocked = false,
  compact = false,
  className,
  boxClassName,
}: {
  value: string;
  onChange: (value: string) => void;
  sending: boolean;
  onSend: () => void;
  /** Replaces the empty submit button while a previous message is waiting for a reply. */
  cancelAction?: ReactNode;
  texts: DictatedBoxTexts;
  controlKey: boolean;
  boxId?: string;
  autoFocus?: boolean;
  blocked?: boolean;
  /** The buttons next to the text and no key hints, for a box that is always on screen. */
  compact?: boolean;
  className?: string;
  boxClassName?: string;
}) {
  const api = useApi();
  const box = useRef<HTMLTextAreaElement | null>(null);
  const [notice, setNotice] = useState("");
  const dictation = useDictation(
    {
      target: () => ({
        read: () => box.current?.value ?? value,
        write: onChange,
        focus: () => box.current?.focus(),
      }),
      onStart: () => undefined,
      transcribe: async (audio) =>
        (await api.call(api.rpc.api.dictate.$post(undefined, { init: { body: audio } }))).text ?? "",
      notify: (text) => notify.info(text, DICTATION_TOAST_MS),
    },
    controlKey,
  );
  useDictationNotice(dictation.hint, texts.notices, () => !!box.current?.value.trim(), setNotice);

  const canSend = !!value.trim() && !sending && !blocked && !dictation.recording && dictation.hint !== "transcribing";

  return (
    <form
      aria-label={texts.form}
      className={className}
      onSubmit={(event) => {
        event.preventDefault();
        if (canSend) onSend();
      }}
    >
      {notice ? (
        <p className="mb-2.5 text-[13.5px] leading-snug text-muted-foreground" role="status">
          {notice}
        </p>
      ) : null}
      <div className={cn(compact && "flex items-end gap-2")}>
        <AutoGrowTextarea
          ref={box}
          id={boxId}
          aria-label={texts.box}
          placeholder={texts.placeholder}
          value={value}
          // not disabled: the keyboard would lose its place while the text is on its way
          readOnly={sending}
          autoFocus={autoFocus}
          onChange={(event) => {
            onChange(event.currentTarget.value);
            setNotice("");
          }}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.shiftKey || IS_PHONE || event.nativeEvent.isComposing) return;
            event.preventDefault();
            if (canSend) onSend();
          }}
          className={cn("w-full", compact && "min-w-0 flex-1", boxClassName)}
        />
        <div className={cn("flex items-center justify-between gap-3", !compact && "mt-2.5", IS_PHONE && "justify-end")}>
          {IS_PHONE || compact ? null : (
            <p className="min-w-0 text-xs leading-snug text-muted-foreground">
              {controlKey ? (
                <>
                  <Kbd>⌃ Control</Kbd> dicta ·{" "}
                </>
              ) : null}
              <Kbd>Enter</Kbd> {texts.enter}
            </p>
          )}
          <div className="flex shrink-0 items-center gap-2">
            <IconButton
              label={dictation.recording ? "Terminar de dictar" : texts.dictate}
              variant={dictation.recording ? "destructive" : "outline"}
              disabled={sending || dictation.hint === "transcribing"}
              icon={dictation.recording ? <Square className="size-4" /> : <Mic className="size-4" />}
              onClick={() => void dictation.toggle()}
            />
            {cancelAction}
            {cancelAction ? (
              value.trim() ? (
                <IconButton
                  type="submit"
                  variant="outline"
                  label={sending ? texts.sending : texts.send}
                  disabled={!canSend}
                  icon={<ArrowUp />}
                />
              ) : null
            ) : (
              <Button type="submit" variant={compact ? "outline" : "default"} disabled={!canSend}>
                {sending ? texts.sending : texts.send}
              </Button>
            )}
          </div>
        </div>
      </div>
    </form>
  );
}
