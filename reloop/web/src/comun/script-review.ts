/**
 * Defines the script state and the owner's per-phrase feedback shared by both editors.
 * @module script-review
 */
export const SCRIPT_STATE = { review: "en revisión", ready: "por grabar", recorded: "grabado" } as const;
export type ScriptState = (typeof SCRIPT_STATE)[keyof typeof SCRIPT_STATE];

export interface PhraseFeedback {
  vote?: "up" | "down";
  comment?: string;
}

/** Omitted fields are preserved. A null vote or an empty comment clears only that field. */
export type PhraseReviewEdit = { id: string } & ({ vote: "up" | "down" | null } | { comment: string });

export const MAX_PHRASE_COMMENT_LENGTH = 2000;

/** Shared rejection for attempts to record through the editor, the kit or the guide. */
export const REVIEW_IN_PROGRESS = "El guion está en revisión. Marcá «Listo para grabar» en Guiones antes de avanzar.";

/** The first closing is the spoken one. Alternatives can exchange places with it. */
export const closingReviewId = (number: number) => (number === 1 ? "closing" : `closing-${number}`);

/** Texto de la placa implícita al guardar un gancho sin placa propia. */
export const automaticHookCard = (spoken: string) => spoken.replace(/<[^>]+>/g, "").slice(0, 40);
