/**
 * What happened with a story, written by the person: «¿Cómo te fue?» on a published one (how many people answered and a
 * note) and «¿Por qué no?» on a discarded one (a note). It is the person's alone: Claude's saves never touch it, and
 * Claude reads it (`stories.py learnings`) before proposing other stories, which the last line says.
 */
import { useState } from "react";
import { AutoGrowTextarea, Label, TextInput } from "../../../ui/fields.tsx";
import { MAX_FEEDBACK_NOTE_LENGTH, MAX_FEEDBACK_REPLIES } from "../../../server/storage/stories-limits.ts";
import type { Feedback } from "../../api/queries/stories.ts";

/** The replies as the box holds them: only digits, never above what Reloop takes. */
const cleanReplies = (text: string): string => {
  const digits = text.replace(/\D/g, "").slice(0, 7);
  return digits && Number(digits) > MAX_FEEDBACK_REPLIES ? String(MAX_FEEDBACK_REPLIES) : digits;
};

/**
 * The section.
 *
 * @param props the status (published or discarded), the feedback as the page has it, whether Reloop is on, what happens
 *   as the note is typed (`onType`, on screen only) and when a box is left (`onSave`, it saves).
 * @returns the section.
 */
export function StoryFeedback({
  published,
  feedback,
  online,
  onType,
  onSave,
}: {
  published: boolean;
  feedback: Feedback;
  online: boolean;
  onType: (feedback: Feedback) => void;
  onSave: (feedback: Feedback) => void;
}) {
  const [repliesText, setRepliesText] = useState(feedback.replies === null ? "" : String(feedback.replies));
  const [seenReplies, setSeenReplies] = useState(feedback.replies);
  // what the story has now replaces what is typed (a saved version, a refresh), never while it is the same
  if (seenReplies !== feedback.replies) {
    setSeenReplies(feedback.replies);
    setRepliesText(feedback.replies === null ? "" : String(feedback.replies));
  }
  const title = published ? "¿Cómo te fue?" : "¿Por qué no?";

  return (
    <section aria-label={title} className="mt-8 border-t border-border pt-6">
      <h3 className="text-[17px] font-medium">{title}</h3>
      {published ? (
        <div className="mt-3 flex flex-col gap-1.5">
          <Label htmlFor="story-replies" className="text-[13px] text-muted-foreground">
            Cuánta gente te respondió
          </Label>
          <TextInput
            id="story-replies"
            type="text"
            inputMode="numeric"
            value={repliesText}
            disabled={!online}
            placeholder="Sin dato"
            onChange={(event) => setRepliesText(cleanReplies(event.currentTarget.value))}
            onBlur={() => onSave({ ...feedback, replies: repliesText === "" ? null : Number(repliesText) })}
            className="w-32"
          />
        </div>
      ) : null}
      <AutoGrowTextarea
        aria-label={published ? "Notas de cómo te fue" : "Por qué la descartaste"}
        rows={2}
        placeholder={
          published ? "Qué anduvo, qué no, qué te preguntaron…" : "Por qué no la publicaste: qué no te cerró…"
        }
        value={feedback.note}
        disabled={!online}
        maxLength={MAX_FEEDBACK_NOTE_LENGTH}
        onChange={(event) => onType({ ...feedback, note: event.currentTarget.value })}
        onBlur={(event) => onSave({ ...feedback, note: event.currentTarget.value.trim() })}
        className="mt-3 min-h-16 w-full"
      />
      <p className="mt-2 text-[13px] leading-snug text-muted-foreground">
        Claude lo lee antes de proponerte otras historias.
      </p>
    </section>
  );
}
