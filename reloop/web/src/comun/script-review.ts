/**
 * Defines the script state and the owner's per-phrase feedback shared by both editors.
 * @module script-review
 */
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

/** The number of an unselected closing passage in a script reading. */
export function alternateClosingNumber(at: string): number | undefined {
  const match = /^C([1-9]\d*)$/.exec(at);
  if (!match) return undefined;
  const number = Number(match[1]);
  return Number.isSafeInteger(number) && number > 1 ? number : undefined;
}
