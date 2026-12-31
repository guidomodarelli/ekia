/**
 * Defines the script state and the owner's per-phrase feedback shared by both editors.
 * @module script-review
 */
import { withoutSpokenDirections } from "./spoken-text.ts";

/** An observation of the description belongs to its own field, outside the spoken script. */
export const DESCRIPTION_FIELD = "description";

export const SCRIPT_STATE = { review: "en revisión", ready: "por grabar", recorded: "grabado" } as const;
export type ScriptState = (typeof SCRIPT_STATE)[keyof typeof SCRIPT_STATE];

/** What the owner thinks of a phrase. What they want changed is a comment (`document-comments.ts`). */
export interface PhraseFeedback {
  vote: "up" | "down";
}

/** A null vote takes it back. */
export interface PhraseReviewEdit {
  id: string;
  vote: "up" | "down" | null;
}

/** Shared rejection for attempts to record through the editor, the kit or the guide. */
export const REVIEW_IN_PROGRESS = "El guion está en revisión. Marcá «Listo para grabar» en Guiones antes de avanzar.";

/** The first closing is the spoken one. Alternatives can exchange places with it. */
export const closingReviewId = (number: number) => (number === 1 ? "closing" : `closing-${number}`);

const MAX_IMPLICIT_CARD_LENGTH = 40;

/** Reuses the full spoken line as a card only when the complete text fits. */
export function automaticHookCard(spoken: string): string {
  const text = withoutSpokenDirections(spoken.replace(/<[^>]+>/g, ""))
    .replace(/\s+/g, " ")
    .trim();
  return text.length <= MAX_IMPLICIT_CARD_LENGTH ? text : "";
}
