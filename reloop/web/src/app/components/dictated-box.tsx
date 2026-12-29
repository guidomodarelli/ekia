/**
 * A box to write or dictate a text and send it: a new idea, a request or a message about an open document. It is typed, or dictated with the microphone button (the
 * phone; pressed, for as long as it is held) or, on the computer, with ⌃ Control (a tap opens and closes the microphone; holding it dictates while it is
 * held), from anywhere on the page while `controlKey` is on. On the computer Enter sends (Shift+Enter adds a line); on
 * the phone Enter adds a line and the button sends. Ctrl or ⌘ with Enter sends on both.
 */
import { useRef, useState, type AriaAttributes, type KeyboardEvent, type ReactNode } from "react";
import { Send } from "lucide-react";
import { cn } from "cn";
import { Button, IconButton } from "../../ui/button.tsx";
import { Kbd } from "../../ui/feedback.tsx";
import { AutoGrowTextarea } from "../../ui/fields.tsx";
import { useApi } from "../api/api-context.tsx";
import { IS_PHONE } from "../lib/device.ts";
import { useDictation, useDictationNotice, type DictationNotices } from "../lib/use-dictation.ts";
import { DictateButton } from "./dictate-button.tsx";
import { DictationLine } from "./dictation-line.tsx";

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
  texts,
  controlKey,
  boxId,
  autoFocus = false,
  blocked = false,
  onBoxKeyDown,
  boxAria,
  offer,
  leading,
  sendReplacement,
  className,
  boxClassName,
}: {
  value: string;
  onChange: (value: string) => void;
  sending: boolean;
  onSend: () => void;
  texts: DictatedBoxTexts;
  controlKey: boolean;
  boxId?: string;
  autoFocus?: boolean;
  blocked?: boolean;
  /** The keys of a list over the box, before the box takes them. */
  onBoxKeyDown?: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
  boxAria?: AriaAttributes;
  /** What else can be done with the text. It waits until the dictation is over. */
  offer?: ReactNode;
  /** A persistent control inside the compact message field. */
  leading?: ReactNode;
  sendReplacement?: ReactNode;
  className?: string;
  boxClassName?: string;
}) {
  const compact = !!leading;
  const api = useApi();
  const box = useRef<HTMLTextAreaElement | null>(null);
  const [notice, setNotice] = useState("");
  const dictation = useDictation(
    {
      target: () => ({
        read: () => box.current?.value ?? value,
        write: onChange,
        // on the phone the keyboard would open over what is being said
        focus: () => (IS_PHONE ? undefined : box.current?.focus()),
      }),
      onStart: () => {
        setNotice("");
      },
      transcribe: async (audio) =>
        (await api.call(api.rpc.api.dictate.$post(undefined, { init: { body: audio } }))).text ?? "",
    },
    controlKey,
  );
  useDictationNotice(dictation.hint, texts.notices, dictation.wrote, setNotice);

  const dictating = dictation.starting || dictation.recording || dictation.hint !== null;
  const canSend = !!value.trim() && !sending && !blocked && !dictating;

  return (
    <form
      aria-label={texts.form}
      className={className}
      onSubmit={(event) => {
        event.preventDefault();
        if (canSend) onSend();
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !dictating) return;
        event.stopPropagation();
        dictation.cancel();
      }}
    >
      <DictationLine
        dictation={dictation}
        notice={notice}
        onCancel={() => (IS_PHONE ? undefined : box.current?.focus())}
      />
      {dictating ? null : offer}
      <div
        className={cn(
          compact &&
            "flex items-end max-[374px]:flex-wrap max-[374px]:justify-between rounded-lg ring-1 ring-inset ring-input has-[textarea:focus-visible]:ring-ring has-[textarea:focus-visible]:ring-2 dark:bg-input/30",
        )}
      >
        {leading}
        <AutoGrowTextarea
          ref={box}
          id={boxId}
          {...boxAria}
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
            onBoxKeyDown?.(event);
            if (event.defaultPrevented || event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing)
              return;
            if (IS_PHONE && !event.ctrlKey && !event.metaKey) return;
            event.preventDefault();
            if (canSend) onSend();
          }}
          className={cn(
            "w-full",
            compact &&
              "min-h-10 min-w-0 flex-1 max-[374px]:-order-1 max-[374px]:flex-none border-0 px-1.5 py-2.5 leading-5 focus-visible:ring-0 dark:bg-transparent",
            boxClassName,
          )}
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
          <div className={cn("flex shrink-0 items-center gap-2", compact && "gap-0 [&_button]:size-10")}>
            <DictateButton dictation={dictation} label={texts.dictate} disabled={sending} compact={compact} />
            {sendReplacement ??
              (compact ? (
                <IconButton
                  type="submit"
                  label={sending ? texts.sending : texts.send}
                  disabled={!canSend}
                  className="text-primary"
                  icon={<Send />}
                />
              ) : (
                <Button type="submit" disabled={!canSend}>
                  {sending ? texts.sending : texts.send}
                </Button>
              ))}
          </div>
        </div>
      </div>
    </form>
  );
}
