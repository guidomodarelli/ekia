/**
 * The boxes to edit an idea by hand: the title (one line), the text (grows with what is written, optional) and the tags
 * (separated by commas, optional). The text box can also be dictated. A new idea is written in one box instead
 * (`new-idea-box.tsx`), and Claude atento organizes it.
 */
import { useRef, type ReactNode } from "react";
import { Mic, Square } from "lucide-react";
import { IconButton } from "../../../ui/button.tsx";
import { AutoGrowTextarea, TextInput } from "../../../ui/fields.tsx";
import { notify } from "../../../ui/toaster.tsx";
import { useApi } from "../../api/api-context.tsx";
import { useDictation } from "../../lib/use-dictation.ts";
import type { Idea, IdeaDraft } from "../../api/queries/ideas.ts";
import { isRawIdea, parseTags, tagsText } from "./ideas-model.ts";

/** How long a dictation notice (no microphone, not understood) stays. */
const DICTATION_TOAST_MS = 6000;

/** What the boxes hold: the tags as typed, so a comma being written is not lost. */
export interface IdeaFieldsValue {
  title: string;
  body: string;
  tags: string;
}

/**
 * The boxes of a saved idea. A raw one (Claude atento did not organize it yet) starts with what the person said as its
 * text: giving it a title by hand organizes it.
 */
export const fieldsOf = (idea: Idea): IdeaFieldsValue => ({
  title: idea.title,
  body: isRawIdea(idea) ? idea.raw : idea.body,
  tags: tagsText(idea.tags),
});

/** What goes to Reloop from the boxes. */
export const draftOf = (fields: IdeaFieldsValue): Required<Omit<IdeaDraft, "status" | "links">> => ({
  title: fields.title.trim(),
  body: fields.body.trim(),
  tags: parseTags(fields.tags),
});

/**
 * The three boxes.
 *
 * @param props the value, how to change it, whether they are disabled, what goes after them (the buttons) and whether
 *   the title takes the focus when they appear (the editor of a row).
 * @returns the boxes.
 */
export function IdeaFields({
  value,
  onChange,
  disabled = false,
  autoFocus = false,
  children,
}: {
  value: IdeaFieldsValue;
  onChange: (value: IdeaFieldsValue) => void;
  disabled?: boolean;
  autoFocus?: boolean;
  children?: ReactNode;
}) {
  const api = useApi();
  const bodyField = useRef<HTMLTextAreaElement | null>(null);
  const dictation = useDictation({
    target: () => ({
      read: () => bodyField.current?.value ?? value.body,
      write: (text) => onChange({ ...value, body: text }),
      focus: () => bodyField.current?.focus(),
    }),
    onStart: () => undefined,
    transcribe: async (audio) =>
      (await api.call(api.rpc.api.dictate.$post(undefined, { init: { body: audio } }))).text ?? "",
    notify: (text) => notify.info(text, DICTATION_TOAST_MS),
  });
  const dictateLabel = dictation.recording
    ? "Terminar de dictar"
    : dictation.hint === "transcribing"
      ? "Pasando a texto…"
      : "Dictar el texto";

  return (
    <div className="flex flex-col gap-2.5">
      <TextInput
        aria-label="Título de la idea"
        placeholder="La idea, en pocas palabras"
        value={value.title}
        maxLength={160}
        disabled={disabled}
        autoFocus={autoFocus}
        onChange={(event) => onChange({ ...value, title: event.currentTarget.value })}
      />
      <div className="flex items-start gap-2">
        <AutoGrowTextarea
          ref={bodyField}
          aria-label="Texto de la idea"
          placeholder="Contala con más detalle (opcional)"
          value={value.body}
          disabled={disabled}
          onChange={(event) => onChange({ ...value, body: event.currentTarget.value })}
          className="min-h-[4.5rem] max-h-[50svh] min-w-0 flex-1"
        />
        <IconButton
          label={dictateLabel}
          variant={dictation.recording ? "destructive" : "outline"}
          disabled={disabled || dictation.hint === "transcribing"}
          icon={dictation.recording ? <Square className="size-4" /> : <Mic className="size-4" />}
          onClick={() => void dictation.toggle()}
        />
      </div>
      <TextInput
        aria-label="Etiquetas"
        placeholder="Etiquetas, separadas por coma (opcional)"
        value={value.tags}
        disabled={disabled}
        onChange={(event) => onChange({ ...value, tags: event.currentTarget.value })}
      />
      {children}
    </div>
  );
}
