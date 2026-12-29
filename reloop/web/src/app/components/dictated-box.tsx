/**
 * A box to write or dictate a text and send it: a new idea, a request or a message about an open document. It is typed, or dictated with the microphone button (the
 * phone; pressed, for as long as it is held) or, on the computer, with ⌃ Control (a tap opens and closes the microphone; holding it dictates while it is
 * held), from anywhere on the page while `controlKey` is on. On the computer Enter sends (Shift+Enter adds a line); on
 * the phone Enter adds a line and the button sends. Ctrl or ⌘ with Enter sends on both.
 */
import { useRef, useState, type AriaAttributes, type KeyboardEvent, type ReactNode } from "react";
import { ArrowUp } from "lucide-react";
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
  cancelAction,
  texts,
  controlKey,
  boxId,
  autoFocus = false,
  blocked = false,
  compact = false,
  onBoxKeyDown,
  boxAria,
  offer,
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
  /** The keys of a list over the box, before the box takes them. */
  onBoxKeyDown?: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
  boxAria?: AriaAttributes;
  /** What else can be done with the text. It waits until the dictation is over. */
  offer?: ReactNode;
  className?: string;
  boxClassName?: string;
}) {
  const api = useApi();
  const box = useRef<HTMLTextAreaElement | null>(null);
  const [notice, setNotice] = useState("");
  /** Why it could not dictate. It stays until the person writes or tries again. */
  const [problem, setProblem] = useState("");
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
        setProblem("");
      },
      transcribe: async (audio) =>
        (await api.call(api.rpc.api.dictate.$post(undefined, { init: { body: audio } }))).text ?? "",
      notify: setProblem,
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
        notice={problem || notice}
        onCancel={() => (IS_PHONE ? undefined : box.current?.focus())}
      />
      {dictating ? null : offer}
      <div className={cn(compact && "flex items-end gap-2")}>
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
            setProblem("");
          }}
          onKeyDown={(event) => {
            onBoxKeyDown?.(event);
            if (event.defaultPrevented || event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing)
              return;
            if (IS_PHONE && !event.ctrlKey && !event.metaKey) return;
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
            <DictateButton dictation={dictation} label={texts.dictate} disabled={sending} />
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
