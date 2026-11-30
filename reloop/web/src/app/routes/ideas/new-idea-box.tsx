/**
 * The one box to write a new idea, as it comes: typed, or dictated with the microphone button (the phone) or, on the
 * computer, with ⌃ Control (a tap opens and closes the microphone; holding it dictates while it is held), from anywhere
 * on the page. It is saved as it is (raw) and Claude atento organizes it: a title, more detail and tags. On the computer
 * Enter saves (Shift+Enter adds a line); on the phone Enter adds a line and the button saves.
 */
import { useRef, useState } from "react";
import { Mic, Square } from "lucide-react";
import { Button, IconButton } from "../../../ui/button.tsx";
import { Kbd } from "../../../ui/feedback.tsx";
import { AutoGrowTextarea } from "../../../ui/fields.tsx";
import { notify } from "../../../ui/toaster.tsx";
import { useApi } from "../../api/api-context.tsx";
import { IS_PHONE } from "../../lib/device.ts";
import { useDictation, useDictationNotice } from "../../lib/use-dictation.ts";

/** How long a dictation notice (no microphone, not understood) stays. */
const DICTATION_TOAST_MS = 6000;
/** What the notice above the box says while the dictation listens, transcribes and after it (as in Guiones). */
const DICTATION_NOTICES = {
  listening: "Contá tu idea. Cuando termines, tocá el cuadrado.",
  holding: "Contá tu idea. Soltá ⌃ Control cuando termines.",
  transcribing: "Pasando a texto…",
  review: "Revisá la idea y guardala: Claude le pone título y etiquetas.",
} as const;

/**
 * The box.
 *
 * @param props what it has and how to change it, whether it is saving, and what to do to save (the page sends the raw
 *   idea and empties the box when Reloop took it).
 * @returns the form «Nueva idea».
 */
export function NewIdeaBox({
  value,
  onChange,
  saving,
  onSave,
}: {
  value: string;
  onChange: (value: string) => void;
  saving: boolean;
  onSave: () => void;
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
    true,
  );
  useDictationNotice(dictation.hint, DICTATION_NOTICES, () => !!box.current?.value.trim(), setNotice);

  const canSave = !!value.trim() && !saving && !dictation.recording;
  const dictateLabel = dictation.recording ? "Terminar de dictar" : "Dictar la idea";

  return (
    <form
      aria-label="Nueva idea"
      className="mt-8"
      onSubmit={(event) => {
        event.preventDefault();
        if (canSave) onSave();
      }}
    >
      {notice ? (
        <p className="mb-2.5 text-[13.5px] leading-snug text-muted-foreground" role="status">
          {notice}
        </p>
      ) : null}
      <AutoGrowTextarea
        ref={box}
        aria-label="Tu idea"
        placeholder={IS_PHONE ? "Contá tu idea o tocá el micrófono" : "Contá tu idea, o mantené ⌃ Control y decila"}
        value={value}
        disabled={saving}
        onChange={(event) => {
          onChange(event.currentTarget.value);
          setNotice("");
        }}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.shiftKey || IS_PHONE || event.nativeEvent.isComposing) return;
          event.preventDefault();
          if (canSave) onSave();
        }}
        className="max-h-[50svh] min-h-[4.5rem] w-full"
      />
      <div className="mt-2.5 flex items-center justify-between gap-3">
        <p className="min-w-0 text-xs leading-snug text-muted-foreground">
          {IS_PHONE ? null : (
            <>
              <Kbd>⌃ Control</Kbd> dicta · <Kbd>Enter</Kbd> guarda
            </>
          )}
        </p>
        <div className="flex shrink-0 items-center gap-2">
          <IconButton
            label={dictateLabel}
            variant={dictation.recording ? "destructive" : "outline"}
            disabled={saving || dictation.hint === "transcribing"}
            icon={dictation.recording ? <Square className="size-4" /> : <Mic className="size-4" />}
            onClick={() => void dictation.toggle()}
          />
          <Button type="submit" disabled={!canSave}>
            {saving ? "Guardando…" : "Guardar idea"}
          </Button>
        </div>
      </div>
    </form>
  );
}
