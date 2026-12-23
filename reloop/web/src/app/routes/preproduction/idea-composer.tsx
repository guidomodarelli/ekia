/**
 * The box fixed at the bottom, like WhatsApp's: above it «¿Para qué es?» and «Formato» (what the video is for and how it
 * is built; each one «Que Claude proponga» until the person chooses), then the length («30 s», its popover right at it),
 * the idea (typed or dictated) and
 * the main button: microphone with the box empty, arrow to send the request with text, square while dictating. On the
 * computer Enter sends the request (Shift+Enter adds a line); on the phone Enter adds a line and the arrow sends it.
 */
import type { RefObject } from "react";
import { X } from "lucide-react";
import { Button, IconButton } from "../../../ui/button.tsx";
import { ChoiceMenu } from "../../../ui/choice-menu.tsx";
import { AutoGrowTextarea } from "../../../ui/fields.tsx";
import { notify } from "../../../ui/toaster.tsx";
import { isShortText } from "../../../server/storage/short-text.ts";
import { useApi } from "../../api/api-context.tsx";
import { IS_PHONE } from "../../lib/device.ts";
import { useDictation, useDictationNotice } from "../../lib/use-dictation.ts";
import { LengthPicker } from "./length-picker.tsx";
import { MicrophoneIcon, SendIcon, StopIcon } from "./preproduction-icons.tsx";
import type { ScriptOrigin } from "./script-text.ts";
import {
  LET_CLAUDE_PROPOSE,
  intentGroups,
  isIntent,
  shapeGroups,
  type ScriptIntent,
  type ScriptShape,
} from "./script-intent-model.ts";

/** How long a dictation notice (no microphone, not understood) stays. */
const DICTATION_TOAST_MS = 6000;
/** What the notice above the box says while the dictation listens, transcribes and after it. */
const DICTATION_NOTICES = {
  listening: "Te escucho…",
  transcribing: "Pasando a texto…",
  review: "Revisá la idea y mandala.",
} as const;

/**
 * The composer.
 *
 * @param props the idea and how to change it, the length (and the rate, for its words) and how to change it, what it is
 *   for and its format (and how to change them), whether Reloop is on, whether a request is on its way, the notice above, the idea or episode it came from (and how to drop it), what to do and the
 *   box's ref (the page focuses it).
 * @returns the zone.
 */
export function IdeaComposer({
  idea,
  onIdeaChange,
  seconds,
  wordsPerSecond,
  onSecondsChange,
  intent,
  onIntentChange,
  shape,
  onShapeChange,
  online,
  sending,
  notice,
  onNotice,
  origin,
  onDropOrigin,
  onSubmit,
  textareaRef,
}: {
  idea: string;
  onIdeaChange: (idea: string) => void;
  seconds: number;
  wordsPerSecond: number;
  onSecondsChange: (seconds: number) => void;
  intent: ScriptIntent | "";
  onIntentChange: (intent: ScriptIntent | "") => void;
  shape: ScriptShape | "";
  onShapeChange: (shape: ScriptShape | "") => void;
  online: boolean;
  sending: boolean;
  notice: string;
  onNotice: (text: string) => void;
  origin: ScriptOrigin | null;
  onDropOrigin: () => void;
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

  // the notice follows what the dictation is really doing: without a microphone it never starts
  useDictationNotice(dictation.hint, DICTATION_NOTICES, () => !!textareaRef.current?.value.trim(), onNotice);

  const hasText = !!idea.trim();
  const asksNow = hasText && !dictation.recording;
  const buttonLabel = dictation.recording ? "Terminar" : hasText ? "Pedírselo a Claude" : "Dictar tu idea";

  return (
    <div className="sticky bottom-0 z-(--layer-page-raised) mt-auto bg-[linear-gradient(transparent,var(--background)_28px)] pt-6 pb-[calc(16px+env(safe-area-inset-bottom))] sm:pt-8 group-data-selecting/page:invisible">
      {notice ? (
        <p className="mb-3 ml-1.5 text-[13.5px] leading-snug text-muted-foreground" role="status">
          {notice}
        </p>
      ) : null}
      {origin ? (
        <p className="mb-2 ml-1.5 flex items-center gap-1 text-[13px] leading-snug text-muted-foreground">
          <span className="min-w-0 [overflow-wrap:anywhere]">
            {origin.kind === "idea" ? `Desde la idea «${origin.title}»` : `Desde el episodio: ${origin.title}`}
          </span>
          <IconButton
            label={origin.kind === "idea" ? "Ya no sale de esa idea" : "Ya no sale de ese episodio"}
            size="icon-xs"
            icon={<X className="size-3" />}
            onClick={onDropOrigin}
          />
        </p>
      ) : null}
      <div className="mb-2 flex flex-wrap gap-2">
        <ChoiceMenu
          question="¿Para qué es?"
          value={intent}
          noAnswer={{ value: "", label: LET_CLAUDE_PROPOSE, hint: "Claude te muestra opciones y recomienda una." }}
          groups={intentGroups}
          onValueChange={onIntentChange}
        />
        <ChoiceMenu
          question="Formato"
          value={shape}
          noAnswer={{ value: "", label: LET_CLAUDE_PROPOSE, hint: "Claude te muestra opciones y recomienda una." }}
          groups={shapeGroups(isIntent(intent) ? intent : "")}
          onValueChange={onShapeChange}
        />
        {isShortText(shape) ? null : (
          <LengthPicker seconds={seconds} wordsPerSecond={wordsPerSecond} onChange={onSecondsChange} />
        )}
      </div>
      <div className="flex items-end gap-2">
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
            if (!sending && !dictation.recording && event.currentTarget.value.trim()) onSubmit();
          }}
          className="max-h-[38svh] min-w-0 flex-1"
        />
        <Button
          variant={dictation.recording ? "destructive" : "default"}
          size={asksNow ? "lg" : "icon-lg"}
          className="shrink-0"
          disabled={!online || sending}
          aria-label={buttonLabel}
          title={buttonLabel}
          onClick={() => {
            if (dictation.recording) return dictation.stop();
            if (textareaRef.current?.value.trim()) return onSubmit();
            void dictation.toggle();
          }}
        >
          {dictation.recording ? <StopIcon /> : asksNow ? <SendIcon /> : <MicrophoneIcon />}
          {asksNow ? "Pedírselo" : null}
        </Button>
      </div>
    </div>
  );
}
